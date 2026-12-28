import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FIN, paintMaterial } from '../../render/Finish';
import { catTree } from '../../world/Trees';
import { Parts } from '../vehicles/CarParts';
import { buildBike, buildCar } from '../vehicles/VehicleModels';

/**
 * Small scene props for the emergency situations: a tree with a cat stuck
 * on top, a rubbish bin with a little fire, a bike on its side, a car that
 * broke down (blinking hazard lights) and traffic cones. All face +Z and
 * stand on the ground at their origin.
 */

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
};

/** A ginger cat sitting up (origin at its paws). */
export function buildCat(a: AssetRegistry): THREE.Group {
  const fur = a.material(0xf0963a, { roughness: 0.9 });
  const pale = a.material(0xfff0dc, { roughness: 0.9 });
  const g = new THREE.Group();
  g.add(mesh(new THREE.SphereGeometry(0.16, 12, 10).scale(1, 1.2, 1.3), fur, 0, 0.17, 0));
  g.add(mesh(new THREE.SphereGeometry(0.12, 12, 10), fur, 0, 0.42, 0.08));
  g.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), pale, 0, 0.39, 0.17));
  for (const s of [-1, 1]) {
    g.add(mesh(new THREE.ConeGeometry(0.045, 0.1, 6), fur, s * 0.07, 0.55, 0.06));
    g.add(mesh(new THREE.SphereGeometry(0.02, 6, 4), a.material(0x2a6a2a, { roughness: 0.2 }), s * 0.045, 0.45, 0.19));
  }
  const tail = mesh(new THREE.CapsuleGeometry(0.03, 0.32, 4, 8), fur, 0, 0.22, -0.24);
  tail.rotation.x = -0.9;
  g.add(tail);
  return g;
}

/** A leafy tree whose top branch holds the cat. Returns the tree and where the cat sits (local). */
export const buildCatTree = catTree;

/** A green wheelie bin with flames (scale them to 0 to put the fire out). */
export function buildBurningBin(a: AssetRegistry): { bin: THREE.Group; flames: THREE.Group; materials: THREE.Material[] } {
  const bin = new THREE.Group();
  bin.add(mesh(new THREE.BoxGeometry(0.7, 1.0, 0.75), a.material(0x2f5d45, { roughness: 0.7 }), 0, 0.55, 0));
  bin.add(mesh(new THREE.BoxGeometry(0.74, 0.08, 0.8), a.material(0x24493a, { roughness: 0.6 }), 0, 1.08, -0.05));
  for (const x of [-0.3, 0.3]) bin.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10).rotateZ(Math.PI / 2), a.material(0x1c1c1c), x, 0.08, -0.32));
  const flames = new THREE.Group();
  const materials: THREE.Material[] = [];
  for (const [r, h, c, x, z] of [[0.28, 0.8, 0xff7a1a, 0, 0], [0.18, 0.6, 0xffd23f, 0.12, 0.08], [0.16, 0.55, 0xff9f43, -0.14, -0.06]] as const) {
    const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    materials.push(m);
    const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10, 1, true).translate(0, h / 2, 0), m);
    f.position.set(x, 0, z);
    flames.add(f);
  }
  flames.position.y = 1.1;
  bin.add(flames);
  return { bin, flames, materials };
}

/** An orange traffic cone. */
export function buildCone(a: AssetRegistry): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.4, 0.04, 0.4), a.material(0x1c1c1c), 0, 0.02, 0));
  g.add(mesh(new THREE.ConeGeometry(0.16, 0.6, 12), a.material(0xf07830, { roughness: 0.5 }), 0, 0.33, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.1, 12), a.material(0xf4f4f0), 0, 0.36, 0));
  return g;
}

/** A bike lying on its side (after a fall). */
export function buildFallenBike(a: AssetRegistry, paint: number): THREE.Group {
  const bike = buildBike(a, paint).root;
  bike.rotation.z = Math.PI / 2 - 0.12;
  bike.position.y = 0.05;
  const g = new THREE.Group();
  g.add(bike);
  return g;
}

/** Something a thief runs off with: a handbag (with a handle) or a sack with a "$" patch. */
export function buildLoot(a: AssetRegistry, kind: 'bag' | 'sack'): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'bag') {
    const red = a.material(0xc8324a, { roughness: 0.45, clearcoat: 0.6 });
    g.add(mesh(new THREE.BoxGeometry(0.34, 0.24, 0.12), red, 0, 0, 0));
    const handle = mesh(new THREE.TorusGeometry(0.1, 0.018, 6, 14, Math.PI), a.material(0x3a2418), 0, 0.12, 0);
    g.add(handle, mesh(new THREE.BoxGeometry(0.06, 0.04, 0.13), a.material(0xf2c230, { metalness: 0.8, roughness: 0.3 }), 0, 0.05, 0));
  } else {
    const sack = mesh(new THREE.SphereGeometry(0.22, 12, 10), a.material(0x9a7a4e, { roughness: 0.9 }), 0, 0, 0);
    sack.scale.set(1, 1.15, 0.9);
    const tie = mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.12, 8), a.material(0x7a5e3a, { roughness: 0.9 }), 0, 0.26, 0);
    const patch = mesh(new THREE.CircleGeometry(0.09, 14), a.material(0xf2c230, { roughness: 0.5 }), 0, 0.02, 0.2);
    g.add(sack, tie, patch);
  }
  return g;
}

/** A car that broke down: hood up, steam puffing, orange hazard lights (blink them via `hazards`). */
export function buildBrokenCar(a: AssetRegistry, paint: number): { car: THREE.Group; hazards: THREE.MeshStandardMaterial } {
  const model = buildCar(a, paint, 0);
  const hazards = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xffa020, emissiveIntensity: 0, roughness: 0.3, toneMapped: false });
  for (const [x, z] of [[-0.66, 1.99], [0.66, 1.99], [-0.6, -2.19], [0.6, -2.19]] as const) model.root.add(mesh(new THREE.BoxGeometry(0.16, 0.05, 0.12), hazards, x, z > 0 ? 0.6 : 0.79, z));
  // The bonnet stands open on its stay; under it the engine bay.
  const bonnet = new Parts(a);
  bonnet.add(paintMaterial(a, paint), new RoundedBoxGeometry(1.26, 0.03, 1.0, 2, 0.014), [0, 0, 0.5]);
  bonnet.soft(FIN.plastic, 1.1, 0.02, 0.84, 0.01, [0, -0.022, 0.5]);
  const lid = bonnet.build(new THREE.Group());
  lid.position.set(0, 0.99, 1.06);
  lid.rotation.x = -0.95;
  const bay = new Parts(a);
  bay.soft(FIN.under, 1.14, 0.03, 0.86, 0.01, [0, 0.895, 1.56, 0.17]);
  bay.soft(FIN.iron, 0.5, 0.1, 0.42, 0.03, [0.02, 0.93, 1.5, 0.17]);
  bay.soft(FIN.alloy, 0.34, 0.05, 0.3, 0.02, [0.02, 0.99, 1.5, 0.17]);
  bay.soft(FIN.plastic, 0.22, 0.12, 0.2, 0.03, [-0.4, 0.93, 1.42, 0.17]);
  bay.soft([0xc9cdd0, 0.5, 0], 0.16, 0.1, 0.16, 0.03, [0.42, 0.93, 1.44, 0.17]);
  bay.tube(FIN.steel, { x: 0.52, y: 0.92, z: 1.7 }, { x: 0.5, y: 1.52, z: 1.5 }, 0.01, 5);
  model.root.add(lid, bay.build(new THREE.Group()));
  return { car: model.root, hazards };
}
