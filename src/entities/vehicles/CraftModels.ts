import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { type VehicleModel, mergeStatic, wheel } from './VehicleModels';

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** A small speedboat, bow toward +Z. Origin at the waterline-ish hull bottom. */
export function buildBoat(a: AssetRegistry, paint: number): VehicleModel {
  const root = new THREE.Group();
  const hullPaint = a.material(paint, { roughness: 0.3, metalness: 0.2, clearcoat: 1 });
  const white = a.material(0xf4f4f0, { roughness: 0.4, clearcoat: 0.6 });
  // Hull: a pointed plan shape extruded upward, then narrowed toward the keel.
  const plan = new THREE.Shape();
  plan.moveTo(-1.1, -2.6);
  plan.lineTo(1.1, -2.6);
  plan.lineTo(1.15, 0.6);
  plan.quadraticCurveTo(1.0, 2.2, 0, 2.9);
  plan.quadraticCurveTo(-1.0, 2.2, -1.15, 0.6);
  plan.closePath();
  const hull = new THREE.ExtrudeGeometry(plan, { depth: 0.9, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3 });
  hull.rotateX(Math.PI / 2);
  hull.translate(0, 0.95, 0);
  const pos = hull.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((0.95 - pos.getY(i)) / 0.95, 0, 1);
    pos.setX(i, pos.getX(i) * (1 - 0.55 * t));
  }
  hull.computeVertexNormals();
  add(root, hull, hullPaint);
  add(root, new THREE.BoxGeometry(2.1, 0.08, 4.6), white, 0, 0.97, -0.3);
  add(root, new THREE.BoxGeometry(2.36, 0.1, 5.1), white, 0, 0.72, -0.2).scale.set(1, 1, 1);
  // Windshield and seats.
  const glass = a.material(0xbcd8ea, { roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45 });
  const shield = add(root, new THREE.BoxGeometry(1.8, 0.6, 0.06), glass, 0, 1.3, 0.9);
  shield.rotation.x = -0.5;
  const seat = a.material(0xe8e0d0, { roughness: 0.8 });
  add(root, new THREE.BoxGeometry(0.7, 0.4, 0.6), seat, -0.45, 1.2, -0.2);
  add(root, new THREE.BoxGeometry(0.7, 0.4, 0.6), seat, 0.45, 1.2, -0.2);
  add(root, new THREE.BoxGeometry(1.8, 0.4, 0.6), seat, 0, 1.2, -1.8);
  // Outboard motor with a little propeller.
  const dark = a.material(0x2a2c30, { roughness: 0.5 });
  add(root, new THREE.BoxGeometry(0.5, 0.8, 0.5), dark, 0, 1.0, -2.8);
  const prop = new THREE.Group();
  prop.position.set(0, 0.35, -2.95);
  for (let i = 0; i < 3; i++) {
    const blade = add(prop, new THREE.BoxGeometry(0.06, 0.34, 0.04), dark);
    blade.rotation.z = (i / 3) * Math.PI * 2;
  }
  root.add(prop);
  mergeStatic(root, new Set([prop]));
  return { root, wheels: [], frontPivots: [], wheelRadius: 1, rotors: [{ node: prop, axis: 'z', speed: 30 }] };
}

/** A friendly rescue-style helicopter, nose toward +Z. Origin under the skids. */
export function buildHelicopter(a: AssetRegistry, paint: number): VehicleModel {
  const root = new THREE.Group();
  const body = a.material(paint, { roughness: 0.3, metalness: 0.3, clearcoat: 1 });
  const dark = a.material(0x2a2c30, { roughness: 0.5, metalness: 0.4 });
  const glass = a.material(0x1c2a36, { roughness: 0.05, metalness: 0.6 });
  const cabin = new THREE.SphereGeometry(1, 28, 18);
  cabin.scale(1.25, 1.1, 2.0);
  add(root, cabin, body, 0, 1.55, 0.2);
  const bubble = new THREE.SphereGeometry(1, 24, 14, -Math.PI / 2, Math.PI, 0.1, Math.PI * 0.62);
  bubble.scale(1.2, 1.05, 1.4);
  add(root, bubble, glass, 0, 1.6, 1.05);
  const boom = new THREE.CylinderGeometry(0.16, 0.42, 4.2, 12);
  boom.rotateX(Math.PI / 2);
  add(root, boom, body, 0, 1.75, -3.4);
  add(root, new THREE.BoxGeometry(0.1, 1.2, 0.8), body, 0, 2.3, -5.3);
  add(root, new THREE.BoxGeometry(1.5, 0.08, 0.5), body, 0, 1.8, -4.9);
  // Skids.
  for (const x of [-0.95, 0.95]) {
    const skid = new THREE.CylinderGeometry(0.06, 0.06, 3.6, 8);
    skid.rotateX(Math.PI / 2);
    add(root, skid, dark, x, 0.08, 0.2);
    for (const z of [-0.7, 1.1]) {
      const strut = add(root, new THREE.CylinderGeometry(0.05, 0.05, 0.7, 6), dark, x * 0.85, 0.42, z);
      strut.rotation.z = x > 0 ? 0.25 : -0.25;
    }
  }
  add(root, new THREE.CylinderGeometry(0.12, 0.16, 0.6, 10), dark, 0, 2.8, 0.1);
  const main = new THREE.Group();
  main.position.set(0, 3.12, 0.1);
  add(main, new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12), dark);
  for (let i = 0; i < 3; i++) {
    const blade = add(main, new THREE.BoxGeometry(0.28, 0.04, 4.6), dark);
    blade.geometry.translate(0, 0, 2.3);
    blade.rotation.y = (i / 3) * Math.PI * 2;
  }
  root.add(main);
  const tail = new THREE.Group();
  tail.position.set(0.12, 2.3, -5.4);
  for (let i = 0; i < 2; i++) {
    const blade = add(tail, new THREE.BoxGeometry(0.03, 1.1, 0.14), dark);
    blade.rotation.x = (i / 2) * Math.PI;
  }
  root.add(tail);
  mergeStatic(root, new Set([main, tail]));
  return {
    root,
    wheels: [],
    frontPivots: [],
    wheelRadius: 1,
    rotors: [
      { node: main, axis: 'y', speed: 22 },
      { node: tail, axis: 'x', speed: 40 },
    ],
  };
}

