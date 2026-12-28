import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import type { Engine, GameSystem } from '../core/Engine';
import { dampAngle, dampFactor, wrapAngle } from '../core/MathUtils';
import { Random } from '../core/Random';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { buildGarbageTruck, buildSweeper } from '../entities/vehicles/TruckModels';
import { CITY } from '../config/city';
import type { RoadNode } from '../world/roads/RoadNetwork';
import { findPath, nearestNode } from '../world/roads/RoadPath';
import { wasteDock } from '../world/city/WasteCenter';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Traffic } from './Traffic';

const LANE = 3;
const CURB = 5.4;
/** Hi-vis work clothes (top, bottom, hair/cap). */
const HIVIS: [number, number, number] = [0xff8a1f, 0x2a3a5a, 0xf2c230];

/** A vehicle following the road graph on the right-hand lane. */
interface Runner {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  path: RoadNode[];
  i: number;
  t: number;
  speed: number;
  maxSpeed: number;
  curb: number;
  stopT: number | null;
  pos: THREE.Vector3;
  heading: number;
  render: THREE.Vector3;
  renderHeading: number;
  /** Body roll and pitch (smoothed), and last frame's speed. */
  roll?: number;
  pitch?: number;
  lastSpeed?: number;
}

interface Truck extends Runner {
  kind: 'garbage';
  phase: 'driving' | 'collecting' | 'toDump' | 'unloading';
  /** While collecting: walking to the bin, wheeling it over, tipping it in. */
  stage: 'toBin' | 'wheel' | 'tip';
  crew: Pedestrian;
  bin: THREE.Group | null;
  binFrom: THREE.Vector3;
  t2: number;
  stops: number;
  body: THREE.Object3D;
  /** The bin lifter carriage (rides up and tips over while emptying a bin). */
  lifter: THREE.Object3D;
}

interface Sweeper extends Runner {
  kind: 'sweeper';
  brushes: THREE.Object3D[];
  dust: number;
}

/** A street sweeper on foot: walks a bit, sweeps a bit, pushing a little bin cart. */
interface Walker {
  p: Pedestrian;
  cart: THREE.Group;
  sweep: number;
}

function box(a: AssetRegistry, w: number, h: number, d: number, color: number, x: number, y: number, z: number, opts: { roughness?: number; metalness?: number } = {}): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), a.material(color, { roughness: opts.roughness ?? 0.5, metalness: opts.metalness ?? 0.2 }));
  m.position.set(x, y, z);
  return m;
}

/** A grey wheelie bin with a green lid (lid hinge at the back). */
function buildBin(a: AssetRegistry): THREE.Group {
  const g = new THREE.Group();
  g.add(box(a, 0.6, 1.0, 0.7, 0x5a626c, 0, 0.5, 0, { roughness: 0.8 }));
  g.add(box(a, 0.64, 0.08, 0.74, 0x2f8f5b, 0, 1.04, 0, { roughness: 0.7 }));
  for (const x of [-0.25, 0.25]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10).rotateZ(Math.PI / 2), a.material(0x1c1c1c));
    w.position.set(x, 0.1, -0.32);
    g.add(w);
  }
  return g;
}

/** A pushcart with a bin bag, for the sweepers on foot. */
function buildCart(a: AssetRegistry): THREE.Group {
  const g = new THREE.Group();
  g.add(box(a, 0.55, 0.7, 0.55, 0x2f8f5b, 0, 0.55, 0));
  g.add(box(a, 0.5, 0.25, 0.5, 0x1c1c1c, 0, 0.98, 0));
  g.add(box(a, 0.05, 0.8, 0.05, 0x9aa0a8, 0, 0.9, -0.4));
  const broom = box(a, 0.04, 1.3, 0.04, 0x8a5a36, 0.32, 0.8, 0.1);
  broom.rotation.z = 0.25;
  g.add(broom);
  return g;
}

