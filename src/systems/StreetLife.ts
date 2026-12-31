import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { Poi } from '../world/city/Poi';
import type { WorldGenerator } from '../world/WorldGenerator';

type Act = 'musician' | 'icecream' | 'balloons' | 'statue' | 'picnic' | 'kite' | 'juggler' | 'painter';

interface Scene {
  key: string;
  act: Act;
  x: number;
  y: number;
  z: number;
  facing: number;
  group: THREE.Group;
  star: Pedestrian;
  fans: Pedestrian[];
  /** Where the fans stand (they come and go). */
  slots: Array<{ x: number; z: number; facing: number }>;
  t: number;
  next: number;
  /** The living statue's "frozen" pose timer. */
  frozen: number;
  /** The juggler's balls. */
  balls?: THREE.Object3D[];
  /** A flying kite and its string (kite scenes). */
  kite?: { kite: THREE.Object3D; string: THREE.Mesh; tail: THREE.Object3D[] };
}

const RANGE = 150;
const MAX_SCENES = 5;
const LINES: Record<Act, string[]> = {
  musician: ['🎵', '🎶', '🎸🎵', '🎶🎶'],
  icecream: ['🍦?', '🍦😋', '🍨', '😊👍'],
  balloons: ['🎈', '🎈😊', '🎈🎈', '😄'],
  statue: ['…', '😐', '😉'],
  picnic: ['🥪', '🍉', '🧃', '😋', '🍓?'],
  kite: ['🪁!', '🪁😄', '💨🪁', 'Wheee!'],
  juggler: ['🤹', '🤹😄', '3… 4… 5!', 'Hopla!'],
  painter: ['🎨', '🖌️', '🤔', '🎨😊'],
};
const FAN_LINES: Record<Act, string[]> = {
  musician: ['👏', '😍', '🎵', '👏👏'],
  icecream: ['🍦😋', '😋', '🍓🍦', '🍫🍦'],
  balloons: ['🎈😍', '😄', '🎈!'],
  statue: ['😮', '🤔', '😂', '👀'],
  picnic: ['😋', '🍉😋', '🥪👍', '😄', '🍪'],
  kite: ['😮🪁', '👏', '⬆️🪁', '😄'],
  juggler: ['😮', '👏👏', '🤩', '👏😄'],
  painter: ['😍', '🖼️', '🎨👍', '👀'],
};

/**
 * More life on the squares and in the parks: a street musician with a
 * guitar case and listeners who clap, an ice cream cart with a queue, a
 * balloon seller surrounded by kids, and a living silver statue who winks
 * when you come close. Scenes appear at fountains, parks and sights near
 * the explorer and quietly disappear when you're far away.
 */
