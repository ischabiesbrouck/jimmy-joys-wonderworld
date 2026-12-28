import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type AssetRegistry, bakeGeometry } from '../core/AssetRegistry';
import { Parts } from '../render/Parts';
import type { VehicleModel } from '../entities/vehicles/VehicleModels';

/** Beyond this distance (m) from the camera a vehicle is drawn with its simple model. */
const FAR = 48;
/** Traffic lights are drawn within this distance (m). */
const LIGHTS_WITHIN = 260;

/** One model flattened into an InstancedMesh per material. */
class Tier {
  readonly meshes: THREE.InstancedMesh[] = [];
  readonly paint: THREE.InstancedMesh | null = null;
  count = 0;

  constructor(model: VehicleModel, paintMaterial: THREE.Material, capacity: number) {
    model.root.updateMatrixWorld(true);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    model.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const material = node.material as THREE.Material;
      const list = byMaterial.get(material) ?? [];
      list.push(bakeGeometry(node.geometry, material, node.matrixWorld));
      byMaterial.set(material, list);
    });
    model.root.traverse((n) => {
      if (n instanceof THREE.Mesh) n.geometry.dispose();
    });
    for (const [material, list] of byMaterial) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.InstancedMesh(merged, material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      if (material === paintMaterial) {
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
        this.paint = mesh;
      }
      this.meshes.push(mesh);
    }
  }
}

/**
 * A fleet of one vehicle model: a detailed version close by and a simple one further away, each a handful of draw
 * calls however many there are. The paint gets per-instance colors; wheels are baked in (they don't spin in traffic).
 */
export class InstancedFleet {
  readonly group = new THREE.Group();
  private readonly near: Tier;
  private readonly far: Tier;

  constructor(near: VehicleModel, far: VehicleModel, paintMaterial: THREE.Material, capacity: number) {
    this.near = new Tier(near, paintMaterial, capacity);
    this.far = new Tier(far, paintMaterial, capacity);
    this.group.add(...this.near.meshes, ...this.far.meshes);
  }

  begin(): void {
    this.near.count = this.far.count = 0;
  }

  /** Add a vehicle for this frame, `distance` metres from the camera. */
  add(matrix: THREE.Matrix4, color: THREE.Color, distance: number): void {
    const tier = distance < FAR ? this.near : this.far;
    for (const mesh of tier.meshes) mesh.setMatrixAt(tier.count, matrix);
    tier.paint?.setColorAt(tier.count, color);
    tier.count++;
  }

  commit(): void {
    for (const tier of [this.near, this.far]) {
      for (const mesh of tier.meshes) {
        mesh.count = tier.count;
        mesh.visible = tier.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const mesh of [...this.near.meshes, ...this.far.meshes]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.group.removeFromParent();
  }
}

export type LightState = 'green' | 'yellow' | 'red';

const LAMP_ON: Record<LightState, THREE.Color> = {
  red: new THREE.Color(1.9, 0.04, 0.03),
  yellow: new THREE.Color(2.2, 1.05, 0.04),
  green: new THREE.Color(0.05, 1.7, 0.45),
};
const LAMP_OFF = new THREE.Color(0.06, 0.06, 0.06);

/** Traffic-light poles at intersections, with bulbs that switch color (they glow via bloom). */
export class TrafficLightView {
  readonly group = new THREE.Group();
  private readonly poles: THREE.InstancedMesh;
  private readonly housings: THREE.InstancedMesh;
  private readonly lamps: THREE.InstancedMesh;
  private readonly lampMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  private readonly m = new THREE.Matrix4();
  private readonly states: LightState[];
  private readonly places: ReadonlyArray<{ x: number; y: number; z: number; rotY: number }>;

  constructor(assets: AssetRegistry, positions: ReadonlyArray<{ x: number; y: number; z: number; rotY: number }>) {
    const n = positions.length;
    const [coat, matt] = [[0x2f3439, 0.46, 0.45], [0x17191b, 0.75, 0]] as const;
    const pole = new Parts(assets);
    pole.fin(coat, new THREE.CylinderGeometry(0.17, 0.17, 0.03, 14), [0, 0.015, 0]);
    pole.fin(coat, new THREE.CylinderGeometry(0.095, 0.115, 0.95, 14), [0, 0.5, 0]);
    pole.fin(coat, new THREE.CylinderGeometry(0.06, 0.07, 3.2, 14), [0, 2.55, 0]);
    // The push button for people crossing.
    pole.soft([0xe0a51c, 0.45, 0], 0.11, 0.2, 0.12, 0.02, [0, 1.15, 0.08]);
    pole.fin([0xd9dcdc, 0.35, 0.3], new THREE.CylinderGeometry(0.028, 0.028, 0.02, 12).rotateX(Math.PI / 2), [0, 1.16, 0.145]);
    const head = new Parts(assets);
    head.soft(matt, 0.38, 1.04, 0.2, 0.05, [0, 3.55, 0]);
    head.soft([0xeef0ee, 0.5, 0], 0.62, 1.28, 0.012, 0.005, [0, 3.55, 0]);
    head.soft(matt, 0.55, 1.21, 0.018, 0.005, [0, 3.55, 0]);
    // A hood over every lamp, front and back.
    for (let k = 0; k < 3; k++) for (const s of [0, Math.PI]) head.fin(matt, new THREE.CylinderGeometry(0.172, 0.166, 0.13, 14, 1, true, -1.7, 3.4).rotateX(-Math.PI / 2), [0, 3.87 - k * 0.32, s ? -0.16 : 0.16, 0, s]);
    const solid = (p: Parts): THREE.InstancedMesh => {
      const mesh = p.build(new THREE.Group()).children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      return new THREE.InstancedMesh(mesh.geometry, mesh.material, n);
    };
    this.poles = solid(pole);
    this.housings = solid(head);
    // Bulbs are wider than the housing is deep, so they show on both faces.
    this.lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.135, 0.135, 0.236, 28).rotateX(Math.PI / 2), this.lampMaterial, n * 3);
    this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3 * 3), 3);
    this.places = positions;
    this.states = positions.map(() => 'red');
    for (const mesh of [this.poles, this.housings, this.lamps]) {
      mesh.frustumCulled = false;
      mesh.castShadow = mesh !== this.lamps;
      this.group.add(mesh);
    }
  }

  /** Set the state shown by pole `i` (bulbs: red top, yellow middle, green bottom). */
  setState(i: number, state: LightState): void {
    if (i < this.states.length) this.states[i] = state;
  }

  /** Draw the poles round `eye` with their current lights. */
  commit(eye: THREE.Vector3): void {
    let n = 0;
    this.places.forEach((p, i) => {
      if (Math.hypot(p.x - eye.x, p.z - eye.z) > LIGHTS_WITHIN) return;
      this.m.makeRotationY(p.rotY).setPosition(p.x, p.y, p.z);
      this.poles.setMatrixAt(n, this.m);
      this.housings.setMatrixAt(n, this.m);
      (['red', 'yellow', 'green'] as const).forEach((color, k) => {
        this.lamps.setMatrixAt(n * 3 + k, this.m.setPosition(p.x, p.y + 3.87 - k * 0.32, p.z));
        this.lamps.setColorAt(n * 3 + k, this.states[i] === color ? LAMP_ON[color] : LAMP_OFF);
      });
      n++;
    });
    for (const mesh of [this.poles, this.housings, this.lamps]) {
      mesh.count = mesh === this.lamps ? n * 3 : n;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.poles, this.housings, this.lamps]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.lampMaterial.dispose();
    this.group.removeFromParent();
  }
}
