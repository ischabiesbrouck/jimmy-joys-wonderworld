import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CAMERA } from '../config/gameplay';
import type { Engine, GameSystem } from './Engine';
import { clamp, damp, dampAngle, dampFactor, isFiniteNumber, wrapAngle } from './MathUtils';
import type { SaveProvider } from './SaveSystem';
import type { WorldQuery } from './WorldQuery';

/** What the camera follows: the player on foot, or the vehicle they drive. */
export interface CameraTarget {
  readonly renderPosition: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly facing: number;
  readonly collider: Collider;
  /** Extra distance (m) added to the chosen zoom (vehicles are bigger). */
  readonly cameraDistance?: number;
  /** Focus height above `renderPosition` (defaults to head height on foot). */
  readonly cameraHeight?: number;
  /** 0..1: widen the view and pull back for a sense of speed (sprinting, gliding). */
  readonly cameraBoost?: number;
  /** Swing in behind the target quickly (like in a vehicle). */
  readonly cameraFollowFast?: boolean;
  /** Stay at least this far above the ground (m): downhill, the slope behind you would fill the picture. */
  readonly cameraClearance?: number;
  /** Always seen from outside, even in first-person mode (watching your plane fly). */
  readonly cameraThirdPersonOnly?: boolean;
}

/** Anything that steers relative to the camera reads its yaw through this. */
export interface CameraYawSource {
  readonly yaw: number;
  /** Seeing through the explorer's own eyes. */
  readonly firstPerson?: boolean;
}

/** Where the eyes are for a target in first person (world position); false if it has none. */
export type EyeSource = (target: CameraTarget, out: THREE.Vector3) => boolean;

/**
 * Third-person orbit camera: smooth follow, collision-aware (never clips
 * through walls), adjustable distance, and a gentle auto-align behind the
 * player when the child isn't steering the camera themselves.
 */
export class CameraRig implements GameSystem, CameraYawSource {
  yaw = 0;
  pitch: number = CAMERA.defaultPitch;
  distance: number = CAMERA.defaultDistance;
  /** First person: the camera sits in the explorer's eyes (C, the 👁️ button, or zooming all the way in). */
  firstPerson = false;
  /** Supplies the eye position in first person (set by the first-person view system). */
  eyeSource: EyeSource | null = null;

  private target: CameraTarget | null = null;
  /** Third-person pitch to return to when leaving first person. */
  private thirdPitch: number = CAMERA.defaultPitch;
  /** Zooming in past the closest distance (or out in first person) builds up before switching. */
  private zoomPush = 0;
  private lastFacing = 0;
  private lastTarget: CameraTarget | null = null;
  private readonly eye = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private eyeY = Number.NaN;
  private world: WorldQuery | null = null;
  private currentDistance: number = CAMERA.defaultDistance;
  private sinceLook = 0;
  private hasFocus = false;
  private boost = 0;
  private readonly focus = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly engine: Engine;

  constructor(engine: Engine) {
    this.engine = engine;
  }

  setWorld(world: WorldQuery): void {
    this.world = world;
  }

  /** Follow a new target. `snap` jumps behind it; otherwise the camera glides over. */
  setTarget(target: CameraTarget, snap = true): void {
    this.target = target;
    if (snap) {
      this.yaw = target.facing + Math.PI;
      this.hasFocus = false;
    }
  }

  /** What the camera follows right now. */
  get current(): CameraTarget | null {
    return this.target;
  }

  /** Is the camera in someone's eyes right now (first person, and the target allows it)? */
  get inEyes(): boolean {
    return this.target !== null && this.seesFirstPerson(this.target);
  }

  /** Switch between first and third person. */
  setFirstPerson(on: boolean): void {
    if (on === this.firstPerson) return;
    this.firstPerson = on;
    this.zoomPush = 0;
    this.eyeY = Number.NaN;
    if (on) {
      this.thirdPitch = this.pitch;
      this.pitch = 0.05;
    } else {
      this.pitch = this.thirdPitch;
      this.distance = Math.max(this.distance, CAMERA.minDistance);
      this.currentDistance = this.distance;
      this.hasFocus = false;
    }
    const camera = this.engine.camera;
    camera.near = on ? CAMERA.fpNear : CAMERA.near;
    camera.updateProjectionMatrix();
    this.engine.events.emit('camera:mode', { firstPerson: on });
  }

  /** First person applies to this target right now (not while watching your plane from outside). */
  private seesFirstPerson(target: CameraTarget): boolean {
    return this.firstPerson && !target.cameraThirdPersonOnly;
  }

