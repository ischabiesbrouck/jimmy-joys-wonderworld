import * as THREE from 'three';
import { CITY } from '../config/city';
import { AIRPORT } from '../config/sites';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampAngle, wrapAngle } from '../core/MathUtils';
import { Random } from '../core/Random';
import { SoftPoints } from '../effects/SoftPoints';
import { AIRLINER_GEAR, type Airliner, airlinerStrobe, buildAirliner } from '../entities/vehicles/AirlinerModel';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';

/**
 * cruise: high over the island. Arrivals: approach → rollout → taxiIn → parked.
 * Departures: parked → pushback → taxiOut → holdShort → lineup → takeoff → climb.
 */
export type FlightPhase = 'cruise' | 'approach' | 'rollout' | 'taxiIn' | 'parked' | 'pushback' | 'taxiOut' | 'holdShort' | 'lineup' | 'takeoff' | 'climb';

interface Flight {
  model: Airliner;
  pos: THREE.Vector3;
  heading: number;
  pitch: number;
  bank: number;
  speed: number;
  phase: FlightPhase;
  timer: number;
  trail: boolean;
  /** Taxi waypoints still to go (x, z). */
  path: Array<[number, number]>;
  /** Gate stand this plane is parked at or heading to (-1: none). */
  gate: number;
}

/** What a gate stand is doing (for the ground crew). */
export interface GateStatus {
  x: number;
  z: number;
  state: 'empty' | 'arriving' | 'docking' | 'parked' | 'pushback';
}

const G = CITY.groundY;
const RUNWAY_Z = (AIRPORT.runway.z0 + AIRPORT.runway.z1) / 2;
const GEAR = G + AIRLINER_GEAR;
/** Both landings and take-offs run westward (into the wind, as the windsock shows). */
const WEST = -Math.PI / 2;
const TOUCH_X = AIRPORT.runway.x1 - 120;
const EXIT_X = AIRPORT.connectors[0] ?? 1100;
const HOLD_X = AIRPORT.connectors[AIRPORT.connectors.length - 1] ?? 2100;
const TAXI_Z = (AIRPORT.taxiway.z0 + AIRPORT.taxiway.z1) / 2;
const GATE_Z = AIRPORT.gateZ;
const AIRPORT_CENTER = new THREE.Vector2(1600, 1280);
const TRAIL = 220;
const LIVERIES = [0x2f6fd6, 0xd8322a, 0x2f8f5b, 0xf07830, 0x7b4f9d];

/**
 * Airliners: cruising jets cross the island high up with contrails, and the
 * airport runs a real cycle. Planes land, roll out, taxi to a free gate and
 * park nose-in at the terminal. After a while a tug pushes them back, they
 * taxi to the runway, wait short of it until it is clear, line up and take
 * off. Navigation lights glow, the tail strobe blinks at night and the gear
 * folds away after take-off.
 */
