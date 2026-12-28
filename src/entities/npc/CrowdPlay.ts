import * as THREE from 'three';
import { dampFactor, wrapAngle } from '../../core/MathUtils';
import type { Poi } from '../../world/city/Poi';
import type { CrowdHost } from './CrowdHost';
import type { Pedestrian } from './Pedestrian';

type GameKind = 'catch' | 'tag';

interface Game {
  kind: GameKind;
  members: Pedestrian[];
  x: number;
  z: number;
  timer: number;
  /** Catch: ball flight from → to (member indices), progress 0..1. Tag: who is "it". */
  from: number;
  to: number;
  u: number;
  hold: number;
  it: number;
  color: THREE.Color;
}

const MAX_GAMES = 5;
const BALL_COLORS = [0xff4d4d, 0x3fa7ff, 0xffd23f, 0x6ccf5f, 0xff7eb6];
const CHEERS = ['😄', '🙌', '⚽', '😆', '👏'];

/**
 * Children playing in parks and on plazas: a game of catch (a bright ball
 * arcs from kid to kid, catchers reach out) or tag (the one who is "it"
 * chases the others around; a touch passes it on). Games last a while,
 * then everyone wanders off.
 */
export class CrowdPlay {
  readonly group = new THREE.Group();
  private readonly games: Game[] = [];
  private readonly balls: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();

