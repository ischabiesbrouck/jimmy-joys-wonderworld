import * as THREE from 'three';
import { VEGETATION_ASSETS, VEGETATION_COLLIDERS } from '../config/biomes';
import { WORLD } from '../config/world';
import type { InstancePart } from '../core/AssetRegistry';
import type { Engine } from '../core/Engine';
import { addSnow } from '../render/SnowCover';
import type { Chunk } from './Chunk';
import { VEG_STRIDE } from './ChunkGen';
import { TREE_LODS } from './Trees';

type Tier = 'near' | 'far';
type Source = { data: Float32Array; step: number };

/** Detailed plants within this radius of the player; low-detail models beyond. */
const NEAR_RADIUS = 60;
/** The near set is rebuilt with this margin, after moving this far. */
const NEAR_MARGIN = 14;
const NEAR_REFRESH = 8;

/** One InstancedMesh per part of one asset, with a growable capacity. */
class InstancedAsset {
  private meshes: THREE.InstancedMesh[] = [];
  private capacity = 0;
  private readonly parts: InstancePart[];
  private readonly materials: THREE.Material[];
  private readonly parent: THREE.Object3D;
  private readonly castShadow: boolean;
  private readonly e = new Float32Array(16);

  constructor(parts: InstancePart[], materials: THREE.Material[], parent: THREE.Object3D, castShadow: boolean) {
    this.parts = parts;
    this.materials = materials;
    this.parent = parent;
    this.castShadow = castShadow;
  }

  /** Fill from sources; `step` 2 keeps every other instance (distant thinning). Optional point filter. */
  set(sources: Source[], keep?: (x: number, z: number) => boolean): number {
    let count = 0;
    for (const { data, step } of sources) count += Math.ceil(data.length / VEG_STRIDE / step);
    if (count > this.capacity) this.grow(Math.ceil(count * 1.4) + 16);
    // Parts are pre-merged in template space (identity), so each matrix is rotY × scale + translation.
    const targets = this.meshes.map((mesh) => mesh.instanceMatrix.array as Float32Array);
    const e = this.e;
    let n = 0;
    for (const { data, step } of sources) {
      for (let i = 0; i < data.length; i += VEG_STRIDE * step) {
        const x = data[i] ?? 0;
        const z = data[i + 2] ?? 0;
        if (keep && !keep(x, z)) continue;
        const s = data[i + 4] ?? 1;
        const c = Math.cos(data[i + 3] ?? 0) * s;
        const sn = Math.sin(data[i + 3] ?? 0) * s;
        e[0] = c; e[1] = 0; e[2] = -sn; e[3] = 0;
        e[4] = 0; e[5] = s; e[6] = 0; e[7] = 0;
        e[8] = sn; e[9] = 0; e[10] = c; e[11] = 0;
        e[12] = x; e[13] = data[i + 1] ?? 0; e[14] = z; e[15] = 1;
        for (const target of targets) target.set(e, n * 16);
        n++;
      }
    }
    for (const mesh of this.meshes) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = n > 0;
    }
    return n;
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.meshes = [];
  }

  private grow(capacity: number): void {
    this.dispose();
    this.capacity = capacity;
    this.meshes = this.parts.map((part, p) => {
      const mesh = new THREE.InstancedMesh(part.geometry, this.materials[p] ?? part.material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = this.castShadow;
      mesh.receiveShadow = true;
      // One mesh spans every loaded chunk, so per-mesh culling can't help.
      mesh.frustumCulled = false;
      this.parent.add(mesh);
      return mesh;
    });
  }
}

/**
 * All vegetation in two global instanced tiers per asset:
 * - near: full-detail models within 60 m, casting shadows (rebuilt as the player moves);
 * - far: low-detail models (`#lod`) everywhere else; small plants only nearby; the outer ring thinned.
 * A vertex-shader test on each instance's position swaps tiers exactly at the
 * radius, so nothing is drawn twice. Draw calls stay constant.
 */
export class VegetationLayer {
  readonly group = new THREE.Group();
  private readonly engine: Engine;
  private readonly near: InstancedAsset[];
  private readonly far: InstancedAsset[];
  private readonly lodCenter = { value: new THREE.Vector2() };
  private readonly lodRadius = { value: NEAR_RADIUS };
  private readonly tierMaterials = new Map<string, THREE.Material>();
  private readonly nearAt = new THREE.Vector2(Number.NaN, Number.NaN);
  private nearCount = 0;
  private farCount = 0;