export class StreetLife implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(MAX_SCENES * 5);
  private readonly bubbles = new SpeechBubbles();
  private readonly scenes: Scene[] = [];
  private readonly people = new Map<number, Pedestrian>();
  /** Fans walking off (they fade out at the end of their walk). */
  private readonly leaving = new Set<Pedestrian>();
  private scan = 0;
  private ids = 80000;
  private time = 0;
  private readonly kiteHand = new THREE.Vector3();
  private readonly kitePos = new THREE.Vector3();
  private readonly upY = new THREE.Vector3(0, 1, 0);

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.group.name = 'StreetLife';
    this.group.add(this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    this.bubbles.onSay = (id, text) => {
      const p = this.people.get(id);
      if (p) engine.events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.5 * p.look.scale, z: p.pos.z, kid: p.look.scale < 0.8, text, id });
    };
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const me = this.player.renderPosition;
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 1.5;
      this.refresh(me);
    }
    for (const s of this.scenes) this.animate(s, dt, me);
    for (const p of this.leaving) {
      p.update(dt, this);
      if (p.gone) {
        this.leaving.delete(p);
        this.people.delete(p.id);
        this.bubbles.release(p.id);
      }
    }
    this.renderer.begin();
    for (const p of this.people.values()) this.renderer.add(p.pos, p.heading, p.look, p.pose);
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => {
      const p = this.people.get(id);
      return p ? (this.renderer.headTop(p.pos, p.look, p.pose.sit, out), true) : false;
    });
  }

  dispose(): void {
    for (const s of [...this.scenes]) this.remove(s);
    this.renderer.dispose();
    this.bubbles.dispose();
    this.group.removeFromParent();
  }

  // ---- CrowdContext -------------------------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    if (this.leaving.has(p)) {
      p.state = 'enter';
      p.target = { kind: 'door', x: p.pos.x, y: p.pos.y, z: p.pos.z, facing: p.heading };
      return;
    }
    p.state = 'look';
    p.timer = 1e9;
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    const t = p.target;
    if (t) p.setRoute([{ x: t.x, z: t.z, crossing: false }], t);
  }

  // ---- scenes ---------------------------------------------------------------------------

  /** Drop far scenes, start new ones at nearby squares (each place always gets the same act). */
  private refresh(me: THREE.Vector3): void {
    for (const s of [...this.scenes]) if (Math.hypot(s.x - me.x, s.z - me.z) > RANGE + 40) this.remove(s);
    if (this.player.indoors || this.scenes.length >= MAX_SCENES) return;
    const pois = this.world.city.poisNear(me.x, me.z, RANGE).filter((q) => q.kind === 'fountain' || q.kind === 'park' || q.kind === 'look');
    for (const poi of pois) {
      if (this.scenes.length >= MAX_SCENES) break;
      const key = `${Math.round(poi.x)},${Math.round(poi.z)}`;
      if (this.scenes.some((s) => s.key === key || Math.hypot(s.x - poi.x, s.z - poi.z) < 30)) continue;
      const d = Math.hypot(poi.x - me.x, poi.z - me.z);
      if (d < 35) continue; // never pop up right in front of you
      const rng = new Random(Math.abs(Math.round(poi.x) * 73856093 ^ Math.round(poi.z) * 19349663));
      if (!rng.chance(0.6)) continue;
      // Parks also get families picnicking and kids flying kites.
      const acts: Act[] = poi.kind === 'park' ? ['picnic', 'kite', 'kite', 'musician', 'icecream', 'balloons', 'painter', 'juggler'] : ['musician', 'juggler', 'icecream', 'balloons', 'statue', 'juggler', 'painter'];
      const act = rng.pick<Act>(acts);
      const scene = this.create(key, act, poi, rng);
      if (scene) this.scenes.push(scene);
    }
  }

  private spot(poi: Poi, along: number, side: number): { x: number; z: number } {
    const fx = Math.sin(poi.facing);
    const fz = Math.cos(poi.facing);
    return { x: poi.x + fx * along + fz * side, z: poi.z + fz * along - fx * side };
  }

  private clear(x: number, z: number, y: number): boolean {
    const city = this.world.city;
    if (city.isInsideSolid(x, y + 1, z) || city.isInsideSolid(x, y + 0.3, z)) return false;
    if (city.poolsNear(x, z, 8).some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + 1.2)) return false;
    return !this.world.isRoad(x, z);
  }

  private person(rng: Random, x: number, z: number, facing: number, kid = false): Pedestrian {
    let look = randomLook(rng);
    for (let i = 0; i < 12 && (look.scale < 0.8) !== kid; i++) look = randomLook(rng);
    const p = new Pedestrian(this.ids++, look, kid ? 1.1 : 1.35);
    p.pos.set(x, this.groundY(x, z), z);
    p.heading = facing;
    p.state = 'look';
    p.timer = 1e9;
    p.appear = 0;
    p.target = { kind: 'look', x, y: p.pos.y, z, facing };
    this.people.set(p.id, p);
    return p;
  }

  private create(key: string, act: Act, poi: Poi, rng: Random): Scene | null {
    // A few meters to the side of the square's point, on open pavement or grass.
    let at: { x: number; z: number } | null = null;
    for (const [along, side] of [[3, 2], [-3, 2], [3, -2], [5, 0], [-5, 0]] as const) {
      const c = this.spot(poi, along, side);
      if (this.clear(c.x, c.z, this.groundY(c.x, c.z))) {
        at = c;
        break;
      }
    }
    if (!at) return null;
    const y = this.groundY(at.x, at.z);
    const facing = poi.facing + Math.PI;
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    const group = new THREE.Group();
    group.position.set(at.x, y, at.z);
    group.rotation.y = facing;
    this.group.add(group);
    const a = this.engine.assets;
    const star = this.person(rng, at.x, at.z, facing, act === 'kite');
    const slots: Scene['slots'] = [];
    // Fans stand in an arc in front (the ice cream queue in a line).
    for (let k = 0; k < 3; k++) {
      const ang = (k - 1) * 0.6;
      const r = act === 'icecream' ? 2 + k * 1.1 : 2.8;
      const sx = at.x + Math.sin(facing + (act === 'icecream' ? 0 : ang)) * r;
      const sz = at.z + Math.cos(facing + (act === 'icecream' ? 0 : ang)) * r;
      slots.push({ x: sx, z: sz, facing: Math.atan2(at.x - sx, at.z - sz) });
    }
    let kiteParts: Scene['kite'];
    let balls: Scene['balls'];
    switch (act) {
      case 'musician': {
        // Guitar (held), and the open case with a few coins.
        const wood = a.material(0xb5651d, { roughness: 0.5 });
        const guitar = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.09, 16).rotateX(Math.PI / 2), wood);
        const neck = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.04), a.material(0x5a3a1c));
        neck.position.set(0, 0.32, 0);
        guitar.add(body, neck);
        guitar.position.set(0.05, 1.05, 0.25);
        guitar.rotation.z = 1.05;
        guitar.name = 'held';
        const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 1.0), a.material(0x2a2c30, { roughness: 0.7 }));
        caseMesh.position.set(0.3, 0.05, 1.1);
        const lining = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.9), a.material(0xb02a3a, { roughness: 0.9 }));
        lining.position.set(0.3, 0.11, 1.1);
        group.add(guitar, caseMesh, lining);
        for (let c = 0; c < 5; c++) {
          const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 10), a.material(0xf2c230, { metalness: 0.9, roughness: 0.3 }));
          coin.position.set(0.22 + (c % 2) * 0.15, 0.125, 0.8 + c * 0.12);
          group.add(coin);
        }
        break;
      }
      case 'icecream': {
        // A cart with a striped umbrella; the seller stands behind it.
        star.pos.set(at.x - fx * 1.0, y, at.z - fz * 1.0);
        const cart = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 0.8), a.material(0xf4f4f0, { roughness: 0.4 }));
        cart.position.set(0, 0.6, 0.2);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.18, 0.82), a.material(0xff7eb6, { roughness: 0.5 }));
        stripe.position.set(0, 0.85, 0.2);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), a.material(0x9aa0a8));
        pole.position.set(0, 1.85, 0.2);
        const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.5, 12, 1, true), a.material(0x7fd8ff, { roughness: 0.6, side: THREE.DoubleSide }));
        umbrella.position.set(0, 2.75, 0.2);
        group.add(cart, stripe, pole, umbrella);
        for (const [wx, color] of [[-0.55, 0x2a2c30], [0.55, 0x2a2c30]] as const) {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 14).rotateZ(Math.PI / 2), a.material(color));
          w.position.set(wx, 0.15, 0.62);
          group.add(w);
        }
        for (let s = 0; s < 3; s++) {
          const scoop = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), a.material([0xffd6e8, 0xfff4c0, 0x8a5a36][s] ?? 0xffd6e8, { roughness: 0.9 }));
          scoop.position.set(-0.4 + s * 0.4, 1.12, 0.2);
          group.add(scoop);
        }
        // Slots line up in front of the cart, not on it.
        slots.forEach((sl, k) => {
          sl.x = at!.x + fx * (1.6 + k * 1.1);
          sl.z = at!.z + fz * (1.6 + k * 1.1);
          sl.facing = facing + Math.PI;
        });
        break;
      }
      case 'balloons': {
        const bunch = new THREE.Group();
        const colors = [0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f, 0xff7eb6, 0xb07bff, 0xff9f43];
        colors.forEach((c, i) => {
          const ang = (i / colors.length) * Math.PI * 2;
          const r = i === 0 ? 0 : 0.35;
          const top = new THREE.Vector3(Math.cos(ang) * r, 2.6 + (i % 3) * 0.25, Math.sin(ang) * r);
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10).scale(1, 1.2, 1), a.material(c, { roughness: 0.3 }));
          b.position.copy(top);
          const from = new THREE.Vector3(0.3, 1.1, 0.2);
          const dir = top.clone().sub(from);
          const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 4).translate(0, 0.5, 0), a.material(0xf4f4f0));
          string.position.copy(from);
          string.scale.y = dir.length() - 0.25;
          string.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
          bunch.add(b, string);
        });
        bunch.name = 'bunch';
        group.add(bunch);
        break;
      }
      case 'picnic': {
        // A wooden picnic table with a red-and-white checked cloth, a basket, a watermelon and juice.
        const wood = a.material(0xa8744a, { roughness: 0.8 });
        const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.07, 0.85), wood);
        top.position.y = 0.74;
        group.add(top);
        for (const lz of [-0.78, 0.78]) {
          const bench = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.3), wood);
          bench.position.set(0, 0.43, lz);
          group.add(bench);
        }
        for (const lx of [-0.75, 0.75]) {
          for (const s of [-1, 1]) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.95, 0.07), wood);
            leg.position.set(lx, 0.4, s * 0.45);
            leg.rotation.x = s * 0.55;
            group.add(leg);
          }
        }
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 3; j++) {
            const sq = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.01, 0.28), a.material((i + j) % 2 ? 0xffffff : 0xd8322a, { roughness: 0.9 }));
            sq.position.set(-0.75 + i * 0.3, 0.783, -0.28 + j * 0.28);
            group.add(sq);
          }
        }
        const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.22, 12), a.material(0xc8a060, { roughness: 0.9 }));
        basket.position.set(-0.55, 0.9, 0);
        const handle = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 6, 16, Math.PI), a.material(0xa8744a));
        handle.position.set(-0.55, 1.0, 0);
        const melon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI), a.material(0x3f8a3a, { roughness: 0.6 }));
        melon.rotation.x = -Math.PI / 2;
        melon.position.set(0.15, 0.79, 0.05);
        const flesh = new THREE.Mesh(new THREE.CircleGeometry(0.15, 14).rotateX(-Math.PI / 2), a.material(0xff5a6a, { roughness: 0.7 }));
        flesh.position.set(0.15, 0.795, 0.05);
        group.add(basket, handle, melon, flesh);
        for (const [jx, color] of [[0.55, 0xff9f43], [0.7, 0x6ccf5f]] as const) {
          const juice = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 10), a.material(color, { roughness: 0.4 }));
          juice.position.set(jx, 0.86, -0.15);
          group.add(juice);
        }
        // The family sits on the benches (the "star" too), facing the table.
        const seat = (lx: number, lz: number): { x: number; z: number } => ({ x: at!.x + lx * fz + lz * fx, z: at!.z - lx * fx + lz * fz });
        const s0 = seat(-0.5, -0.78);
        star.pos.set(s0.x, y, s0.z);
        star.state = 'sit';
        slots.length = 0;
        for (const [lx, lz, f] of [[0.5, -0.78, facing], [-0.5, 0.78, facing + Math.PI], [0.5, 0.78, facing + Math.PI]] as const) {
          const s = seat(lx, lz);
          slots.push({ x: s.x, z: s.z, facing: f });
        }
        break;
      }
      case 'kite': {
        // A kite high up on a long string, with a bow tail fluttering below it.
        const kite = new THREE.Group();
        const sail = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0).scale(0.75, 1, 0.06), a.material(rng.pick([0xff5a4f, 0x3fa7ff, 0xffd23f, 0xb07bff]), { roughness: 0.5, side: THREE.DoubleSide }));
        const cross = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.03), a.material(0x5a3a22));
        const spine = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.2, 0.03), a.material(0x5a3a22));
        kite.add(sail, cross, spine);
        const tail: THREE.Object3D[] = [];
        for (let i = 0; i < 6; i++) {
          const bow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.02), a.material([0xff5a4f, 0xffd23f, 0x3fa7ff][i % 3] ?? 0xff5a4f, { roughness: 0.6 }));
          group.add(bow);
          tail.push(bow);
        }
        const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 3).translate(0, 0.5, 0), a.material(0xf4f4f0));
        group.add(kite, string);
        kiteParts = { kite, string, tail };
        break;
      }
      case 'juggler': {
        star.perform('juggle', 1e9);
        balls = [0xd8322a, 0xf2c230, 0x2f6fd6, 0x2f8f5b].map((c) => {
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), a.material(c, { roughness: 0.45 }));
          group.add(b);
          return b;
        });
        const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.14, 16, 1, true), a.material(0x23262d, { roughness: 0.9, side: THREE.DoubleSide }));
        hat.position.set(0.5, 0.07, 1.1);
        const brim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 6, 20).rotateX(Math.PI / 2).scale(1, 0.3, 1), a.material(0x23262d, { roughness: 0.9 }));
        brim.position.set(0.5, 0.14, 1.1);
        group.add(hat, brim);
        break;
      }
      case 'painter': {
        // An easel with a half-finished landscape; people look over the painter's shoulder.
        star.perform('paint', 1e9);
        const wood = a.material(0xa8744a, { roughness: 0.85 });
        for (const [x, z, lean, tilt] of [[-0.3, 0.72, 0.1, -0.1], [0.3, 0.72, -0.1, -0.1], [0, 1.05, 0, 0.32]] as const) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.75, 0.04), wood);
          leg.position.set(x, 0.85, z);
          leg.rotation.set(-tilt, 0, lean);
          group.add(leg);
        }
        const board = new THREE.Group();
        const layer = (w: number, h: number, color: number, y: number, z: number): THREE.Mesh => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), a.material(color, { roughness: 0.9 }));
          m.position.set(0, y, z);
          return m;
        };
        board.add(layer(0.74, 0.56, 0xf7f3ea, 0, 0), layer(0.68, 0.27, 0x9cc7e6, 0.115, -0.006), layer(0.68, 0.13, 0x6f9f55, -0.085, -0.007), layer(0.68, 0.1, 0xd9b26a, -0.2, -0.008));
        const sun = new THREE.Mesh(new THREE.CircleGeometry(0.045, 18).rotateY(Math.PI), a.material(0xf2c230, { roughness: 0.9 }));
        sun.position.set(0.2, 0.17, -0.014);
        board.add(sun);
        board.position.set(0, 1.22, 0.64);
        board.rotation.x = 0.14;
        group.add(board);
        slots.forEach((sl, k) => {
          const side = [1.15, -1.15, 0.7][k]!;
          const back = [0.35, 0.45, 1.35][k]!;
          sl.x = at!.x + fz * side - fx * back;
          sl.z = at!.z - fx * side - fz * back;
          sl.facing = Math.atan2(at!.x + fx * 0.6 - sl.x, at!.z + fz * 0.6 - sl.z);
        });
        break;
      }
      case 'statue': {
        // Silver from head to toe, on a little box.
        for (const c of [star.look.top, star.look.bottom, star.look.skin, star.look.hair, star.look.shoes]) c.setHex(0xc8ced6);
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.9), a.material(0x7a7f88, { roughness: 0.6 }));
        box.position.y = 0.25;
        group.add(box);
        star.pos.y += 0.5;
        break;
      }
    }
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    const scene: Scene = { key, act, x: at.x, y, z: at.z, facing, group, star, fans: [], slots, t: 0, next: rng.range(1, 3), frozen: 0, kite: kiteParts, balls };
    // A couple of fans to start with.
    for (let k = 0; k < (act === 'statue' ? 1 : act === 'picnic' ? 3 : 2); k++) {
      const sl = slots[k];
      if (!sl) continue;
      const fan = this.person(rng, sl.x, sl.z, sl.facing, act === 'balloons' || rng.chance(act === 'picnic' ? 0.5 : 0.3));
      if (act === 'picnic') fan.state = 'sit';
      scene.fans.push(fan);
    }
    return scene;
  }

  private animate(s: Scene, dt: number, me: THREE.Vector3): void {
    s.t += dt;
    const star = s.star;
    const statueY = s.act === 'statue' ? 0.5 : 0;
    star.update(dt, this);
    if (s.act === 'statue') star.pos.y = s.y + statueY;
    for (const f of s.fans) f.update(dt, this);
    const near = Math.hypot(me.x - s.x, me.z - s.z);
    // Arms busy while playing / handing out.
    if (s.act === 'musician' || s.act === 'kite') star.photoTimer = 0.5;
    if (s.kite) this.flyKite(s);
    s.balls?.forEach((b, i) => {
      // Four balls round from hand to hand, each on its own arc.
      const turn = ((s.t * 7.5) / (Math.PI * 2) / 2 + i / 4) % 1;
      const left = turn < 0.5;
      const u = (left ? turn : turn - 0.5) * 2;
      const x = (left ? 1 : -1) * (0.27 - 0.54 * u);
      b.position.set(x * star.look.scale, (1.08 + Math.sin(u * Math.PI) * 1.05) * star.look.scale, 0.42 * star.look.scale);
    });
    if (s.act === 'statue') {
      // Frozen... until you come close: then a wink and a little bow.
      if (near < 4 && s.frozen <= 0) {
        s.frozen = 8;
        star.waveTimer = 1.5;
        this.bubbles.say(star.id, '😉', 1.8);
      }
      s.frozen -= dt;
    }
    s.next -= dt;
    if (s.next > 0 || near > 70) return;
    s.next = 2.2 + Math.random() * 2.8;
    // Someone says something.
    if (Math.random() < 0.55) this.bubbles.say(star.id, this.pick(LINES[s.act]), 2);
    const fan = s.fans[Math.floor(Math.random() * s.fans.length)];
    if (fan && Math.random() < 0.6) {
      this.bubbles.say(fan.id, this.pick(FAN_LINES[s.act]), 2);
      if (s.act === 'musician' || s.act === 'statue') fan.waveTimer = 1.2;
      if (s.act === 'juggler') fan.clapTimer = 2.2;
    }
    // Fans come and go: the first one leaves now and then, a new one arrives (the picnic family stays put).
    if (s.act === 'picnic') return;
    if (Math.random() < 0.25 && s.fans.length > 0) {
      const leaving = s.fans.shift() as Pedestrian;
      const away = { x: leaving.pos.x + Math.sin(leaving.heading + Math.PI) * 12, z: leaving.pos.z + Math.cos(leaving.heading + Math.PI) * 12 };
      leaving.setRoute([{ x: away.x, z: away.z, crossing: false }], { kind: 'look', x: away.x, y: this.groundY(away.x, away.z), z: away.z, facing: leaving.heading });
      this.leaving.add(leaving);
      if (s.act === 'icecream') this.bubbles.say(leaving.id, '🍦😋', 2);
      if (s.act === 'balloons') this.bubbles.say(leaving.id, '🎈😄', 2);
    }
    if (s.fans.length < s.slots.length - (s.act === 'statue' ? 1 : 0) && Math.random() < 0.4) {
      const sl = s.slots[s.fans.length];
      if (sl) {
        const from = { x: sl.x + Math.sin(sl.facing + Math.PI) * 10, z: sl.z + Math.cos(sl.facing + Math.PI) * 10 };
        if (this.clear(from.x, from.z, this.groundY(from.x, from.z))) {
          const p = this.person(new Random(this.ids * 31), from.x, from.z, sl.facing, s.act === 'balloons' && Math.random() < 0.7);
          p.setRoute([{ x: sl.x, z: sl.z, crossing: false }], { kind: 'look', x: sl.x, y: this.groundY(sl.x, sl.z), z: sl.z, facing: sl.facing });
          s.fans.push(p);
        }
      }
    }
  }

  /** The kite dances in the wind high up in front of the kid; the string runs from their hands, the tail flutters. */
  private flyKite(s: Scene): void {
    const k = s.kite;
    if (!k) return;
    const t = this.time + s.x * 0.1;
    const hand = this.kiteHand.set(0, 1.0, 0.35);
    const pos = this.kitePos.set(Math.sin(t * 0.6) * 3 + Math.sin(t * 1.7) * 0.6, 13 + Math.sin(t * 0.9) * 1.6, 11 + Math.cos(t * 0.45) * 2);
    k.kite.position.copy(pos);
    k.kite.rotation.set(-0.5 + Math.sin(t * 2.1) * 0.12, Math.PI + Math.sin(t * 0.6) * 0.25, Math.sin(t * 1.3) * 0.35);
    const dir = pos.clone().sub(hand);
    k.string.position.copy(hand);
    k.string.scale.y = dir.length();
    k.string.quaternion.setFromUnitVectors(this.upY, dir.normalize());
    k.tail.forEach((bow, i) => {
      bow.position.set(pos.x + Math.sin(t * 2.4 - i * 0.7) * 0.25 * (i + 1) * 0.4, pos.y - 0.8 - i * 0.42, pos.z + 0.3 + i * 0.12);
      bow.rotation.set(0, 0, Math.sin(t * 3 - i) * 0.6);
    });
    // The kid steps about a little and tugs the string now and then.
    s.star.heading = s.facing + Math.sin(t * 0.6) * 0.25;
  }

  private pick(list: string[]): string {
    return list[Math.floor(Math.random() * list.length)] ?? '🙂';
  }

  private remove(s: Scene): void {
    for (const p of [s.star, ...s.fans]) {
      this.people.delete(p.id);
      this.bubbles.release(p.id);
    }
    s.group.removeFromParent();
    s.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.scenes.splice(this.scenes.indexOf(s), 1);
  }
}
