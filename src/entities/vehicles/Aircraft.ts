import { PHYSICS } from '../../config/gameplay';
import { clamp, dampFactor } from '../../core/MathUtils';
import { type DriveInput, Vehicle } from './Vehicle';

/** Highest altitude (m above the terrain) aircraft may climb to. */
const CEILING = 380;

/**
 * Helicopter: hovers by itself. W/S fly forward/back, A/D turn on the spot,
 * Space climbs, Shift descends; touching down on any ground is a soft
 * landing. The rotor spins up when someone climbs in.
 */
export class Helicopter extends Vehicle {
  private climb = 0;

  override get canExit(): boolean {
    return this.grounded && Math.abs(this.speed) < 3;
  }

  protected override simulate(dt: number, input: DriveInput | null): void {
    const s = this.spec;
    this.power += ((this.occupied ? 1 : 0) - this.power) * dampFactor(this.occupied ? 1.2 : 0.4, dt);
    const flying = this.power > 0.6;
    // Forward speed eases toward the throttle; turning works even while hovering.
    const target = flying ? (input?.throttle ?? 0) * (input && input.throttle < 0 ? s.reverseSpeed : s.maxSpeed) : 0;
    this.speed += (target - this.speed) * dampFactor(this.grounded ? 3 : 0.9, dt);
    if (flying && !this.grounded) this.facing -= this.steer * s.turnRate * dt;
    else if (flying) this.facing -= this.steer * s.turnRate * 0.6 * dt;

    const wantClimb = flying ? (input?.up ? 7 : input?.down ? -6 : 0) : -4;
    this.climb += (wantClimb - this.climb) * dampFactor(2.5, dt);
    const ground = this.world.heightAt(this.curr.x, this.curr.z);
    if (this.curr.y - ground > CEILING && this.climb > 0) this.climb = 0;
    const bumped = this.move(dt, this.speed, this.grounded && this.climb < 0 ? -1 : this.climb);
    if (bumped) this.climb = Math.max(this.climb, 1.5);
    if (this.clampAboveGround(ground)) this.grounded = true;
    if (this.grounded) this.speed *= 1 - dt * 2;
  }

  protected override tilt(dt: number): void {
    const k = dampFactor(3, dt);
    const lift = this.grounded ? 0 : 1;
    this.pitch += ((this.speed / this.spec.maxSpeed) * 0.22 * lift - this.pitch) * k;
    this.roll += (this.steer * 0.18 * lift - this.roll) * k;
  }
}

/**
 * Airplane: taxi like a car; above take-off speed hold Space to lift off.
 * In the air W/S set speed, A/D bank into turns, Space/Shift climb/descend.
 * It never stalls or crashes: too slow and it glides down gently; touching
 * the ground at speed is a soft bounce.
 */
export class Airplane extends Vehicle {
  private airborne = false;
  private climb = 0;
  private static readonly TAKEOFF = 24;

  override get canExit(): boolean {
    return !this.airborne && Math.abs(this.speed) < 4;
  }

  protected override simulate(dt: number, input: DriveInput | null): void {
    const s = this.spec;
    this.power += ((this.occupied ? 0.4 + 0.6 * Math.min(1, this.speed / s.maxSpeed) : 0) - this.power) * dampFactor(2, dt);
    const throttle = input?.throttle ?? 0;
    const ground = this.world.heightAt(this.curr.x, this.curr.z);

    if (!this.airborne) {
      // Taxi and take-off roll (no top-speed penalty on grass: runways are long enough).
      this.applyThrottle(dt, throttle, s.maxSpeed);
      const grip = clamp(Math.abs(this.speed) / 4, 0, 1) * (1 - 0.7 * Math.min(1, Math.abs(this.speed) / Airplane.TAKEOFF));
      this.facing -= this.steer * 1.2 * grip * Math.sign(this.speed) * dt;
      if (input?.up && this.speed > Airplane.TAKEOFF) {
        this.airborne = true;
        this.climb = 4;
      }
      this.vy = this.grounded ? -2 : Math.max(this.vy - PHYSICS.gravity * dt, -20);
      this.move(dt, this.speed, this.airborne ? this.climb : this.vy);
      return;
    }

    // In the air: speed follows the throttle, but never below a gentle glide.
    const targetSpeed = clamp(this.speed + throttle * s.accel * 2, 16, s.maxSpeed);
    this.speed += (targetSpeed - this.speed) * dampFactor(0.8, dt);
    this.facing -= this.steer * s.turnRate * dt;
    const slow = this.speed < Airplane.TAKEOFF - 2;
    const wantClimb = slow ? -4 : input?.up ? 8 : input?.down ? -7 : 0;
    this.climb += (wantClimb - this.climb) * dampFactor(1.6, dt);
    if (this.curr.y - ground > CEILING && this.climb > 0) this.climb = 0;

    const bumped = this.move(dt, this.speed, this.climb);
    const low = this.clampAboveGround(ground);
    if (bumped || (low && this.climb < -3 && this.speed > 26)) {
      // Boing: pop back up and slow down a little; never a crash.
      this.climb = 6;
      this.speed = Math.max(18, Math.abs(this.speed) * 0.6);
      this.engine.events.emit('vehicle:bump', { x: this.curr.x, y: this.curr.y, z: this.curr.z, strength: this.speed });
    } else if (this.grounded || low) {
      // Touchdown: back to taxiing.
      this.airborne = false;
      this.climb = 0;
    }
  }

  protected override tilt(dt: number): void {
    const k = dampFactor(3, dt);
    const flying = this.airborne ? 1 : 0;
    this.pitch += (-Math.atan2(this.climb, Math.max(8, this.speed)) * flying - this.pitch) * k;
    this.roll += (this.steer * 0.55 * flying - this.roll) * k;
  }
}
