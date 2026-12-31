import * as THREE from 'three';
import { CITY } from '../../config/city';
import { PLAYER } from '../../config/gameplay';
import { AIRPORT, SITES } from '../../config/sites';
import type { CameraTarget } from '../../core/CameraRig';
import type { Engine, GameSystem } from '../../core/Engine';
import type { WorldGenerator } from '../../world/WorldGenerator';
import type { Player } from '../Player';
import { Airplane, Helicopter } from './Aircraft';
import { Boat } from './Boat';
import { buildBoat, buildHelicopter, buildPlane } from './CraftModels';
import { type DriveInput, Vehicle, type VehicleKind, type VehicleLook, type VehicleSpec, type VehicleWorld } from './Vehicle';
import { CAR_MODELS, type CarModelId } from '../../config/dealer';
import { PAINT_COLORS, type VehicleModel, buildBike, buildCar, buildJeep, buildSportsCar, buildVan } from './VehicleModels';

/** Build the model for a car from the dealer. */
export function buildDealerCar(a: Engine['assets'], id: CarModelId, paint: number): VehicleModel {
  switch (id) {
    case 'sedan': return buildCar(a, paint, 0);
    case 'hatchback': return buildCar(a, paint, 1);
    case 'sports': return buildSportsCar(a, paint);
    case 'jeep': return buildJeep(a, paint);
    case 'van': return buildVan(a, paint);
  }
}

/** Build any vehicle there is. */
export function buildVehicle(a: Engine['assets'], look: VehicleLook): VehicleModel {
  switch (look.id) {
    case 'bike': return buildBike(a, look.paint, { small: true });
    case 'boat': return buildBoat(a, look.paint);
    case 'helicopter': return buildHelicopter(a, look.paint);
    case 'plane': return buildPlane(a, look.paint);
    default: return buildDealerCar(a, look.id, look.paint);
  }
}

/** Where the rider sits on a vehicle you can see them on. */
export const vehicleSeat = (id: VehicleLook['id']): THREE.Vector3Like | null => (id === 'bike' || id === 'boat' ? SPECS[id].seat : null);

/** A place for someone riding along (feet, local). In an aircraft you don't see them. */
export interface PassengerSeat {
  at: THREE.Vector3Like;
  hidden: boolean;
}

/** The free seats next to and behind the one who drives, best one first. */
export function passengerSeats(id: VehicleLook['id'], model: VehicleModel): PassengerSeat[] {
  switch (id) {
    case 'bike': return [];
    case 'boat': return [{ at: { ...SPECS.boat.seat!, x: -SPECS.boat.seat!.x }, hidden: false }];
    case 'helicopter':
    case 'plane': return [0, 1].map(() => ({ at: { x: 0, y: 0.6, z: 0 }, hidden: true }));
    default: {
      const d = model.driver;
      if (!d) return [];
      return [{ x: -d.x, y: d.y, z: d.z }, ...(model.back ?? [])].map((at) => ({ at, hidden: false }));
    }
  }
}

/** How a kind of vehicle is built and handles. */
export const vehicleSpec = (id: VehicleLook['id']): VehicleSpec => (id === 'bike' || id === 'boat' || id === 'helicopter' || id === 'plane' ? SPECS[id] : SPECS.car);

