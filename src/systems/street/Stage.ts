import * as THREE from 'three';
import type { Engine } from '../../core/Engine';
import type { StringKey } from '../../core/I18n';
import type { Random } from '../../core/Random';
import { plainClothes, randomLook } from '../../entities/npc/CrowdPlanner';
import type { Dogs } from '../../entities/npc/Dogs';
import type { NpcLook } from '../../entities/npc/NpcRenderer';
import { Pedestrian } from '../../entities/npc/Pedestrian';
import type { SidewalkNav, Waypoint } from '../../entities/npc/SidewalkNav';
import type { SpeechBubbles } from '../../entities/npc/SpeechBubbles';
import type { Player } from '../../entities/Player';
import type { WorldGenerator } from '../../world/WorldGenerator';
import type { Pedestrians } from '../Pedestrians';
import type { Confetti } from './Confetti';

export interface Spot {
  x: number;
  z: number;
}

const up = new THREE.Vector3(0, 1, 0);

/** Something that happens in the street: people come, do their thing and leave again. */
export interface Happening {
  /** Where it is now (far from the explorer it is cleared away). */
  readonly at: Spot;
  /** One frame; true when it's over (the people still on their way out finish by themselves). */
  update(dt: number): boolean;
  /** Everything built for it goes. */
  dispose(): void;
}

/** A way along the sidewalks, as a smooth line you can walk by distance. */
export class Trail {
  readonly length: number;
  private readonly points: readonly Waypoint[];
  private readonly sums: number[] = [0];

