import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY } from '../config/city';
import { AIRPORT } from '../config/sites';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { AIRLINER_GEAR, buildAirliner } from '../entities/vehicles/AirlinerModel';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { AirTraffic, GateStatus } from './AirTraffic';

const G = CITY.groundY;
const CENTER = new THREE.Vector2(1600, 1220);
const ACTIVE_RADIUS = 1100;
const HANGAR_Z = AIRPORT.apron.z0 + 30;

type Role = 'cleaner' | 'technician' | 'baggage' | 'marshaller' | 'fire' | 'staff';
type Part = [THREE.BufferGeometry, number, number, number, number, number?];

/** Where a worker goes next and what they do there. */
interface Task {
  x: number;
  z: number;
  facing: number;
  /** Seconds spent there. */
  time: number;
  /** Arms forward while there (working on something). */
  hands?: boolean;
}

interface Worker {
  p: Pedestrian;
  role: Role;
  /** Their usual round, and the round they're on right now. */
  base: Task[];
  home: Task[];
  step: number;
  /** A cleaning cart pushed in front (cleaners). */
  cart: THREE.Object3D | null;
  lines: string[];
}

/** One merged mesh per color: a whole vehicle or prop costs a handful of draw calls. */
class PropKit {
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  mat(color: number): THREE.MeshStandardMaterial {
    let m = this.materials.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: color === 0x9aa0a8 || color === 0xc8ccd2 ? 0.6 : 0.1 });
      this.materials.set(color, m);
    }
    return m;
  }

  /** Parts: [geometry, color, x, y, z, rotY?] in the object's own frame. */
  build(parts: Part[]): THREE.Group {
    const byColor = new Map<number, THREE.BufferGeometry[]>();
    for (const [g, color, x, y, z, ry] of parts) {
      const geometry = (g.index ? g.toNonIndexed() : g) as THREE.BufferGeometry;
      for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
      geometry.applyMatrix4(this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e.set(0, ry ?? 0, 0)), new THREE.Vector3(1, 1, 1)));
      const list = byColor.get(color) ?? [];
      list.push(geometry);
      byColor.set(color, list);
      if (geometry !== g) g.dispose();
    }
    const group = new THREE.Group();
    for (const [color, list] of byColor) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, this.mat(color));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
  }
}

const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const wheel = (r: number, w: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2);

/** Four wheels under a vehicle body of the given half width and wheelbase. */
function wheels(halfW: number, front: number, back: number, r: number): Part[] {
  const out: Part[] = [];
  for (const x of [-halfW, halfW]) for (const z of [front, back]) out.push([wheel(r, 0.3), 0x1c1c1c, x, r, z]);
  return out;
}

/**
 * Life at the airport: ground crew in uniforms going about their jobs.
 * Cleaners push carts along the terminal front, technicians in hard hats
 * work on engines (at the gates and on the plane in the hangar), baggage
 * handlers load suitcases, a marshaller waves each arriving plane in, and
 * the fire crew stands ready by their station. Around the planes stand fuel
 * trucks, catering trucks and belt loaders; a baggage train loops along
 * the terminal; a forklift shuffles crates; the radar dish turns. Built the
 * first time you come near, and it sleeps while you're away.
 */
