import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SurfaceBuilder } from '../../render/SurfaceBuilder';

const PANELS = 8;
const RADIUS = 0.56;
const DROP = 0.23;
/** From the hand to the top of the canopy, as modelled. */
const POLE = 0.95;
const COLORS = [0xc8322b, 0x1f4e8c, 0xe0a52a, 0x2c6e49, 0x26282c, 0x7a3b69, 0xd9d2c3, 0x2f8f9d].map((c) => new THREE.Color(c));
const UP = new THREE.Vector3(0, 1, 0);

/** Height below the top at `r` (0 = middle, 1 = rim). */
const dome = (r: number): number => (-DROP * (1 - Math.cos(r * 1.25))) / (1 - Math.cos(1.25));

/** Eight stretched panels with a scalloped rim, and the ribs under them. Top at the origin. */
function canopyGeometry(): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  const step = (Math.PI * 2) / PANELS;
  for (let i = 0; i < PANELS; i++) {
    b.grid(6, 4, false, (r, c, out, k) => {
      const mid = Math.sin(Math.PI * c);
      // Between two ribs the cloth is pulled straight, and its rim curves in.
      const reach = RADIUS * r * (1 - mid * (0.05 * r + 0.05 * r ** 5));
      const a = (i + c) * step;
      out.set(Math.sin(a) * reach, dome(r), Math.cos(a) * reach);
      k.setScalar(r > 0.94 ? 0.78 : 1);
    });
    const a = i * step;
    b.grid(5, 3, true, (r, c, out, k) => {
      const t = c * Math.PI * 2;
      const reach = RADIUS * (0.04 + 0.95 * r);
      out.set(Math.sin(a) * reach + Math.cos(a) * Math.cos(t) * 0.004, dome(r) - 0.008 + Math.sin(t) * 0.004, Math.cos(a) * reach - Math.sin(a) * Math.cos(t) * 0.004);
      k.setScalar(0.25);
    });
  }
  return b.build();
}

/** Shaft with a ferrule on top and a hooked handle; the hand is at the origin. */
function frameGeometry(): THREE.BufferGeometry {
  const hook = new THREE.TorusGeometry(0.035, 0.011, 6, 10, Math.PI).rotateZ(Math.PI).translate(0.035, -0.1, 0);
  const parts = [
    new THREE.CylinderGeometry(0.006, 0.006, POLE, 6).translate(0, POLE / 2, 0),
    new THREE.CylinderGeometry(0.002, 0.007, 0.06, 6).translate(0, POLE + 0.025, 0),
    new THREE.CylinderGeometry(0.013, 0.013, 0.16, 8).translate(0, -0.02, 0),
    hook,
  ];
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))) as THREE.BufferGeometry;
}

/** The umbrellas of a crowd: two instanced meshes (canopies and shafts), held in a hand and kept above the head. */
export class Umbrellas {
  readonly group = new THREE.Group();
  private readonly canopy: THREE.InstancedMesh;
  private readonly frame: THREE.InstancedMesh;
  private count = 0;
  private readonly capacity: number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor(capacity: number) {
    this.capacity = capacity;
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
    this.canopy = new THREE.InstancedMesh(canopyGeometry(), cloth, capacity);
    this.canopy.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.frame = new THREE.InstancedMesh(frameGeometry(), new THREE.MeshStandardMaterial({ color: 0x3a3029, roughness: 0.45, metalness: 0.2 }), capacity);
    for (const mesh of [this.canopy, this.frame]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      this.group.add(mesh);
    }
  }

  begin(): void {
    this.count = 0;
  }

  /** `grip`: the hand, `top`: where the canopy should be; `open` 0..1; `pick` 0..1 chooses the colour. */
  add(grip: THREE.Vector3, top: THREE.Vector3, open: number, size: number, pick: number): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.dir.copy(top).sub(grip);
    const long = this.dir.length();
    this.q.setFromUnitVectors(UP, this.dir.divideScalar(Math.max(long, 1e-3)));
    const k = long / POLE;
    this.frame.setMatrixAt(i, this.m.compose(grip, this.q, this.scale.setScalar(k)));
    // Folded, the cloth hangs along the shaft; it springs open sideways.
    const wide = size * (0.09 + 0.91 * open);
    this.canopy.setMatrixAt(i, this.m.compose(top, this.q, this.scale.set(wide, size * (2.4 - 1.4 * open), wide)));
    this.canopy.setColorAt(i, COLORS[Math.floor(pick * COLORS.length) % COLORS.length]!);
  }

  commit(): void {
    for (const mesh of [this.canopy, this.frame]) {
      mesh.count = this.count;
      mesh.visible = this.count > 0;
      if (this.count > 0) mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.count > 0 && this.canopy.instanceColor) this.canopy.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.canopy, this.frame]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}