const SPECS: Record<VehicleKind, VehicleSpec> = {
  car: { kind: 'car', maxSpeed: 22, accel: 7, brake: 16, reverseSpeed: 6, turnRate: 1.5, half: { x: 0.92, y: 0.62, z: 2.15 }, cameraDistance: 4, cameraHeight: 1.4, seat: null, lean: 0.05 },
  bike: { kind: 'bike', maxSpeed: 10, accel: 4.5, brake: 10, reverseSpeed: 2, turnRate: 2, half: { x: 0.35, y: 0.6, z: 0.95 }, cameraDistance: 0.5, cameraHeight: 1.6, seat: { x: 0, y: 0.25, z: -0.3 }, lean: 0.4 },
  boat: { kind: 'boat', maxSpeed: 16, accel: 5, brake: 8, reverseSpeed: 4, turnRate: 1.1, half: { x: 1.1, y: 0.55, z: 2.7 }, cameraDistance: 5, cameraHeight: 1.8, seat: { x: -0.45, y: 1.0, z: -0.2 }, lean: 0.12 },
  helicopter: { kind: 'helicopter', maxSpeed: 28, accel: 6, brake: 10, reverseSpeed: 8, turnRate: 1.3, half: { x: 1.25, y: 1.1, z: 2.3 }, cameraDistance: 9, cameraHeight: 2.2, seat: null, lean: 0 },
  plane: { kind: 'plane', maxSpeed: 55, accel: 6, brake: 10, reverseSpeed: 3, turnRate: 0.7, half: { x: 1.2, y: 1.0, z: 3.8 }, cameraDistance: 13, cameraHeight: 2.6, seat: null, lean: 0 },
};

/** Reach (m) from the vehicle's surface within which E gets you in. */
const ENTER_RANGE = 3;
/** Vehicles farther than this are hidden and asleep. */
const VISIBLE_RANGE = 450;

export type PromptAction = 'enter' | 'exit' | 'slowDown' | 'land' | null;

/**
 * All player-usable vehicles: cars and bikes in every town, boats in the
 * harbor and at the seaside, a helicopter and a plane at the airport (plus a
 * helicopter on the harbor quay). Handles getting in and out (E / gamepad Y /
 * touch "use"), feeds input to the vehicle you are in, and turns bumps into
 * cartoon stars.
 */
export class VehicleManager implements GameSystem {
  readonly vehicles: Vehicle[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly vehicleWorld: VehicleWorld;
  private readonly onDriverChange: (target: CameraTarget & { renderPosition: THREE.Vector3 }) => void;
  private prompt: PromptAction = null;
  /** The first ones in the list stand in the same place in everyone's game. */
  private readonly parked: number;
  /** The car you ordered from the dealer (one at a time). */
  private delivered: Vehicle | null = null;
  /** Cars you may use for a race or a mission; they go back afterwards. */
  private readonly loans = new Set<Vehicle>();
  private smokeTimer = 0;
  /** The vehicle being climbed into (walking to its door / hopping in). */
  private boarding: Vehicle | null = null;
  private boardTimer = 0;
  /** Getting into a car with doors: 0 walking to it, 1 the door swinging open, 2 climbing in. */
  private boardStage = 0;
  private doorWait = 0;
  private boardSide: 1 | -1 = 1;
  private closing: Array<{ v: Vehicle; t: number }> = [];
  private readonly input: DriveInput = { throttle: 0, steer: 0, up: false, down: false };

  constructor(engine: Engine, world: WorldGenerator, player: Player, onDriverChange: (target: CameraTarget & { renderPosition: THREE.Vector3 }) => void) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.onDriverChange = onDriverChange;
    this.vehicleWorld = {
      surface: (x, z) => (world.isRoad(x, z) ? 'road' : 'offroad'),
      heightAt: (x, z) => world.heightAt(x, z),
      waterLevel: world.waterLevel,
    };
    const road = CITY.groundY + 0.03;
    const walk = CITY.groundY + CITY.curbHeight;
    SITES.forEach((site, s) => {
      // Parked at the curb beside each town's central block, plus a bike on the sidewalk.
      this.spawn('car', site.x + 44.5, road, site.z - 18, Math.PI, s * 3);
      this.spawn('car', site.x - 44.5, road, site.z + 20, 0, s * 3 + 1);
      this.spawn('bike', site.x + 32, walk, site.z + 12, 0, s * 3 + 2);
      if (s === 0) this.spawn('bike', site.x - 32, walk, site.z - 10, Math.PI, 5);
    });
    // Harbor: a speedboat moored alongside the south pier (step down from the pier), and a helicopter on the quay.
    this.spawn('boat', 546, world.waterLevel, -30.8, Math.PI / 2, 1);
    this.spawn('helicopter', 520, walk, 40, -Math.PI / 2, 0);
    // Seaside: a boat just off the beach east of town.
    const seaside = SITES.find((site) => site.id === 'seaside');
    if (seaside) {
      for (let x = seaside.x + 200; x < seaside.x + 900; x += 10) {
        if (world.map.sample(x, seaside.z).height < -2) {
          this.spawn('boat', x + 15, world.waterLevel, seaside.z, Math.PI / 2, 6);
          break;
        }
      }
    }
    // Airport: a little plane at the west end of the apron (clear of the gates), a helicopter on the helipad.
    this.spawn('plane', 1366, CITY.groundY + 0.03, 1245, 0, 2);
    this.spawn('helicopter', AIRPORT.helipad.x, CITY.groundY + 0.05, AIRPORT.helipad.z, 0, 3);
    this.parked = this.vehicles.length;
  }