export class AirTraffic implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly atmosphere: Atmosphere;
  private readonly rng = new Random(0xa1e);
  private readonly flights: Flight[] = [];
  private readonly trails = new SoftPoints(TRAIL);
  private trailNext = 0;
  private readonly trailLife = new Float32Array(TRAIL);
  private readonly trailPos = new Float32Array(TRAIL * 3);
  private readonly buffer = new THREE.Vector2();
  private cruiseTimer = 5;
  private arrivalTimer = 4;
  private airportActive = false;
  private time = 0;

  constructor(engine: Engine, world: WorldGenerator, atmosphere: Atmosphere) {
    this.engine = engine;
    this.world = world;
    this.atmosphere = atmosphere;
    engine.scene.add(this.trails.points);
    for (let i = 0; i < TRAIL; i++) this.trails.color(i, new THREE.Color(0xffffff));
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const focus = this.world.focusPosition;
    this.cruiseTimer -= dt;
    if (this.cruiseTimer <= 0 && this.flights.filter((f) => f.phase === 'cruise').length < 2) {
      this.cruiseTimer = this.rng.range(25, 55);
      this.spawnCruise(focus);
    }
    this.airportLife(dt, focus);

    const night = this.atmosphere.night;
    airlinerStrobe().emissiveIntensity = night > 0.3 && this.time % 1.2 < 0.08 ? 6 : 0;
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i] as Flight;
      this.fly(f, dt);
      f.model.root.position.copy(f.pos);
      f.model.root.rotation.set(-f.pitch, f.heading, f.bank, 'YXZ');
      f.model.gear.visible = f.pos.y < GEAR + 90;
      f.model.tug.visible = f.phase === 'pushback';
      if (f.trail && this.time % 0.08 < dt) this.puff(f);
      // Arrivals start their approach far out over the sea, so they get more room.
      const far = f.phase === 'approach' ? 7000 : f.phase === 'cruise' || f.phase === 'climb' ? 4200 : 3400;
      if (Math.hypot(f.pos.x - focus.x, f.pos.z - focus.z) > far) this.remove(i);
    }
    this.updateTrails(dt);
  }

  /** Planes making noise (for their rumble); parked ones are quiet. */
  positions(): THREE.Vector3[] {
    return this.flights.filter((f) => f.phase !== 'parked').map((f) => f.pos);
  }

  /** Each gate stand and what is happening there. */
  gates(): GateStatus[] {
    return AIRPORT.gates.map((x, i) => {
      const f = this.flights.find((k) => k.gate === i);
      let state: GateStatus['state'] = 'empty';
      if (f) {
        if (f.phase === 'parked') state = 'parked';
        else if (f.phase === 'pushback') state = 'pushback';
        else if (f.phase === 'taxiIn' && f.path.length <= 1) state = 'docking';
        else state = 'arriving';
      }
      return { x, z: GATE_Z, state };
    });
  }

  /** Planes on the ground (taxiing or parked), so ground vehicles and crew can keep clear. */
  groundPlanes(): Array<{ x: number; z: number; heading: number; speed: number }> {
    return this.flights.filter((f) => f.pos.y < GEAR + 1 && f.phase !== 'cruise').map((f) => ({ x: f.pos.x, z: f.pos.z, heading: f.heading, speed: f.speed }));
  }

  dispose(): void {
    for (let i = this.flights.length - 1; i >= 0; i--) this.remove(i);
    this.trails.dispose();
  }

  // ---- the airport's schedule ----------------------------------------------------

  private airportLife(dt: number, focus: THREE.Vector3): void {
    const near = Math.hypot(focus.x - AIRPORT_CENTER.x, focus.z - AIRPORT_CENTER.y) < 2800;
    if (near && !this.airportActive) {
      // Arriving at the airport: most gates already have a plane, some about to leave.
      this.airportActive = true;
      AIRPORT.gates.forEach((x, i) => {
        if (i === 3 || this.rng.chance(0.25)) return;
        const f = this.add(new THREE.Vector3(x, GEAR, GATE_Z), Math.PI, 0, 'parked');
        f.gate = i;
        f.timer = this.rng.range(15, 80) + i * 20;
      });
      this.arrivalTimer = 6;
    } else if (!near && this.airportActive) {
      this.airportActive = false;
      for (let i = this.flights.length - 1; i >= 0; i--) {
        const phase = (this.flights[i] as Flight).phase;
        if (phase !== 'cruise' && phase !== 'climb') this.remove(i);
      }
    }
    if (!this.airportActive) return;
    this.arrivalTimer -= dt;
    const busyFinal = this.flights.some((f) => f.phase === 'approach' || f.phase === 'rollout');
    const gate = this.freeGate();
    if (this.arrivalTimer <= 0 && !busyFinal && gate >= 0) {
      this.arrivalTimer = this.rng.range(35, 70);
      this.spawnArrival(gate);
    }
  }

  private freeGate(): number {
    const free = AIRPORT.gates.map((_, i) => i).filter((i) => !this.flights.some((f) => f.gate === i));
    return free.length > 0 ? this.rng.pick(free) : -1;
  }

  /** Nobody landing soon and nobody else on the runway. */
  private runwayClear(self: Flight): boolean {
    return !this.flights.some((f) => f !== self && (
      (f.phase === 'approach' && f.pos.x - TOUCH_X < 2600) || f.phase === 'rollout' || f.phase === 'lineup' || f.phase === 'takeoff' ||
      (f.phase === 'taxiIn' && f.pos.z > AIRPORT.runway.z0 - 8)
    ));
  }

  private add(pos: THREE.Vector3, heading: number, speed: number, phase: FlightPhase): Flight {
    const model = buildAirliner(this.rng.pick(LIVERIES));
    this.engine.scene.add(model.root);
    const f: Flight = { model, pos, heading, pitch: 0, bank: 0, speed, phase, timer: 0, trail: phase === 'cruise', path: [], gate: -1 };
    this.flights.push(f);
    return f;
  }

  private remove(i: number): void {
    // Geometry and materials are shared by all planes, so only the scene node goes.
    (this.flights[i] as Flight).model.root.removeFromParent();
    this.flights.splice(i, 1);
  }

  /** A jet crossing the sky, passing somewhere near the explorer. */
  private spawnCruise(focus: THREE.Vector3): void {
    const a = this.rng.range(0, Math.PI * 2);
    const side = this.rng.range(-500, 500);
    const start = new THREE.Vector3(
      focus.x - Math.sin(a) * 3400 + Math.cos(a) * side,
      this.rng.range(380, 460),
      focus.z - Math.cos(a) * 3400 - Math.sin(a) * side,
    );
    this.add(start, a, 75, 'cruise');
  }

  /** Final approach from the east, on a 3° glide path to the touchdown zone. */
  private spawnArrival(gate: number): void {
    const dist = 3200;
    const f = this.add(new THREE.Vector3(TOUCH_X + dist, GEAR + dist * Math.tan(THREE.MathUtils.degToRad(3)), RUNWAY_Z), WEST, 68, 'approach');
    f.pitch = -0.03;
    f.gate = gate;
  }

  // ---- flying and taxiing ----------------------------------------------------------

  private forward(f: Flight, s: number, dt: number): void {
    f.pos.x += Math.sin(f.heading) * Math.cos(f.pitch) * s * dt;
    f.pos.z += Math.cos(f.heading) * Math.cos(f.pitch) * s * dt;
    f.pos.y += Math.sin(f.pitch) * s * dt;
  }

  /** Taxi along the waypoints: steer with a limited turn rate, slow down for turns. Returns true at the end. */
  private taxi(f: Flight, dt: number, cruise: number, last: number): boolean {
    const target = f.path[0];
    if (!target) return true;
    const dx = target[0] - f.pos.x;
    const dz = target[1] - f.pos.z;
    const d = Math.hypot(dx, dz);
    const final = f.path.length === 1;
    const diff = wrapAngle(Math.atan2(dx, dz) - f.heading);
    f.heading += clamp(diff, -0.55 * dt, 0.55 * dt);
    let want = Math.abs(diff) > 0.6 ? cruise * 0.35 : cruise;
    if (final) want = Math.min(want, Math.max(last, d * 0.35));
    f.speed += clamp(want - f.speed, -3 * dt, 2 * dt);
    this.forward(f, f.speed, dt);
    f.pos.y = GEAR;
    if (d < (final ? 1.2 : 9)) f.path.shift();
    return f.path.length === 0;
  }

  private fly(f: Flight, dt: number): void {
    switch (f.phase) {
      case 'cruise':
        f.bank = Math.sin(this.time * 0.05) * 0.05;
        this.forward(f, f.speed, dt);
        break;
      case 'approach': {
        const glide = GEAR + (f.pos.x - TOUCH_X) * Math.tan(THREE.MathUtils.degToRad(3));
        f.pitch = f.pos.y - GEAR < 20 ? 0.06 : -0.02; // flare
        this.forward(f, f.speed, dt);
        f.pos.y = Math.max(GEAR, glide);
        if (f.pos.y <= GEAR + 0.01) f.phase = 'rollout';
        break;
      }
      case 'rollout':
        f.pitch += (0 - f.pitch) * Math.min(1, dt * 2);
        f.speed = Math.max(10, f.speed - 2.8 * dt);
        this.forward(f, f.speed, dt);
        f.pos.y = GEAR;
        if (f.pos.x < EXIT_X + 45) {
          // Off the runway at the west exit, along the taxiway to the gate, nose-in.
          const gx = AIRPORT.gates[f.gate] ?? AIRPORT.gates[0] ?? 1500;
          f.phase = 'taxiIn';
          f.path = [[EXIT_X, RUNWAY_Z - 30], [EXIT_X + 8, TAXI_Z + 6], [EXIT_X + 40, TAXI_Z], [gx - 45, TAXI_Z], [gx, TAXI_Z - 35], [gx, GATE_Z + 25], [gx, GATE_Z]];
        }
        break;
      case 'taxiIn':
        if (this.taxi(f, dt, 9, 1.2)) {
          f.phase = 'parked';
          f.speed = 0;
          f.timer = this.rng.range(70, 140);
        }
        break;
      case 'parked': {
        f.speed = 0;
        f.heading = dampAngle(f.heading, Math.PI, 2, dt);
        // Settle exactly onto the stand markings.
        const gx = AIRPORT.gates[f.gate];
        if (gx !== undefined) {
          f.pos.x += (gx - f.pos.x) * Math.min(1, dt);
          f.pos.z += (GATE_Z - f.pos.z) * Math.min(1, dt);
        }
        f.pos.y = GEAR;
        f.timer -= dt;
        // One plane moving on the apron at a time: wait for arrivals and the previous departure.
        const traffic = this.flights.some((k) => k.phase === 'taxiIn' || k.phase === 'pushback' || k.phase === 'taxiOut' || k.phase === 'rollout');
        if (f.timer <= 0 && !traffic) {
          f.phase = 'pushback';
          f.heading = Math.PI;
          f.timer = 0;
        }
        break;
      }
      case 'pushback': {
        // Straight back from the stand, then the tug swings the tail round so the nose points east.
        f.speed = -1.8;
        if (f.pos.z > GATE_Z + 16) f.heading = Math.max(Math.PI / 2, f.heading - 0.12 * dt);
        this.forward(f, f.speed, dt);
        f.pos.y = GEAR;
        if (f.heading <= Math.PI / 2 + 1e-3) {
          const x = f.pos.x;
          f.phase = 'taxiOut';
          f.gate = -1;
          f.speed = 0;
          f.timer = 3;
          f.path = [[x + 45, GATE_Z + 40], [x + 90, TAXI_Z], [HOLD_X - 50, TAXI_Z], [HOLD_X, TAXI_Z + 25], [HOLD_X, AIRPORT.runway.z0 - 12]];
        }
        break;
      }
      case 'taxiOut': {
        // A short pause while the tug unhooks.
        f.timer -= dt;
        if (f.timer > 0) break;
        // Queue behind a plane already waiting at the runway.
        const waiting = this.flights.some((k) => k !== f && (k.phase === 'holdShort' || k.phase === 'lineup'));
        if (waiting && Math.hypot(f.pos.x - HOLD_X, f.pos.z - (AIRPORT.runway.z0 - 12)) < 75) {
          f.speed = Math.max(0, f.speed - 4 * dt);
          this.forward(f, f.speed, dt);
          break;
        }
        if (this.taxi(f, dt, 9, 1)) {
          f.phase = 'holdShort';
          f.speed = 0;
          f.timer = 6;
        }
        break;
      }
      case 'holdShort':
        f.heading = dampAngle(f.heading, 0, 1.5, dt);
        f.timer -= dt;
        if (f.timer <= 0 && this.runwayClear(f)) {
          f.phase = 'lineup';
          f.path = [[HOLD_X - 4, RUNWAY_Z - 8], [HOLD_X - 26, RUNWAY_Z]];
        }
        break;
      case 'lineup':
        if (this.taxi(f, dt, 6, 3)) {
          f.phase = 'takeoff';
          f.timer = 2;
        }
        break;
      case 'takeoff':
        // Line up exactly on the centerline, spool up, roll.
        f.heading = dampAngle(f.heading, WEST, 3, dt);
        f.pos.z += (RUNWAY_Z - f.pos.z) * Math.min(1, dt * 2);
        f.timer -= dt;
        if (f.timer > 0) break;
        f.speed += 3.2 * dt;
        this.forward(f, f.speed, dt);
        f.pos.y = GEAR;
        if (f.speed > 62) f.phase = 'climb';
        break;
      case 'climb':
        f.pitch += (0.16 - f.pitch) * Math.min(1, dt * 0.8);
        f.speed = Math.min(85, f.speed + 2 * dt);
        if (f.pos.y > 120) {
          f.heading = dampAngle(f.heading, Math.PI * 0.85, 0.15, dt);
          f.bank += (-0.2 - f.bank) * Math.min(1, dt);
        }
        this.forward(f, f.speed, dt);
        if (f.pos.y > 300) f.trail = true;
        break;
    }
  }

  /** Two contrail puffs behind the engines. */
  private puff(f: Flight): void {
    for (const s of [-1, 1]) {
      const i = this.trailNext;
      this.trailNext = (this.trailNext + 1) % TRAIL;
      const back = -8;
      const cx = f.pos.x + Math.sin(f.heading) * back + Math.cos(f.heading) * s * 6;
      const cz = f.pos.z + Math.cos(f.heading) * back - Math.sin(f.heading) * s * 6;
      this.trailPos.set([cx, f.pos.y + 1.6, cz], i * 3);
      this.trailLife[i] = 1;
    }
  }

  private updateTrails(dt: number): void {
    for (let i = 0; i < TRAIL; i++) {
      const life = (this.trailLife[i] ?? 0) - dt / 9;
      this.trailLife[i] = Math.max(0, life);
      if (life <= 0) {
        this.trails.hide(i);
        continue;
      }
      const age = 1 - life;
      this.trails.set(i, this.trailPos[i * 3] ?? 0, this.trailPos[i * 3 + 1] ?? 0, this.trailPos[i * 3 + 2] ?? 0, 3 + age * 14, 0.55 * life);
    }
    this.trails.commit(this.engine.camera, this.engine.renderer.getDrawingBufferSize(this.buffer).y);
  }
}