  update(dt: number): void {
    const target = this.target;
    if (!target) return;

    if (dt > 0 && this.engine.input.snapshot.cameraPressed) this.setFirstPerson(!this.firstPerson);
    if (this.seesFirstPerson(target)) {
      this.updateFirstPerson(dt, target);
      return;
    }
    this.lastTarget = null;

    if (dt > 0) this.applyInput(dt, target);

    // Smoothly follow a point at head height; vertical follow is softer to hide jump bob.
    this.goal.copy(target.renderPosition);
    this.goal.y += target.cameraHeight ?? CAMERA.focusHeight;
    // Speed feel: ease the boost in and out, then widen the lens and back off a little.
    if (dt > 0) this.boost = damp(this.boost, target.cameraBoost ?? 0, 2, dt);
    const distance = this.distance + (target.cameraDistance ?? 0) + this.boost * 3.5;
    const camera = this.engine.camera;
    const fov = CAMERA.fov + this.boost * 11;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (!this.hasFocus) {
      this.focus.copy(this.goal);
      this.hasFocus = true;
    } else {
      const k = dampFactor(CAMERA.followSharpness, dt);
      const kY = dampFactor(CAMERA.followSharpness * 0.6, dt);
      this.focus.x += (this.goal.x - this.focus.x) * k;
      this.focus.z += (this.goal.z - this.focus.z) * k;
      this.focus.y += (this.goal.y - this.focus.y) * kY;
    }

    // Direction from focus to camera.
    const cosPitch = Math.cos(this.pitch);
    this.dir.set(Math.sin(this.yaw) * cosPitch, Math.sin(this.pitch), Math.cos(this.yaw) * cosPitch);

    // Collision: pull in instantly when blocked, ease back out when clear.
    const hit = this.engine.physics.raycast(
      this.focus,
      this.dir,
      distance + CAMERA.collisionPadding,
      target.collider,
    );
    const allowed = hit
      ? Math.max(hit.distance - CAMERA.collisionPadding, CAMERA.minCollisionDistance)
      : distance;
    this.currentDistance =
      allowed < this.currentDistance || dt === 0 ? allowed : damp(this.currentDistance, allowed, 3, dt);

    camera.position.copy(this.focus).addScaledVector(this.dir, this.currentDistance);
    // Never dip below the terrain, or under the water surface while the focus is above it.
    if (this.world) {
      let minY = this.world.heightAt(camera.position.x, camera.position.z) + (target.cameraClearance ?? 0.4);
      if (this.focus.y > this.world.waterLevel) minY = Math.max(minY, this.world.waterLevel + 0.35);
      if (camera.position.y < minY) camera.position.y = minY;
    }
    camera.lookAt(this.focus);

    this.engine.followLight(target.renderPosition);
  }

