import * as THREE from 'three';
import type { Engine } from '../../core/Engine';
import { type PetModel, buildPet } from '../Pet';
import { makeBell } from '../AlpsLife';
import type { PropId } from './StoryTypes';

/** The dog of a story: where its legs and tail are, to make it trot. */
export type Dog = PetModel;

/** Something that lies or stands somewhere in a story. The origin is on the ground. */
export function makeProp(engine: Engine, id: PropId): { root: THREE.Group; dog: Dog | null } {
  const root = new THREE.Group();
  root.name = `Story:${id}`;
  const mat = (color: number, o: { roughness?: number; metalness?: number } = {}): THREE.Material => engine.assets.material(color, { roughness: 0.7, ...o });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, ry = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  switch (id) {
    case 'bell': {
      const bell = makeBell(engine);
      bell.position.y = 1.1;
      root.add(bell);
      // On a pallet, so it doesn't stand on the ground.
      const wood = mat(0xb98a52);
      for (const z of [-0.45, 0, 0.45]) add(new THREE.BoxGeometry(1.3, 0.05, 0.3), wood, 0, 0.095, z);
      for (const x of [-0.5, 0.5]) add(new THREE.BoxGeometry(0.12, 0.07, 1.2), wood, x, 0.035, 0);
      break;
    }
    case 'trace': {
      // The marks of two tyres, and a sticker from the race track.
      const dark = mat(0x4a3a2c, { roughness: 1 });
      for (const x of [-0.7, 0.7]) for (let k = 0; k < 7; k++) add(new THREE.BoxGeometry(0.24, 0.03, 0.15), dark, x, 0.012, (k - 3) * 0.27);
      const flag = add(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 24), mat(0xc4342c), 0.15, 0.03, 0.2);
      flag.rotation.x = 0.12;
      add(new THREE.CylinderGeometry(0.12, 0.12, 0.022, 20), mat(0xf2f2ee), 0.15, 0.036, 0.2);
      break;
    }
    case 'bronze': {
      const bronze = mat(0xb98a3e, { roughness: 0.35, metalness: 0.8 });
      add(new THREE.CylinderGeometry(0.09, 0.09, 0.7, 14).rotateZ(Math.PI / 2), bronze, 0, 0.09, 0.1, 0.4);
      add(new THREE.TorusGeometry(0.2, 0.05, 10, 24).rotateX(Math.PI / 2), bronze, 0.2, 0.05, -0.25);
      add(new THREE.BoxGeometry(0.34, 0.14, 0.2), bronze, -0.25, 0.07, -0.2, 0.7);
      break;
    }
    case 'part': {
      const rubber = mat(0x22252a, { roughness: 0.9 });
      const rim = mat(0xb8bec2, { roughness: 0.3, metalness: 0.8 });
      for (let k = 0; k < 2; k++) {
        add(new THREE.TorusGeometry(0.26, 0.11, 12, 28).rotateX(Math.PI / 2), rubber, k * 0.05, 0.12 + k * 0.22, 0);
        add(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 20), rim, k * 0.05, 0.12 + k * 0.22, 0);
      }
      break;
    }
    case 'paw': {
      const mud = mat(0x5a4632, { roughness: 1 });
      for (let k = 0; k < 4; k++) {
        const [x, z] = [k % 2 ? 0.16 : -0.16, (k - 1.5) * 0.42];
        add(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 16), mud, x, 0.012, z);
        for (const a of [-0.6, 0, 0.6]) add(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 10), mud, x + Math.sin(a) * 0.14, 0.012, z + Math.cos(a) * 0.14);
      }
      break;
    }
    case 'print': {
      const shade = mat(0x5a4632, { roughness: 1 });
      for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 18).scale(0.8, 1, 1.7), shade, k % 2 ? 0.17 : -0.17, 0.02, (k - 1.5) * 0.6);
      break;
    }
    case 'cake': {
      const cream = mat(0xf6ead2);
      const pink = mat(0xd98a9a);
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 32), mat(0xe8e6e0), 0, 0.015, 0);
      add(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 32), cream, 0, 0.13, 0);
      add(new THREE.CylinderGeometry(0.355, 0.355, 0.05, 32), pink, 0, 0.23, 0);
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 28), cream, 0, 0.33, 0);
      add(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 28), pink, 0, 0.41, 0);
      for (let k = 0; k < 8; k++) add(new THREE.SphereGeometry(0.035, 12, 9), mat(0xc4342c, { roughness: 0.35 }), Math.sin((k * Math.PI) / 4) * 0.28, 0.28, Math.cos((k * Math.PI) / 4) * 0.28);
      break;
    }
    case 'wallet':
      add(new THREE.BoxGeometry(0.3, 0.06, 0.2), mat(0x8a4a2c), 0, 0.03, 0, 0.5);
      add(new THREE.BoxGeometry(0.06, 0.064, 0.05), mat(0xb98a3e, { metalness: 0.7, roughness: 0.4 }), 0.1, 0.032, -0.04, 0.5);
      break;
    case 'dog': {
      const dog = buildPet('dog', 0xc89058);
      root.add(dog.root);
      return { root, dog };
    }
  }
  return { root, dog: null };
}
