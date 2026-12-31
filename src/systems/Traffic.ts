import type { RigidBody } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CITY } from '../config/city';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampAngle, dampFactor, wrapAngle } from '../core/MathUtils';
import { Random } from '../core/Random';
import { BUS_HALF_LENGTH, buildBus, buildTaxi } from '../entities/vehicles/TransitModels';
import { randomLook } from '../entities/npc/CrowdPlanner';
import type { NpcLook, NpcPose } from '../entities/npc/NpcRenderer';
import { PAINT_COLORS, type VehicleModel, buildBike, buildCar, buildVan } from '../entities/vehicles/VehicleModels';
import { paintMaterial } from '../render/Finish';
import type { RoadNode } from '../world/roads/RoadNetwork';
import { nearestEdge } from '../world/roads/RoadPath';
import type { WorldGenerator } from '../world/WorldGenerator';
import { InstancedFleet, type LightState, TrafficLightView } from './TrafficRender';
import { BusStopIndex, type StopOnEdge, type TransitKind, type TransitStop } from './TrafficTransit';

type CarKind = 'car' | 'van' | 'bus' | 'taxi' | 'bike';

interface Car {
  kind: CarKind;
  from: RoadNode;
  to: RoadNode;
  /** Distance travelled along the current segment. */
  t: number;
  length: number;
  speed: number;
  cruise: number;
  model: number;
  color: THREE.Color;
  /** Half length (m), for spacing. */
  half: number;
  pos: THREE.Vector3;
  heading: number;
  /** Smoothed render position/heading (hides corner snaps). */
  renderPos: THREE.Vector3;
  renderHeading: number;
  /** Body roll in turns and nose dip when braking (radians, smoothed), and last frame's speed. */
  roll?: number;
  pitch?: number;
  lastSpeed?: number;
  /** Extra offset toward the curb (pulling over), current and target. */
  curb: number;
  /** Planned stop on this segment (bus stop or taxi pick-up), and doors-open timer. */
  stopAt: StopOnEdge | null;
  dwell: number;
  /** Taxis: seconds until they look for the next fare. */
  fareTimer: number;
  /** Cyclists: who rides, and their pedalling pose. */
  rider?: { look: NpcLook; pose: NpcPose };
  /** Carrying the explorer (bus/taxi ride): never despawns, taxis go where asked. */
  passenger?: boolean;
  /** Taxi called by the explorer's wave: waits at the curb for them. */
  summoned?: boolean;
  /** The passenger asked this taxi to pull over. */
  wantStop?: boolean;
  /** Node ids to take at the next junctions (a called taxi coming round the corner). */
  route?: number[];
  /** Where a called taxi picks the explorer up: edge and distance along it. */
  pickup?: { from: number; to: number; t: number };
  id: number;
}

/** Things cars must stop for (the player, pedestrians). */
export type ObstacleSource = () => Iterable<THREE.Vector3>;

const MAX_CARS = 34;
const MAX_BUSES = 4;
const MAX_TAXIS = 5;
const MAX_BIKES = 7;
const BIKE_SPEED = 5.5;
const SPAWN_MIN = 70;
const SPAWN_MAX = 280;
const DESPAWN = 360;
const CITY_SPEED = 11;
const HIGHWAY_SPEED = 17;
const BRAKE = 7;
const ACCEL = 3;
const CYCLE = 20;
const COLLIDERS = 8;
const BUS_COLLIDERS = 3;
const BUS_DWELL = 8;
const TAXI_DWELL = 5;
/** Model index per kind (fleet order below). */
const MODEL: Record<Exclude<CarKind, 'car'>, number> = { van: 2, bus: 3, taxi: 4, bike: 5 };
const BUS_COLORS = [0x2f6fd6, 0x2f8f5b, 0xd8322a];