  /**
   * First person: the camera sits in the eyes (from the eye source: the
   * explorer's head, or the driver's seat), looking where the mouse or stick
   * points. On foot the view is free and the body turns with it; in a vehicle
   * or on a ride the view turns along with it and drifts back to the road
   * ahead when you stop looking around.
   */
  private updateFirstPerson(dt: number, target: CameraTarget): void {
    const input = this.engine.input.snapshot;
    const riding = target.cameraDistance !== undefined;
    // Where the view rests while riding: a little down on a bike (handlebars in view), nearly level in a car.
    const restPitch = (target.cameraDistance ?? 1) < 1 ? 0.3 : 0.08;
    if (target !== this.lastTarget) {
      // Getting into a vehicle or onto a ride: look straight ahead.
      if (riding && this.lastTarget) {
        this.yaw = target.facing + Math.PI;
        this.pitch = restPitch;
      }
      this.lastTarget = target;
      this.lastFacing = target.facing;
      this.eyeY = Number.NaN;
    }
    if (dt > 0) {
      // Turn along with the vehicle or ride.
      if (riding) this.yaw += wrapAngle(target.facing - this.lastFacing);
      if (input.lookX !== 0 || input.lookY !== 0) {
        this.yaw -= input.lookX;
        this.pitch = clamp(this.pitch + input.lookY, CAMERA.fpMinPitch, CAMERA.fpMaxPitch);
        this.sinceLook = 0;
      } else {
        this.sinceLook += dt;
      }
      // Driving: after a moment the view settles back on the road ahead.
      if (riding && this.sinceLook > 1.6) {
        this.yaw = dampAngle(this.yaw, target.facing + Math.PI, 2, dt);
        this.pitch = damp(this.pitch, restPitch, 2, dt);
      }
      // Zooming out (wheel, - key, shoulder buttons) goes back to third person.
      if (input.zoom > 0) {
        this.zoomPush += input.zoom;
        if (this.zoomPush > 0.35) {
          this.distance = CAMERA.minDistance;
          this.setFirstPerson(false);
          return;
        }
      } else if (input.zoom < 0) this.zoomPush = 0;
    }
    this.lastFacing = target.facing;

    const camera = this.engine.camera;
    if (dt > 0) this.boost = damp(this.boost, target.cameraBoost ?? 0, 2, dt);
    const fov = CAMERA.fpFov + this.boost * 9;
    if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== CAMERA.fpNear) {
      camera.fov = fov;
      camera.near = CAMERA.fpNear;
      camera.updateProjectionMatrix();
    }
    const eye = this.eye;
    if (!this.eyeSource?.(target, eye)) eye.copy(target.renderPosition).setY(target.renderPosition.y + (target.cameraHeight ?? CAMERA.focusHeight));
    // Soften the up-and-down of each footstep a little (the head still bobs, just not jarringly).
    this.eyeY = Number.isNaN(this.eyeY) || dt === 0 ? eye.y : this.eyeY + (eye.y - this.eyeY) * dampFactor(riding ? 40 : 22, dt);
    eye.y = this.eyeY;
    // Never look out from under the ground or the water.
    if (this.world) {
      eye.y = Math.max(eye.y, this.world.heightAt(eye.x, eye.z) + 0.12);
      if (target.renderPosition.y > this.world.waterLevel - 0.6) eye.y = Math.max(eye.y, this.world.waterLevel + 0.08);
    }
    camera.position.copy(eye);
    const cosPitch = Math.cos(this.pitch);
    this.lookAt.set(-Math.sin(this.yaw) * cosPitch, -Math.sin(this.pitch), -Math.cos(this.yaw) * cosPitch).add(eye);
    camera.lookAt(this.lookAt);
    // Keep third person ready to take over smoothly.
    this.focus.copy(target.renderPosition).setY(target.renderPosition.y + (target.cameraHeight ?? CAMERA.focusHeight));
    this.engine.followLight(target.renderPosition);
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ distance: this.distance, pitch: this.firstPerson ? this.thirdPitch : this.pitch, firstPerson: this.firstPerson }),
      apply: (data) => {
        if (typeof data !== 'object' || data === null) return;
        const d = data as Record<string, unknown>;
        if (isFiniteNumber(d.distance)) {
          this.distance = clamp(d.distance, CAMERA.minDistance, CAMERA.maxDistance);
          this.currentDistance = this.distance;
        }
        if (isFiniteNumber(d.pitch)) this.pitch = clamp(d.pitch, CAMERA.minPitch, CAMERA.maxPitch);
        if (d.firstPerson === true) this.setFirstPerson(true);
      },
    };
  }

  private applyInput(dt: number, target: CameraTarget): void {
    const input = this.engine.input.snapshot;
    if (input.lookX !== 0 || input.lookY !== 0) {
      this.yaw -= input.lookX;
      this.pitch = clamp(this.pitch + input.lookY, CAMERA.minPitch, CAMERA.maxPitch);
      this.sinceLook = 0;
    } else {
      this.sinceLook += dt;
    }
    if (input.zoom !== 0) {
      // Already as close as it goes and still zooming in: step into the explorer's eyes.
      if (input.zoom < 0 && this.distance <= CAMERA.minDistance + 1e-3) {
        this.zoomPush -= input.zoom;
        if (this.zoomPush > 0.35) {
          this.setFirstPerson(true);
          return;
        }
      } else this.zoomPush = 0;
      this.distance = clamp(this.distance + input.zoom, CAMERA.minDistance, CAMERA.maxDistance);
    }
    // Gentle auto-follow: after a pause in manual camera control, drift behind the player.
    // (Vehicles: sooner and firmer, so the road ahead stays in view.)
    const speed = Math.hypot(target.velocity.x, target.velocity.z);
    const inVehicle = target.cameraDistance !== undefined || target.cameraFollowFast === true;
    const delay = inVehicle ? 0.8 : CAMERA.autoAlignDelay;
    if (this.sinceLook > delay && speed > 1.5 && (inVehicle || this.engine.input.controls.choices.follow)) {
      const sharpness = inVehicle ? 2.5 : CAMERA.autoAlignSharpness;
      this.yaw = dampAngle(this.yaw, target.facing + Math.PI, sharpness, dt);
    }
  }
}
