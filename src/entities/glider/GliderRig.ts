import type * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { clamp } from '../../core/MathUtils';

/**
 * The visible paraglider on the explorer's back: unfolds with a springy pop
 * when opened, banks with turns, breathes a little in the air, and folds
 * away on landing.
 */
export class GliderRig {
  private readonly root: THREE.Object3D;
  private readonly canopy: THREE.Object3D | undefined;
  private open = 0;
  private target = 0;
  private time = 0;
  private bank = 0;

  constructor(assets: AssetRegistry, parent: THREE.Object3D) {
    this.root = assets.create('avatar.glider');
    this.canopy = this.root.getObjectByName('canopy');
    this.root.visible = false;
    parent.add(this.root);
  }

  setOpen(open: boolean): void {
    this.target = open ? 1 : 0;
  }

  update(dt: number, turnRate: number): void {
    if (dt <= 0) return;
    this.time += dt;
    // Opening springs out (a quick overshoot); closing folds away faster.
    // (Fully open it stays put: stepping back from the target would make the wing pump up and down.)
    if (this.open < this.target) this.open = Math.min(this.target, this.open + dt * 2.6);
    else if (this.open > this.target) this.open = Math.max(this.target, this.open - dt * 4);
    this.root.visible = this.open > 0.01;
    if (!this.root.visible) return;
    const u = this.open;
    const pop = this.target > 0 ? 1 + Math.sin(u * Math.PI) * 0.12 : 1;
    const spread = u * u * (3 - 2 * u);
    this.root.scale.set(Math.max(0.05, spread * pop), Math.max(0.05, u * pop), Math.max(0.05, 0.4 + 0.6 * u));
    this.bank += (clamp(-turnRate * 0.2, -0.17, 0.17) - this.bank) * Math.min(1, dt * 2.2);
    if (this.canopy) {
      this.canopy.rotation.z = this.bank + Math.sin(this.time * 0.7) * 0.005;
      this.canopy.rotation.x = Math.sin(this.time * 0.5) * 0.008;
    }
    this.root.rotation.z = this.bank * 0.25;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }
}
