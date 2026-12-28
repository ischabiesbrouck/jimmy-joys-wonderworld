import * as THREE from 'three';
import { CITY } from '../config/city';
import { PLAYER } from '../config/gameplay';
import { AIRPORT } from '../config/sites';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampFactor } from '../core/MathUtils';
import type { Player } from '../entities/Player';
import { busCabin, type Cabin, taxiCabin } from '../entities/vehicles/CabinModels';
import { buildTaxi } from '../entities/vehicles/TransitModels';
import type { VehicleModel } from '../entities/vehicles/VehicleModels';
import type { LoadingScreen } from '../ui/LoadingScreen';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Money } from './Money';
import type { Traffic } from './Traffic';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;

/** The taxi drop-off at the airport: along the curb in front of the terminal doors, driving east. */
const TERMINAL_DOOR_X = (AIRPORT.terminal.x0 + AIRPORT.terminal.x1) / 2 - 20;
const CURB_Z = AIRPORT.terminal.z0 - 9.2;
const ARRIVE_FROM_X = TERMINAL_DOOR_X - 90;
/** Seconds the city taxi drives on before the loading card, and the arrival drive at the terminal. */
const DEPART_TIME = 3.5;
/** Fares (coins). */
const BUS_FARE = 1;
const AIRPORT_FARE = 10;
const ARRIVE_TIME = 4;

interface Ride {
  id: number;
  kind: 'bus' | 'taxi';
  cabin: Cabin;
  /** Look-around offsets while seated (mouse / right stick). */
  yaw: number;
  pitch: number;
  /** Taxi: the passenger asked to stop. */
  asked: boolean;
  /** Seconds since boarding (don't get off at the stop you got on at). */
  age: number;
}

/**
 * A taxi trip to the airport: the city taxi drives on a little, a loading
 * card covers the long drive, then the taxi pulls up at the terminal curb
 * (seen from the back seat), the door opens and you step out onto the
 * pavement while the taxi drives away.
 */
interface Trip {
  phase: 'departing' | 'travelling' | 'arriving' | 'stopped' | 'leaving';
  time: number;
  taxi: VehicleModel | null;
}

/**
 * Riding public transport as a passenger, in first person: at a bus stop
 * when a bus opens its doors ("E Get on the bus"), or beside a taxi you
 * called by waving at the street ("E Get in the taxi"). You sit near the
 * back and look around while the city rolls by; on the bus press E at a
 * stop to get off, in the taxi press E to ask the driver to pull over, or
 * wave (Q) to be driven all the way to the airport.
 */
