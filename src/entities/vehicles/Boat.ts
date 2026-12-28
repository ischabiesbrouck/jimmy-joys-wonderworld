import { dampFactor } from '../../core/MathUtils';
import { type DriveInput, Vehicle } from './Vehicle';

/** How far the hull bottom sits below the water surface. */
const DRAFT = 0.25;

/**
 * Boat: floats at the water surface with a gentle bob, turns at any speed
 * (even slowly, like a real boat), and runs aground softly on beaches and
 * banks (the hull box meets the rising seabed and the boat stops).
 */
export class Boat extends Vehicle {
  private time = Math.random() * 10;

  override get active(): boolean {
    return true; // boats always bob
  }

  protected override simulate(dt: number, input: DriveInput | null): void {
    this.time += dt;
    const s = this.spec;
    this.applyThrottle(dt, input?.throttle ?? 0, s.maxSpeed);
    // Water resistance: coasting slows down faster than on a road.
    if (!input || Math.abs(input.throttle) < 0.05) this.speed *= 1 - dt * 0.4;
    const turnAuthority = 0.35 + 0.65 * Math.min(1, Math.abs(this.speed) / 6);
    this.facing -= this.steer * s.turnRate * turnAuthority * (this.speed < -0.2 ? -1 : 1) * dt;
    this.power += ((this.occupied ? 0.4 + 0.6 * Math.min(1, Math.abs(this.speed) / 4) : 0) - this.power) * dampFactor(3, dt);
    // Float: spring toward the surface instead of falling.
    const targetY = this.world.waterLevel - DRAFT + s.half.y;
    const vy = (targetY - this.curr.y) * 3;
    this.move(dt, this.speed, vy);
  }

  protected override tilt(dt: number): void {
    const k = dampFactor(4, dt);
    const bob = Math.sin(this.time * 1.7) * 0.03;
    // Bow rises with speed; the boat leans outward a little in turns.
    const targetPitch = -Math.min(0.12, Math.abs(this.speed) * 0.008) + bob;
    this.pitch += (targetPitch - this.pitch) * k;
    this.roll += (this.steer * Math.min(1, Math.abs(this.speed) / this.spec.maxSpeed) * this.spec.lean + Math.cos(this.time * 1.3) * 0.02 - this.roll) * k;
  }
}