  constructor(points: readonly Waypoint[]) {
    this.points = points;
    for (let i = 1; i < points.length; i++) this.sums.push(this.sums[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
    this.length = this.sums[this.sums.length - 1]!;
  }

  private raw(s: number): Spot {
    const { points, sums } = this;
    const d = Math.min(this.length, Math.max(0, s));
    let i = 1;
    while (i < points.length - 1 && sums[i]! < d) i++;
    const a = points[i - 1]!;
    const b = points[i]!;
    const u = (d - sums[i - 1]!) / Math.max(1e-6, sums[i]! - sums[i - 1]!);
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
  }

  /** The point at distance `s`, corners rounded off, `side` metres to the right of the way. */
  at(s: number, side = 0): Spot & { heading: number } {
    const [p, q, r] = [this.raw(s - 1.3), this.raw(s), this.raw(s + 1.3)];
    const heading = Math.atan2(r.x - p.x, r.z - p.z);
    return { x: (p.x + q.x + r.x) / 3 - Math.cos(heading) * side, z: (p.z + q.z + r.z) / 3 + Math.sin(heading) * side, heading };
  }

  /** Where along the way you're closest to a point. */
  closest(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    for (let s = 0; s <= this.length; s += 1) {
      const p = this.raw(s);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }
}

/** What a happening can use: people, props, words, and the crowd around it. */
export class Stage {
  readonly engine: Engine;
  readonly world: WorldGenerator;
  readonly player: Player;
  readonly crowd: Pedestrians;
  readonly nav: SidewalkNav;
  readonly rng: Random;
  readonly bubbles: SpeechBubbles;
  readonly dogs: Dogs;
  readonly confetti: Confetti;
  /** Props go in here. */
  readonly group = new THREE.Group();
  readonly people = new Map<number, Pedestrian>();
  private ids = 97000;

  constructor(parts: Omit<Stage, 'group' | 'people' | 'person' | 'say' | 'tell' | 'place' | 'steer' | 'leave' | 'prop' | 'material' | 'clear' | 'trail' | 'groundY' | 'sound' | 'near' | 'reach' | 'cheerers' | 'thank' | 't'>) {
    this.engine = parts.engine;
    this.world = parts.world;
    this.player = parts.player;
    this.crowd = parts.crowd;
    this.nav = parts.nav;
    this.rng = parts.rng;
    this.bubbles = parts.bubbles;
    this.dogs = parts.dogs;
    this.confetti = parts.confetti;
  }

  t(key: StringKey): string {
    return this.engine.i18n.t(key);
  }

  person(at: Spot, heading: number, kind: 'adult' | 'child' = 'adult', wear: Partial<NpcLook> = {}): Pedestrian {
    let look = randomLook(this.rng);
    for (let i = 0; i < 16 && (kind === 'child' ? look.scale >= 0.8 : look.scale < 0.93); i++) look = randomLook(this.rng);
    // (Who is dressed from head to toe wears nothing of their own over it.)
    if (wear.top && wear.shoes) plainClothes(look);
    look = { ...look, ...wear };
    const p = new Pedestrian(this.ids++, look, kind === 'child' ? 1.15 : 1.35);
    p.pos.set(at.x, this.groundY(at.x, at.z), at.z);
    p.heading = p.playHeading = heading;
    p.state = 'play';
    this.people.set(p.id, p);
    return p;
  }

  say(p: Pedestrian, text: string, seconds = 2.2): void {
    if (!p.gone) this.bubbles.say(p.id, text, seconds);
  }

  tell(p: Pedestrian, key: StringKey, seconds = 2.6): void {
    this.say(p, this.t(key), seconds);
  }

  /** Put someone here this frame; how fast they got here shows in their step. Nobody walks through the explorer. */
  place(p: Pedestrian, x: number, z: number, heading: number, dt: number): void {
    const me = this.player.renderPosition;
    const dx = x - me.x;
    const dz = z - me.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.75 && d > 1e-3 && Math.abs(me.y - p.pos.y) < 3) {
      x = me.x + (dx / d) * 0.75;
      z = me.z + (dz / d) * 0.75;
    }
    // (Round the explorer in a few quick steps, not in one jump.)
    const gap = Math.hypot(x - p.pos.x, z - p.pos.z);
    const most = 5.5 * dt;
    if (gap > most && gap < 3) {
      x = p.pos.x + ((x - p.pos.x) / gap) * most;
      z = p.pos.z + ((z - p.pos.z) / gap) * most;
    }
    p.playSpeed = Math.min(5.5, gap / Math.max(dt, 1e-3));
    p.playHeading = heading;
    p.pos.x = x;
    p.pos.z = z;
  }

  /** Walk straight to a spot nearby; true once there. */
  steer(p: Pedestrian, to: Spot, speed: number, dt: number, facing?: number): boolean {
    const dx = to.x - p.pos.x;
    const dz = to.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.12) {
      p.playSpeed = 0;
      if (facing !== undefined) p.playHeading = facing;
      return true;
    }
    const step = Math.min(d, speed * dt);
    p.pos.x += (dx / d) * step;
    p.pos.z += (dz / d) * step;
    p.playSpeed = speed;
    p.playHeading = Math.atan2(dx, dz);
    return false;
  }

  /** Off they go (they walk on a little and are gone). */
  leave(p: Pedestrian): void {
    if (p.state === 'enter') return;
    p.perform(null);
    p.state = 'enter';
    p.target = { kind: 'door', x: p.pos.x, y: p.pos.y, z: p.pos.z, facing: p.heading };
  }

  prop(mesh: THREE.Object3D): THREE.Object3D {
    mesh.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.group.add(mesh);
    return mesh;
  }

  material(color: number, rough = 0.6, metal = 0): THREE.Material {
    return this.engine.assets.material(color, { roughness: rough, metalness: metal });
  }

  groundY(x: number, z: number): number {
    return this.crowd.groundY(x, z);
  }

  /** Room to stand: no building, no pond, no road. */
  clear(x: number, z: number): boolean {
    const { city } = this.world;
    const y = this.groundY(x, z);
    if (city.isInsideSolid(x, y + 1, z) || city.isInsideSolid(x, y + 0.3, z)) return false;
    if (city.poolsNear(x, z, 8).some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + 1.2)) return false;
    return !this.world.isRoad(x, z);
  }

