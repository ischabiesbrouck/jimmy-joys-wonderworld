import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';

/** Usual drawing distance (m). */
const RADIUS = 280;
/** Focus must move this far before the lists are rebuilt. */
const REFRESH = 25;
/** (Sooner where there are flower beds.) */
const REFRESH_FINE = 8;
/** Things that have one switch to their simpler `#lod` model beyond this distance. */
const NEAR = 85;
/** Exceptions: things too small to miss from further away, and a landmark that must not pop up. */
const REACH: Record<string, number> = { 'city.bench': 150, 'city.bin': 150, 'city.hydrant': 150, 'park.picnic': 150, 'park.reeds': 90, 'park.lilies': 80, 'town.tree.giant': 1400 };
/** Small plants, by the hundred: their own short distances, and no shadows of their own. */
const FLOWER = /^park\.(tulip|lavender|marigold|begonia)/;
const FLOWER_NEAR = 26;
const FLOWER_REACH = 130;

interface Layer {
  meshes: THREE.InstancedMesh[];
  placements: Float32Array[];
  from: number;
  to: number;
}

/** Street furniture and trees as instances of assets: only what is near the explorer, simpler further off. */
export class PropField {
  readonly group = new THREE.Group();
  private readonly assets: AssetRegistry;
  private readonly layers: Layer[] = [];
  private fine = false;
  private readonly at = new THREE.Vector2(Number.NaN, Number.NaN);

  constructor(assets: AssetRegistry) {
    this.assets = assets;
    this.group.name = 'props';
  }

  add(asset: string, transforms: readonly THREE.Matrix4[]): void {
    const flower = FLOWER.test(asset);
    const reach = flower ? FLOWER_REACH : (REACH[asset] ?? RADIUS);
    const near = flower ? FLOWER_NEAR : asset === 'park.hedge' ? 45 : NEAR;
    this.fine ||= flower;
    const lod = `${asset}#lod`;
    if (this.assets.has(lod)) {
      this.layer(asset, transforms, 0, near);
      this.layer(lod, transforms, near, reach);
    } else this.layer(asset, transforms, 0, reach);
  }

  update(x: number, z: number): void {
    if (Math.hypot(x - this.at.x, z - this.at.y) <= (this.fine ? REFRESH_FINE : REFRESH)) return;
    this.at.set(x, z);
    for (const layer of this.layers) {
      let n = 0;
      const targets = layer.meshes.map((mesh) => mesh.instanceMatrix.array as Float32Array);
      for (const e of layer.placements) {
        const d = Math.hypot((e[12] ?? 0) - x, (e[14] ?? 0) - z);
        if (d < layer.from || d >= layer.to) continue;
        for (const t of targets) t.set(e, n * 16);
        n++;
      }
      for (const mesh of layer.meshes) {
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** (The geometry belongs to the asset registry.) */
  dispose(): void {
    for (const { meshes } of this.layers) for (const mesh of meshes) mesh.dispose();
    this.group.removeFromParent();
  }

  private layer(asset: string, transforms: readonly THREE.Matrix4[], from: number, to: number): void {
    const meshes = this.assets.getInstanceParts(asset).map((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, transforms.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = !part.material.transparent && !FLOWER.test(asset);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.name = asset;
      this.group.add(mesh);
      return mesh;
    });
    this.layers.push({ meshes, placements: transforms.map((t) => Float32Array.from(t.elements)), from, to });
  }
}
