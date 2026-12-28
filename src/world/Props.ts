import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import { blob, shadeVertical } from './Shapes';

/**
 * Generic props registered by id (trees and rocks live in VegetationAssets,
 * street furniture in city/CityAssets). Origins sit on the ground.
 */
export function registerPropAssets(assets: AssetRegistry): void {
  assets.register('prop.cloud', (a) => {
    const group = new THREE.Group();
    // Soft cumulus: bright tops, gray-blue bellies. Ignores fog so it stays visible in the sky.
    const material = a.material(0xffffff, { vertexColors: true, roughness: 1, emissive: 0x9fb4c8, emissiveIntensity: 0.35, fog: false });
    const puffs: Array<[number, number, number, number]> = [
      [0, 0, 0, 1.5],
      [1.5, -0.25, 0.3, 1.1],
      [-1.4, -0.3, -0.1, 1.15],
      [0.5, 0.65, -0.3, 1.0],
      [-0.6, 0.4, 0.5, 0.9],
    ];
    puffs.forEach(([x, y, z, r], i) => {
      const mesh = new THREE.Mesh(shadeVertical(blob(r, 2, 0.2, i * 1.7, 0.8), 0xffffff, 0.35, 0.05, i), material);
      mesh.position.set(x, y, z);
      group.add(mesh);
    });
    return group;
  });

  assets.register('prop.fence.post', (a) => {
    const group = new THREE.Group();
    const wood = a.material(0x9c7550, { roughness: 0.9 });
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 0.16), wood);
    post.position.y = 0.5;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, 5), wood);
    rail.position.set(0, 0.7, 2.5);
    const rail2 = rail.clone();
    rail2.position.y = 0.35;
    group.add(post, rail, rail2);
    return group;
  });
}
