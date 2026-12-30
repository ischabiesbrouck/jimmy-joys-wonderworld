import type { Collider, KinematicCharacterController, RigidBody } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { PHYSICS } from '../../config/gameplay';
import type { CameraTarget } from '../../core/CameraRig';
import type { Engine } from '../../core/Engine';
import { clamp, dampFactor, degToRad, wrapAngle } from '../../core/MathUtils';
import type { VehicleModel } from './VehicleModels';

export type VehicleKind = 'car' | 'bike' | 'boat' | 'helicopter' | 'plane';

export interface VehicleSpec {
  kind: VehicleKind;
  /** m/s (ground vehicles: on roads; off-road is slower). */
  maxSpeed: number;
  accel: number;
  brake: number;
  reverseSpeed: number;
  /** rad/s at full steer. */
  turnRate: number;
  /** Collider half extents; the box bottom sits at ground level. */
  half: THREE.Vector3Like;
  /** Extra camera distance and focus height while in this vehicle. */
  cameraDistance: number;
  cameraHeight: number;
  /** Where the rider sits (local), if the rider is visible (bike, boat). */
  seat: THREE.Vector3Like | null;
  /** Visual lean into turns. */
  lean: number;
  /** Share of top speed kept off the road (default 0.55; jeeps do better). */
  offroad?: number;
}

export const VEHICLE_LOOKS = ['sedan', 'hatchback', 'sports', 'jeep', 'van', 'bike', 'boat', 'helicopter', 'plane'] as const;
export interface VehicleLook {
  id: (typeof VEHICLE_LOOKS)[number];
  paint: number;
}

export interface DriveInput {
  throttle: number;
  steer: number;
  /** Space / gamepad A: handbrake on the ground, climb in the air. */
  up: boolean;
  /** Shift / gamepad B: descend in the air. */
  down: boolean;
}

/**
 * Rapier's character controller can return a wild "escape" movement (hundreds of
 * meters) when a step starts overlapping a moving kinematic body, e.g. rear-ending
 * a traffic car at speed. A step can never legitimately move much further than
 * asked (plus a little for autostep and snap-to-ground), so anything more counts
 * as blocked: no movement, and the caller sees a soft bump.
 */
export function safeMovement(moved: THREE.Vector3Like, desired: THREE.Vector3Like): THREE.Vector3Like {
  return sane(moved, desired) ? moved : { x: 0, y: 0, z: 0 };
}

function sane(moved: THREE.Vector3Like, desired: THREE.Vector3Like): boolean {
  const len = Math.hypot(moved.x, moved.y, moved.z);
  return Number.isFinite(len) && len <= Math.hypot(desired.x, desired.y, desired.z) + 1;
}

/**
 * One character-controller step, safely: if the answer is wild (see
 * `safeMovement`), try once more ignoring moving bodies (traffic, people) so
 * an overlap with them can't trap the mover; if that fails too, stay put.
 */
export function moveSafely(controller: KinematicCharacterController, collider: Collider, desired: THREE.Vector3Like): THREE.Vector3Like {
  controller.computeColliderMovement(collider, desired);
  const moved = controller.computedMovement();
  if (sane(moved, desired)) return moved;
  controller.computeColliderMovement(collider, desired, undefined, undefined, (c) => !(c.parent()?.isKinematic() ?? false));
  return safeMovement(controller.computedMovement(), desired);
}

/** What vehicles need to know about the world. */
export interface VehicleWorld {
  surface(x: number, z: number): 'road' | 'offroad';
  heightAt(x: number, z: number): number;
  readonly waterLevel: number;
}

/**
 * Base vehicle: a kinematic box moved by Rapier's character controller (so
 * it glides along walls, climbs curbs and can never flip), with soft
 * "boing" bumps instead of crashes. Subclasses override `simulate` for
 * boats and aircraft; this class implements forgiving ground handling.
 */
export class Vehicle implements CameraTarget {
  readonly spec: VehicleSpec;
  readonly model: VehicleModel;
  readonly collider: Collider;
  readonly velocity = new THREE.Vector3();
  readonly renderPosition = new THREE.Vector3();
  facing: number;
  /** Signed forward speed (m/s). */
  speed = 0;
  steer = 0;
  occupied = false;
  /** Which model it is and its colour (so a friend's game can draw the same one). */
  look: VehicleLook | null = null;
  /** A friend is driving it: it isn't where it was parked. */
  private lent = false;
  /** Doors: where they're heading (0 shut, 1 open) and how far they are. */
  private doorTarget = 0;
  private doorAmount = 0;
  private doorSide: 1 | -1 = 1;
  onBump: ((position: THREE.Vector3, strength: number) => void) | null = null;
  /** 1 = like new … 0 = broken down. Crashes while someone drives wear it down; garages fix it. */
  health = 1;
  /** Called when a crash takes health off (amount lost). */
  onDamage: ((amount: number) => void) | null = null;

