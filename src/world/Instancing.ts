import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';

export interface InstancingOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/**
 * Build one InstancedMesh per part of a registered asset: N trees cost
 * (parts) draw calls instead of N × parts. Geometry and materials are shared
 * and owned by the AssetRegistry; disposing the returned meshes only frees
 * their instance buffers.
 */
export function createInstanced(
  assets: AssetRegistry,
  assetId: string,
  transforms: readonly THREE.Matrix4[],
  options: InstancingOptions = {},
): THREE.InstancedMesh[] {
  if (transforms.length === 0) return [];
  const combined = new THREE.Matrix4();
  return assets.getInstanceParts(assetId).map((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
    transforms.forEach((transform, i) => {
      mesh.setMatrixAt(i, combined.multiplyMatrices(transform, part.matrix));
    });
    mesh.instanceMatrix.needsUpdate = true;
    // Needed so frustum culling uses the bounds of all instances, not the template.
    mesh.computeBoundingSphere();
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? false;
    mesh.name = `${assetId}#instanced`;
    return mesh;
  });
}

/** Convenience: position + Y rotation + uniform scale → matrix. */
export function placement(x: number, y: number, z: number, rotationY: number, scale: number): THREE.Matrix4 {
  const quaternion = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    quaternion,
    new THREE.Vector3(scale, scale, scale),
  );
}
