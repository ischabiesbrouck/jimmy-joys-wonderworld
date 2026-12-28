import * as THREE from 'three';
import { addSnow, snowCover } from '../render/SnowCover';
import type { AssetRegistry } from '../core/AssetRegistry';
import { Random } from '../core/Random';

/** Ground under a point, as far as grass cares. */
export interface GrassSurface {
  height: number;
  /** Linear RGB of the terrain there. */
  r: number;
  g: number;
  b: number;
  /** Up component of the terrain normal (1 = flat). */
  up: number;
}

export type SurfaceSampler = (x: number, z: number, out: GrassSurface) => boolean;

/** A "no grass here" test for the area around (x, z) (water, paths, play floors), or null if there is none. */
export type GrassExclusions = (x: number, z: number, radius: number) => ((px: number, pz: number) => boolean) | null;

/** Something that grows in the lawn: how far you see it, and how thickly it stands. */
interface Crop {
  /** Clumps are sown per square cell (m), and shrink away towards `radius`. */
  radius: number;
  cell: number;
  perCell: number;
  size: readonly [number, number];
  seed: number;
  /** Takes the colour of the ground (blades); otherwise its own (flowers). */
  tinted: boolean;
  shape: () => THREE.BufferGeometry;
  /** Grows in patches: only where the noise is above this (0..1). */
  patchy?: number;
}

/** Long blades all over, short dense turf round your feet, and flowers here and there. */
const CROPS: readonly Crop[] = [
  { radius: 38, cell: 8, perCell: 180, size: [0.75, 1.25], seed: 1, tinted: true, shape: () => blades(5, 0.1, 0.3, 0.16, 2, 99) },
  { radius: 15, cell: 4, perCell: 230, size: [0.7, 1.2], seed: 2, tinted: true, shape: () => blades(7, 0.07, 0.18, 0.15, 2, 7) },
  { radius: 30, cell: 8, perCell: 26, size: [0.8, 1.25], seed: 3, tinted: false, shape: () => flowers(0xffffff, 0xf2c230, 12), patchy: 0.55 },
  { radius: 30, cell: 8, perCell: 14, size: [0.8, 1.3], seed: 4, tinted: false, shape: () => flowers(0xf5c81e, 0xe09a12, 5), patchy: 0.6 },
];

/** Share of the clumps that stands, per graphics quality: [far blades, turf, daisies, buttercups]. */
const DENSITY: Record<string, readonly number[]> = { low: [0.45, 0, 0.4, 0.4], medium: [0.7, 0.45, 1, 1], high: [1, 1, 1, 1], ultra: [1, 1.5, 1, 1] };

const color = new THREE.Color();

/**
 * A clump of bent blades, dark at the root and light at the tip. Each blade has a fold down the middle (two normals),
 * leans its own way, and is lit mostly like the ground beneath so a lawn never flickers.
 */
function blades(count: number, low: number, high: number, spread: number, rings: number, seed: number): THREE.BufferGeometry {
  const rng = new Random(seed);
  const [pos, nor, col, idx]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (let b = 0; b < count; b++) {
    const a = (b / count) * Math.PI * 2 + rng.range(-0.5, 0.5);
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const r = Math.sqrt(rng.next()) * spread;
    const [ox, oz] = [Math.cos(a * 2.7 + b) * r, Math.sin(a * 2.7 + b) * r];
    const h = rng.range(low, high);
    const w = 0.0065 + h * 0.018;
    const lean = h * rng.range(0.25, 0.75);
    const tone = rng.range(0.88, 1.12);
    const first = pos.length / 3;
    for (let k = 0; k <= rings; k++) {
      const t = k / rings;
      const y = h * (t - 0.12 * t * t);
      const out = lean * t * t;
      const half = k === rings ? 0 : w * (1 - t * 0.55);
      const shade = (0.42 + 0.68 * t) * tone;
      for (const s of k === rings ? [0] : [-1, 1]) {
        pos.push(ox + dx * out - dz * s * half, y, oz + dz * out + dx * s * half);
        nor.push(-dz * s * 0.35 - dx * 0.25 * t, 1, dx * s * 0.35 - dz * 0.25 * t);
        col.push(shade * (1 + 0.1 * t), shade, shade * (1 - 0.25 * t));
      }
      if (k === 0) continue;
      const p = first + (k - 1) * 2;
      if (k === rings) idx.push(p, p + 1, p + 2);
      else idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  return geometry(pos, nor, col, idx);
}

/** A few small flowers on stalks (`petals` round a heart). */
function flowers(petal: number, heart: number, petals: number): THREE.BufferGeometry {
  const rng = new Random(petals);
  const [pos, nor, col, idx]: [number[], number[], number[], number[]] = [[], [], [], []];
  const v = (x: number, y: number, z: number, c: THREE.Color, k = 1): number => {
    pos.push(x, y, z);
    nor.push(0, 1, 0);
    col.push(c.r * k, c.g * k, c.b * k);
    return pos.length / 3 - 1;
  };
  const [green, white, gold] = [new THREE.Color(0x3f6f26), new THREE.Color(petal), new THREE.Color(heart)];
  for (let f = 0; f < 4; f++) {
    const [x, z] = [rng.range(-0.22, 0.22), rng.range(-0.22, 0.22)];
    const h = rng.range(0.09, 0.19);
    const [tx, tz] = [x + rng.range(-0.03, 0.03), z + rng.range(-0.03, 0.03)];
    idx.push(v(x - 0.004, 0, z, green), v(x + 0.004, 0, z, green), v(tx, h, tz, green));
    const r = petals > 8 ? 0.026 : 0.022;
    for (let k = 0; k < petals; k++) {
      const a = (k / petals) * Math.PI * 2;
      const w = (Math.PI / petals) * 0.86;
      idx.push(v(tx, h, tz, white, 0.8), v(tx + Math.cos(a - w) * r, h + 0.006, tz + Math.sin(a - w) * r, white), v(tx + Math.cos(a + w) * r, h + 0.006, tz + Math.sin(a + w) * r, white));
    }
    for (let k = 0; k < 5; k++) {
      const [a, b] = [(k / 5) * Math.PI * 2, ((k + 1) / 5) * Math.PI * 2];
      idx.push(v(tx, h + 0.012, tz, gold), v(tx + Math.cos(a) * 0.009, h + 0.007, tz + Math.sin(a) * 0.009, gold), v(tx + Math.cos(b) * 0.009, h + 0.007, tz + Math.sin(b) * 0.009, gold));
    }
  }
  return geometry(pos, nor, col, idx);
}

function geometry(pos: number[], nor: number[], col: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.normalizeNormals();
  return g;
}

/** Smooth noise over the land, 0..1: where the lawn is lusher, drier, or full of daisies. */
function patch(x: number, z: number): number {
  const at = (i: number, j: number): number => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - i, z - j];
  const [sx, sz] = [fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)];
  const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
  const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
  return a + (b - a) * sz;
}