/** A small high-wing propeller plane, nose toward +Z. Origin under the wheels. */
export function buildPlane(a: AssetRegistry, paint: number): VehicleModel {
  const root = new THREE.Group();
  const white = a.material(0xf4f4f0, { roughness: 0.3, metalness: 0.2, clearcoat: 1 });
  const stripe = a.material(paint, { roughness: 0.3, metalness: 0.2, clearcoat: 1 });
  const dark = a.material(0x2a2c30, { roughness: 0.5 });
  const glass = a.material(0x1c2a36, { roughness: 0.05, metalness: 0.6 });
  // Fuselage from a lathe profile (radius along the length), laid along Z.
  const pts = [
    [0, -4.2], [0.25, -4.0], [0.4, -2.6], [0.62, -0.6], [0.72, 0.8], [0.7, 2.0], [0.5, 2.9], [0.2, 3.3], [0, 3.35],
  ].map(([r, z]) => new THREE.Vector2(r ?? 0, z ?? 0));
  const fuselage = new THREE.LatheGeometry(pts, 24);
  fuselage.rotateX(Math.PI / 2);
  fuselage.scale(1, 1.15, 1);
  add(root, fuselage, white, 0, 1.55, 0);
  const band = new THREE.CylinderGeometry(0.73, 0.73, 0.5, 24, 1, true);
  band.rotateX(Math.PI / 2);
  band.scale(1, 1.15, 1);
  add(root, band, stripe, 0, 1.55, -0.2);
  const windows = new THREE.CylinderGeometry(0.735, 0.735, 1.6, 24, 1, true, -Math.PI / 2 - 0.9, 1.8);
  windows.rotateX(Math.PI / 2);
  windows.scale(1, 1.15, 1);
  add(root, windows, glass, 0, 1.6, 1.2);
  // High wing, tail and struts.
  const wing = add(root, new THREE.BoxGeometry(10.5, 0.14, 1.5), white, 0, 2.45, 0.6);
  wing.geometry.computeVertexNormals();
  add(root, new THREE.BoxGeometry(1.2, 0.16, 1.52), stripe, -4.6, 2.46, 0.6);
  add(root, new THREE.BoxGeometry(1.2, 0.16, 1.52), stripe, 4.6, 2.46, 0.6);
  add(root, new THREE.BoxGeometry(3.4, 0.1, 0.9), white, 0, 1.75, -3.8);
  const fin = add(root, new THREE.BoxGeometry(0.1, 1.3, 1.1), stripe, 0, 2.35, -3.85);
  fin.rotation.x = -0.25;
  for (const x of [-1.6, 1.6]) {
    const strut = add(root, new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6), dark, x, 1.8, 0.6);
    strut.rotation.z = x > 0 ? -0.9 : 0.9;
  }
  // Landing gear.
  const wheels: THREE.Object3D[] = [];
  const keep = new Set<THREE.Object3D>();
  for (const [x, z] of [[-1.1, 0.4], [1.1, 0.4], [0, 2.6]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.3, z);
    const w = wheel(a, 0.3, 0.16);
    pivot.add(w);
    root.add(pivot);
    wheels.push(w);
    keep.add(pivot);
    add(root, new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), dark, x * 0.8, 0.75, z);
  }
  // Propeller.
  const prop = new THREE.Group();
  prop.position.set(0, 1.55, 3.42);
  add(prop, new THREE.ConeGeometry(0.2, 0.4, 12).rotateX(Math.PI / 2), stripe, 0, 0, 0.1);
  for (let i = 0; i < 2; i++) {
    const blade = add(prop, new THREE.BoxGeometry(0.16, 1.9, 0.05), dark);
    blade.rotation.z = (i / 2) * Math.PI;
  }
  root.add(prop);
  keep.add(prop);
  mergeStatic(root, keep);
  return { root, wheels, frontPivots: [], wheelRadius: 0.3, rotors: [{ node: prop, axis: 'z', speed: 45 }] };
}
