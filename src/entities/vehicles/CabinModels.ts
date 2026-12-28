import * as THREE from 'three';
import { randomLook } from '../npc/CrowdPlanner';
import { Random } from '../../core/Random';
import { BUS_HALF_LENGTH } from './TransitModels';

/** A passenger's view of a vehicle's inside: the model, and where the passenger's eyes are. */
export interface Cabin {
  root: THREE.Group;
  /** Eye position in vehicle coordinates (vehicle faces +Z, origin on the ground). */
  eye: THREE.Vector3;
}

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number, emissive = 0): THREE.MeshStandardMaterial {
  const key = `${color}|${emissive}`;
  let m = mats.get(key);
  if (!m) {
    // Seen from inside: both faces, and never fogged (the cabin is right around the camera).
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide, fog: false, emissive: emissive ? color : 0, emissiveIntensity: emissive });
    mats.set(key, m);
  }
  return m;
}

function box(root: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, color: number, emissive = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, emissive));
  m.position.set(x, y, z);
  root.add(m);
  return m;
}

function person(root: THREE.Group, x: number, y: number, z: number, rng: Random, cap?: number): void {
  const look = randomLook(rng);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.35, 4, 10), mat(look.top.getHex()));
  body.position.set(x, y + 0.35, z);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), mat(look.skin.getHex()));
  head.position.set(x, y + 0.82, z);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(cap ?? look.hair.getHex()));
  hair.position.set(x, y + 0.85, z - 0.01);
  root.add(body, head, hair);
}

/** The back seat of a taxi: front seats, the driver in a cap, dashboard with a glowing meter, window frames. */
export function taxiCabin(): Cabin {
  const root = new THREE.Group();
  const trim = 0x2a2c30;
  // Floor, side panels below the windows, roof lining.
  box(root, 1.7, 0.05, 3.4, 0, 0.45, 0, 0x3a3f45);
  for (const s of [-1, 1]) {
    box(root, 0.05, 0.5, 3.2, s * 0.86, 0.72, -0.1, 0xf5c518);
    box(root, 0.05, 0.05, 3.2, s * 0.86, 0.98, -0.1, trim);
  }
  box(root, 1.7, 0.04, 2.4, 0, 1.42, -0.3, 0xd8d2c4);
  // Window pillars (front A, middle B, rear C) and the windscreen frame.
  for (const s of [-1, 1]) {
    for (const [z, tilt] of [[0.95, 0.5], [-0.2, 0], [-1.45, -0.45]] as const) {
      const p = box(root, 0.05, 0.5, 0.06, s * 0.82, 1.2, z, trim);
      p.rotation.x = tilt;
    }
  }
  box(root, 1.6, 0.06, 0.06, 0, 1.4, 0.75, trim);
  // Dashboard, steering wheel, taxi meter.
  box(root, 1.6, 0.25, 0.45, 0, 0.9, 1.25, 0x1c1d20);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 8, 24), mat(0x1c1d20));
  wheel.position.set(0.4, 1.0, 0.95);
  wheel.rotation.x = -0.4;
  root.add(wheel);
  box(root, 0.22, 0.08, 0.05, -0.1, 1.08, 1.05, 0x40ff80, 1.2);
  // Front seats with headrests; the driver on the left.
  // Low seat backs and small headrests, so the passenger sees the road ahead.
  for (const x of [-0.4, 0.4]) {
    box(root, 0.5, 0.42, 0.1, x, 0.82, 0.2, 0x2e3a5a);
    box(root, 0.24, 0.14, 0.08, x, 1.13, 0.2, 0x2e3a5a);
    box(root, 0.5, 0.1, 0.5, x, 0.58, 0.45, 0x2e3a5a);
  }
  person(root, 0.4, 0.62, 0.55, new Random(3), 0xf5c518);
  // Back seat.
  box(root, 1.5, 0.12, 0.55, 0, 0.58, -0.95, 0x2e3a5a);
  box(root, 1.5, 0.55, 0.12, 0, 0.88, -1.25, 0x2e3a5a);
  return { root, eye: new THREE.Vector3(-0.25, 1.3, -0.95) };
}

/** A seat near the back of the city bus: rows of seats, yellow poles, a few passengers, stop buttons. */
export function busCabin(): Cabin {
  const root = new THREE.Group();
  const L = BUS_HALF_LENGTH;
  const rng = new Random(77);
  box(root, 2.4, 0.05, L * 2 - 0.3, 0, 0.55, 0, 0x4a5058);
  box(root, 2.4, 0.05, L * 2 - 0.3, 0, 2.95, 0, 0xe8e6e0);
  for (let z = -L + 1; z < L - 0.5; z += 2.2) box(root, 1.2, 0.04, 0.4, 0, 2.9, z, 0xffffff, 1.6);
  for (const s of [-1, 1]) {
    box(root, 0.05, 1.0, L * 2 - 0.3, s * 1.22, 1.05, 0, 0x2f6fd6);
    box(root, 0.05, 0.3, L * 2 - 0.3, s * 1.22, 2.8, 0, 0x2f6fd6);
    for (let z = -L + 0.8; z < L; z += 1.3) box(root, 0.06, 1.3, 0.08, s * 1.2, 2.15, z, 0x3a3f45);
  }
  // Seats in pairs on both sides, facing forward; passengers in some.
  for (let z = -L + 1.2; z < L - 2.2; z += 1.1) {
    for (const s of [-1, 1]) {
      box(root, 0.9, 0.1, 0.45, s * 0.7, 1.0, z, 0xd8322a);
      box(root, 0.9, 0.55, 0.08, s * 0.7, 1.3, z - 0.22, 0xd8322a);
      if (rng.chance(0.35) && z > -L + 2.5) person(root, s * (rng.chance(0.5) ? 0.5 : 0.9), 1.05, z + 0.05, rng);
    }
    box(root, 0.05, 2.3, 0.05, 0.25, 1.75, z + 0.5, 0xf2c230);
  }
  // Red stop buttons on the poles, and the driver's cab up front.
  for (let z = -L + 1.7; z < L - 2.2; z += 2.2) box(root, 0.08, 0.08, 0.08, 0.25, 1.6, z, 0xd8322a, 0.6);
  box(root, 1.0, 1.2, 0.08, -0.6, 1.2, L - 1.2, 0x3a3f45);
  person(root, 0.6, 1.0, L - 0.9, new Random(9), 0x2f6fd6);
  return { root, eye: new THREE.Vector3(0.75, 1.85, -L + 1.25) };
}