/**
 * The people who keep the town clean: garbage trucks driving round the
 * streets, stopping at wheelie bins (a worker in hi-vis wheels the bin to the
 * back, the lifter tips it in, bang, and puts it back), and when they're
 * full, off to the recycling centre to tip their load; a little sweeping
 * machine with spinning brushes trundling along the curb; and street
 * sweepers on foot with a broom and a cart. Everything happens near the
 * explorer in town and quietly re-appears nearby when you're far away.
 */
export class CityServices implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly nodes: readonly RoadNode[];
  private readonly rng = new Random(0xb1b);
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(12);
  private readonly bubbles = new SpeechBubbles();
  private readonly trucks: Truck[] = [];
  private readonly sweepers: Sweeper[] = [];
  private readonly walkers: Walker[] = [];
  private ids = 90000;
  private respawn = 0;
  /** Emptied bins left on the curb for a while (game time). */
  private readonly leftovers: Array<{ g: THREE.Group; t: number }> = [];

  constructor(engine: Engine, world: WorldGenerator, player: Player, traffic: Traffic) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.nodes = world.map.roads.nodes;
    this.group.name = 'CityServices';
    this.group.add(this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    this.bubbles.onSay = (id, text) => {
      const p = this.person(id);
      if (p) engine.events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.5, z: p.pos.z, kid: false, text, id });
    };
    // Cars wait behind the garbage truck and the sweeper.
    traffic.addObstacles(() => [...this.trucks, ...this.sweepers].map((r) => r.pos));
  }

  /** Where a cleaning vehicle or worker is (for the sounds). */
  workSounds(): Array<{ x: number; y: number; z: number; kind: 'compactor' | 'brush' }> {
    const out: Array<{ x: number; y: number; z: number; kind: 'compactor' | 'brush' }> = [];
    for (const t of this.trucks) if (t.phase === 'collecting' || t.phase === 'unloading') out.push({ x: t.render.x, y: t.render.y + 1, z: t.render.z, kind: 'compactor' });
    for (const s of this.sweepers) out.push({ x: s.render.x, y: s.render.y, z: s.render.z, kind: 'brush' });
    return out;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const me = this.player.renderPosition;
    const inTown = this.world.map.layout.siteAt(me.x, me.z) >= 0 && !this.player.indoors;
    this.respawn -= dt;
    if (this.respawn <= 0) {
      this.respawn = 3;
      this.cull(me);
      if (inTown) this.populate(me);
    }
    for (const t of this.trucks) this.truck(t, dt);
    for (const s of this.sweepers) this.sweeper(s, dt);
    for (const w of this.walkers) this.walker(w, dt);
    for (let i = this.leftovers.length - 1; i >= 0; i--) {
      const l = this.leftovers[i]!;
      l.t -= dt;
      if (l.t <= 0 || l.g.position.distanceTo(me) > 300) {
        l.g.removeFromParent();
        l.g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.leftovers.splice(i, 1);
      }
    }
    this.bubbles.update(dt, (id, out) => {
      const p = this.person(id);
      return p ? (this.renderer.headTop(p.pos, p.look, 0, out), true) : false;
    });
    this.renderer.begin();
    for (const t of this.trucks) if (t.crew.appear > 0.05) this.renderer.add(t.crew.pos, t.crew.heading, t.crew.look, t.crew.pose);
    for (const w of this.walkers) this.renderer.add(w.p.pos, w.p.heading, w.p.look, w.p.pose);
    this.renderer.commit();
  }

  dispose(): void {
    for (const t of [...this.trucks]) this.removeRunner(t);
    for (const s of [...this.sweepers]) this.removeRunner(s);
    for (const w of [...this.walkers]) this.removeWalker(w);
    this.renderer.dispose();
    this.bubbles.dispose();
    this.group.removeFromParent();
  }

  // ---- CrowdContext ----------------------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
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

  // ---- spawning --------------------------------------------------------------------

  private person(id: number): Pedestrian | undefined {
    for (const t of this.trucks) if (t.crew.id === id) return t.crew;
    for (const w of this.walkers) if (w.p.id === id) return w.p;
    return undefined;
  }

  private worker(x: number, z: number): Pedestrian {
    let look = randomLook(this.rng);
    for (let i = 0; i < 10 && look.scale < 0.85; i++) look = randomLook(this.rng);
    look.top.setHex(HIVIS[0]);
    look.bottom.setHex(HIVIS[1]);
    look.hairStyle = 6;
    look.hair.setHex(HIVIS[2]);
    const p = new Pedestrian(this.ids++, look, 1.35);
    p.pos.set(x, this.groundY(x, z), z);
    p.state = 'look';
    p.timer = 1e9;
    p.appear = 1;
    p.target = { kind: 'look', x, y: p.pos.y, z, facing: 0 };
    return p;
  }

  /** Remove anything far away. */
  private cull(me: THREE.Vector3): void {
    for (const t of [...this.trucks]) if (t.render.distanceTo(me) > 420 && t.phase !== 'toDump' && t.phase !== 'unloading') this.removeRunner(t);
    for (const t of [...this.trucks]) if (t.render.distanceTo(me) > 900) this.removeRunner(t);
    for (const s of [...this.sweepers]) if (s.render.distanceTo(me) > 380) this.removeRunner(s);
    for (const w of [...this.walkers]) if (w.p.pos.distanceTo(me) > 160) this.removeWalker(w);
  }

  /** Keep two trucks, one sweeper and three people with brooms around the explorer. */
  private populate(me: THREE.Vector3): void {
    const far = (min: number, max: number): RoadNode | null => {
      const options = this.nodes.filter((n) => n.junction && n.neighbors.length > 1 && Math.hypot(n.x - me.x, n.z - me.z) > min && Math.hypot(n.x - me.x, n.z - me.z) < max);
      return options.length ? this.rng.pick(options) : null;
    };
    if (this.trucks.length < 2) {
      const start = far(160, 300);
      if (start) this.spawnTruck(start, me);
    }
    if (this.sweepers.length < 1) {
      const start = far(120, 260);
      if (start) this.spawnSweeper(start, me);
    }
    if (this.walkers.length < 3) {
      const ang = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(50, 110);
      const x = me.x + Math.sin(ang) * r;
      const z = me.z + Math.cos(ang) * r;
      const y = this.groundY(x, z);
      if (this.world.map.layout.siteAt(x, z) >= 0 && !this.world.city.isInsideSolid(x, y + 1, z) && !this.world.isRoad(x, z)) this.spawnWalker(x, z);
    }
  }

  private runner(start: RoadNode, root: THREE.Group, wheels: THREE.Object3D[], maxSpeed: number): Runner {
    this.group.add(root);
    return {
      root, wheels, path: [start], i: 0, t: 0, speed: 0, maxSpeed, curb: 0, stopT: null,
      pos: new THREE.Vector3(start.x, start.y, start.z), heading: 0, render: new THREE.Vector3(start.x, start.y, start.z), renderHeading: 0,
    };
  }

  private spawnTruck(start: RoadNode, me: THREE.Vector3): void {
    const { root, wheels, body, lifter } = buildGarbageTruck(this.engine.assets);
    const r = this.runner(start, root, wheels, 9);
    const crew = this.worker(start.x, start.z);
    crew.appear = 0;
    const t: Truck = { ...r, kind: 'garbage', phase: 'driving', stage: 'toBin', crew, bin: null, binFrom: new THREE.Vector3(), t2: 0, stops: 0, body, lifter };
    this.trucks.push(t);
    this.routeNear(t, me, true);
  }

  private spawnSweeper(start: RoadNode, me: THREE.Vector3): void {
    const { root, wheels, brushes } = buildSweeper(this.engine.assets);
    const r = this.runner(start, root, wheels, 3.2);
    const s: Sweeper = { ...r, kind: 'sweeper', brushes, dust: 0 };
    this.sweepers.push(s);
    this.routeNear(s, me, false);
  }

  private spawnWalker(x: number, z: number): void {
    const p = this.worker(x, z);
    p.appear = 0;
    const cart = buildCart(this.engine.assets);
    this.group.add(cart);
    const w: Walker = { p, cart, sweep: this.rng.range(2, 5) };
    this.walkers.push(w);
  }

  private removeRunner(r: Truck | Sweeper): void {
    r.root.removeFromParent();
    r.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    if (r.kind === 'garbage') {
      r.bin?.removeFromParent();
      this.bubbles.release(r.crew.id);
      this.trucks.splice(this.trucks.indexOf(r), 1);
    } else this.sweepers.splice(this.sweepers.indexOf(r), 1);
  }

  private removeWalker(w: Walker): void {
    w.cart.removeFromParent();
    w.cart.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.bubbles.release(w.p.id);
    this.walkers.splice(this.walkers.indexOf(w), 1);
  }

  // ---- driving ---------------------------------------------------------------------

  /** Plan a drive from where the runner is to a junction near the explorer (stopping partway along the last street). */
  private routeNear(r: Runner, me: THREE.Vector3, stop: boolean): void {
    const from = r.path[Math.min(r.i + 1, r.path.length - 1)] ?? r.path[0];
    if (!from) return;
    // A street near the explorer that no other truck is heading for.
    const taken = this.trucks.filter((t) => t !== r).map((t) => t.path[t.path.length - 1]);
    const goals = this.nodes.filter((n) => n.junction && n.neighbors.length > 1 && Math.hypot(n.x - me.x, n.z - me.z) < 90 && n !== from && !taken.some((g) => g && Math.hypot(g.x - n.x, g.z - n.z) < 60));
    const goal = goals.length ? this.rng.pick(goals) : null;
    const ids = goal ? findPath(this.nodes, from, goal) : null;
    let nodes = (ids ?? [from.id]).map((id) => this.nodes[id]).filter((n): n is RoadNode => !!n);
    // Carry on one more street past the goal, and stop in the middle of it.
    const last = nodes[nodes.length - 1];
    const prev = nodes[nodes.length - 2];
    const next = last?.neighbors.map((id) => this.nodes[id]).find((n) => n && n !== prev && n.junction);
    if (next) nodes = [...nodes, next];
    if (nodes.length < 2) {
      const n = from.neighbors.map((id) => this.nodes[id]).find((x) => x);
      if (n) nodes = [from, n];
    }
    r.path = nodes;
    r.i = 0;
    r.t = 0;
    const a = nodes[nodes.length - 2];
    const b = nodes[nodes.length - 1];
    r.stopT = stop && a && b ? Math.hypot(b.x - a.x, b.z - a.z) * 0.5 : null;
  }

  /** Drive to a specific point (the recycling dock): path to the nearest junction, then stop. */
  private routeTo(r: Runner, x: number, z: number): void {
    const from = r.path[Math.min(r.i + 1, r.path.length - 1)] ?? r.path[0];
    const goal = nearestNode(this.nodes, x, z, (n) => n.junction);
    if (!from || !goal) return;
    const ids = findPath(this.nodes, from, goal);
    const nodes = (ids ?? [from.id]).map((id) => this.nodes[id]).filter((n): n is RoadNode => !!n);
    r.path = nodes.length >= 2 ? nodes : [from, goal];
    r.i = 0;
    r.t = 0;
    r.stopT = null;
  }

  private place(r: Runner): void {
    const a = r.path[r.i];
    const b = r.path[r.i + 1] ?? a;
    if (!a || !b) return;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const k = Math.min(1, r.t / len);
    const lane = LANE + r.curb;
    r.pos.set(a.x + (b.x - a.x) * k - dz * lane, a.y + (b.y - a.y) * k + 0.03, a.z + (b.z - a.z) * k + dx * lane);
    if (len > 0.5) r.heading = Math.atan2(dx, dz);
  }

  /** Move along the path; returns true when it has stopped at the end (or its stop point). */
  private drive(r: Runner, dt: number, curbAtStop: boolean): boolean {
    const a = r.path[r.i];
    const b = r.path[r.i + 1];
    let arrived = false;
    if (a && b) {
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const last = r.i >= r.path.length - 2;
      let target = r.maxSpeed;
      let curbTarget = 0;
      if (last) {
        const end = r.stopT ?? len;
        const remaining = end - r.t;
        target = Math.min(target, Math.sqrt(2 * 3 * Math.max(0, remaining)) + 0.1);
        if (curbAtStop && remaining < 25) curbTarget = CURB - LANE;
        if (remaining < 0.2) arrived = true;
      } else {
        const c = r.path[r.i + 2];
        if (c) {
          const turn = Math.abs(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)) % (Math.PI * 2);
          if (turn > 0.4 && turn < Math.PI * 2 - 0.4) target = Math.min(target, 4 + (len - r.t) * 0.4);
        }
      }
      // Wait behind another cleaning vehicle just ahead.
      const fx = Math.sin(r.heading);
      const fz = Math.cos(r.heading);
      for (const o of [...this.trucks, ...this.sweepers]) {
        if (o === r) continue;
        const ax = o.pos.x - r.pos.x;
        const az = o.pos.z - r.pos.z;
        const ahead = ax * fx + az * fz;
        if (ahead > 0 && ahead < 14 && Math.abs(ax * fz - az * fx) < 2.5) target = 0;
      }
      r.curb += (curbTarget - r.curb) * dampFactor(1.2, dt);
      r.speed += Math.max(-6 * dt, Math.min(2.5 * dt, (arrived ? 0 : target) - r.speed));
      r.t += r.speed * dt;
      if (r.t >= len) {
        if (last) {
          r.t = len;
          arrived = true;
        } else {
          r.t -= len;
          r.i++;
        }
      }
      this.place(r);
    } else arrived = true;
    r.render.lerp(r.pos, dampFactor(8, dt));
    const before = r.renderHeading;
    r.renderHeading = dampAngle(r.renderHeading, r.heading, 6, dt);
    // A heavy truck sways in turns and nods when it stops and starts.
    const yawRate = dt > 0 ? wrapAngle(r.renderHeading - before) / dt : 0;
    const accel = dt > 0 ? (r.speed - (r.lastSpeed ?? r.speed)) / dt : 0;
    r.lastSpeed = r.speed;
    r.roll = (r.roll ?? 0) + (Math.max(-0.06, Math.min(0.06, yawRate * r.speed * 0.01)) - (r.roll ?? 0)) * dampFactor(4, dt);
    r.pitch = (r.pitch ?? 0) + (Math.max(-0.035, Math.min(0.04, -accel * 0.008)) - (r.pitch ?? 0)) * dampFactor(3, dt);
    r.root.position.copy(r.render);
    r.root.rotation.set(r.pitch, r.renderHeading, r.roll, 'YXZ');
    for (const w of r.wheels) w.rotation.x += (r.speed * dt) / 0.45;
    return arrived;
  }

  // ---- the garbage truck ------------------------------------------------------------

  private truck(t: Truck, dt: number): void {
    const me = this.player.renderPosition;
    const crew = t.crew;
    crew.update(dt, this);
    switch (t.phase) {
      case 'driving':
      case 'toDump': {
        const arrived = this.drive(t, dt, true);
        crew.pos.copy(t.render);
        // A bin waits on the curb ahead (it appears out of sight, before the truck gets there).
        if (t.phase === 'driving' && !t.bin && t.i >= t.path.length - 2) this.placeBin(t);
        if (!arrived) break;
        t.speed = 0;
        if (t.phase === 'toDump') {
          t.phase = 'unloading';
          t.t2 = 0;
          this.engine.events.emit('garage:clink', { x: t.render.x, y: t.render.y + 1, z: t.render.z });
          break;
        }
        if (t.bin) {
          t.phase = 'collecting';
          t.t2 = 0;
          // The worker hops out of the cab and walks to the bin.
          const side = new THREE.Vector3(-Math.cos(t.heading), 0, Math.sin(t.heading));
          crew.pos.set(t.render.x - side.x * 1.4 + Math.sin(t.heading) * 2.6, this.groundY(t.render.x, t.render.z), t.render.z - side.z * 1.4 + Math.cos(t.heading) * 2.6);
          crew.appear = 0.2;
          crew.setRoute([{ x: t.binFrom.x, z: t.binFrom.z, crossing: false }], { kind: 'look', x: t.binFrom.x, y: t.binFrom.y, z: t.binFrom.z, facing: t.heading });
          t.stage = 'toBin';
          if (Math.hypot(me.x - t.render.x, me.z - t.render.z) < 40 && this.rng.chance(0.6)) this.bubbles.say(crew.id, this.rng.pick(['👋', '🗑️', '♻️', '😊']), 2);
        } else this.routeNear(t, me, true);
        break;
      }
      case 'collecting': {
        t.t2 += dt;
        const bin = t.bin;
        const back = new THREE.Vector3(t.render.x - Math.sin(t.heading) * 4.6, 0, t.render.z - Math.cos(t.heading) * 4.6);
        back.y = this.groundY(back.x, back.z);
        if (!bin) break;
        if (t.stage === 'toBin') {
          // Walking over to the bin; then wheel it to the lifter at the back.
          if (crew.state !== 'walk' || t.t2 > 15) {
            t.stage = 'wheel';
            t.t2 = 0;
            crew.setRoute([{ x: back.x, z: back.z, crossing: false }], { kind: 'look', x: back.x, y: back.y, z: back.z, facing: t.heading });
          }
          break;
        }
        if (t.stage === 'wheel') {
          bin.position.set(crew.pos.x + Math.sin(crew.heading) * 0.6, crew.pos.y, crew.pos.z + Math.cos(crew.heading) * 0.6);
          bin.rotation.set(-0.25, crew.heading, 0);
          if (crew.state !== 'walk' || t.t2 > 15) {
            t.stage = 'tip';
            t.t2 = 0;
          }
          break;
        }
        // Tip it in: up, over, bang, back down.
        const u = Math.min(1, t.t2 / 3);
        const lift = Math.sin(Math.min(1, u * 2) * Math.PI * 0.5) * (u < 0.75 ? 1 : (1 - u) * 4);
        bin.position.set(back.x - Math.sin(t.heading) * 0.2, back.y + lift * 1.6, back.z - Math.cos(t.heading) * 0.2);
        bin.rotation.set(-lift * 2.2, t.heading + Math.PI, 0);
        t.lifter.position.y = 0.35 + lift * 1.6;
        t.lifter.rotation.x = lift * 1.1;
        crew.photoTimer = 0.4;
        if (u > 0.45 && u - dt / 3 <= 0.45) {
          this.engine.events.emit('garage:clink', { x: back.x, y: back.y + 2, z: back.z });
          this.engine.events.emit('city:compactor', { x: back.x, y: back.y + 1, z: back.z });
        }
        if (u >= 1) {
          // Put the bin back, hop in, drive on (the bin stays on the curb a while, then it's taken in).
          bin.position.copy(t.binFrom);
          bin.rotation.set(0, t.heading + Math.PI / 2, 0);
          t.stops++;
          crew.appear = 0;
          crew.state = 'look';
          this.leftovers.push({ g: bin, t: 25 });
          t.bin = null;
          if (t.stops >= 4) {
            t.phase = 'toDump';
            const dock = wasteDock();
            this.routeTo(t, dock.x, dock.z + 40);
          } else {
            t.phase = 'driving';
            this.routeNear(t, me, true);
          }
        }
        break;
      }
      case 'unloading': {
        t.t2 += dt;
        const u = Math.min(1, t.t2 / 6);
        t.body.rotation.x = -Math.sin(u * Math.PI) * 0.9;
        if (Math.floor(t.t2 * 3) !== Math.floor((t.t2 - dt) * 3)) this.engine.events.emit('vehicle:smoke', { x: t.render.x - Math.sin(t.heading) * 4, y: t.render.y + 1, z: t.render.z - Math.cos(t.heading) * 4, amount: 0.6 });
        if (u >= 1) {
          t.body.rotation.x = 0;
          t.stops = 0;
          t.phase = 'driving';
          this.routeNear(t, me, true);
        }
        break;
      }
    }
    crew.appear = t.phase === 'collecting' ? Math.min(1, crew.appear) : 0;
  }

  /** A wheelie bin on the curb at the truck's stop point. */
  private placeBin(t: Truck): void {
    const a = t.path[t.path.length - 2];
    const b = t.path[t.path.length - 1];
    if (!a || !b || t.stopT === null) return;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    // On the curb by the back of the truck (where the lifter is), so the worker hasn't far to go.
    const along = Math.max(1, t.stopT - 3.2);
    const x = a.x + dx * along - dz * (CITY.roadWidth / 2 + 0.8);
    const z = a.z + dz * along + dx * (CITY.roadWidth / 2 + 0.8);
    const y = this.groundY(x, z);
    const bin = buildBin(this.engine.assets);
    bin.position.set(x, y, z);
    bin.rotation.y = Math.atan2(dx, dz) + Math.PI / 2;
    this.group.add(bin);
    t.bin = bin;
    t.binFrom.set(x, y, z);
  }

  // ---- the sweeping machine ---------------------------------------------------------

  private sweeper(s: Sweeper, dt: number): void {
    if (this.drive(s, dt, true)) this.routeNear(s, this.player.renderPosition, false);
    s.curb += (CURB - 0.6 - LANE - s.curb) * dampFactor(0.8, dt);
    for (const [k, b] of s.brushes.entries()) b.rotation.y += (k === 0 ? 1 : -1) * dt * 9;
    s.dust -= dt;
    if (s.dust <= 0 && s.speed > 0.5) {
      s.dust = 0.25;
      this.engine.events.emit('vehicle:smoke', { x: s.render.x + Math.sin(s.renderHeading) * 1.4, y: s.render.y, z: s.render.z + Math.cos(s.renderHeading) * 1.4, amount: 0.25 });
    }
  }

  // ---- sweepers on foot -------------------------------------------------------------

  private walker(w: Walker, dt: number): void {
    const p = w.p;
    p.update(dt, this);
    w.cart.position.set(p.pos.x + Math.sin(p.heading) * 0.7, p.pos.y, p.pos.z + Math.cos(p.heading) * 0.7);
    w.cart.rotation.y = p.heading;
    if (p.state === 'walk') return;
    // Sweeping: arms busy for a while, the odd dust puff, then walk on a few meters.
    w.sweep -= dt;
    p.photoTimer = 0.5;
    if (Math.random() < dt * 2) this.engine.events.emit('vehicle:smoke', { x: p.pos.x + Math.sin(p.heading) * 0.5, y: p.pos.y - 0.6, z: p.pos.z + Math.cos(p.heading) * 0.5, amount: 0.12 });
    if (w.sweep > 0) return;
    w.sweep = this.rng.range(3, 7);
    for (let tries = 0; tries < 6; tries++) {
      const ang = p.heading + this.rng.range(-1, 1);
      const x = p.pos.x + Math.sin(ang) * this.rng.range(4, 9);
      const z = p.pos.z + Math.cos(ang) * this.rng.range(4, 9);
      const y = this.groundY(x, z);
      if (this.world.city.isInsideSolid(x, y + 1, z) || this.world.isRoad(x, z) || this.world.map.layout.siteAt(x, z) < 0) continue;
      p.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y, z, facing: ang });
      return;
    }
    p.heading += Math.PI;
  }
}