  constructor() {
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ roughness: 0.45 }), MAX_GAMES);
    this.balls.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GAMES * 3), 3);
    this.balls.castShadow = true;
    this.balls.frustumCulled = false;
    this.balls.count = 0;
    this.group.add(this.balls);
  }

  get count(): number {
    return this.games.length;
  }

  /** Try to start a game at a park/plaza spot with 2–3 kids (spawned there, out of sight). */
  start(spot: Poi, host: CrowdHost): void {
    if (this.games.length >= MAX_GAMES) return;
    const kind: GameKind = host.rng.chance(0.55) ? 'catch' : 'tag';
    const n = host.rng.int(2, 3);
    const members: Pedestrian[] = [];
    // Spots face the thing worth looking at (a fountain, a pond): play a few steps back from it.
    const cx = spot.x - Math.sin(spot.facing) * 5;
    const cz = spot.z - Math.cos(spot.facing) * 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = host.spawnPerson(cx + Math.sin(a) * 3, cz + Math.cos(a) * 3, 'child');
      if (!p) break;
      host.release(p);
      p.state = 'play';
      p.path = [];
      members.push(p);
    }
    if (members.length < 2) {
      for (const p of members) host.finished(p);
      return;
    }
    this.games.push({
      kind, members, x: cx, z: cz, timer: host.rng.range(25, 50),
      from: 0, to: 1, u: 0, hold: 1, it: 0, color: new THREE.Color(host.rng.pick(BALL_COLORS)),
    });
  }

  update(dt: number, host: CrowdHost): void {
    let balls = 0;
    for (let g = this.games.length - 1; g >= 0; g--) {
      const game = this.games[g] as Game;
      game.members = game.members.filter((p) => !p.gone && p.state === 'play');
      game.timer -= dt;
      if (game.members.length < 2 || game.timer <= 0) {
        for (const p of game.members) {
          p.playSpeed = 0;
          host.say(p, '👋', 1.2);
          host.finished(p);
        }
        this.games.splice(g, 1);
        continue;
      }
      if (game.kind === 'catch') balls += this.playCatch(game, dt, host, balls);
      else this.playTag(game, dt, host);
    }
    this.balls.count = balls;
    this.balls.instanceMatrix.needsUpdate = true;
    if (this.balls.instanceColor) this.balls.instanceColor.needsUpdate = true;
  }

  /** Forget a removed person. */
  forget(p: Pedestrian): void {
    for (const game of this.games) game.members = game.members.filter((m) => m !== p);
  }

  dispose(): void {
    this.balls.geometry.dispose();
    (this.balls.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }

  /** Stand in a ring; the ball arcs from one kid to the next. Returns 1 (ball drawn). */
  private playCatch(game: Game, dt: number, host: CrowdHost, slot: number): number {
    const n = game.members.length;
    const k = dampFactor(3, dt);
    game.members.forEach((p, i) => {
      const a = (i / n) * Math.PI * 2;
      const tx = game.x + Math.sin(a) * 3.2;
      const tz = game.z + Math.cos(a) * 3.2;
      const d = Math.hypot(tx - p.pos.x, tz - p.pos.z);
      p.pos.x += (tx - p.pos.x) * k;
      p.pos.z += (tz - p.pos.z) * k;
      p.playSpeed = Math.min(2, d * 2);
      const other = game.members[i === game.to ? game.from : game.to] ?? p;
      p.playHeading = d > 0.3 ? Math.atan2(tx - p.pos.x, tz - p.pos.z) : Math.atan2(other.pos.x - p.pos.x, other.pos.z - p.pos.z);
    });
    const from = game.members[game.from % n] as Pedestrian;
    const to = game.members[game.to % n] as Pedestrian;
    if (game.hold > 0) {
      // Holding the ball, then a throw (arm swing).
      game.hold -= dt;
      this.v.set(from.pos.x + Math.sin(from.heading) * 0.35, from.pos.y + 1.0 * from.look.scale, from.pos.z + Math.cos(from.heading) * 0.35);
      if (game.hold <= 0) {
        from.waveTimer = 0.35;
        game.u = 0;
      }
    } else {
      game.u += dt / 1.1;
      const u = Math.min(1, game.u);
      const y0 = from.pos.y + 1.1 * from.look.scale;
      const y1 = to.pos.y + 1.1 * to.look.scale;
      this.v.set(from.pos.x + (to.pos.x - from.pos.x) * u, y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 2.2, from.pos.z + (to.pos.z - from.pos.z) * u);
      if (u > 0.6) to.photoTimer = 0.45; // arms out to catch
      if (u >= 1) {
        game.from = game.to;
        game.to = (game.to + 1 + host.rng.int(0, Math.max(0, n - 2))) % n;
        if (game.to === game.from) game.to = (game.from + 1) % n;
        game.hold = host.rng.range(0.5, 1.2);
        if (host.rng.chance(0.25)) host.say(to, host.rng.pick(CHEERS), 1.4);
      }
    }
    this.m.makeTranslation(this.v.x, this.v.y, this.v.z);
    this.balls.setMatrixAt(slot, this.m);
    this.balls.setColorAt(slot, game.color);
    return 1;
  }

  /** "It" chases the nearest kid; the others run away, staying near the spot. */
  private playTag(game: Game, dt: number, host: CrowdHost): void {
    const it = game.members[game.it % game.members.length] as Pedestrian;
    let prey: Pedestrian | null = null;
    let best = Infinity;
    for (const p of game.members) {
      if (p === it) continue;
      const d = Math.hypot(p.pos.x - it.pos.x, p.pos.z - it.pos.z);
      if (d < best) {
        best = d;
        prey = p;
      }
    }
    if (!prey) return;
    for (const p of game.members) {
      let dir: number;
      let speed: number;
      if (p === it) {
        dir = Math.atan2(prey.pos.x - p.pos.x, prey.pos.z - p.pos.z);
        speed = 2.9;
      } else {
        const away = Math.atan2(p.pos.x - it.pos.x, p.pos.z - it.pos.z);
        // Run away but curve around the play spot so the game stays in the park.
        const home = Math.atan2(game.x - p.pos.x, game.z - p.pos.z);
        const far = Math.hypot(p.pos.x - game.x, p.pos.z - game.z);
        dir = away + wrapAngle(home - away) * Math.min(1, Math.max(0, (far - 3) / 5));
        const threat = Math.hypot(p.pos.x - it.pos.x, p.pos.z - it.pos.z);
        speed = threat < 5 ? 2.7 : 1.2;
      }
      p.playHeading = dir;
      p.playSpeed = speed;
      p.pos.x += Math.sin(dir) * speed * dt;
      p.pos.z += Math.cos(dir) * speed * dt;
    }
    if (best < 0.7) {
      // Tag! The caught kid is "it" now (with a moment to count to three).
      game.it = game.members.indexOf(prey);
      host.say(prey, host.rng.chance(0.5) ? '😆' : '🏃', 1.3);
      prey.playSpeed = 0;
      const push = Math.atan2(prey.pos.x - it.pos.x, prey.pos.z - it.pos.z);
      it.pos.x += Math.sin(push + Math.PI) * 1.5;
      it.pos.z += Math.cos(push + Math.PI) * 1.5;
    }
  }
}