/**
 * Traffic: cars, vans, city buses and taxis follow the road graph in the
 * right-hand lane, pick a way at each junction, keep their distance, obey
 * traffic lights and always stop for the player and pedestrians. Buses pull
 * in at every bus stop on their way; taxis stop at the curb now and then to
 * pick up or drop off a passenger (the pedestrian system handles the
 * people). Rendered as instanced fleets; the nearest vehicles get kinematic
 * colliders so bumping into them is a soft stop.
 */
export class Traffic implements GameSystem {
  /** Called when a bus or taxi opens its doors at the curb. */
  onTransitStop: ((stop: TransitStop) => void) | null = null;

  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly nodes: readonly RoadNode[];
  private readonly lightNodes: RoadNode[];
  private readonly lightIndex = new Map<number, number>();
  private readonly view: TrafficLightView;
  private readonly fleets: InstancedFleet[];
  private readonly cars: Car[] = [];
  private readonly rng = new Random(0x7aff1c);
  private readonly bodies: RigidBody[] = [];
  private readonly busBodies: RigidBody[] = [];
  private readonly obstacles: ObstacleSource[] = [];
  private readonly stops: BusStopIndex;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly one = new THREE.Vector3(1, 1, 1);
  private time = 0;
  private lightTimer = 0;
  private stopIds = 0;

