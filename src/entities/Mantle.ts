import * as THREE from 'three';
import { lerp, smoothstep } from '../core/MathUtils';

/**
 * Scripted ledge climb: rise first, then pull forward onto the ledge.
 * Kinematic (no physics) so it can never get stuck halfway.
 */
export class Mantle {
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private t = 1;
  private duration = 0.45;

  get active(): boolean {
    return this.t < 1;
  }

  start(from: THREE.Vector3, to: THREE.Vector3, duration: number): void {
    this.from.copy(from);
    this.to.copy(to);
    this.duration = duration;
    this.t = 0;
  }

  cancel(): void {
    this.t = 1;
  }

  /** Advance and write the new capsule center into `out`. Returns true when finished. */
  step(dt: number, out: THREE.Vector3): boolean {
    this.t = Math.min(1, this.t + dt / this.duration);
    const rise = smoothstep(0, 0.6, this.t);
    const forward = smoothstep(0.45, 1, this.t);
    out.set(
      lerp(this.from.x, this.to.x, forward),
      lerp(this.from.y, this.to.y, rise),
      lerp(this.from.z, this.to.z, forward),
    );
    return this.t >= 1;
  }
}
