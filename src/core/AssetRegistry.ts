import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type AssetParams = Readonly<Record<string, number | string | boolean>>;
export type AssetFactory = (assets: AssetRegistry, params?: AssetParams) => THREE.Object3D;

/** One mesh of a template, baked into template space, ready for InstancedMesh. */
export interface InstancePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
}

/**
 * A copy of `source` that can merge with others of the same material: no index, only the attributes the material
 * uses, moved by `matrix` (a mirrored matrix keeps its faces the right way round).
 */
export function bakeGeometry(source: THREE.BufferGeometry, material: THREE.Material, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source.clone();
  const m = material as THREE.MeshStandardMaterial;
  const extra = (material.userData.attributes as string[] | undefined) ?? [];
  for (const name of Object.keys(g.attributes)) {
    if (!(extra.includes(name) || name === 'position' || name === 'normal' || (name === 'color' && m.vertexColors) || (name === 'uv' && m.map))) g.deleteAttribute(name);
  }
  if (m.vertexColors && !g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  if (matrix.determinant() < 0) {
    for (const attribute of Object.values(g.attributes) as THREE.BufferAttribute[]) {
      const { array, itemSize: n } = attribute;
      for (let t = 0; t < array.length; t += n * 3) for (let k = 0; k < n; k++) [array[t + k], array[t + n + k]] = [array[t + n + k]!, array[t + k]!];
    }
  }
  return g;
}

export interface MaterialOptions {
  /** Faceted look (rocks). Default: smooth shading. */
  flat?: boolean;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  /** Multiply by per-vertex colors (baked shading / variation). */
  vertexColors?: boolean;
  /** Set false for sky objects (clouds) that must stay visible beyond the fog. */
  fog?: boolean;
  /** Sway in the wind (vegetation); strength scales with height above the asset origin. */
  wind?: number;
  side?: THREE.Side;
  /** Extra emissive intensity at night (lamps, lit signs); driven by the day/night system. */
  glow?: number;
  /** Car-paint look: a glossy clear coat over the base color (uses MeshPhysicalMaterial). */
  clearcoat?: number;
}

/**
 * Every visual in the game is created through this registry by string id
 * (e.g. "avatar.explorer", "prop.tree.round"). Today the factories build
 * procedural meshes; later a CC0 glTF can be registered under the same id
 * with `register(id, factory, true)` and no gameplay code changes.
 *
 * Materials are shared and owned by the registry: callers dispose geometry only.
 */
export class AssetRegistry {
  /** Shared clock for wind animation (advanced by the world each frame). */
  readonly windTime = { value: 0 };
  /** 0 = day … 1 = full night, for materials that light up by themselves. */
  readonly night = { value: 0 };
  private readonly factories = new Map<string, AssetFactory>();
  private readonly instanceParts = new Map<string, InstancePart[]>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly customs = new Map<string, THREE.Material>();
  /** Materials that glow brighter at night (lamps, lit windows of vehicles, runway lights). */
  private readonly glowing = new Map<THREE.MeshStandardMaterial, { base: number; glow: number }>();

  private lightPool: THREE.MeshBasicMaterial | null = null;
  private headlight: THREE.MeshBasicMaterial | null = null;

  /** 0 = day, 1 = full night: lamps and lights brighten accordingly. */
  setNight(night: number): void {
    this.night.value = night;
    for (const [material, { base, glow }] of this.glowing) material.emissiveIntensity = base + glow * night;
    if (this.lightPool) {
      this.lightPool.opacity = night * 0.75;
      this.lightPool.visible = night > 0.02;
    }
    if (this.headlight) {
      this.headlight.opacity = night * 0.3;
      this.headlight.visible = night > 0.02;
    }
  }

  /** Additive radial glow used for pools of lamplight on the ground (fades in at night). */
  lightPoolMaterial(): THREE.MeshBasicMaterial {
    if (this.lightPool) return this.lightPool;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.lightPool = new THREE.MeshBasicMaterial({
      map: texture,
      color: 0xffc680,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.lightPool.visible = false;
    this.lightPool.userData.noAO = true;
    return this.lightPool;
  }

  /** The same, cooler and softer: what headlamps throw on the road. */
  headlightMaterial(): THREE.MeshBasicMaterial {
    if (!this.headlight) {
      this.headlight = this.lightPoolMaterial().clone();
      this.headlight.color.setHex(0xe4e8f2);
      this.headlight.opacity = this.night.value * 0.3;
    }
    return this.headlight;
  }

  /**
   * A shared material made elsewhere (its own shader), kept under `key`. `userData.attributes` names the vertex
   * attributes it needs besides position and normal, so they survive merging.
   */
  custom<T extends THREE.Material>(key: string, make: () => T): T {
    let material = this.customs.get(key);
    if (!material) this.customs.set(key, (material = make()));
    return material as T;
  }

  register(id: string, factory: AssetFactory, replace = false): void {
    if (this.factories.has(id) && !replace) {
      throw new Error(`[AssetRegistry] "${id}" already registered (pass replace=true to override)`);
    }
    this.factories.set(id, factory);
    this.instanceParts.delete(id);
  }

  has(id: string): boolean {
    return this.factories.has(id);
  }

  /** Build a fresh object for `id`. The caller owns its geometries. */
  create(id: string, params?: AssetParams): THREE.Object3D {
    const factory = this.factories.get(id);
    if (!factory) throw new Error(`[AssetRegistry] unknown asset "${id}"`);
    const object = factory(this, params);
    object.userData.assetId = id;
    return object;
  }

  /**
   * Flatten a template into parts for instancing (vegetation, props).
   * Meshes that share a material are merged into one geometry, so an
   * instanced asset costs one draw call per distinct material.
   */
  getInstanceParts(id: string): InstancePart[] {
    const cached = this.instanceParts.get(id);
    if (cached) return cached;
    const template = this.create(id);
    template.updateMatrixWorld(true);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    template.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const material = (Array.isArray(node.material) ? node.material[0] : node.material) as THREE.Material | undefined;
      if (!material) return;
      const geometry = bakeGeometry(node.geometry, material, node.matrixWorld);
      const list = byMaterial.get(material) ?? [];
      list.push(geometry);
      byMaterial.set(material, list);
    });
    const parts: InstancePart[] = [];
    for (const [material, geometries] of byMaterial) {
      const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      parts.push({ geometry: merged, material, matrix: new THREE.Matrix4() });
      if (geometries.length > 1) geometries.forEach((g) => g.dispose());
    }
    AssetRegistry.disposeGeometries(template);
    this.instanceParts.set(id, parts);
    return parts;
  }

  /** Shared PBR material, cached by color and options. */
  material(color: number, options: MaterialOptions = {}): THREE.MeshStandardMaterial {
    const key = `${color}|${JSON.stringify(options)}`;
    let material = this.materials.get(key);
    if (material) return material;
    const params: THREE.MeshStandardMaterialParameters = {
      color,
      flatShading: options.flat ?? false,
      roughness: options.roughness ?? 0.8,
      metalness: options.metalness ?? 0,
      emissive: options.emissive ?? 0x000000,
      emissiveIntensity: options.emissiveIntensity ?? 1,
      transparent: options.transparent ?? false,
      opacity: options.opacity ?? 1,
      vertexColors: options.vertexColors ?? false,
      fog: options.fog ?? true,
      side: options.side ?? THREE.FrontSide,
    };
    material = options.clearcoat
      ? new THREE.MeshPhysicalMaterial({ ...params, clearcoat: options.clearcoat, clearcoatRoughness: 0.08 })
      : new THREE.MeshStandardMaterial(params);
    if (options.wind) this.addWind(material, options.wind);
    if (options.glow) this.glowing.set(material, { base: options.emissiveIntensity ?? 1, glow: options.glow });
    this.materials.set(key, material);
    return material;
  }

  /** Dispose every geometry below `root` (materials stay: they are shared). */
  static disposeGeometries(root: THREE.Object3D): void {
    root.traverse((node) => {
      if (node instanceof THREE.Mesh) node.geometry.dispose();
    });
  }

  dispose(): void {
    for (const parts of this.instanceParts.values()) {
      for (const part of parts) part.geometry.dispose();
    }
    this.instanceParts.clear();
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    for (const material of this.customs.values()) {
      (material as THREE.MeshStandardMaterial).map?.dispose();
      material.dispose();
    }
    this.customs.clear();
  }

  /**
   * Vertex-shader sway: higher vertices move more; each instance gets its own phase. `patch` (named by `key`) changes
   * the shader further. Both are recorded, so systems that clone the material (vegetation tiers) can re-apply them.
   */
  addWind(material: THREE.MeshStandardMaterial, strength: number, key = '', patch?: (shader: THREE.WebGLProgramParametersWithUniforms) => void): void {
    const time = this.windTime;
    material.userData.wind = strength;
    material.userData.patch = patch;
    material.userData.patchKey = key;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec2 windPhase = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
          #else
            vec2 windPhase = vec2(0.0);
          #endif
          float windAmount = max(position.y - 0.4, 0.0) * ${strength.toFixed(3)};
          transformed.x += sin(uWindTime * 1.4 + windPhase.x * 0.21 + windPhase.y * 0.13) * windAmount;
          transformed.z += cos(uWindTime * 1.1 + windPhase.y * 0.19 + position.y * 0.3) * windAmount * 0.7;`,
        );
      patch?.(shader);
    };
    material.customProgramCacheKey = () => `wind-${strength}-${key}`;
  }
}
