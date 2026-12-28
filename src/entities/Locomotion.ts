import type * as THREE from 'three';
import { PLAYER } from '../config/gameplay';

export interface StepResult {
  /** Sliding to a stop after reversing at speed. */
  skidding: boolean;
  /** In a full sprint. */
  sprinting: boolean;
}

/**
 * Horizontal movement on foot: accelerate toward the wished velocity, brake
 * harder than you speed up, break into a sprint after running straight for
 * a moment, and skid (instead of snapping around) when reversing at speed.
 */
export class Locomotion {
  private runTime = 0;
  private skidTime = 0;
  private readonly result: StepResult = { skidding: false, sprinting: false };

  reset(): void {
    this.runTime = 0;
    this.skidTime = 0;
  }

  /**
   * @param wish camera-relative input direction (length 0..1)
   * @param grip 1 on dry ground, less on snow, almost none while slipping
   */
  step(dt: number, velocity: THREE.Vector3, wish: THREE.Vector3, grounded: boolean, swimming: boolean, run: boolean, tired = false, grip = 1): StepResult {
    const push = Math.hypot(wish.x, wish.z);
    const speedNow = Math.hypot(velocity.x, velocity.z);

    // Sprint: keep running roughly straight on the ground.
    const along = speedNow > 0.1 && push > 0.1 ? (velocity.x * wish.x + velocity.z * wish.z) / (speedNow * push) : 0;
    if (grounded && run && push > 0.7 && along > 0.9) this.runTime += dt;
    else if (grounded || !run) this.runTime = 0;
    const sprinting = !swimming && this.runTime > PLAYER.sprintDelay;

    // Skid: a sharp reversal at speed slides for a moment first.
    if (grounded && speedNow > PLAYER.skidMinSpeed && push > 0.5 && along < -0.35) this.skidTime = 0.28;
    this.skidTime = Math.max(0, this.skidTime - dt);
    const skidding = this.skidTime > 0 && grounded;

    let maxSpeed: number;
    if (swimming) maxSpeed = run ? PLAYER.swimFastSpeed : PLAYER.swimSpeed;
    else maxSpeed = sprinting ? PLAYER.sprintSpeed : run ? PLAYER.runSpeed : PLAYER.walkSpeed;
    // Sprint speed builds up smoothly rather than jumping.
    if (sprinting) maxSpeed = Math.min(PLAYER.sprintSpeed, PLAYER.runSpeed + (this.runTime - PLAYER.sprintDelay) * 2.5);
    // Out of breath: a slow, heavy walk.
    if (tired) maxSpeed *= 0.7;

    const tx = wish.x * maxSpeed;
    const tz = wish.z * maxSpeed;
    const dx = tx - velocity.x;
    const dz = tz - velocity.z;
    const diff = Math.hypot(dx, dz);
    let accel: number;
    if (swimming) accel = PLAYER.swimAccel;
    else if (!grounded) accel = PLAYER.airAccel;
    else if (skidding) accel = PLAYER.skidAccel;
    else accel = Math.hypot(tx, tz) < speedNow ? PLAYER.groundDecel : PLAYER.groundAccel;
    if (grounded) accel *= grip;
    const k = diff > accel * dt ? (accel * dt) / diff : 1;
    velocity.x += dx * k;
    velocity.z += dz * k;

    this.result.skidding = skidding;
    this.result.sprinting = sprinting && grounded;
    return this.result;
  }
}