  /** Which of the vehicles that everyone has this is (-1: your own from the dealer). */
  parkedIndex(v: Vehicle): number {
    const i = this.vehicles.indexOf(v);
    return i < this.parked ? i : -1;
  }

  /** A friend drives off in one of them, unless you're in it yourself. */
  lend(index: number): void {
    const v = index < this.parked ? this.vehicles[index] : undefined;
    if (v && !v.occupied && !v.isLent) v.lend();
  }

  giveBack(index: number, ground: THREE.Vector3Like, facing: number): void {
    const v = this.vehicles[index];
    if (v?.isLent) v.giveBack(ground, facing);
  }

  fixedUpdate(dt: number): void {
    const driving = this.player.driving;
    const snap = this.engine.input.snapshot;
    this.input.throttle = snap.moveY;
    this.input.steer = snap.moveX;
    this.input.up = snap.jumpHeld;
    this.input.down = snap.run;
    for (const v of this.vehicles) {
      if (v.isLent) continue;
      // Parked vehicles sleep while far away or while the ground under them isn't solid yet.
      const ready = this.world.isPhysicsReady(v.renderPosition.x, v.renderPosition.z);
      if (v !== driving && (!v.model.root.visible || !ready)) continue;
      // Aircraft keep flying over not-yet-streamed ground (they clamp to the terrain height).
      const flying = v.spec.kind === 'plane' || v.spec.kind === 'helicopter';
      v.fixedUpdate(dt, v === driving && (ready || flying) ? this.input : null);
    }
  }