  constructor(engine: Engine, world: WorldGenerator) {
    this.engine = engine;
    this.world = world;
    this.nodes = world.map.roads.nodes;
    this.lightNodes = this.nodes.filter((n) => n.junction && n.neighbors.length >= 3);
    // Two poles per junction: one shows north–south, the other east–west.
    const poles: Array<{ x: number; y: number; z: number; rotY: number }> = [];
    this.lightNodes.forEach((n, i) => {
      this.lightIndex.set(n.id, i);
      poles.push({ x: n.x + 7.3, y: n.y + 0.15, z: n.z + 7.3, rotY: 0 }, { x: n.x - 7.3, y: n.y + 0.15, z: n.z - 7.3, rotY: Math.PI / 2 });
    });
    this.view = new TrafficLightView(engine.assets, poles);
    engine.scene.add(this.view.group);
    // The bus's front door is 1.4 m behind its nose.
    this.stops = new BusStopIndex(this.nodes, world.map.layout, -(BUS_HALF_LENGTH - 1.4));

    const a = engine.assets;
    const paint = paintMaterial(a, 0xffffff);
    const both = (make: (far: boolean) => VehicleModel): [VehicleModel, VehicleModel] => [make(false), make(true)];
    const fleets: Array<[[VehicleModel, VehicleModel], number]> = [
      [both((far) => buildCar(a, 0xffffff, 0, { far, driver: 1 })), MAX_CARS],
      [both((far) => buildCar(a, 0xffffff, 1, { far, driver: 2 })), MAX_CARS],
      [both((far) => buildVan(a, 0xffffff, { far, driver: 3 })), MAX_CARS],
      [both((far) => buildBus(a, 0xffffff, { far })), MAX_BUSES],
      [both((far) => buildTaxi(a, { far })), MAX_TAXIS],
      [both((far) => buildBike(a, 0xffffff, { far })), MAX_BIKES],
    ];
    this.fleets = fleets.map(([[near, far], capacity]) => {
      const fleet = new InstancedFleet(near, far, paint, capacity);
      engine.scene.add(fleet.group);
      return fleet;
    });

    const { R, world: physics } = engine.physics;
    const body = (hx: number, hy: number, hz: number): RigidBody => {
      const b = physics.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500, 0));
      physics.createCollider(R.ColliderDesc.cuboid(hx, hy, hz), b);
      return b;
    };
    for (let i = 0; i < COLLIDERS; i++) this.bodies.push(body(0.95, 0.75, 2.3));
    for (let i = 0; i < BUS_COLLIDERS; i++) this.busBodies.push(body(1.25, 1.5, BUS_HALF_LENGTH));
    if (import.meta.env.DEV) engine.debug.set('traffic', () => `${this.cars.length} vehicles · ${this.count('bus')} buses · ${this.count('taxi')} taxis · ${this.stops.count} stop slots`);
  }

  /** Register something cars must stop for (e.g. the pedestrian system). */
  addObstacles(source: ObstacleSource): void {
    this.obstacles.push(source);
  }

  /** Visit every vehicle (pedestrians use this to cross safely and keep clear). */
  forEachCar(visit: (pos: THREE.Vector3, heading: number, speed: number) => void): void {
    for (const car of this.cars) visit(car.pos, car.heading, car.speed);
  }

  /** The light a car arriving at `node` from `from` sees. */
  lightFor(node: RoadNode, from: RoadNode): LightState {
    if (!this.lightIndex.has(node.id)) return 'green';
    const ns = Math.abs(node.z - from.z) > Math.abs(node.x - from.x);
    return this.phase(node, ns);
  }

  fixedUpdate(dt: number): void {
    this.time += dt;
    const player = this.world.focusPosition;
    this.spawn(player);
    const obstacles = [player, ...this.obstacles.flatMap((s) => [...s()])];
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i] as Car;
      if (car.pos.distanceTo(player) > DESPAWN && !car.passenger) {
        this.cars.splice(i, 1);
        continue;
      }
      this.drive(car, dt, obstacles);
    }
    this.updateColliders(player);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const f of this.fleets) f.begin();
    const eye = this.engine.camera.position;
    const k = dampFactor(8, dt);
    for (const car of this.cars) {
      car.renderPos.lerp(car.pos, k);
      const before = car.renderHeading;
      car.renderHeading = dampAngle(car.renderHeading, car.heading, 8, dt);
      // Suspension: the body leans out of turns and dips its nose when braking (squats when pulling away).
      if (car.kind === 'bike') {
        // Cyclists lean into the turn (bike and rider together).
        const yawRate = wrapAngle(car.renderHeading - before) / dt;
        car.roll = (car.roll ?? 0) + (clamp(-yawRate * car.speed * 0.07, -0.32, 0.32) - (car.roll ?? 0)) * dampFactor(6, dt);
        if (car.rider) car.rider.pose.lean = car.roll;
      } else {
        const yawRate = wrapAngle(car.renderHeading - before) / dt;
        const accel = (car.speed - (car.lastSpeed ?? car.speed)) / dt;
        car.lastSpeed = car.speed;
        const stiff = car.kind === 'bus' ? 0.6 : 1;
        const rollTo = clamp(yawRate * car.speed * 0.011 * stiff, -0.07, 0.07);
        const pitchTo = clamp(-accel * 0.009 * stiff, -0.04, 0.05);
        car.roll = (car.roll ?? 0) + (rollTo - (car.roll ?? 0)) * dampFactor(5, dt);
        car.pitch = (car.pitch ?? 0) + (pitchTo - (car.pitch ?? 0)) * dampFactor(4, dt);
      }
      if (car.rider) {
        car.rider.pose.phase += dt * car.speed * 1.9;
        car.rider.pose.time += dt;
      }
      const fleet = this.fleets[car.model];
      // The explorer sits inside this one: the cabin model replaces the outside (whose glass would block the view).
      if (!fleet || car.passenger) continue;
      this.euler.set(car.pitch ?? 0, car.renderHeading, car.roll ?? 0, 'YXZ');
      this.q.setFromEuler(this.euler);
      this.m.compose(car.renderPos, this.q, this.one);
      fleet.add(this.m, car.color, car.renderPos.distanceTo(eye));
    }
    for (const f of this.fleets) f.commit();

    this.lightTimer -= dt;
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.25;
      this.lightNodes.forEach((n, i) => {
        this.view.setState(i * 2, this.phase(n, true));
        this.view.setState(i * 2 + 1, this.phase(n, false));
      });
      this.view.commit(eye);
    }
  }

  dispose(): void {
    for (const f of this.fleets) f.dispose();
    this.view.dispose();
    for (const b of [...this.bodies, ...this.busBodies]) this.engine.physics.world.removeRigidBody(b);
  }

  private count(kind: CarKind): number {
    let n = 0;
    for (const c of this.cars) if (c.kind === kind) n++;
    return n;
  }

  private phase(node: RoadNode, northSouth: boolean): LightState {
    const t = (this.time + (node.id * 7.3) % CYCLE) % CYCLE;
    // NS: green 0–8, yellow 8–10, red 10–20. EW is the mirror image.
    const local = northSouth ? t : (t + CYCLE / 2) % CYCLE;
    return local < 8 ? 'green' : local < 10 ? 'yellow' : 'red';
  }

  private pickKind(city: boolean): CarKind {
    const roll = this.rng.next();
    if (city && roll < 0.14 && this.count('bus') < MAX_BUSES) return 'bus';
    if (city && roll < 0.32 && this.count('taxi') < MAX_TAXIS) return 'taxi';
    if (city && roll < 0.5 && this.count('bike') < MAX_BIKES) return 'bike';
    return roll > 0.86 ? 'van' : 'car';
  }

  // ---- rides for the explorer (see systems/TransitRide) ----------------------------

  /** A bus or taxi with its doors open whose curb door is within `radius` of (x, z). */
  openDoorNear(x: number, z: number, radius: number): { id: number; kind: 'bus' | 'taxi'; door: TransitStop } | null {
    for (const car of this.cars) {
      if ((car.kind !== 'bus' && car.kind !== 'taxi') || car.dwell <= 0.3 || car.passenger) continue;
      const door = this.doorOf(car);
      if (Math.hypot(door.x - x, door.z - z) < radius) return { id: car.id, kind: car.kind, door };
    }
    return null;
  }

  /** Where the explorer's vehicle is, or null if it's gone. */
  rideState(id: number): { pos: THREE.Vector3; heading: number; speed: number; dwelling: boolean; kind: CarKind; door: TransitStop } | null {
    const car = this.cars.find((c) => c.id === id);
    if (!car) return null;
    return { pos: car.renderPos, heading: car.renderHeading, speed: car.speed, dwelling: car.dwell > 0, kind: car.kind, door: this.doorOf(car) };
  }

  board(id: number): void {
    const car = this.cars.find((c) => c.id === id);
    if (!car) return;
    car.passenger = true;
    car.summoned = false;
    // A taxi sets off as soon as you're in; the bus keeps to its timetable.
    if (car.kind === 'taxi') car.dwell = Math.min(car.dwell, 1.2);
  }

  /** Taxi passenger asks to stop: pull over at the next good spot. */
  requestStop(id: number): void {
    const car = this.cars.find((c) => c.id === id);
    if (!car || car.kind !== 'taxi' || car.dwell > 0) return;
    const room = car.length - car.t;
    car.stopAt = { t: car.t + (room > 30 ? Math.min(18, room - 10) : room + 1000), id: -3 };
    car.wantStop = true;
  }

  leave(id: number): void {
    const car = this.cars.find((c) => c.id === id);
    if (!car) return;
    car.passenger = false;
    car.wantStop = false;
    car.fareTimer = this.rng.range(30, 60);
  }

  /**
   * The explorer waved beside a street: send a free taxi (a new one comes
   * round the corner) to stop right there. False if there's no street close by.
   */
  summonTaxi(x: number, z: number): boolean {
    if (this.cars.some((c) => c.summoned)) return true;
    // The street lane whose curb is nearest: you may stand on the sidewalk, a plaza edge or near a crossing.
    const spot = nearestEdge(this.nodes, x, z, -0.5, 15, 7);
    if (!spot) return false;
    const { a, b, length, t } = spot;
    const pickup = { from: a.id, to: b.id, t: Math.max(8, Math.min(length - 8, t)) };
    let car: Car;
    if (pickup.t > 46) {
      car = this.makeCar('taxi', a, b, pickup.t - 40, length);
    } else {
      // Too close to the junction: come round the corner from the street before it.
      const before = a.neighbors.map((id) => this.nodes[id]).find((n): n is RoadNode => !!n && n.id !== b.id) ?? b;
      const back = Math.hypot(a.x - before.x, a.z - before.z) || 1;
      car = this.makeCar('taxi', before, a, Math.max(1, back - (40 - pickup.t)), back);
      car.route = [b.id];
    }
    car.summoned = true;
    car.pickup = pickup;
    this.planStop(car);
    this.cars.push(car);
    return true;
  }

  /** Visit every cyclist (the pedestrian system draws the riders). */
  forEachBike(visit: (pos: THREE.Vector3, heading: number, rider: { look: NpcLook; pose: NpcPose }) => void): void {
    for (const car of this.cars) if (car.rider) visit(car.renderPos, car.renderHeading, car.rider);
  }

  private spawn(player: THREE.Vector3): void {
    if (this.cars.length >= MAX_CARS) return;
    for (let attempt = 0; attempt < 25; attempt++) {
      const from = this.nodes[this.rng.int(0, this.nodes.length - 1)];
      if (!from || from.neighbors.length === 0) continue;
      const to = this.nodes[this.rng.pick(from.neighbors)];
      if (!to) continue;
      const mx = (from.x + to.x) / 2;
      const mz = (from.z + to.z) / 2;
      const d = Math.hypot(mx - player.x, mz - player.z);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      // Not on top of another car, and with room to brake behind one (a queue may stand there).
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      if (this.cars.some((c) => {
        const away = Math.hypot(c.pos.x - mx, c.pos.z - mz);
        const sameWay = Math.sin(c.heading) * dx + Math.cos(c.heading) * dz > 0;
        return sameWay && away < (c.speed < 3 ? 45 : 22);
      })) continue;
      const kind = this.pickKind(from.junction && to.junction);
      this.cars.push(this.makeCar(kind, from, to, length / 2, length));
      return;
    }
  }

  private cruiseFor(kind: CarKind, from: RoadNode, to: RoadNode): number {
    if (kind === 'bike') return BIKE_SPEED * this.rng.range(0.85, 1.15);
    return (from.junction && to.junction ? CITY_SPEED : HIGHWAY_SPEED) * this.rng.range(0.85, 1.1) * (kind === 'bus' ? 0.8 : 1);
  }

  private makeCar(kind: CarKind, from: RoadNode, to: RoadNode, t: number, length: number): Car {
    const cruise = this.cruiseFor(kind, from, to);
    const color = new THREE.Color(kind === 'bus' ? this.rng.pick(BUS_COLORS) : this.rng.pick(PAINT_COLORS));
    const car: Car = {
      kind, from, to, t, length, speed: cruise, cruise,
      model: kind === 'car' ? this.rng.int(0, 1) : MODEL[kind],
      color, half: kind === 'bus' ? BUS_HALF_LENGTH : kind === 'van' ? 2.45 : kind === 'bike' ? 0.9 : 2.2,
      pos: new THREE.Vector3(), heading: 0, renderPos: new THREE.Vector3(), renderHeading: 0,
      curb: 0, stopAt: null, dwell: 0, fareTimer: this.rng.range(8, 30), id: ++this.stopIds,
    };
    if (kind === 'bike') {
      let look = randomLook(this.rng);
      for (let i = 0; i < 6 && look.scale < 0.8; i++) look = randomLook(this.rng);
      car.rider = { look, pose: { phase: 0, stride: 0, sit: 0, wave: 0, photo: 0, talk: 0, fall: 0, ride: 1, time: 0 } };
    }
    this.planStop(car);
    this.place(car);
    car.renderPos.copy(car.pos);
    car.renderHeading = car.heading;
    return car;
  }

  /** The curb beside the front door (right-hand side), and the way into the vehicle. */
  private doorOf(car: Car): TransitStop {
    const fx = Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    const rx = -fz;
    const rz = fx;
    const along = car.kind === 'bus' ? car.half - 1.4 : 0.3;
    const out = car.kind === 'bus' ? 2.3 : 1.9;
    return {
      kind: car.kind === 'bus' ? 'bus' : 'taxi', id: car.id,
      x: car.pos.x + fx * along + rx * out, y: CITY.groundY + CITY.curbHeight, z: car.pos.z + fz * along + rz * out,
      facing: Math.atan2(-rx, -rz), dwell: car.dwell,
    };
  }

  /** Buses: next bus stop on this street. Taxis: sometimes a curbside pick-up/drop-off. */
  private planStop(car: Car): void {
    car.stopAt = null;
    // A called taxi only stops at the explorer's curb.
    if (car.pickup) {
      if (car.pickup.from === car.from.id && car.pickup.to === car.to.id) car.stopAt = { t: car.pickup.t, id: -2 };
      return;
    }
    if (!car.from.junction || !car.to.junction) return;
    if (car.kind === 'bus') car.stopAt = this.stops.next(car.from, car.to, car.t + 4);
    else if (car.kind === 'taxi' && car.passenger) {
      // With the explorer on board, only stop when asked.
      if (car.wantStop && car.length - car.t > 30) car.stopAt = { t: car.t + 18, id: -3 };
    } else if (car.kind === 'taxi' && car.fareTimer <= 0 && car.length - car.t > 36) {
      car.stopAt = { t: car.t + this.rng.range(18, Math.min(40, car.length - 16)), id: -1 };
    }
  }

  private drive(car: Car, dt: number, obstacles: THREE.Vector3[]): void {
    car.fareTimer -= dt;
    // Doors open: stand still, then pull back into the lane.
    if (car.dwell > 0) {
      car.dwell -= dt;
      car.speed = 0;
      if (car.dwell <= 0) {
        car.stopAt = null;
        car.fareTimer = this.rng.range(25, 60);
        car.summoned = false;
        car.wantStop = false;
        car.pickup = undefined;
      }
      this.place(car);
      return;
    }
    let target = car.cruise;
    const remaining = car.length - car.t;
    // Traffic lights: stop before the junction on yellow/red (unless already in it).
    if (remaining > 7 && this.lightFor(car.to, car.from) !== 'green') {
      target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, remaining - 9)));
    }
    // Planned curbside stop: ease over to the curb and brake to a halt at the spot.
    const stop = car.stopAt;
    let curbTarget = 0;
    if (stop) {
      const toStop = stop.t - car.t;
      if (toStop < 30) curbTarget = car.kind === 'bus' ? 1.1 : 1.5;
      target = Math.min(target, Math.sqrt(2 * BRAKE * 0.6 * Math.max(0, toStop)) + 0.3);
      if (toStop < 0.4) this.openDoors(car);
    }
    car.curb += (curbTarget - car.curb) * dampFactor(1.5, dt);
    // Keep a gap to anything ahead in our lane: other vehicles, the player, pedestrians.
    const fx = Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    const check = (p: THREE.Vector3, stopGap: number, lateral: number): void => {
      const dx = p.x - car.pos.x;
      const dz = p.z - car.pos.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 30 + car.half) return;
      if (Math.abs(dx * fz - dz * fx) > lateral || Math.abs(p.y - car.pos.y) > 4) return;
      target = Math.min(target, Math.sqrt(2 * BRAKE * Math.max(0, ahead - stopGap)));
    };
    const lateral = car.kind === 'bike' ? 1.2 : 1.8;
    for (const other of this.cars) if (other !== car) check(other.pos, 2.6 + car.half + other.half, lateral);
    for (const p of obstacles) check(p, 4 + car.half, 2.6);

    car.speed = car.speed < target ? Math.min(target, car.speed + ACCEL * dt) : Math.max(target, car.speed - BRAKE * 1.5 * dt);
    car.t += car.speed * dt;
    if (car.t >= car.length) this.nextSegment(car);
    this.place(car);
  }

  private openDoors(car: Car): void {
    car.speed = 0;
    // A called taxi waits a good while for the explorer; one they ride in just lets them out.
    car.dwell = car.kind === 'bus' ? BUS_DWELL : car.summoned ? 25 : car.passenger ? 3 : TAXI_DWELL;
    const door = this.doorOf(car);
    this.engine.events.emit('transit:doors', { kind: car.kind === 'bus' ? 'bus' : 'taxi', x: door.x, y: door.y + 1, z: door.z, summoned: car.summoned === true });
    if (!this.onTransitStop || car.summoned || (car.kind === 'taxi' && car.passenger)) return;
    this.onTransitStop({ ...door, kind: car.kind as TransitKind, id: ++this.stopIds });
  }

  /** Choose where to go at the junction: mostly straight on, sometimes turn, U-turn only at dead ends. */
  private nextSegment(car: Car): void {
    const at = car.to;
    const options = at.neighbors.filter((id) => id !== car.from.id);
    let nextId = car.from.id;
    const forced = car.route?.shift();
    if (forced !== undefined && at.neighbors.includes(forced)) {
      nextId = forced;
    } else if (options.length > 0) {
      const dirX = at.x - car.from.x;
      const dirZ = at.z - car.from.z;
      const straight = options.find((id) => {
        const n = this.nodes[id];
        return n && (n.x - at.x) * dirX + (n.z - at.z) * dirZ > 0.9 * Math.hypot(n.x - at.x, n.z - at.z) * Math.hypot(dirX, dirZ);
      });
      nextId = straight !== undefined && this.rng.next() < 0.6 ? straight : this.rng.pick(options);
    }
    const next = this.nodes[nextId];
    if (!next) return;
    car.t -= car.length;
    car.from = at;
    car.to = next;
    car.length = Math.hypot(next.x - at.x, next.z - at.z) || 1;
    car.cruise = this.cruiseFor(car.kind, at, next);
    this.planStop(car);
  }

  /** Position on the right-hand lane of the current segment (plus any pull-over toward the curb). */
  private place(car: Car): void {
    const { from, to } = car;
    const u = Math.min(1, car.t / car.length);
    const dx = (to.x - from.x) / car.length;
    const dz = (to.z - from.z) / car.length;
    // Cyclists keep to the edge of the lane, by the curb, so cars can pass them.
    const lane = (from.junction && to.junction ? 3 : 2.5) + car.curb + (car.kind === 'bike' ? 2 : 0);
    car.pos.set(from.x + (to.x - from.x) * u - dz * lane, from.y + (to.y - from.y) * u, from.z + (to.z - from.z) * u + dx * lane);
    car.heading = Math.atan2(dx, dz);
  }

  /** The nearest vehicles become solid (kinematic boxes) so the player bumps into them softly. */
  private updateColliders(player: THREE.Vector3): void {
    const near = this.cars
      .map((c) => ({ c, d: c.pos.distanceToSquared(player) }))
      .filter((e) => e.d < 70 * 70)
      .sort((a, b) => a.d - b.d);
    const assign = (bodies: RigidBody[], list: typeof near, height: number): void => {
      bodies.forEach((body, i) => {
        const e = list[i];
        if (!e) {
          body.setNextKinematicTranslation({ x: 0, y: -500, z: i * 12 });
          return;
        }
        body.setNextKinematicTranslation({ x: e.c.pos.x, y: e.c.pos.y + height, z: e.c.pos.z });
        body.setNextKinematicRotation(this.q.setFromAxisAngle(this.up, e.c.heading));
      });
    };
    assign(this.bodies, near.filter((e) => e.c.kind !== 'bus' && e.c.kind !== 'bike'), 0.8);
    assign(this.busBodies, near.filter((e) => e.c.kind === 'bus'), 1.55);
  }
}