export class TransitRide implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly traffic: Traffic;
  private readonly cameraRig: CameraRig;
  private readonly world: WorldGenerator;
  private readonly loading: LoadingScreen;
  /** Coins (fares); set by main. */
  money: Money | null = null;
  private ride: Ride | null = null;
  private trip: Trip | null = null;
  private readonly eye = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private readonly tripPos = new THREE.Vector3();
  private readonly destination: HTMLButtonElement;
  private readonly off: () => void;

  constructor(engine: Engine, player: Player, traffic: Traffic, cameraRig: CameraRig, world: WorldGenerator, loading: LoadingScreen, canWave: () => boolean) {
    this.engine = engine;
    this.player = player;
    this.traffic = traffic;
    this.cameraRig = cameraRig;
    this.world = world;
    this.loading = loading;
    // Waving by a street calls a taxi.
    this.off = engine.events.on('player:wave', ({ position }) => {
      if (this.ride || !canWave() || player.driving) return;
      if (traffic.summonTaxi(position.x, position.z)) engine.events.emit('ui:toast', { icon: 'car', text: 'taxiComing' });
    });
    // In the taxi: a second choice above the "stop here" prompt (tap it, or press the wave key).
    this.destination = el('button', 'taxi-dest', engine.uiRoot);
    this.destination.hidden = true;
    this.destination.addEventListener('click', () => (engine.input.waveRequested = true));
  }

  get riding(): boolean {
    return this.ride !== null;
  }

  update(dt: number): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const input = this.engine.input.snapshot;
    const prompts = this.engine.prompts;
    if (!this.ride) {
      this.showDestination(false);
      const p = this.player;
      const usable = !p.driving && !p.busy && !p.indoors && dt > 0;
      const door = usable ? this.traffic.openDoorNear(p.renderPosition.x, p.renderPosition.z, 4.5) : null;
      prompts.set('ride', door ? t(door.kind === 'bus' ? 'getOnBus' : 'getInTaxi') : null, 'car');
      if (door && input.interactPressed && prompts.isTop('ride')) this.board(door.id, door.kind);
      this.updateLeavingTaxi(dt);
      return;
    }
    const ride = this.ride;
    // After the loading card the trip runs on its own taxi at the airport.
    if (this.trip && this.trip.phase !== 'departing') {
      this.updateTrip(dt, ride);
      return;
    }

    const state = this.traffic.rideState(ride.id);
    if (!state) {
      this.getOff(null);
      return;
    }
    ride.age += dt;
    this.view(ride, state.pos, state.heading, state.speed, dt);
    const door = state.door;
    this.player.saveOverride = { x: door.x, y: door.y, z: door.z, facing: door.facing + Math.PI };

    // What E (and, in a taxi, the wave key) does now.
    if (ride.kind === 'bus') {
      const canLeave = state.dwelling && ride.age > 2;
      prompts.set('ride', canLeave ? t('getOffBus') : t('nextStop'), 'car', !canLeave);
      if (canLeave && input.interactPressed && prompts.isTop('ride')) this.getOff(door);
    } else if (this.trip) {
      // Off to the airport: ride along a moment, then the loading card covers the long drive.
      this.showDestination(false);
      prompts.set('ride', t('taxiToAirport'), 'plane', true);
      this.trip.time -= dt;
      if (this.trip.time <= 0) this.travel(ride);
    } else if (!ride.asked) {
      prompts.set('ride', t('stopTaxi'), 'car');
      const airportFar = Math.hypot(state.pos.x - TERMINAL_DOOR_X, state.pos.z - CURB_Z) > 500;
      this.showDestination(airportFar);
      if (input.interactPressed && prompts.isTop('ride') && ride.age > 1.5) {
        ride.asked = true;
        this.traffic.requestStop(ride.id);
      } else if (airportFar && input.wavePressed && ride.age > 1) {
        this.trip = { phase: 'departing', time: DEPART_TIME, taxi: null };
        this.engine.events.emit('npc:say', { x: state.pos.x, y: state.pos.y + 1.4, z: state.pos.z, kid: false, text: '✈️👍', id: 7777 });
        this.engine.events.emit('ui:toast', { icon: 'plane', text: 'taxiToAirport' });
      }
    } else {
      this.showDestination(false);
      prompts.set('ride', t('taxiStopping'), 'car', true);
      if (state.dwelling) this.getOff(door);
    }
  }

  dispose(): void {
    this.off();
    if (this.ride) this.ride.cabin.root.removeFromParent();
    this.removeTaxi();
    this.destination.remove();
  }

  /** First-person view from the seat of a vehicle at `pos` heading `h`. */
  private view(ride: Ride, pos: THREE.Vector3, h: number, speed: number, dt: number): void {
    const input = this.engine.input.snapshot;
    const sin = Math.sin(h);
    const cos = Math.cos(h);
    const e = ride.cabin.eye;
    this.eye.set(pos.x + e.x * cos + e.z * sin, pos.y + e.y, pos.z - e.x * sin + e.z * cos);
    ride.cabin.root.position.copy(pos);
    ride.cabin.root.rotation.set(0, h, 0);
    this.center.copy(this.eye).setY(this.eye.y - 0.6);
    this.player.rideAt(this.center, h);

    // Look around from the seat, drifting back to "ahead" when you let go.
    if (dt > 0) {
      if (input.lookX !== 0 || input.lookY !== 0) {
        ride.yaw = clamp(ride.yaw - input.lookX, -2.2, 2.2);
        ride.pitch = clamp(ride.pitch - input.lookY * 0.8, -0.5, 0.45);
      } else {
        const k = dampFactor(0.8, dt);
        ride.yaw -= ride.yaw * k;
        ride.pitch -= ride.pitch * k;
      }
    }
    const cam = this.engine.camera;
    cam.position.copy(this.eye);
    // Gentle road bumps.
    cam.position.y += Math.sin(performance.now() / 180) * 0.008 * Math.min(1, speed / 5);
    cam.rotation.set(ride.pitch, h + Math.PI + ride.yaw, 0, 'YXZ');
  }

  private showDestination(show: boolean): void {
    if (show && this.destination.hidden) {
      const device = this.engine.input.device;
      const key = device === 'gamepad' ? this.engine.i18n.t('padLeft') : 'Q';
      this.destination.innerHTML = `${device === 'touch' ? '' : `<kbd>${key}</kbd>`}${icon('plane')}<span></span>`;
      (this.destination.querySelector('span') as HTMLElement).textContent = this.engine.i18n.t('taxiGoAirport');
    }
    this.destination.hidden = !show;
  }

  /** The loading card: leave the city taxi, load the airport, and put us in a taxi rolling up to the terminal. */
  private travel(ride: Ride): void {
    const trip = this.trip;
    if (!trip) return;
    trip.phase = 'travelling';
    void this.loading.run(this.engine.i18n.t('placeAirport'), 'plane', async () => {
      this.traffic.leave(ride.id);
      await this.world.preload(TERMINAL_DOOR_X, CURB_Z);
      const taxi = buildTaxi(this.engine.assets);
      this.engine.scene.add(taxi.root);
      trip.taxi = taxi;
      trip.phase = 'arriving';
      trip.time = 0;
      this.placeArrival(trip, ride, 0);
    }, 1800);
  }

  /** Where the arriving taxi is (eases to a stop at the terminal doors). */
  private placeArrival(trip: Trip, ride: Ride, dt: number): void {
    const u = Math.min(1, trip.time / ARRIVE_TIME);
    const along = 1 - (1 - u) ** 2;
    this.tripPos.set(ARRIVE_FROM_X + (TERMINAL_DOOR_X - ARRIVE_FROM_X) * along, CITY.groundY + 0.03, CURB_Z);
    const speed = ((TERMINAL_DOOR_X - ARRIVE_FROM_X) * 2 * (1 - u)) / ARRIVE_TIME;
    if (trip.taxi) {
      trip.taxi.root.position.copy(this.tripPos);
      trip.taxi.root.rotation.set(0, Math.PI / 2, 0);
      for (const w of trip.taxi.wheels) w.rotation.x += (speed * dt) / trip.taxi.wheelRadius;
      // We're inside: only the cabin is drawn from the back seat.
      trip.taxi.root.visible = trip.phase === 'leaving';
    }
    this.view(ride, this.tripPos, Math.PI / 2, speed, dt);
  }

  private updateTrip(dt: number, ride: Ride): void {
    const trip = this.trip;
    if (!trip || trip.phase === 'travelling') return;
    if (dt <= 0) return;
    trip.time += dt;
    this.engine.prompts.set('ride', this.engine.i18n.t('taxiToAirport'), 'plane', true);
    this.player.saveOverride = { x: TERMINAL_DOOR_X, y: CITY.groundY, z: AIRPORT.terminal.z0 - 4, facing: 0 };
    if (trip.phase === 'arriving') {
      this.placeArrival(trip, ride, dt);
      if (trip.time >= ARRIVE_TIME) {
        trip.phase = 'stopped';
        trip.time = 0;
        const door = { x: TERMINAL_DOOR_X, y: CITY.groundY, z: CURB_Z + 1.3 };
        this.engine.events.emit('transit:doors', { kind: 'taxi', x: door.x, y: door.y + 1, z: door.z, summoned: false });
      }
      return;
    }
    if (trip.phase === 'stopped') {
      this.placeArrival(trip, ride, 0);
      if (trip.time < 0.8) return;
      // Step out on the curb side and walk up to the terminal doors.
      this.ride = null;
      ride.cabin.root.removeFromParent();
      ride.cabin.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.player.saveOverride = null;
      this.player.endRide(new THREE.Vector3(TERMINAL_DOOR_X - 0.4, CITY.groundY + 0.1, CURB_Z + 1.7), 0);
      this.player.walkTo(TERMINAL_DOOR_X, AIRPORT.terminal.z0 - 3.2, 2.5);
      this.cameraRig.setTarget(this.player, true);
      this.engine.prompts.set('ride', null);
      this.engine.events.emit('ride:changed', { kind: null });
      this.engine.events.emit('ui:toast', { icon: 'plane', text: 'welcomeAirport' });
      this.pay(AIRPORT_FARE, 'moneyTaxi');
      trip.phase = 'leaving';
      trip.time = 0;
      if (trip.taxi) trip.taxi.root.visible = true;
    }
  }

  /** After dropping you off, the taxi pulls away and disappears down the road. */
  private updateLeavingTaxi(dt: number): void {
    const trip = this.trip;
    if (!trip || trip.phase !== 'leaving' || dt <= 0) return;
    trip.time += dt;
    if (trip.taxi) {
      const wait = 1.4;
      const t = Math.max(0, trip.time - wait);
      trip.taxi.root.position.x = TERMINAL_DOOR_X + 1.5 * t * t;
      for (const w of trip.taxi.wheels) w.rotation.x += (3 * t * dt) / trip.taxi.wheelRadius;
    }
    if (trip.time > 9) {
      this.removeTaxi();
      this.trip = null;
    }
  }

  private removeTaxi(): void {
    const taxi = this.trip?.taxi;
    if (!taxi) return;
    taxi.root.removeFromParent();
    taxi.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    if (this.trip) this.trip.taxi = null;
  }

  private board(id: number, kind: 'bus' | 'taxi'): void {
    // A new ride: tidy away the last trip's taxi if it's still driving off.
    this.removeTaxi();
    this.trip = null;
    const cabin = kind === 'bus' ? busCabin() : taxiCabin();
    this.engine.scene.add(cabin.root);
    this.ride = { id, kind, cabin, yaw: 0, pitch: 0, asked: false, age: 0 };
    this.traffic.board(id);
    this.player.beginRide();
    this.engine.events.emit('ride:changed', { kind });
  }

  /** Step out onto the curb by the door (or, if the vehicle vanished, where we are). */
  /**
   * Pay the driver. Not enough coins? The driver smiles: "This one's free!"
   * (nobody gets stuck because they're short of money).
   */
  private pay(fare: number, reason: 'moneyBus' | 'moneyTaxi'): void {
    const money = this.money;
    if (!money) return;
    if (money.canAfford(fare)) money.spend(fare, reason);
    else this.engine.events.emit('ui:toast', { icon: 'car', text: 'moneyFreeRide' });
  }

  private getOff(door: { x: number; y: number; z: number; facing: number } | null): void {
    const ride = this.ride;
    if (!ride) return;
    // The fare: a coin on the bus, a little more the longer the taxi ride.
    if (ride.kind === 'bus') this.pay(BUS_FARE, 'moneyBus');
    else this.pay(Math.min(8, Math.max(2, Math.round(2 + ride.age * 0.15))), 'moneyTaxi');
    this.ride = null;
    this.trip = null;
    this.showDestination(false);
    ride.cabin.root.removeFromParent();
    ride.cabin.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.traffic.leave(ride.id);
    const p = this.player.renderPosition;
    const feet = door ? new THREE.Vector3(door.x, door.y, door.z) : new THREE.Vector3(p.x, p.y - CENTER_OFFSET + 0.5, p.z);
    this.player.saveOverride = null;
    this.player.endRide(feet, door ? door.facing + Math.PI : this.player.facing);
    this.cameraRig.setTarget(this.player, true);
    this.engine.prompts.set('ride', null);
    this.engine.events.emit('ride:changed', { kind: null });
  }
}