  update(dt: number, alpha: number): void {
    const driving = this.player.driving;
    const p = this.player.renderPosition;
    let nearest: Vehicle | null = null;
    let nearestD = ENTER_RANGE;
    this.smokeTimer -= dt;
    const puff = this.smokeTimer <= 0;
    if (puff) this.smokeTimer = 0.18;
    for (const v of this.vehicles) {
      if (v.isLent) continue;
      const d = v.renderPosition.distanceTo(p);
      v.setVisible(v === driving || d < VISIBLE_RANGE);
      if (v.model.root.visible) v.update(dt, alpha);
      // Damaged cars smoke from under the hood (more the worse they are).
      if (puff && v.health < 0.6 && d < 120 && Math.random() < 1.2 - v.health) {
        const f = v.forward();
        const r = v.renderPosition;
        this.engine.events.emit('vehicle:smoke', { x: r.x + f.x * v.spec.half.z * 0.8, y: r.y + v.spec.half.y, z: r.z + f.z * v.spec.half.z * 0.8, amount: 1 - v.health });
      }
      // Distance from the vehicle's outline, so big aircraft are as easy to board as bikes.
      const reach = d - Math.max(v.spec.half.x, v.spec.half.z) * 0.7;
      if (!driving && !this.player.busy && reach < nearestD) {
        nearest = v;
        nearestD = reach;
      }
    }

    // The rider goes where the vehicle is now (not where it was last frame: that made them shake on the saddle).
    this.player.rideAlong(dt);

    // Doors that swing shut a moment after someone got in or out.
    for (let i = this.closing.length - 1; i >= 0; i--) {
      const c = this.closing[i]!;
      c.t -= dt;
      if (c.t > 0) continue;
      c.v.setDoors(false);
      const p = c.v.renderPosition;
      this.engine.events.emit('vehicle:door', { x: p.x, y: p.y, z: p.z });
      this.closing.splice(i, 1);
    }
    if (this.boarding) {
      this.stepBoarding(dt);
      if (this.prompt !== null) {
        this.prompt = null;
        this.engine.events.emit('vehicle:prompt', { action: null });
        this.engine.prompts.set('vehicle', null, 'car');
      }
      return;
    }
    const kind = driving?.spec.kind;
    this.engine.input.steering = !kind ? 'walk' : kind === 'plane' || kind === 'helicopter' ? 'air' : 'wheels';
    const airborne = driving &&(driving.spec.kind === 'plane' || driving.spec.kind === 'helicopter') && !driving.canExit && Math.abs(driving.speed) < 4;
    const action: PromptAction = driving ? (driving.canExit ? 'exit' : airborne ? 'land' : 'slowDown') : nearest ? 'enter' : null;
    if (action !== this.prompt) {
      this.prompt = action;
      this.engine.events.emit('vehicle:prompt', { action });
      const t = this.engine.i18n.t.bind(this.engine.i18n);
      const text = action ? { enter: t('getIn'), exit: t('getOut'), slowDown: t('slowDown'), land: t('landFirst') }[action] : null;
      this.engine.prompts.set('vehicle', text, 'car', action === 'slowDown' || action === 'land');
    }
    if (!this.engine.input.snapshot.interactPressed || dt === 0 || !this.engine.prompts.isTop('vehicle')) return;
    if (driving && action === 'exit') this.exit(driving);
    else if (!driving && nearest) this.enter(nearest);
  }

  dispose(): void {
    for (const v of this.vehicles) v.dispose();
    this.vehicles.length = 0;
  }

  /**
   * Put a car from the dealer at `feet`. You own one car at a time: the
   * previous one goes back to the dealer (unless you're sitting in it).
   */
  deliver(id: CarModelId, paint: number, feet: THREE.Vector3, facing: number): Vehicle {
    const old = this.delivered;
    if (old && old !== this.player.driving) {
      old.dispose();
      this.vehicles.splice(this.vehicles.indexOf(old), 1);
    }
    const def = CAR_MODELS.find((m) => m.id === id) ?? CAR_MODELS[0]!;
    const spec: VehicleSpec = { ...SPECS.car, maxSpeed: def.maxSpeed, accel: def.accel, turnRate: def.turnRate, half: def.half, cameraDistance: def.cameraDistance, offroad: def.offroad };
    const vehicle = new Vehicle(this.engine, spec, buildDealerCar(this.engine.assets, id, paint), feet, facing, this.vehicleWorld);
    vehicle.look = { id, paint };
    vehicle.onBump = (pos, strength) => this.engine.events.emit('vehicle:bump', { x: pos.x, y: pos.y, z: pos.z, strength });
    vehicle.onDamage = () => this.damaged(vehicle);
    this.vehicles.push(vehicle);
    this.delivered = vehicle;
    return vehicle;
  }