/**
 * Lawns and meadows round the player: blades, turf and flowers that sway in the wind and bend away from your feet.
 * They only grow on green ground (not on roads, pavement, sand or rock), cell by cell from a fixed seed, and cells are
 * kept, so walking costs little.
 */
export class GrassField {
  private readonly fields: Field[];
  private quality = '';

  constructor(parent: THREE.Object3D, assets: AssetRegistry, sample: SurfaceSampler, exclude: GrassExclusions | null = null) {
    this.fields = CROPS.map((crop) => new Field(crop, parent, assets, sample, exclude));
  }

  /** Call every frame; clumps are only placed again when you enter a new cell. */
  update(x: number, y: number, z: number, quality: string): void {
    const share = DENSITY[quality] ?? DENSITY.high!;
    const changed = quality !== this.quality;
    this.quality = quality;
    this.fields.forEach((f, i) => {
      if (changed) f.setDensity(share[i] ?? 1);
      f.update(x, y, z);
    });
  }

  /** Forget cached cells (e.g. new chunks arrived with real terrain). */
  invalidate(): void {
    for (const f of this.fields) f.invalidate();
  }

  dispose(): void {
    for (const f of this.fields) f.dispose();
  }
}

class Field {
  private readonly crop: Crop;
  private readonly mesh: THREE.InstancedMesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly cells = new Map<string, Float32Array>();
  /** Your feet (x, y, z). */
  private readonly feet = { value: new THREE.Vector3() };
  private readonly capacity: number;
  private perCell: number;
  private cellX = Number.NaN;
  private cellZ = Number.NaN;
  private readonly sample: SurfaceSampler;
  private readonly exclude: GrassExclusions | null;
  private readonly surface: GrassSurface = { height: 0, r: 0, g: 0, b: 0, up: 1 };

