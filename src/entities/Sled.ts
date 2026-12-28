import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../core/MathUtils';

const WOOD = 0xb97f45;
const DARK_WOOD = 0x8a5a2e;
const PAINT = 0xb8322c;
const STEEL = 0x8d949b;
const ROPE = 0xe6d9b8;
/** Half the distance between the runners, and how high the seat is (m). */
const HALF_WIDTH = 0.19;
const SEAT = 0.23;

function tinted(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = geometry.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  return tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

function tube(points: Array<[number, number, number]>, radius: number, segments: number, color: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  return tinted(new THREE.TubeGeometry(curve, segments, radius, 8), color);
}

/** An old-fashioned wooden sled: two runners curling up at the front, a slatted seat and a rope to hold on to. */
function sledGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * HALF_WIDTH;
    // The painted runner sweeps up into a curl; a steel strip runs along its underside.
    parts.push(tube([[x, 0.035, -0.5], [x, 0.03, -0.2], [x, 0.03, 0.2], [x, 0.05, 0.42], [x, 0.14, 0.58], [x, 0.27, 0.62], [x, 0.33, 0.54], [x, 0.29, 0.48]], 0.021, 40, PAINT));
    parts.push(tube([[x, 0.012, -0.5], [x, 0.008, -0.2], [x, 0.008, 0.2], [x, 0.026, 0.42], [x, 0.115, 0.6]], 0.01, 24, STEEL));
    for (const z of [-0.34, 0, 0.32]) parts.push(box(0.03, SEAT - 0.05, 0.035, x * 0.94, SEAT / 2 + 0.005, z, DARK_WOOD));
  }
  // Cross bars under the seat, five slats along it, and the bar between the curls.
  for (const z of [-0.34, 0, 0.32]) parts.push(box(HALF_WIDTH * 2 + 0.05, 0.025, 0.045, 0, SEAT - 0.03, z, DARK_WOOD));
  for (let i = -2; i <= 2; i++) parts.push(box(0.066, 0.018, 0.94, i * 0.082, SEAT - 0.008, -0.02, i % 2 === 0 ? WOOD : 0xc48c52));
  parts.push(box(HALF_WIDTH * 2, 0.026, 0.026, 0, 0.31, 0.56, DARK_WOOD));
  // The rope loops from the curls back to the hands.
  parts.push(tube([[-HALF_WIDTH, 0.3, 0.57], [-0.2, 0.42, 0.36], [-0.13, 0.5, 0.2], [0, 0.5, 0.17], [0.13, 0.5, 0.2], [0.2, 0.42, 0.36], [HALF_WIDTH, 0.3, 0.57]], 0.009, 36, ROPE));
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged;
}

/** The sled under the explorer (type "slee"); it pops up when you get on and is gone when you get off. */
export class Sled {
  on = false;
  /** How steeply it lies on the slope (radians, nose up is negative) and how far it leans into a turn. */
  pitch = 0;
  lean = 0;
  private readonly mesh: THREE.Mesh;
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  private shown = 0;

  constructor(parent: THREE.Object3D) {
    this.mesh = new THREE.Mesh(sledGeometry(), this.material);
    this.mesh.name = 'sled';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.shown = clamp(this.shown + (this.on ? dt * 5 : -dt * 7), 0, 1);
    this.mesh.visible = this.shown > 0.01;
    this.mesh.scale.setScalar(Math.max(0.01, this.shown * (2 - this.shown)));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