  /** A car that is only yours for a race or a mission. */
  loan(id: CarModelId, paint: number, feet: THREE.Vector3, facing: number, tune: Partial<VehicleSpec> = {}): Vehicle {
    const def = CAR_MODELS.find((m) => m.id === id) ?? CAR_MODELS[0]!;
    const spec: VehicleSpec = { ...SPECS.car, maxSpeed: def.maxSpeed, accel: def.accel, turnRate: def.turnRate, half: def.half, cameraDistance: def.cameraDistance, offroad: def.offroad, ...tune };
    const vehicle = new Vehicle(this.engine, spec, buildDealerCar(this.engine.assets, id, paint), feet, facing, this.vehicleWorld);
    vehicle.look = { id, paint };
    vehicle.onBump = (pos, strength) => this.engine.events.emit('vehicle:bump', { x: pos.x, y: pos.y, z: pos.z, strength });
    vehicle.onDamage = () => this.damaged(vehicle);
    this.vehicles.push(vehicle);
    this.loans.add(vehicle);
    return vehicle;
  }

  /** Hand it back (you're put on your feet beside it first, if you're still in it). */
  giveUp(vehicle: Vehicle): void {
    if (!this.loans.delete(vehicle)) return;
    if (this.boarding === vehicle) this.boarding = null;
    if (this.player.driving === vehicle) this.exit(vehicle);
    this.closing = this.closing.filter((c) => c.v !== vehicle);
    this.vehicles.splice(this.vehicles.indexOf(vehicle), 1);
    vehicle.dispose();
  }

  /** Straight behind the wheel, without walking round to the door (the start of a race). */
  takeSeat(vehicle: Vehicle): void {
    if (this.player.driving === vehicle) return;
    if (this.player.driving) this.exit(this.player.driving);
    vehicle.occupied = true;
    this.player.enterVehicle(vehicle);
    this.onDriverChange(vehicle);
    this.engine.events.emit('vehicle:enter', { kind: vehicle.spec.kind });
  }

  private spawn(kind: VehicleKind, x: number, y: number, z: number, facing: number, colorIndex: number): void {
    const paint = PAINT_COLORS[colorIndex % PAINT_COLORS.length] ?? 0xd8322a;
    const a = this.engine.assets;
    const look: VehicleLook = { id: kind === 'car' ? (colorIndex % 2 === 0 ? 'sedan' : 'hatchback') : kind, paint };
    const model = buildVehicle(a, look);
    const feet = new THREE.Vector3(x, kind === 'boat' ? y - 0.25 : y, z);
    const Ctor = kind === 'boat' ? Boat : kind === 'helicopter' ? Helicopter : kind === 'plane' ? Airplane : Vehicle;
    const vehicle = new Ctor(this.engine, SPECS[kind], model, feet, facing, this.vehicleWorld);
    vehicle.look = look;
    vehicle.onBump = (pos, strength) => this.engine.events.emit('vehicle:bump', { x: pos.x, y: pos.y, z: pos.z, strength });
    vehicle.onDamage = () => this.damaged(vehicle);
    this.vehicles.push(vehicle);
  }

  /** Tell the driver how the car is doing after a crash. */
  private damaged(v: Vehicle): void {
    if (v !== this.player.driving) return;
    if (v.health <= 0) this.engine.events.emit('ui:toast', { icon: 'car', text: 'carBroken' });
    else if (v.health < 0.35) this.engine.events.emit('ui:toast', { icon: 'car', text: 'carDamaged' });
  }

  /** The car you're in (or the nearest damaged one) is fixed: full health again. */
  repair(v: Vehicle): void {
    v.health = 1;
    const p = v.renderPosition;
    this.engine.events.emit('vehicle:repaired', { x: p.x, y: p.y, z: p.z });
  }

  /** A damaged car the explorer is in or standing next to (for the breakdown service). */
  carNeedingHelp(): Vehicle | null {
    const driving = this.player.driving;
    if (driving && driving.spec.kind === 'car') return driving;
    const p = this.player.renderPosition;
    let best: Vehicle | null = null;
    let bestD = 25;
    for (const v of this.vehicles) {
      const d = v.renderPosition.distanceTo(p);
      if (v.spec.kind === 'car' && v.health < 1 && d < bestD && !v.isLent) {
        best = v;
        bestD = d;
      }
    }
    return best ?? (this.delivered && this.delivered.health < 1 ? this.delivered : null);
  }

