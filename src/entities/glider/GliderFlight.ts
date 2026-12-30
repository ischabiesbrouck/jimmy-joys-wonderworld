import type * as THREE from 'three';
import { GLIDER } from '../../config/gameplay';
import { clamp, dampFactor, smoothstep, wrapAngle } from '../../core/MathUtils';
import type { ThermalField } from './ThermalField';

export interface FlightEnv {
  heightAt(x: number, z: number): number;
  readonly waterLevel: number;
  readonly thermals: ThermalField;
}

/**
 * Paraglider flight model: a steady forward glide that turns toward where
 * the child steers (camera-relative), a gentle sink that speeds up when
 * diving or turning hard. Thermals and rising ground slow the sink a little;
 * circling in a thermal climbs, so you only go up when you mean to. Deliberately forgiving: no stalls, no spins, no crashes.
 */
export class GliderFlight {
  active = false;
  /** Current yaw rate (rad/s), for banking the canopy and the pilot. */
  turnRate = 0;
  /** Current lift (m/s) from thermals + ridges, for sparkles and the vario beep later. */
  lift = 0;
  private blockedFor = 0;
  /** 0..1: how long and steadily you have been circling (only then does a thermal carry you up). */
  private circling = 0;

  start(velocity: THREE.Vector3): void {
    this.active = true;
    this.blockedFor = 0;
    this.circling = 0;
    this.turnRate = 0;
    // Opening the wing catches the fall.
    velocity.y = Math.max(velocity.y, -3);
  }

  stop(): void {
    this.active = false;
    this.turnRate = 0;
    this.lift = 0;
  }

  /**
   * Update velocity and return the new facing.
   * @param wish camera-relative steering direction (length 0..1)
   * @param center capsule center (m)
   */
  step(dt: number, wish: THREE.Vector3, dive: boolean, facing: number, velocity: THREE.Vector3, center: THREE.Vector3, env: FlightEnv): number {
    // Steering: turn toward the stick direction, faster the further off we are.
    let targetRate = 0;
    const push = Math.hypot(wish.x, wish.z);
    if (push > 0.15) {
      const err = wrapAngle(Math.atan2(wish.x, wish.z) - facing);
      // Pulling straight back means "turn around": pick a side instead of dithering.
      // (Nearly there: ease off, so the wing doesn't keep hunting for the exact direction.)
      targetRate = clamp(err * smoothstep(0.02, 0.2, Math.abs(err)), -GLIDER.maxTurnRate, GLIDER.maxTurnRate) * Math.min(1, push);
    }
    this.turnRate += (targetRate - this.turnRate) * dampFactor(2.6, dt);
    const newFacing = facing + this.turnRate * dt;

    const speed = dive ? GLIDER.diveSpeed : GLIDER.trimSpeed;
    const k = dampFactor(1.4, dt);
    velocity.x += (Math.sin(newFacing) * speed - velocity.x) * k;
    velocity.z += (Math.cos(newFacing) * speed - velocity.z) * k;

    // Lift: thermals, plus ridge lift when flying toward rising ground. Eased in and out slowly: no roller coaster.
    const ground = Math.max(env.heightAt(center.x, center.z), env.waterLevel);
    const agl = center.y - ground;
    const aheadX = center.x + Math.sin(newFacing) * 25;
    const aheadZ = center.z + Math.cos(newFacing) * 25;
    const rise = (env.heightAt(aheadX, aheadZ) - env.heightAt(center.x, center.z)) / 25;
    const ridge = clamp(rise * 9, 0, GLIDER.maxRidgeLift) * (1 - smoothstep(35, 90, agl));
    this.circling += ((Math.abs(this.turnRate) > GLIDER.circleRate ? 1 : 0) - this.circling) * dampFactor(0.6, dt);
    const thermal = env.thermals.lift(center.x, center.z, agl);
    const straight = Math.min(thermal + ridge, GLIDER.floatLift);
    const circle = Math.max(straight, Math.min(thermal, GLIDER.climbLift));
    this.lift += (straight + (circle - straight) * this.circling - this.lift) * dampFactor(0.8 - 0.5 * this.circling, dt);

    const sink = (dive ? GLIDER.diveSink : GLIDER.trimSink) + Math.abs(this.turnRate) * GLIDER.turnSink;
    let targetVy = this.lift - sink;
    // A soft ceiling so flights stay in the playable, fog-free band.
    if (center.y > GLIDER.ceiling) targetVy = Math.min(targetVy, -0.5);
    velocity.y += (targetVy - velocity.y) * dampFactor(1.4, dt);
    return newFacing;
  }

  /** True once the glider has been pressed against something for a moment (then it folds away). */
  blocked(dt: number, horizontalSpeed: number): boolean {
    this.blockedFor = horizontalSpeed < 2 ? this.blockedFor + dt : 0;
    return this.blockedFor > 0.4;
  }
}
