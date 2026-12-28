import * as THREE from 'three';
import type { ItemId } from '../config/items';

const mat = (color: number, rough = 0.6, emissive = 0): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, emissive: emissive ? color : 0, emissiveIntensity: emissive });

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const out = new THREE.Mesh(g, m);
  out.position.set(x, y, z);
  out.castShadow = true;
  return out;
}

/**
 * A small 3D model of a backpack item, as held in the hand (origin in the
 * palm, "up" along +Y). The balloon floats above on a string.
 */
export function itemModel(id: ItemId): THREE.Group {
  const g = new THREE.Group();
  switch (id) {
    case 'apple':
      g.add(mesh(new THREE.SphereGeometry(0.07, 14, 10), mat(0xd8322a, 0.35), 0, 0.06, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.04, 5), mat(0x6b4a34), 0, 0.14, 0));
      break;
    case 'water':
      g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 12), mat(0x7fc8f0, 0.1), 0, 0.1, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8), mat(0x2f6fd6), 0, 0.22, 0));
      break;
    case 'icecream':
      g.add(mesh(new THREE.ConeGeometry(0.045, 0.14, 12).rotateX(Math.PI), mat(0xd9a060, 0.8), 0, 0.05, 0));
      g.add(mesh(new THREE.SphereGeometry(0.055, 12, 10), mat(0xffc0d8, 0.8), 0, 0.14, 0));
      g.add(mesh(new THREE.SphereGeometry(0.045, 12, 10), mat(0xfff4c0, 0.8), 0, 0.2, 0));
      break;
    case 'bread':
      g.add(mesh(new THREE.CapsuleGeometry(0.045, 0.18, 4, 10).rotateZ(Math.PI / 2), mat(0xc98a44, 0.8), 0, 0.04, 0));
      break;
    case 'cookie':
      g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.015, 16).rotateX(Math.PI / 2), mat(0xc98a44, 0.8), 0, 0.06, 0));
      break;
    case 'ball':
      g.add(mesh(new THREE.SphereGeometry(0.11, 16, 12), mat(0xffffff, 0.5), 0, 0.1, 0));
      g.add(mesh(new THREE.SphereGeometry(0.112, 8, 6), new THREE.MeshStandardMaterial({ color: 0x1d2a44, wireframe: true }), 0, 0.1, 0));
      break;
    case 'balloon': {
      const color = [0xff4d6d, 0x3fa7ff, 0xffd23f, 0x6ccf5f][Math.floor(Math.random() * 4)] ?? 0xff4d6d;
      g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.2, 4), mat(0xffffff), 0, 0.6, 0));
      g.add(mesh(new THREE.SphereGeometry(0.22, 16, 12).scale(1, 1.2, 1), mat(color, 0.25, 0.08), 0, 1.4, 0));
      break;
    }
    case 'teddy': {
      const fur = mat(0xb07a45, 1);
      g.add(mesh(new THREE.SphereGeometry(0.09, 12, 10), fur, 0, 0.08, 0));
      g.add(mesh(new THREE.SphereGeometry(0.07, 12, 10), fur, 0, 0.2, 0));
      g.add(mesh(new THREE.SphereGeometry(0.025, 8, 6), fur, 0.05, 0.26, 0));
      g.add(mesh(new THREE.SphereGeometry(0.025, 8, 6), fur, -0.05, 0.26, 0));
      break;
    }
    case 'book':
      g.add(mesh(new THREE.BoxGeometry(0.16, 0.2, 0.04), mat(0x2f6fd6), 0, 0.1, 0));
      g.add(mesh(new THREE.BoxGeometry(0.15, 0.19, 0.041), mat(0xf4f1ea), 0.005, 0.1, 0));
      break;
    case 'flower':
      g.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 5), mat(0x4f8a3a), 0, 0.15, 0));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0xff5a7a), Math.cos(a) * 0.03, 0.31, Math.sin(a) * 0.03));
      }
      g.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), mat(0xffd23f), 0, 0.32, 0));
      break;
    case 'bone':
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8).rotateZ(Math.PI / 2), mat(0xf4efe4), 0, 0.05, 0));
      for (const x of [-0.08, 0.08]) {
        g.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0xf4efe4), x, 0.07, 0));
        g.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0xf4efe4), x, 0.03, 0));
      }
      break;
  }
  return g;
}

export function disposeItemModel(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose();
  });
  g.removeFromParent();
}