  /** Where you get in: by the front door on `side` (+1 = the vehicle's +X side), at the vehicle's middle. */
  private doorPoint(vehicle: Vehicle, side: 1 | -1 = 1): THREE.Vector3 {
    const f = vehicle.facing;
    const reach = (vehicle.spec.half.x + 0.7) * side;
    const r = vehicle.renderPosition;
    const fwd = vehicle.spec.kind === 'car' ? (vehicle.model.driver ? vehicle.model.driver.z + 0.25 : vehicle.spec.half.z * 0.15) : 0;
    return new THREE.Vector3(r.x + Math.cos(f) * reach + Math.sin(f) * fwd, r.y, r.z - Math.sin(f) * reach + Math.cos(f) * fwd);
  }

  /** Which side of the vehicle (+1 = its +X side) a point is on. */
  private sideOf(vehicle: Vehicle, p: THREE.Vector3): 1 | -1 {
    const f = vehicle.facing;
    const r = vehicle.renderPosition;
    return (p.x - r.x) * Math.cos(f) - (p.z - r.z) * Math.sin(f) >= 0 ? 1 : -1;
  }

  /**
   * Getting in, animated: walk to the driver's door (if it's close and on
   * dry land), then hop in, sliding into the seat, and only then drive.
   */
  private enter(vehicle: Vehicle): void {
    if (this.boarding || this.player.boarding) return;
    vehicle.occupied = true;
    this.boarding = vehicle;
    const p = this.player.renderPosition;
    // Cars with doors: use the front door on your side, so you never walk through the car.
    this.boardSide = vehicle.hasDoors ? this.sideOf(vehicle, p) : 1;
    const door = this.doorPoint(vehicle, this.boardSide);
    const d = Math.hypot(door.x - p.x, door.z - p.z);
    const walkable = vehicle.spec.kind !== 'boat' && !this.player.isSwimming && d < 9 && d > 0.4 && !this.world.city.isInsideSolid(door.x, p.y, door.z);
    if (walkable) this.player.walkTo(door.x, door.z, 2.2);
    this.boardTimer = walkable ? 2.2 : 0;
    this.boardStage = 0;
    // (A door only swings open for someone standing at it.)
    this.closing = this.closing.filter((c) => c.v !== vehicle);
  }

  /** The front seat on `side` in world space (cars with doors: you slide in there, and out from there). */
  private driverSeat(vehicle: Vehicle, side: 1 | -1): THREE.Vector3 {
    const f = vehicle.facing;
    const r = vehicle.renderPosition;
    const seat = vehicle.model.driver ?? { x: 0.4, y: 0.17, z: -0.2 };
    const lx = seat.x * side;
    const lz = seat.z;
    const y = r.y - vehicle.spec.half.y + seat.y + PLAYER.halfHeight + PLAYER.radius;
    return new THREE.Vector3(r.x + lx * Math.cos(f) + lz * Math.sin(f), y, r.z - lx * Math.sin(f) + lz * Math.cos(f));
  }

