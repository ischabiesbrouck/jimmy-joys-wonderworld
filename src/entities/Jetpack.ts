import * as THREE from 'three';
import { JETPACK } from '../config/gameplay';
import type { AssetRegistry } from '../core/AssetRegistry';

/**
 * The explorer's jetpack: two shiny tanks strapped over the backpack with
 * nozzles that spit cartoon flames while it fires. Holds the fuel state too
 * (it burns while thrusting and refills on the ground); the player decides
 * when to fire.
 */
export class Jetpack {
  readonly group = new THREE.Group();
  /** On the explorer's back (J toggles it). */
  equipped = false;
  /** 0..1 fuel left. */
  fuel = 1;
  /** Firing this step (set by the player). */
  firing = false;
  /** Smoothed 0..1 flame size (for visuals and sound). */
  thrust = 0;
  private readonly flames: THREE.Mesh[] = [];
  private readonly flameMaterials: THREE.MeshBasicMaterial[] = [];
  private time = 0;

  constructor(assets: AssetRegistry, torso: THREE.Object3D) {
    const metal = assets.material(0xd8dde3, { roughness: 0.25, metalness: 0.85 });
    const red = assets.material(0xd8322a, { roughness: 0.4, metalness: 0.2 });
    const dark = assets.material(0x2e3236, { roughness: 0.5, metalness: 0.6 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    for (const side of [-1, 1]) {
      const x = side * 0.1;
      add(new THREE.CylinderGeometry(0.078, 0.078, 0.38, 16), metal, x, 0.3, -0.34);
      add(new THREE.SphereGeometry(0.078, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red, x, 0.49, -0.34);
      add(new THREE.CylinderGeometry(0.05, 0.075, 0.08, 14), dark, x, 0.07, -0.34);
      add(new THREE.CylinderGeometry(0.062, 0.05, 0.06, 14, 1, true), dark, x, 0.01, -0.34);
      // Two flame cones per nozzle (outer orange, inner bright), tip down.
      for (const [radius, length, color] of [[0.07, 0.55, 0xff7a1a], [0.04, 0.38, 0xfff2a0]] as const) {
        const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const geometry = new THREE.ConeGeometry(radius, length, 12, 1, true).rotateX(Math.PI).translate(0, -length / 2, 0);
        const flame = new THREE.Mesh(geometry, material);
        flame.position.set(x, -0.02, -0.34);
        flame.scale.setScalar(0.001);
        this.group.add(flame);
        this.flames.push(flame);
        this.flameMaterials.push(material);
      }
    }
    // Straps across the chest.
    for (const side of [-1, 1]) add(new THREE.BoxGeometry(0.035, 0.42, 0.02), dark, side * 0.13, 0.27, 0.13);
    add(new THREE.BoxGeometry(0.28, 0.05, 0.08), dark, 0, 0.3, -0.27);
    this.group.visible = false;
    torso.add(this.group);
  }

  toggle(): boolean {
    this.equipped = !this.equipped;
    this.group.visible = this.equipped;
    if (!this.equipped) this.firing = false;
    return this.equipped;
  }

  /** Fuel bookkeeping for one fixed step. */
  step(dt: number, grounded: boolean): void {
    if (this.firing) this.fuel = Math.max(0, this.fuel - dt / JETPACK.burnTime);
    else if (grounded) this.fuel = Math.min(1, this.fuel + dt / JETPACK.refillTime);
  }

  /** Flicker the flames (render rate). */
  update(dt: number): void {
    this.time += dt;
    const target = this.equipped && this.firing ? 1 : 0;
    this.thrust += (target - this.thrust) * Math.min(1, dt * (target ? 14 : 8));
    const visible = this.thrust > 0.02;
    this.flames.forEach((flame, i) => {
      flame.visible = visible;
      if (!visible) return;
      const flicker = 0.8 + Math.sin(this.time * (37 + i * 7)) * 0.12 + Math.random() * 0.15;
      const s = this.thrust * flicker;
      flame.scale.set(0.7 + 0.3 * s, s, 0.7 + 0.3 * s);
      (this.flameMaterials[i] as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * this.thrust;
    });
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.flameMaterials.forEach((m) => m.dispose());
    this.group.removeFromParent();
  }
}