  constructor(crop: Crop, parent: THREE.Object3D, assets: AssetRegistry, sample: SurfaceSampler, exclude: GrassExclusions | null) {
    this.crop = crop;
    this.sample = sample;
    this.exclude = exclude;
    this.perCell = crop.perCell;
    this.capacity = Math.ceil(((Math.PI * (crop.radius + crop.cell * 1.5) ** 2) / crop.cell ** 2) * crop.perCell * 1.5);
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
    const { feet } = this;
    const time = assets.windTime;
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = time;
      shader.uniforms.uFeet = feet;
      shader.uniforms.uSnowDepth = snowCover;
      shader.uniforms.uReach = { value: crop.radius };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindTime;\nuniform vec3 uFeet;\nuniform float uSnowDepth;\nuniform float uReach;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          vec3 clump = instanceMatrix[3].xyz;
          transformed *= 1.0 - smoothstep(uReach * 0.6, uReach, distance(clump.xz, uFeet.xz));
          // Snow presses the blades down; under a thick layer they are gone.
          transformed.y *= 1.0 - 0.8 * uSnowDepth;
          transformed *= 1.0 - smoothstep(0.55, 0.9, uSnowDepth);
          vec3 bend = vec3(0.0);
          float tall = position.y * 3.0;
          tall *= tall * 0.32;
          // Gusts roll over the lawn, and each clump trembles.
          float gust = sin(uWindTime * 1.3 + clump.x * 0.22 + clump.z * 0.13) * 0.5 + 0.5;
          bend.x += (gust * 0.13 + sin(uWindTime * 3.7 + clump.x * 2.1 + clump.z) * 0.035) * tall;
          bend.z += (gust * 0.06 + cos(uWindTime * 3.1 + clump.z * 1.7) * 0.035) * tall;
          // Blades bend away from your feet.
          vec2 away = clump.xz - uFeet.xz;
          float near = (1.0 - smoothstep(0.12, 0.62, length(away))) * (1.0 - smoothstep(0.3, 0.8, abs(uFeet.y - clump.y)));
          bend.xz += normalize(away + 1e-4) * near * min(position.y, 0.25) * 0.9;
          transformed.y *= 1.0 - 0.6 * near;
          // (Back into the clump's own turned axes.)
          transformed += (transpose(mat3(instanceMatrix)) * bend) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);`,
        )
        // Lit from both sides alike.
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;');
    };
    this.material.customProgramCacheKey = () => 'grass-v2';
    addSnow(this.material, { amount: 0.95, key: 'grass', allSides: true });
    this.mesh = new THREE.InstancedMesh(crop.shape(), this.material, this.capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'Grass';
    parent.add(this.mesh);
  }

  setDensity(share: number): void {
    const n = Math.round(this.crop.perCell * share);
    if (n === this.perCell) return;
    this.perCell = n;
    this.invalidate();
  }

  update(x: number, y: number, z: number): void {
    this.feet.value.set(x, y, z);
    const { cell, radius } = this.crop;
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    if (cx === this.cellX && cz === this.cellZ) return;
    this.cellX = cx;
    this.cellZ = cz;

    const reach = Math.ceil(radius / cell);
    const wanted = new Set<string>();
    const matrices = this.mesh.instanceMatrix.array as Float32Array;
    const colors = (this.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
    let n = 0;
    for (let dz = -reach; dz <= reach && this.perCell > 0; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if ((dx * dx + dz * dz) * cell * cell > (radius + cell) ** 2) continue;
        const key = `${cx + dx},${cz + dz}`;
        wanted.add(key);
        let data = this.cells.get(key);
        if (!data) {
          data = this.sow(cx + dx, cz + dz);
          this.cells.set(key, data);
        }
        // Each clump: 16 matrix floats + 3 color floats.
        for (let i = 0; i + 19 <= data.length && n < this.capacity; i += 19, n++) {
          matrices.set(data.subarray(i, i + 16), n * 16);
          colors.set(data.subarray(i + 16, i + 19), n * 3);
        }
      }
    }
    for (const key of this.cells.keys()) if (!wanted.has(key)) this.cells.delete(key);
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    const tint = this.mesh.instanceColor as THREE.InstancedBufferAttribute;
    tint.clearUpdateRanges();
    tint.addUpdateRange(0, n * 3);
    tint.needsUpdate = true;
  }

  invalidate(): void {
    this.cells.clear();
    this.cellX = Number.NaN;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
  }

  private sow(cx: number, cz: number): Float32Array {
    const { cell, size, tinted, patchy, seed } = this.crop;
    const rng = new Random(((cx * 73856093) ^ (cz * 19349663) ^ (seed * 83492791)) >>> 0);
    const out: number[] = [];
    const s = this.surface;
    // Water, paths and play floors near this cell, looked up once per cell.
    const blocked = this.exclude?.((cx + 0.5) * cell, (cz + 0.5) * cell, cell) ?? null;
    for (let i = 0; i < this.perCell; i++) {
      const x = (cx + rng.next()) * cell;
      const z = (cz + rng.next()) * cell;
      const k = rng.range(size[0], size[1]);
      const rot = rng.range(0, Math.PI * 2);
      const own = rng.next();
      if (patchy && patch(x * 0.16 + seed * 31, z * 0.16) < patchy) continue;
      if (blocked?.(x, z)) continue;
      if (!this.sample(x, z, s)) continue;
      // Only on green, gentle, dry ground.
      if (s.g < s.r * 1.08 || s.g < s.b * 1.25 || s.up < 0.82 || s.height < 0.4) continue;
      const lush = patch(x * 0.11, z * 0.11) * 0.65 + patch(x * 0.7 + 9, z * 0.7) * 0.35;
      const tall = k * (tinted ? 0.7 + lush * 0.75 : 1);
      const [c, n] = [Math.cos(rot) * k, Math.sin(rot) * k];
      out.push(c, 0, -n, 0, 0, tall, 0, 0, n, 0, c, 0, x, s.height - 0.015, z, 1);
      if (tinted) {
        // The ground's own green, fresher where it's lush, straw-coloured here and there.
        const dry = Math.max(0, own - 0.86) * 4 + Math.max(0, 0.32 - lush) * 1.4;
        color.setRGB(s.r * 1.08, s.g * 1.02, s.b * 1.0).multiplyScalar(0.86 + own * 0.3);
        out.push(color.r * (1 + dry * 0.9), color.g * (1 + dry * 0.22), color.b * (1 + dry * 0.5));
      } else out.push(0.94 + own * 0.06, 0.94 + own * 0.06, 0.94 + own * 0.06);
    }
    return new Float32Array(out);
  }
}