  /** Called each frame while boarding: once at the door, climb in. */
  private stepBoarding(dt: number): void {
    const vehicle = this.boarding;
    if (!vehicle || this.player.boarding) return;
    this.boardTimer -= dt;
    if (this.player.autoWalking && this.boardTimer > 0) return;
    if (vehicle.hasDoors) {
      // At the door: pull it open, wait for the swing, then duck in sideways and slide onto the seat.
      if (this.boardStage === 0) {
        vehicle.setDoors(true, this.boardSide);
        const p = vehicle.renderPosition;
        this.engine.events.emit('vehicle:door', { x: p.x, y: p.y, z: p.z });
        this.boardStage = 1;
        this.doorWait = 0.38;
        return;
      }
      if (this.boardStage === 1) {
        this.doorWait -= dt;
        if (this.doorWait > 0) return;
        this.boardStage = 2;
        this.player.climb(this.driverSeat(vehicle, this.boardSide), vehicle.facing, 0.95, 'sit', () => {
          this.boarding = null;
          this.player.enterVehicle(vehicle);
          this.onDriverChange(vehicle);
          this.engine.events.emit('vehicle:enter', { kind: vehicle.spec.kind });
          this.closing.push({ v: vehicle, t: 0.15 });
        }, -0.18, 0.55);
      }
      return;
    }
    const to = new THREE.Vector3();
    if (vehicle.spec.seat) vehicle.seatPosition(to).setY(to.y + PLAYER.halfHeight + PLAYER.radius);
    else to.copy(vehicle.renderPosition).setY(vehicle.renderPosition.y + 0.2);
    this.engine.events.emit('vehicle:door', { x: to.x, y: to.y, z: to.z });
    this.player.climb(to, vehicle.facing, vehicle.spec.seat ? 0.4 : 0.55, vehicle.spec.seat ? 'ride' : 'sit', () => {
      this.boarding = null;
      this.player.enterVehicle(vehicle);
      this.onDriverChange(vehicle);
      this.engine.events.emit('vehicle:enter', { kind: vehicle.spec.kind });
    });
  }

  private exit(vehicle: Vehicle): void {
    vehicle.occupied = false;
    vehicle.speed = 0;
    const f = vehicle.facing;
    const side = new THREE.Vector3(Math.cos(f), 0, -Math.sin(f));
    const reach = vehicle.spec.half.x + 0.9;
    // Try the left side, then the right, then behind; step out onto whatever is there.
    const candidates = [side.clone().multiplyScalar(reach), side.clone().multiplyScalar(-reach), vehicle.forward().multiplyScalar(-(vehicle.spec.half.z + 1))];
    let feet = vehicle.groundPosition;
    let outSide: 1 | -1 = 1;
    for (const [i, offset] of candidates.entries()) {
      outSide = i === 1 ? -1 : 1;
      const probe = vehicle.renderPosition.clone().add(offset);
      const hit = this.engine.physics.raycast(probe.clone().setY(probe.y + 2), new THREE.Vector3(0, -1, 0), 8, vehicle.collider);
      let y = hit ? hit.point.y : this.world.heightAt(probe.x, probe.z);
      // Over water: land in it at swimming depth (the explorer floats and can swim ashore).
      y = Math.max(y, this.world.waterLevel - 1.1);
      if (!this.world.city.isInsideSolid(probe.x, y + 0.9, probe.z)) {
        feet = new THREE.Vector3(probe.x, y, probe.z);
        break;
      }
    }
    // Climb out: from the seat (or the middle of the car) down to the spot beside it.
    const from = new THREE.Vector3();
    if (vehicle.spec.seat) vehicle.seatPosition(from).setY(from.y + PLAYER.halfHeight + PLAYER.radius);
    else from.copy(vehicle.renderPosition).setY(vehicle.renderPosition.y + 0.2);
    this.engine.events.emit('vehicle:door', { x: from.x, y: from.y, z: from.z });
    this.player.exitVehicle(feet, f);
    if (vehicle.hasDoors) {
      // Door open, duck out from the driver's seat, and the door swings shut behind you.
      vehicle.setDoors(true, outSide);
      this.player.climbOut(this.driverSeat(vehicle, outSide), feet, f + (outSide * Math.PI) / 2, 0.85, -0.16);
      this.closing.push({ v: vehicle, t: 1.15 });
    } else {
      this.player.climbOut(from, feet, f + Math.PI / 2, vehicle.spec.seat ? 0.4 : 0.55);
    }
    this.onDriverChange(this.player);
    this.engine.events.emit('vehicle:exit', { kind: vehicle.spec.kind });
  }
}