export class AirportLife implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly air: AirTraffic;
  private readonly rng = new Random(0xa17);
  private readonly kit = new PropKit();
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(32);
  private readonly bubbles = new SpeechBubbles();
  private readonly workers: Worker[] = [];
  private readonly byPed = new Map<Pedestrian, Worker>();
  private readonly gateSets: THREE.Group[] = [];
  private readonly offs: Array<() => void> = [];
  private train: THREE.Group[] = [];
  private trainPath: Array<[number, number]> = [];
  private trainLength = 0;
  private trainS = 0;
  private trainPause = 0;
  private forklift: THREE.Group | null = null;
  private radar: THREE.Group | null = null;
  private hangarPlane: THREE.Object3D | null = null;
  private built = false;
  private time = 0;
  private chatter = 3;
  private gates: GateStatus[] = [];

  constructor(engine: Engine, world: WorldGenerator, player: Player, air: AirTraffic) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.air = air;
    this.group.name = 'AirportLife';
    this.group.visible = false;
    this.group.add(this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    this.bubbles.onSay = (id, text) => {
      const w = this.workers[id - 1];
      if (w) engine.events.emit('npc:say', { x: w.p.pos.x, y: w.p.pos.y + 1.5, z: w.p.pos.z, kid: false, text, id: 9000 + id });
    };
    this.offs.push(engine.events.on('player:wave', ({ position }) => {
      if (!this.group.visible) return;
      for (const w of this.workers) {
        if (Math.hypot(w.p.pos.x - position.x, w.p.pos.z - position.z) > 9) continue;
        w.p.waveTimer = 1.6;
        w.p.face = { x: position.x, z: position.z };
      }
    }));
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const focus = this.world.focusPosition;
    const active = !this.player.indoors && Math.hypot(focus.x - CENTER.x, focus.z - CENTER.y) < ACTIVE_RADIUS;
    if (active && !this.built) this.build();
    this.group.visible = active;
    if (!active) return;
    this.time += dt;
    this.gates = this.air.gates();
    this.collectHazards();
    this.gates.forEach((g, i) => {
      const set = this.gateSets[i];
      if (set) set.visible = g.state === 'parked';
    });
    for (const w of this.workers) {
      if (w.role === 'marshaller') this.marshal(w);
      w.p.update(dt, this);
      // Hands busy: arms forward (the "photo" pose) while working on something.
      const task = w.home[w.step % w.home.length];
      if (task?.hands && (w.p.state === 'look' || w.p.state === 'wait')) w.p.photoTimer = 0.5;
      if (w.cart) {
        w.cart.position.set(w.p.pos.x + Math.sin(w.p.heading) * 0.9, G, w.p.pos.z + Math.cos(w.p.heading) * 0.9);
        w.cart.rotation.y = w.p.heading;
      }
    }
    this.chatter -= dt;
    if (this.chatter <= 0) {
      this.chatter = this.rng.range(2.5, 5);
      const w = this.rng.pick(this.workers);
      const near = Math.hypot(w.p.pos.x - focus.x, w.p.pos.z - focus.z) < 45;
      if (near && !this.bubbles.speaking(w.p.id)) this.bubbles.say(w.p.id, this.rng.pick(w.lines), 2.2);
    }
    this.bubbles.update(dt, (id, out) => {
      const w = this.workers[id - 1];
      return w ? (this.renderer.headTop(w.p.pos, w.p.look, 0, out), true) : false;
    });
    this.renderer.begin();
    for (const w of this.workers) this.renderer.add(w.p.pos, w.p.heading, w.p.look, w.p.pose);
    this.renderer.commit();
    this.moveTrain(dt);
    if (this.forklift) {
      const u = (Math.sin(this.time * 0.25) + 1) / 2;
      this.forklift.position.x = (AIRPORT.hangars[1] ?? 1990) + 12 + u * 26;
      this.forklift.rotation.y = Math.cos(this.time * 0.25) > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    if (this.radar) this.radar.rotation.y = this.time * 1.4;
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    // The airliner's geometry is shared with the air traffic: leave it alone.
    this.hangarPlane?.removeFromParent();
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.renderer.dispose();
    this.bubbles.dispose();
    this.kit.dispose();
    this.group.removeFromParent();
  }

  // ---- CrowdContext ----------------------------------------------------------

  groundY(): number {
    return G;
  }

  arrive(p: Pedestrian): void {
    const w = this.byPed.get(p);
    if (!w) return;
    const task = w.home[w.step % w.home.length];
    if (!task) return;
    p.state = task.hands ? 'look' : 'wait';
    p.timer = task.time * this.rng.range(0.8, 1.25);
  }

  finished(p: Pedestrian): void {
    const w = this.byPed.get(p);
    if (!w) return;
    w.home = this.tasksFor(w);
    w.step = (w.step + 1) % w.home.length;
    this.goTo(w);
  }

  reroute(p: Pedestrian): void {
    const w = this.byPed.get(p);
    if (w) this.goTo(w);
  }

  // ---- internals ---------------------------------------------------------------

  private goTo(w: Worker): void {
    const t = w.home[w.step % w.home.length];
    if (!t) return;
    w.p.setRoute([{ x: t.x, z: t.z, crossing: false }], { kind: 'look', x: t.x, y: G, z: t.z, facing: t.facing });
  }

  /** Planes and the baggage train are things to step aside for. */
  private collectHazards(): void {
    this.hazards.length = 0;
    for (const pl of this.air.groundPlanes()) {
      if (Math.abs(pl.speed) < 0.5) continue;
      this.hazards.push({ x: pl.x, y: G, z: pl.z, vx: Math.sin(pl.heading) * pl.speed * 2, vz: Math.cos(pl.heading) * pl.speed * 2 });
    }
  }

  /** The marshaller stands in front of the gate a plane is coming to, waving it in. */
  private marshal(w: Worker): void {
    const gate = this.gates.find((g) => g.state === 'arriving' || g.state === 'docking');
    if (gate) {
      w.home = [{ x: gate.x, z: gate.z - 19, facing: 0, time: 4 }];
      w.step = 0;
      const t = w.p.target;
      if (!t || Math.hypot(t.x - gate.x, t.z - (gate.z - 19)) > 1) this.goTo(w);
      // Hurry over if the plane is on its way to a stand further along.
      w.p.jog = w.p.state === 'walk' && Math.hypot(w.p.pos.x - gate.x, w.p.pos.z - (gate.z - 19)) > 15;
      // Arms up, waving the plane forward until it stops on the line.
      if (w.p.state !== 'walk') w.p.waveTimer = 0.5;
    }
  }

  /** The current round of jobs for a worker (depends on which gates have a plane). */
  private tasksFor(w: Worker): Task[] {
    const parked = this.gates.filter((g) => g.state === 'parked');
    const pick = parked.length > 0 ? parked[w.p.id % parked.length] : undefined;
    if (w.role === 'technician' && pick && w.p.id % 2 === 0) {
      return [
        { x: pick.x - 6, z: pick.z - 5, facing: 0, time: 12, hands: true },
        { x: pick.x + 6, z: pick.z - 5, facing: 0, time: 12, hands: true },
        { x: pick.x - 1.2, z: pick.z - 12, facing: Math.PI / 2, time: 8, hands: true },
      ];
    }
    if (w.role === 'baggage' && pick) {
      return [
        { x: pick.x + 7.5, z: pick.z + 13, facing: Math.PI / 2, time: 4, hands: true },
        { x: pick.x + 3.6, z: pick.z + 8.5, facing: -Math.PI / 2, time: 4, hands: true },
      ];
    }
    return w.base;
  }

  private addWorker(role: Role, top: number, bottom: number, hat: number, home: Task[], lines: string[], cart = false): void {
    const look = randomLook(this.rng);
    for (let i = 0; i < 12 && look.scale < 0.85; i++) Object.assign(look, randomLook(this.rng));
    look.top.setHex(top);
    look.bottom.setHex(bottom);
    look.hair.setHex(hat);
    const p = new Pedestrian(this.workers.length + 1, look, role === 'marshaller' ? 1.6 : 1.25);
    const start = home[0] ?? { x: CENTER.x, z: CENTER.y, facing: 0, time: 5 };
    p.pos.set(start.x + this.rng.range(-2, 2), G, start.z + this.rng.range(-2, 2));
    p.appear = 1;
    const w: Worker = { p, role, base: home, home, step: 0, cart: null, lines };
    if (cart) {
      w.cart = this.kit.build([
        [box(0.7, 0.55, 0.5), 0x2ab0b0, 0, 0.55, 0],
        [new THREE.CylinderGeometry(0.2, 0.18, 0.45, 10), 0xf2c230, -0.1, 1.05, 0],
        [new THREE.CylinderGeometry(0.02, 0.02, 1.3, 5), 0x8a5a36, 0.25, 1.0, -0.1],
        ...wheels(0.3, 0.2, -0.2, 0.1),
      ]);
      this.group.add(w.cart);
    }
    this.workers.push(w);
    this.byPed.set(p, w);
    this.goTo(w);
  }

  private build(): void {
    this.built = true;
    const gates = AIRPORT.gates;
    const term = AIRPORT.terminal;
    const mall = AIRPORT.mall;
    const hx = AIRPORT.hangars[0] ?? 1880;
    const fire = AIRPORT.watchTower;

    // ---- people --------------------------------------------------------------
    const CLEAN = ['🧹', '✨', '🧽', '😊'];
    const TECH = ['🔧', '🛠️', '✈️', '👍', '🔩'];
    const BAG = ['🧳', '💪', '📦', '👍'];
    const front = (x: number): Task => ({ x, z: term.z0 - 6, facing: Math.PI, time: 7, hands: true });
    this.addWorker('cleaner', 0x2ab0b0, 0x2e3a5a, 0x2b1d14, [front(1440), front(1500), front(1560), { x: mall.x0 + 8, z: mall.z0 - 6, facing: Math.PI, time: 7, hands: true }], CLEAN, true);
    this.addWorker('cleaner', 0x2ab0b0, 0x2e3a5a, 0x5a3825, [front(1690), front(1620), { x: mall.x1 - 6, z: mall.z0 - 5, facing: Math.PI, time: 6, hands: true }, front(1660)], CLEAN, true);
    this.addWorker('cleaner', 0x2ab0b0, 0x2e3a5a, 0x1c1c1c, gates.map((x) => ({ x: x + 28, z: AIRPORT.apron.z0 + 6, facing: 0, time: 6, hands: true })), CLEAN, true);
    // Technicians (blue overalls, yellow hard hats): two on the plane in the hangar, two at the gates.
    const plane = (dx: number, dz: number, facing: number): Task => ({ x: hx + 27 + dx, z: HANGAR_Z + dz, facing, time: 14, hands: true });
    this.addWorker('technician', 0x2f5fa6, 0x2f5fa6, 0xf2c230, [plane(-1.2, 6.5, Math.PI), plane(-1.2, -6.5, 0), plane(-12, 0, Math.PI / 2)], TECH);
    this.addWorker('technician', 0x2f5fa6, 0x2f5fa6, 0xf2c230, [plane(10, 9, Math.PI), plane(14, -3, -Math.PI / 2), plane(4, -9, 0)], TECH);
    this.addWorker('technician', 0x2f5fa6, 0x2f5fa6, 0xf4f4f0, [plane(-14, 3, Math.PI / 2), plane(6, 4, Math.PI)], TECH);
    this.addWorker('technician', 0x2f5fa6, 0x2f5fa6, 0xf2c230, [plane(2, -12, 0), plane(-6, 12, Math.PI)], TECH);
    // Baggage handlers (hi-vis orange).
    for (let i = 0; i < 3; i++) {
      const gx = gates[i % gates.length] ?? 1500;
      this.addWorker('baggage', 0xf07830, 0x3a3f45, 0xf4f4f0, [{ x: gx + 7.5, z: AIRPORT.gateZ + 13, facing: Math.PI / 2, time: 4, hands: true }, { x: gx + 3.6, z: AIRPORT.gateZ + 8.5, facing: -Math.PI / 2, time: 4, hands: true }], BAG);
    }
    // The marshaller (hi-vis yellow) waits by the terminal between arrivals.
    const mid = ((gates[0] ?? 1470) + (gates[gates.length - 1] ?? 1650)) / 2;
    this.addWorker('marshaller', 0xf2d22a, 0x3a3f45, 0xf2c230, [{ x: mid - 15, z: term.z1 + 5.8, facing: 0, time: 6 }, { x: mid + 15, z: term.z1 + 5.8, facing: 0, time: 6 }], ['✈️', '👉', '👋', '🛑']);
    // Fire crew by their garage doors.
    const fx = fire.x - 46;
    const fz = fire.z - 20;
    for (let i = 0; i < 2; i++) {
      this.addWorker('fire', 0xc8322a, 0x2e3a5a, 0xf2c230, [{ x: fx - 6 + i * 3, z: fz + 6, facing: 0, time: 10 }, { x: fire.x - 4 + i * 2, z: fire.z + 4, facing: Math.PI, time: 8 }, { x: fx + 10 + i * 2, z: fz + 7, facing: 0, time: 9 }], ['🚒', '👍', '☕', '😊']);
    }
    // Airport staff in navy walking the apron edge.
    this.addWorker('staff', 0x1f2a44, 0x1f2a44, 0x1c1c1c, [{ x: AIRPORT.apron.x0 + 10, z: AIRPORT.apron.z0 + 6, facing: 0, time: 5 }, { x: AIRPORT.apron.x1 - 10, z: AIRPORT.apron.z0 + 6, facing: 0, time: 5 }], ['📋', '✈️', '👋']);
    this.addWorker('staff', 0x1f2a44, 0x1f2a44, 0x8a5a36, [{ x: term.x0 + 30, z: term.z0 - 10, facing: Math.PI, time: 8 }, { x: mall.x0 - 6, z: mall.z0 - 8, facing: Math.PI, time: 8 }, { x: term.x1 - 40, z: term.z0 - 10, facing: Math.PI, time: 8 }], ['📋', '😊', '👋']);

    // ---- vehicles and props -------------------------------------------------------
    for (const gx of gates) {
      const set = new THREE.Group();
      const gz = AIRPORT.gateZ;
      // Fuel truck by the right wing.
      const fuel = this.kit.build([
        [box(2.4, 1.6, 2.2), 0xf4f4f0, 0, 1.4, 3.2], [box(2.2, 0.8, 1.6), 0x1c2a36, 0, 1.9, 4.1],
        [new THREE.CylinderGeometry(1.15, 1.15, 5.2, 16).rotateX(Math.PI / 2), 0xd8dde3, 0, 1.75, -1.2],
        [box(2.5, 0.25, 8), 0x3a3f45, 0, 0.6, 0.6], ...wheels(1.05, 3.2, -2.6, 0.5),
        [box(2.42, 0.3, 5.3), 0xf2c230, 0, 1.75, -1.2],
      ]);
      fuel.position.set(gx + 13, G, gz + 1);
      fuel.rotation.y = Math.PI / 2;
      // Catering truck with its box raised to the front right door.
      const catering = this.kit.build([
        [box(2.3, 1.5, 2), 0xf4f4f0, 0, 1.3, 3], [box(2.1, 0.7, 1.4), 0x1c2a36, 0, 1.75, 3.6],
        [box(2.5, 0.3, 6.5), 0x3a3f45, 0, 0.6, 0], ...wheels(1, 3, -2.3, 0.45),
        [box(2.4, 2.4, 4), 0x2f6fd6, 0, 4.4, -0.6], [box(0.15, 3, 0.15), 0x9aa0a8, -0.9, 2.2, -1.5], [box(0.15, 3, 0.15), 0x9aa0a8, 0.9, 2.2, -1.5],
      ]);
      catering.position.set(gx + 5.6, G, gz - 9);
      catering.rotation.y = -Math.PI / 2;
      // Belt loader at the rear cargo door, and a cart of suitcases.
      const belt = new THREE.BoxGeometry(1, 0.15, 7).rotateX(-0.3);
      const loader = this.kit.build([
        [box(1.6, 0.6, 5), 0xf2c230, 0, 0.6, 0], ...wheels(0.7, 1.8, -1.8, 0.35), [belt, 0x2a2c30, 0, 1.7, 0.2],
      ]);
      loader.position.set(gx + 4, G, gz + 9);
      loader.rotation.y = -Math.PI / 2;
      const cartParts: Part[] = [[box(1.8, 0.2, 3), 0x9aa0a8, 0, 0.55, 0], ...wheels(0.8, 1.1, -1.1, 0.25), [box(0.08, 1.6, 3), 0x9aa0a8, 0.88, 1.2, 0]];
      for (let s = 0; s < 6; s++) cartParts.push([box(0.5, 0.65, 0.3), [0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b, 0x7b4f9d][s % 5] ?? 0xd8322a, -0.4 + (s % 2) * 0.7, 0.98, -1 + Math.floor(s / 2) * 0.9]);
      const cart = this.kit.build(cartParts);
      cart.position.set(gx + 9.5, G, gz + 13);
      // Ground power unit by the nose.
      const gpu = this.kit.build([[box(1.2, 1, 1.8), 0xf2c230, 0, 0.75, 0], ...wheels(0.55, 0.6, -0.6, 0.25)]);
      gpu.position.set(gx + 3, G, gz - 14);
      // Orange cones around the engines.
      const cones: Part[] = [];
      for (const [cx, cz] of [[-6, -4], [6, -4], [-8, 6], [8, 6]] as const) cones.push([new THREE.ConeGeometry(0.2, 0.6, 10), 0xf07830, cx, 0.3, cz]);
      const coneSet = this.kit.build(cones);
      coneSet.position.set(gx, G, gz);
      set.add(fuel, catering, loader, cart, gpu, coneSet);
      set.visible = false;
      this.gateSets.push(set);
      this.group.add(set);
    }

    // Baggage train: a tug and three carts looping along the terminal (out along the front, back under the canopy).
    const x0 = AIRPORT.apron.x0 + 8;
    const x1 = AIRPORT.apron.x1 - 8;
    const zOut = AIRPORT.apron.z0 + 2;
    const zBack = term.z1 + 4;
    this.trainPath = [[x0, zOut]];
    for (let i = 0; i <= 8; i++) this.trainPath.push([x1 + Math.sin((i / 8) * Math.PI) * 3, zOut - (1 - Math.cos((i / 8) * Math.PI)) / 2 * (zOut - zBack)]);
    for (let i = 0; i <= 8; i++) this.trainPath.push([x0 - Math.sin((i / 8) * Math.PI) * 3, zBack + (1 - Math.cos((i / 8) * Math.PI)) / 2 * (zOut - zBack)]);
    this.trainLength = 0;
    for (let i = 1; i < this.trainPath.length; i++) {
      const a = this.trainPath[i - 1] as [number, number];
      const b = this.trainPath[i] as [number, number];
      this.trainLength += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const tug = this.kit.build([[box(1.3, 0.9, 2.2), 0xf2c230, 0, 0.75, 0], [box(1.1, 0.8, 0.9), 0x1c2a36, 0, 1.55, -0.4], ...wheels(0.6, 0.7, -0.7, 0.3)]);
    this.train = [tug];
    for (let c = 0; c < 3; c++) {
      const parts: Part[] = [[box(1.3, 0.15, 2.2), 0x9aa0a8, 0, 0.5, 0], ...wheels(0.55, 0.8, -0.8, 0.22), [box(0.06, 0.04, 0.9), 0x3a3f45, 0, 0.45, 1.5]];
      for (let s = 0; s < 4; s++) parts.push([box(0.45, 0.6, 0.28), [0x2f6fd6, 0xd8322a, 0xf2c230, 0x2f8f5b][(s + c) % 4] ?? 0x2f6fd6, -0.3 + (s % 2) * 0.6, 0.88, -0.5 + Math.floor(s / 2) * 0.9]);
      this.train.push(this.kit.build(parts));
    }
    this.group.add(...this.train);

    // In hangar 1: an airliner having its engines checked, with a work platform and a lift.
    const parked = buildAirliner(0x2f8f5b).root;
    parked.position.set(hx + 27, G + AIRLINER_GEAR, HANGAR_Z);
    parked.rotation.y = -Math.PI / 2;
    this.group.add(parked);
    this.hangarPlane = parked;
    const platform = this.kit.build([
      [box(3, 0.15, 4), 0xf2c230, 0, 2.6, 0], [box(0.1, 1, 4), 0xf2c230, 1.5, 3.2, 0], [box(0.1, 1, 4), 0xf2c230, -1.5, 3.2, 0],
      ...[[-1.4, -1.9], [1.4, -1.9], [-1.4, 1.9], [1.4, 1.9]].map(([x, z]) => [box(0.12, 2.6, 0.12), 0x9aa0a8, x ?? 0, 1.3, z ?? 0] as Part),
    ]);
    platform.position.set(hx + 26, G, HANGAR_Z - 6);
    const lift = this.kit.build([[box(1.6, 0.6, 2.6), 0xf07830, 0, 0.5, 0], ...wheels(0.7, 0.9, -0.9, 0.25), [box(0.3, 4.5, 0.3), 0x9aa0a8, 0, 3, 0], [box(1.6, 0.9, 1.2), 0xf07830, 0, 5.5, 0.3]]);
    lift.position.set(hx + 40, G, HANGAR_Z + 3);
    const chocks: Part[] = [];
    for (const z of [-2.6, 2.6]) chocks.push([box(0.35, 0.3, 1.4), 0xf2c230, 0.9, 0.15, z], [box(0.35, 0.3, 1.4), 0xf2c230, -0.9, 0.15, z]);
    const chockSet = this.kit.build(chocks);
    chockSet.position.set(hx + 27.8, G, HANGAR_Z);
    this.group.add(platform, lift, chockSet);

    // Hangar 2: stacks of crates and a forklift shuffling between them.
    const h2 = AIRPORT.hangars[1] ?? 1990;
    const crates: Part[] = [];
    for (let i = 0; i < 10; i++) {
      const cx = h2 + 8 + (i % 5) * 7;
      const cz = HANGAR_Z + (i < 5 ? -12 : 12);
      for (let k = 0; k < 1 + (i % 3); k++) crates.push([box(1.8, 1.4, 1.8), k % 2 ? 0xb58a5a : 0x9a6a3a, cx, 0.7 + k * 1.4, cz]);
    }
    this.group.add(this.kit.build(crates));
    this.forklift = this.kit.build([
      [box(1.3, 1, 2), 0xf2c230, 0, 0.8, 0], [box(0.12, 2.6, 0.12), 0x3a3f45, -0.45, 1.6, 1.1], [box(0.12, 2.6, 0.12), 0x3a3f45, 0.45, 1.6, 1.1],
      [box(1.2, 0.08, 1.2), 0x3a3f45, 0, 0.5, 1.7], [box(1.1, 0.9, 1.1), 0xb58a5a, 0, 1.0, 1.7], [box(1.1, 0.1, 1.1), 0x1c2a36, 0, 2.3, -0.1],
      ...wheels(0.6, 0.6, -0.6, 0.3),
    ]);
    this.forklift.position.set(h2 + 20, G, HANGAR_Z);
    this.group.add(this.forklift);

    // Fire engines in front of the fire station.
    for (const dx of [12, 30]) {
      const truck = this.kit.build([
        [box(2.4, 2.2, 7.5), 0xd8322a, 0, 1.7, 0], [box(2.3, 1, 1.8), 0x1c2a36, 0, 2.2, 3.1], [box(0.5, 0.3, 6), 0x9aa0a8, 0, 3, -0.5],
        [box(2.42, 0.25, 7.52), 0xf4f4f0, 0, 1.2, 0], [box(0.8, 0.25, 0.3), 0x3fa7ff, 0, 2.95, 3.4], ...wheels(1.1, 2.6, -2.4, 0.55),
      ]);
      truck.position.set(fire.x - 70 + dx, G, fire.z - 20 + 6);
      this.group.add(truck);
    }

    // The radar dish turning on its mast.
    const dish = new THREE.CylinderGeometry(2.8, 2.8, 0.25, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 1, 0.45);
    this.radar = this.kit.build([[dish, 0xf4f4f0, 0, 1.6, 0], [box(0.3, 1.4, 0.3), 0x9aa0a8, 0, 0.7, 0], [box(0.6, 0.4, 1.6), 0x3a3f45, 0, 1.4, -0.6]]);
    this.radar.position.set(AIRPORT.radar.x, G + 18.8, AIRPORT.radar.z);
    this.group.add(this.radar);
  }

  /** Move the baggage train along its loop (pausing now and then by a gate). */
  private moveTrain(dt: number): void {
    if (this.train.length === 0 || this.trainLength <= 0) return;
    if (this.trainPause > 0) this.trainPause -= dt;
    else {
      const before = this.trainS;
      this.trainS = (this.trainS + dt * 5) % this.trainLength;
      // Stop briefly level with each gate on the way out.
      for (const gx of AIRPORT.gates) {
        const s = gx + 9 - (AIRPORT.apron.x0 + 8);
        if (before < s && this.trainS >= s) this.trainPause = 6;
      }
    }
    const at = (s: number, out: THREE.Vector3): number => {
      let d = ((s % this.trainLength) + this.trainLength) % this.trainLength;
      for (let i = 1; i < this.trainPath.length; i++) {
        const a = this.trainPath[i - 1] as [number, number];
        const b = this.trainPath[i] as [number, number];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (d <= len || i === this.trainPath.length - 1) {
          const u = len > 0 ? Math.min(1, d / len) : 0;
          out.set(a[0] + (b[0] - a[0]) * u, G, a[1] + (b[1] - a[1]) * u);
          return Math.atan2(b[0] - a[0], b[1] - a[1]);
        }
        d -= len;
      }
      return 0;
    };
    const pos = new THREE.Vector3();
    this.train.forEach((car, i) => {
      car.rotation.y = at(this.trainS - i * 2.9, pos);
      car.position.copy(pos);
    });
  }
}