  constructor(engine: Engine) {
    this.engine = engine;
    this.group.name = 'Vegetation';
    engine.scene.add(this.group);
    const make = (id: string, tier: Tier): InstancedAsset => {
      const parts = engine.assets.getInstanceParts(tier === 'far' && TREE_LODS.includes(id) ? `${id}#lod` : id);
      return new InstancedAsset(parts, parts.map((p) => this.tierMaterial(p.material, tier)), this.group, tier === 'near');
    };
    this.near = VEGETATION_ASSETS.map((id) => make(id, 'near'));
    this.far = VEGETATION_ASSETS.map((id) => make(id, 'far'));
  }

  get count(): number {
    return this.nearCount + this.farCount;
  }

  /** Every frame: move the swap radius with the player; refresh the near set now and then. */
  update(x: number, z: number, chunks: Iterable<Chunk>, force: boolean): void {
    this.lodCenter.value.set(x, z);
    if (!force && this.nearAt.distanceTo(this.lodCenter.value) < NEAR_REFRESH) return;
    this.nearAt.set(x, z);
    const reach = NEAR_RADIUS + NEAR_MARGIN;
    const close = [...chunks].filter((c) => {
      const nx = Math.max(c.originX, Math.min(x, c.originX + WORLD.chunkSize));
      const nz = Math.max(c.originZ, Math.min(z, c.originZ + WORLD.chunkSize));
      return (nx - x) ** 2 + (nz - z) ** 2 <= reach * reach;
    });
    const keep = (px: number, pz: number): boolean => (px - x) ** 2 + (pz - z) ** 2 <= reach * reach;
    this.nearCount = 0;
    VEGETATION_ASSETS.forEach((_, a) => {
      const sources: Source[] = [];
      for (const chunk of close) {
        const data = chunk.payload.vegetation[a];
        if (data && data.length > 0) sources.push({ data, step: 1 });
      }
      this.nearCount += this.near[a]?.set(sources, keep) ?? 0;
    });
  }

  /** When the loaded chunk set changes. */
  rebuildFar(chunks: Iterable<Chunk>, distance: (chunk: Chunk) => number): void {
    const list = [...chunks];
    this.farCount = 0;
    VEGETATION_ASSETS.forEach((_, a) => {
      const small = !VEGETATION_COLLIDERS[a];
      const sources: Source[] = [];
      for (const chunk of list) {
        const data = chunk.payload.vegetation[a];
        if (!data || data.length === 0) continue;
        const d = distance(chunk);
        if (small && d > WORLD.physicsRadius) continue;
        sources.push({ data, step: d >= WORLD.loadRadius ? 2 : 1 });
      }
      this.farCount += this.far[a]?.set(sources) ?? 0;
    });
  }

  dispose(): void {
    for (const layer of [...this.near, ...this.far]) layer.dispose();
    for (const m of this.tierMaterials.values()) m.dispose();
    this.group.removeFromParent();
  }

  /** Clone a registry material with the tier swap (and wind) baked into its vertex shader. */
  private tierMaterial(source: THREE.Material, tier: Tier): THREE.Material {
    const key = `${source.uuid}|${tier}`;
    const cached = this.tierMaterials.get(key);
    if (cached) return cached;
    const material = source.clone();
    const wind = typeof source.userData.wind === 'number' ? (source.userData.wind as number) : 0;
    const patch = source.userData.patch as ((shader: THREE.WebGLProgramParametersWithUniforms) => void) | undefined;
    const windTime = this.engine.assets.windTime;
    const center = this.lodCenter;
    const radius = this.lodRadius;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windTime;
      shader.uniforms.uLodCenter = center;
      shader.uniforms.uLodRadius = radius;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform vec2 uLodCenter;\nuniform float uLodRadius;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec2 instXZ = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
            float lodD = distance(instXZ, uLodCenter);
            ${tier === 'near' ? 'if (lodD > uLodRadius) transformed = vec3(0.0);' : 'if (lodD <= uLodRadius) transformed = vec3(0.0);'}
            float windAmount = max(position.y - 0.4, 0.0) * ${wind.toFixed(3)};
            transformed.x += sin(uWindTime * 1.4 + instXZ.x * 0.21 + instXZ.y * 0.13) * windAmount;
            transformed.z += cos(uWindTime * 1.1 + instXZ.y * 0.19 + position.y * 0.3) * windAmount * 0.7;
          #endif`,
        );
      patch?.(shader);
    };
    material.customProgramCacheKey = () => `veg-${tier}-${wind}-${String(source.userData.patchKey ?? '')}`;
    if (material instanceof THREE.MeshStandardMaterial) addSnow(material, { amount: 0.85, key: 'veg' });
    this.tierMaterials.set(key, material);
    return material;
  }
}