  /** A way that comes from out of sight, passes close to the explorer and goes on. */
  trail(): Trail | null {
    const me = this.player.renderPosition;
    const mid = this.nav.ringPoint(me.x, me.z);
    if (!mid || Math.hypot(mid.x - me.x, mid.z - me.z) > 45) return null;
    for (let i = 0; i < 10; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const from = this.nav.ringPoint(me.x + Math.sin(a) * 58, me.z + Math.cos(a) * 58);
      const b = a + Math.PI + this.rng.range(-0.9, 0.9);
      const to = this.nav.ringPoint(me.x + Math.sin(b) * 95, me.z + Math.cos(b) * 95);
      if (!from || !to || Math.hypot(from.x - me.x, from.z - me.z) < 32) continue;
      const first = this.nav.route(from.x, from.z, mid.x, mid.z);
      const second = this.nav.route(mid.x, mid.z, to.x, to.z);
      if (!first || !second) continue;
      const trail = new Trail([...first, ...second.slice(1)]);
      if (trail.length > 70 && trail.length < 330) return trail;
    }
    return null;
  }

  sound(kind: 'band' | 'beat', at: THREE.Vector3, turn: number): void {
    const me = this.player.renderPosition;
    if (Math.hypot(at.x - me.x, at.z - me.z) < 70 && !this.player.indoors) this.engine.events.emit('street:sound', { kind, x: at.x, y: at.y + 1.2, z: at.z, turn });
  }

  /** How far the explorer is from a spot (on foot and at the same height, else far away). */
  reach(x: number, z: number, y: number): number {
    const { player } = this;
    const me = player.renderPosition;
    if (player.indoors || player.driving || player.busy || Math.abs(me.y - y) > 3) return Infinity;
    return Math.hypot(me.x - x, me.z - z);
  }

  /** Passers-by close enough to notice. */
  near(at: Spot, radius: number): Pedestrian[] {
    return this.crowd.people.filter((p) => p.appear >= 1 && (p.state === 'walk' || p.state === 'wait' || p.state === 'look' || p.state === 'browse') && Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < radius);
  }

  /** The people around clap, wave and cheer. */
  cheerers(at: Spot, radius: number, chance = 0.35): void {
    for (const p of this.near(at, radius)) {
      if (p.clapTimer > 0 || p.waveTimer > 0 || !this.rng.chance(chance)) continue;
      p.face = { x: at.x, z: at.z };
      if (p.look.scale < 0.8 && this.rng.chance(0.5)) p.perform('cheer', 1.8);
      else if (this.rng.chance(0.3)) p.waveTimer = 1.8;
      else p.clapTimer = this.rng.range(1.6, 2.8);
    }
  }

  /** You helped: a thank-you, and a few coins. */
  thank(p: Pedestrian, kind: string, coins: number): void {
    const me = this.player.renderPosition;
    p.face = { x: me.x, z: me.z };
    p.waveTimer = 1.8;
    this.tell(p, 'streetThanks', 3);
    const { events } = this.engine;
    events.emit('npc:gift', { x: p.pos.x, y: p.pos.y + 1.5 * p.look.scale, z: p.pos.z });
    events.emit('money:reward', { amount: coins, reason: 'moneyRewardHelp' });
    events.emit('street:helped', { kind });
  }
}

/** Turn a prop with a person: `right`, `height` and `ahead` metres from their feet. */
export function hold(prop: THREE.Object3D, p: Pedestrian, right: number, height: number, ahead: number): void {
  const s = p.look.scale;
  const h = p.heading;
  prop.position.set(p.pos.x + (Math.sin(h) * ahead - Math.cos(h) * right) * s, p.pos.y + height * s, p.pos.z + (Math.cos(h) * ahead + Math.sin(h) * right) * s);
  prop.quaternion.setFromAxisAngle(up, h);
  prop.scale.setScalar(s * Math.min(1, Math.max(0.01, p.appear)));
}
