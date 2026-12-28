import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import { blob, frond, noise3, rock, shadeVertical, trunk } from './Shapes';
import { registerTrees } from './Trees';

type Build = (g: THREE.Group, a: AssetRegistry) => void;

const WIND = 0.022;

function put(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: readonly [number, number, number] = [0, 0, 0],
  rotation: readonly [number, number, number] = [0, 0, 0],
): void {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  group.add(mesh);
}

/** Shared vertex-colored materials: bark and foliage sway gently in the wind. */
const bark = (a: AssetRegistry): THREE.Material => a.material(0xffffff, { vertexColors: true, roughness: 0.95, wind: WIND });
const leaves = (a: AssetRegistry): THREE.Material => a.material(0xffffff, { vertexColors: true, roughness: 0.85, wind: WIND });
const fronds = (a: AssetRegistry): THREE.Material =>
  a.material(0xffffff, { vertexColors: true, roughness: 0.8, wind: WIND * 1.5, side: THREE.DoubleSide });
const stone = (a: AssetRegistry): THREE.Material => a.material(0xffffff, { vertexColors: true, roughness: 0.9, flat: true });

const BUILDERS: Record<string, Build> = {
  'veg.flowers': (g, a) => {
    const colors = [0xff7eb6, 0xffd84d, 0xffffff, 0xb28dff, 0xff9a5c];
    put(g, shadeVertical(blob(0.35, 1, 0.3, 4, 0.45), 0x4f9a3a, 0.5), leaves(a), [0, 0.1, 0]);
    for (let i = 0; i < 6; i++) {
      const x = Math.cos(i * 2.4) * 0.3;
      const z = Math.sin(i * 2.4) * 0.3;
      put(g, shadeVertical(new THREE.CylinderGeometry(0.015, 0.02, 0.45, 3).translate(0, 0.22, 0), 0x3f8a40, 0.3), leaves(a), [x, 0, z]);
      put(g, shadeVertical(blob(0.08, 0, 0.1, i), colors[i % colors.length] ?? 0xffffff, 0.1), leaves(a), [x, 0.47, z]);
    }
  },
  'veg.cactus.ball': (g, a) => {
    put(g, shadeVertical(blob(0.36, 2, 0.08, 5, 0.8), 0x4f8f4a, 0.35, 0.2), leaves(a), [0, 0.28, 0]);
    put(g, shadeVertical(blob(0.1, 1, 0.2, 6), 0xff6fae, 0.1), leaves(a), [0, 0.58, 0]);
  },
  'veg.bush.dead': (g, a) => {
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      put(g, shadeVertical(trunk(0.04, 0.015, 0.9, 0.25, 4), 0x9b7a55, 0.3), bark(a), [0, 0, 0], [Math.sin(ang) * 0.45, ang, Math.cos(ang) * 0.45]);
    }
  },
  'prop.rock': (g, a) => put(g, shadeVertical(rock(0.9, 1), 0x9d9c96, 0.35, 0.25), stone(a), [0, 0.15, 0]),
  'veg.rock.red': (g, a) => put(g, shadeVertical(rock(1.0, 2, 0.7), 0xb8683f, 0.35, 0.25), stone(a), [0, 0.2, 0]),
  'veg.rock.snow': (g, a) => {
    put(g, shadeVertical(rock(0.9, 3), 0x8e939a, 0.35, 0.25), stone(a), [0, 0.15, 0]);
    put(g, shadeVertical(rock(0.75, 4, 0.35), 0xf4f8ff, 0.1, 0.05), stone(a), [0, 0.55, 0]);
  },
  'veg.mushroom': (g, a) => {
    put(g, shadeVertical(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 8).translate(0, 0.15, 0), 0xf5ecd7, 0.3), leaves(a));
    const cap = shadeVertical(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0xd8453a, 0.3);
    // White spots.
    const pos = cap.getAttribute('position');
    const colors = cap.getAttribute('color');
    for (let i = 0; i < pos.count; i++) {
      if (noise3(pos.getX(i) * 20, pos.getY(i) * 20, pos.getZ(i) * 20) > 0.72) colors.setXYZ(i, 1, 1, 1);
    }
    put(g, cap, leaves(a), [0, 0.28, 0]);
  },
  'veg.grass.beach': (g, a) => {
    for (let i = 0; i < 7; i++) {
      const blade = frond(0.9, 0.1, -0.1, 3).rotateZ(Math.PI / 2 - 0.35);
      put(g, shadeVertical(blade, 0xb9c96a, 0.4, 0.2, i), fronds(a), [0, 0, 0], [0, (i / 7) * Math.PI * 2, 0]);
    }
  },
};

/** Register plants, rocks and trees (trees also have far-away `#lod` variants, see Trees). */
export function registerVegetationAssets(assets: AssetRegistry): void {
  registerTrees(assets);
  for (const [id, build] of Object.entries(BUILDERS)) {
    assets.register(id, (registry) => {
      const group = new THREE.Group();
      build(group, registry);
      return group;
    });
  }
}
