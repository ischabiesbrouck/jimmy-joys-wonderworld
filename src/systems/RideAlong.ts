import * as THREE from 'three';
import type { CameraRig } from '../core/CameraRig';
import type { Engine } from '../core/Engine';
import type { Player } from '../entities/Player';
import type { DrivenVehicle, RemotePlayer } from '../entities/RemotePlayer';
import { passengerSeats, vehicleSpec } from '../entities/vehicles/VehicleManager';
import type { WorldGenerator } from '../world/WorldGenerator';

/** How close to a friend's car you have to stand (m from its middle, on top of half its length). */
const REACH = 2.4;
/** Slower than this you can get in or out. */
const CALM = 3;

type Lift = DrivenVehicle & { speed: number };

/**
 * Riding along with a friend who drives: stand next to their car, press E and
 * you sit beside them. You go wherever their car goes; the camera follows as if
 * you drove yourself. When the car is gone (they got out, or left the game) you
 * stand beside the spot where it was.
 */
export class RideAlong {
  /** Your own number in the game. */
  me = 0;
  /** Whose car you're in, and on which seat. */
  riding: { id: number; seat: number } | null = null;

  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly friends: ReadonlyMap<number, RemotePlayer>;
  private readonly nameOf: (f: RemotePlayer) => string;
  private readonly target = {
    renderPosition: new THREE.Vector3(), velocity: new THREE.Vector3(), facing: 0,
    collider: null as unknown as Player['collider'], cameraDistance: 4, cameraHeight: 1.4, cameraFollowFast: false,
  };
  private readonly last = { position: new THREE.Vector3(), facing: 0, halfWidth: 1 };
  private readonly at = new THREE.Vector3();
  private readonly euler = new THREE.Euler();
  private readonly ahead = new THREE.Vector3();

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig, friends: ReadonlyMap<number, RemotePlayer>, nameOf: (f: RemotePlayer) => string) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cameraRig = cameraRig;
    this.friends = friends;
    this.nameOf = nameOf;
    this.target.collider = player.collider;
  }

  update(dt: number): void {
    if (this.riding) this.ride(dt);
    else if (this.friends.size > 0) this.offer(dt);
    else this.engine.prompts.set('lift', null);
  }

  /** Somebody else in that car already sits there (when two sit down at once, the lowest number keeps the seat). */
  private taken(car: number, seat: number, sitting: boolean): boolean {
    for (const [id, f] of this.friends) {
      if (f.state?.rider === car && f.state.seat === seat && (!sitting || id < this.me)) return true;
    }
    return false;
  }

  private freeSeat(car: number, v: Lift): number {
    return passengerSeats(v.id, v.model).findIndex((_, i) => !this.taken(car, i, false));
  }

  private offer(dt: number): void {
    const { player, engine } = this;
    let best: { id: number; seat: number; f: RemotePlayer; d: number } | null = null;
    if (!player.driving && !player.busy && !player.actions.seat && !player.indoors) {
      for (const [id, f] of this.friends) {
        const v = f.vehicle;
        if (!v || !v.model.root.visible || Math.abs(v.speed) > CALM) continue;
        const d = v.model.root.position.distanceTo(player.renderPosition) - vehicleSpec(v.id).half.z;
        const seat = d < REACH ? this.freeSeat(id, v) : -1;
        if (seat >= 0 && d < (best?.d ?? Infinity)) best = { id, seat, f, d };
      }
    }
    engine.prompts.set('lift', best ? `${engine.i18n.t('liftGetIn')} ${this.nameOf(best.f)}` : null, 'car');
    if (!best || dt === 0 || !engine.input.snapshot.interactPressed || !engine.prompts.isTop('lift')) return;
    this.riding = { id: best.id, seat: best.seat };
    player.beginRide();
    engine.events.emit('vehicle:door', best.f.vehicle!.model.root.position);
    const spec = vehicleSpec(best.f.vehicle!.id);
    this.target.cameraDistance = spec.cameraDistance;
    this.target.cameraHeight = spec.cameraHeight;
    this.target.cameraFollowFast = spec.kind === 'plane';
    this.follow(0, best.f.vehicle!);
    this.cameraRig.setTarget(this.target, false);
  }

  private ride(dt: number): void {
    const r = this.riding!;
    const { engine } = this;
    const v = this.friends.get(r.id)?.vehicle;
    if (!v) {
      this.leave();
      return;
    }
    if (this.taken(r.id, r.seat, true)) {
      r.seat = this.freeSeat(r.id, v);
      if (r.seat < 0) {
        this.leave();
        return;
      }
    }
    if (!engine.states.is('paused')) this.follow(dt, v);
    const low = this.last.position.y - Math.max(this.world.heightAt(this.last.position.x, this.last.position.z), this.world.waterLevel) < 2.5;
    const calm = Math.abs(v.speed) < CALM && low;
    engine.prompts.set('lift', engine.i18n.t(calm ? 'getOut' : 'liftRiding'), 'car', !calm);
    if (calm && dt > 0 && engine.input.snapshot.interactPressed && engine.prompts.isTop('lift')) this.leave();
  }

  /** You on your seat, in the car as it's drawn this frame. */
  private follow(dt: number, v: DrivenVehicle): void {
    const { root, driverScale } = v.model;
    const seat = passengerSeats(v.id, v.model)[this.riding!.seat];
    if (!seat) return;
    const { player, target, last } = this;
    const spec = vehicleSpec(v.id);
    this.at.set(seat.at.x, seat.at.y, seat.at.z).applyQuaternion(root.quaternion).add(root.position);
    player.poseRide(dt, this.at, this.euler.setFromQuaternion(root.quaternion), false);
    player.mesh.scale.setScalar(driverScale ?? 1);
    if (seat.hidden) player.mesh.visible = false;
    this.ahead.set(0, 0, 1).applyQuaternion(root.quaternion);
    this.at.copy(root.position).y += spec.half.y;
    if (dt > 0) target.velocity.subVectors(this.at, target.renderPosition).divideScalar(dt);
    target.renderPosition.copy(this.at);
    target.facing = player.facing = Math.atan2(this.ahead.x, this.ahead.z);
    last.position.copy(root.position);
    last.facing = target.facing;
    last.halfWidth = spec.half.x;
  }

  /** Stand beside the car: on the passenger's side, else the other one, else behind it. */
  leave(): void {
    if (!this.riding) return;
    this.riding = null;
    this.engine.prompts.set('lift', null);
    const { position: p, facing: f, halfWidth } = this.last;
    const reach = halfWidth + 0.9;
    const sides: Array<[number, number]> = [[-Math.cos(f) * reach, Math.sin(f) * reach], [Math.cos(f) * reach, -Math.sin(f) * reach], [-Math.sin(f) * 3.4, -Math.cos(f) * 3.4]];
    const feet = p.clone();
    for (const [dx, dz] of sides) {
      const [x, z] = [p.x + dx, p.z + dz];
      const hit = this.engine.physics.raycast(new THREE.Vector3(x, p.y + 2, z), new THREE.Vector3(0, -1, 0), 200, this.player.collider);
      const y = Math.max(hit ? hit.point.y : this.world.heightAt(x, z), this.world.waterLevel - 1.1);
      if (this.world.city.isInsideSolid(x, y + 0.9, z)) continue;
      feet.set(x, y, z);
      break;
    }
    this.player.mesh.scale.setScalar(1);
    this.player.endRide(feet, f);
    this.cameraRig.setTarget(this.player, false);
    this.engine.events.emit('vehicle:door', p);
  }
}