  protected readonly engine: Engine;
  protected readonly world: VehicleWorld;
  protected readonly body: RigidBody;
  protected readonly controller: KinematicCharacterController;
  protected readonly prev = new THREE.Vector3();
  protected readonly curr = new THREE.Vector3();
  protected prevFacing: number;
  protected vy = 0;
  protected grounded = false;
  protected pitch = 0;
  protected roll = 0;
  /** Rotor/propeller speed 0..1. */
  protected power = 0;
  private bumpCooldown = 0;
  private readonly quat = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly desired = new THREE.Vector3();
  /** The headlamps' light on the road: only while someone drives. */
  private readonly beams: THREE.Object3D[] = [];

  constructor(engine: Engine, spec: VehicleSpec, model: VehicleModel, feet: THREE.Vector3, facing: number, world: VehicleWorld) {
    this.engine = engine;
    this.spec = spec;
    this.model = model;
    this.world = world;
    this.facing = facing;
    this.prevFacing = facing;
    const { R, world: physics } = engine.physics;
    this.curr.set(feet.x, feet.y + spec.half.y + 0.02, feet.z);
    this.prev.copy(this.curr);
    this.renderPosition.copy(this.curr);
    this.body = physics.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(this.curr.x, this.curr.y, this.curr.z)
        .setRotation(this.quat.setFromAxisAngle(this.up, facing)),
    );
    this.collider = physics.createCollider(R.ColliderDesc.cuboid(spec.half.x, spec.half.y, spec.half.z), this.body);
    this.controller = physics.createCharacterController(0.04);
    this.controller.enableAutostep(0.35, 0.3, false);
    this.controller.enableSnapToGround(0.5);
    this.controller.setMaxSlopeClimbAngle(degToRad(40));
    this.controller.setSlideEnabled(true);
    model.root.traverse((n) => {
      if (n instanceof THREE.Mesh && n.material === engine.assets.headlightMaterial()) this.beams.push(n);
    });
    engine.scene.add(model.root);
    this.update(0, 1);
  }

  get cameraDistance(): number {
    return this.spec.cameraDistance;
  }

  get cameraHeight(): number {
    return this.spec.cameraHeight;
  }

  /** Feet (ground contact) position. */
  get groundPosition(): THREE.Vector3 {
    return this.curr.clone().setY(this.curr.y - this.spec.half.y);
  }

  /** Whether this vehicle needs simulating this step. */
  get active(): boolean {
    return this.occupied || Math.abs(this.speed) > 0.05 || !this.grounded || this.power > 0.01;
  }

  /** May the rider step out now? (Aircraft must be on the ground.) */
  get canExit(): boolean {
    return Math.abs(this.speed) < 4;
  }

  fixedUpdate(dt: number, input: DriveInput | null): void {
    this.prev.copy(this.curr);
    this.prevFacing = this.facing;
    if (!this.active) return;
    this.steer += ((input?.steer ?? 0) - this.steer) * dampFactor(8, dt);
    this.simulate(dt, input);
    this.body.setNextKinematicTranslation(this.curr);
    this.body.setNextKinematicRotation(this.quat.setFromAxisAngle(this.up, this.facing));
    // Last resort: back onto the ground right here (never a fixed height somewhere else).
    if (this.curr.y < -40) {
      this.curr.y = Math.max(this.world.heightAt(this.curr.x, this.curr.z), this.world.waterLevel) + this.spec.half.y + 0.5;
      this.vy = 0;
      this.body.setTranslation(this.curr, true);
    }
  }

  update(dt: number, alpha: number): void {
    this.renderPosition.lerpVectors(this.prev, this.curr, alpha);
    const yaw = this.prevFacing + wrapAngle(this.facing - this.prevFacing) * alpha;
    const root = this.model.root;
    root.position.set(this.renderPosition.x, this.renderPosition.y - this.spec.half.y, this.renderPosition.z);
    for (const beam of this.beams) beam.visible = this.occupied;
    if (dt > 0) this.tilt(dt);
    // A damaged car sits a little crooked.
    root.rotation.set(this.pitch, yaw, this.roll + (1 - this.health) * 0.05, 'YXZ');
    const spin = (this.speed * dt) / this.model.wheelRadius;
    for (const w of this.model.wheels) w.rotation.x += spin;
    const crank = this.model.crank;
    if (crank) {
      // A comfortable gear: the pedals turn slower than the wheels (and stand still rolling backwards).
      crank.node.rotation.x = (crank.node.rotation.x + Math.max(0, spin) * 0.3) % (Math.PI * 2);
      for (const p of crank.pedals) p.rotation.x = -crank.node.rotation.x;
    }
    for (const p of this.model.frontPivots) p.rotation.y = -this.steer * 0.45;
    for (const r of this.model.rotors) r.node.rotation[r.axis] += r.speed * this.power * dt;
    const doors = this.model.doors;
    if (doors && dt > 0 && this.doorAmount !== this.doorTarget) {
      // Opening is a quick swing; closing slows near the end, then a little bounce into the latch.
      const step = dt / (this.doorTarget > this.doorAmount ? 0.32 : 0.4);
      this.doorAmount = this.doorTarget > this.doorAmount ? Math.min(this.doorTarget, this.doorAmount + step) : Math.max(this.doorTarget, this.doorAmount - step);
      const u = this.doorAmount;
      const eased = this.doorTarget > 0 ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u);
      for (const d of doors) d.node.rotation.y = d.side === this.doorSide ? d.open * eased : 0;
    }
  }

  /** Swing the door on one side (+1 = +X, −1 = −X) open (getting in or out), or shut again. */
  setDoors(open: boolean, side: 1 | -1 = this.doorSide): void {
    if (open && side !== this.doorSide && this.doorAmount > 0) {
      // The other door is still open: shut it at once (rare: both sides in a moment).
      for (const d of this.model.doors ?? []) d.node.rotation.y = 0;
      this.doorAmount = 0;
    }
    if (open) this.doorSide = side;
    this.doorTarget = open ? 1 : 0;
  }

  /** Has the car got doors that open? */
  get hasDoors(): boolean {
    return (this.model.doors?.length ?? 0) > 0;
  }

  forward(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
  }

  /** World position of the rider's seat (for a visible rider). */
  seatPosition(out: THREE.Vector3): THREE.Vector3 {
    const s = this.spec.seat ?? { x: 0, y: 0, z: 0 };
    out.set(s.x, s.y, s.z).applyEuler(this.model.root.rotation).add(this.model.root.position);
    return out;
  }

  setVisible(visible: boolean): void {
    this.model.root.visible = visible;
  }

  get isLent(): boolean {
    return this.lent;
  }

  /** A friend drives off in it. */
  lend(): void {
    this.lent = true;
    this.speed = 0;
    this.collider.setEnabled(false);
    this.setVisible(false);
  }

  /** The friend got out: from now on it's parked here. */
  giveBack(ground: THREE.Vector3Like, facing: number): void {
    this.lent = false;
    this.collider.setEnabled(true);
    this.place(ground, facing);
  }

  /** Put it down somewhere else, standing still. */
  place(ground: THREE.Vector3Like, facing: number): void {
    this.curr.set(ground.x, ground.y + this.spec.half.y + 0.02, ground.z);
    this.prev.copy(this.curr);
    this.renderPosition.copy(this.curr);
    this.facing = this.prevFacing = facing;
    this.speed = this.steer = this.vy = 0;
    this.grounded = false;
    this.body.setTranslation(this.curr, true);
    this.body.setRotation(this.quat.setFromAxisAngle(this.up, facing), true);
  }

  dispose(): void {
    const physics = this.engine.physics.world;
    physics.removeCharacterController(this.controller);
    physics.removeRigidBody(this.body);
    this.model.root.removeFromParent();
    this.model.root.traverse((n) => {
      if (n instanceof THREE.Mesh) n.geometry.dispose();
    });
  }

  /** Ground handling: throttle/brake/reverse, speed-dependent steering, gravity. */
  protected simulate(dt: number, input: DriveInput | null): void {
    const s = this.spec;
    // A badly damaged car limps along; a broken one won't go at all.
    const wear = this.health <= 0 ? 0 : this.health < 0.35 ? 0.6 : 1;
    const top = s.maxSpeed * wear * (this.world.surface(this.curr.x, this.curr.z) === 'road' ? 1 : s.offroad ?? 0.55);
    this.applyThrottle(dt, this.health <= 0 ? 0 : input?.throttle ?? 0, top);
    if (this.health < 0.35 && this.health > 0 && Math.abs(this.speed) > 3) this.steer += Math.sin(performance.now() / 160) * 0.15;
    if (input?.up) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), s.brake * dt);
    const grip = clamp(Math.abs(this.speed) / 4, 0, 1) * (1 - 0.35 * Math.min(1, Math.abs(this.speed) / s.maxSpeed));
    this.facing -= this.steer * s.turnRate * grip * Math.sign(this.speed) * dt;
    this.vy = this.grounded ? -2 : Math.max(this.vy - PHYSICS.gravity * dt, -30);
    this.move(dt, this.speed, this.vy);
    if (this.grounded) this.vy = 0;
    // Never sink into the ground: a missed physics contact (seams in the terrain collider at speed)
    // must not drop the car through the world. Bridges, piers and ramps are above the terrain anyway.
    const ground = this.world.heightAt(this.curr.x, this.curr.z);
    if (this.curr.y - s.half.y < ground - 0.2) {
      this.curr.y = ground + s.half.y + 0.02;
      this.vy = 0;
      this.grounded = true;
    }
  }

  /** Accelerate toward `top` with throttle, brake when reversing direction, coast otherwise. */
  protected applyThrottle(dt: number, throttle: number, top: number): void {
    const s = this.spec;
    if (throttle > 0.05) this.speed += (this.speed < -0.2 ? s.brake : s.accel) * throttle * dt;
    else if (throttle < -0.05) this.speed -= (this.speed > 0.2 ? s.brake : s.accel * 0.6) * -throttle * dt;
    else this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), (1.2 + Math.abs(this.speed) * 0.2) * dt);
    if (this.speed > top) this.speed = Math.max(top, this.speed - s.brake * 0.5 * dt);
    this.speed = clamp(this.speed, -s.reverseSpeed, s.maxSpeed);
  }

  /** Move along the facing with forward `speed` and vertical `vy`; soft bump if blocked. Returns true if bumped. */
  protected move(dt: number, speed: number, vy: number): boolean {
    this.velocity.set(Math.sin(this.facing) * speed, vy, Math.cos(this.facing) * speed);
    this.desired.copy(this.velocity).multiplyScalar(dt);
    const moved = moveSafely(this.controller, this.collider, this.desired);
    this.curr.x += moved.x;
    this.curr.y += moved.y;
    this.curr.z += moved.z;
    this.grounded = this.controller.computedGrounded();

    this.bumpCooldown -= dt;
    const wanted = Math.hypot(this.desired.x, this.desired.z);
    const got = Math.hypot(moved.x, moved.z);
    if (Math.abs(speed) > 3 && wanted > 1e-4 && got < wanted * 0.4) {
      if (this.bumpCooldown <= 0) {
        this.onBump?.(this.renderPosition.clone().addScaledVector(this.forward(), this.spec.half.z), Math.abs(speed));
        this.bumpCooldown = 0.6;
        // Crashing hurts the car (only when someone drives it; parked cars don't wear out).
        const loss = this.occupied && this.spec.kind === 'car' ? clamp((Math.abs(speed) - 4) / 45, 0, 0.3) : 0;
        if (loss > 0) {
          this.health = Math.max(0, this.health - loss);
          this.onDamage?.(loss);
        }
      }
      this.speed = -this.speed * 0.25;
      return true;
    }
    return false;
  }

  /** Never below the terrain, even where physics hasn't streamed in yet (fast flight). Returns true if lifted. */
  protected clampAboveGround(ground: number): boolean {
    if (this.curr.y - this.spec.half.y >= ground) return false;
    this.curr.y = ground + this.spec.half.y;
    return true;
  }

  /** Ground vehicles tilt with the slope (two rays) and lean into turns. */
  protected tilt(dt: number): void {
    const f = this.forward();
    const hz = this.spec.half.z * 0.8;
    const front = this.groundHeight(this.renderPosition.x + f.x * hz, this.renderPosition.z + f.z * hz);
    const back = this.groundHeight(this.renderPosition.x - f.x * hz, this.renderPosition.z - f.z * hz);
    if (front !== null && back !== null) this.settle(Math.min(front, back));
    const targetPitch = front !== null && back !== null ? clamp(Math.atan2(back - front, hz * 2), -0.4, 0.4) : 0;
    this.pitch += (targetPitch - this.pitch) * dampFactor(10, dt);
    const turn = this.steer * Math.min(1, Math.abs(this.speed) / this.spec.maxSpeed);
    this.roll += (-turn * this.spec.lean - this.roll) * dampFactor(6, dt);
  }

  /**
   * The bare terrain is solid a moment before the pavement on top of it: a parked bike or car that sank
   * through in that moment is put back on top.
   */
  private settle(ground: number): void {
    const sunk = ground - (this.curr.y - this.spec.half.y);
    if (this.occupied || Math.abs(this.speed) > 0.05 || sunk < 0.03 || sunk > 0.5) return;
    this.curr.y += sunk + 0.02;
    this.prev.y = this.curr.y;
    this.vy = 0;
    this.body.setTranslation(this.curr, true);
  }

  private groundHeight(x: number, z: number): number | null {
    const hit = this.engine.physics.raycast(new THREE.Vector3(x, this.renderPosition.y + 1.5, z), new THREE.Vector3(0, -1, 0), 4, this.collider);
    return hit ? hit.point.y : null;
  }
}
