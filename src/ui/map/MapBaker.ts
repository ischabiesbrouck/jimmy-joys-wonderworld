import * as THREE from 'three';
import { BIOME_COUNT } from '../../config/biomes';
import { WORLD } from '../../config/world';
import { type BiomeMap, createSample } from '../../world/BiomeMap';

/** Map colors per biome (index order as in BIOMES): city, farm, forest, mountains, desert, beach, ocean, jungle. */
// Kept as raw hex channels (no color management): the result goes straight into canvas pixels.
const raw = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
const MAP_COLORS = [0xa9d98a, 0xb6de84, 0x5c9e52, 0xa89c8a, 0xecd79e, 0xf2e2b4, 0xe8d6a6, 0x4aa05a].map(raw);
const WATER_SHALLOW = raw(0x7fc8f0);
const WATER_DEEP = raw(0x3b7fc4);
const SNOW = raw(0xf6f8fb);

/**
 * Paints the whole island into a small image, a few rows per frame so it
 * never stutters: biome colors, water depth, rivers, snow on the peaks and
 * soft hill shading from the height field.
 */
export class MapBaker {
  readonly size: number;
  readonly canvas: HTMLCanvasElement;
  private readonly map: BiomeMap;
  private readonly heights: Float32Array;
  private readonly image: ImageData;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sample = createSample();
  private readonly color = new THREE.Color();
  private row = 0;

  constructor(map: BiomeMap, size = 320) {
    this.map = map;
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.image = this.ctx.createImageData(size, size);
    this.heights = new Float32Array(size * size);
  }

  get done(): boolean {
    return this.row >= this.size + 1;
  }

  /** World coordinate of pixel column/row `i`. */
  private world(i: number): number {
    return -WORLD.halfSize + ((i + 0.5) / this.size) * WORLD.halfSize * 2;
  }

  /** Bake for up to `budgetMs` milliseconds. Returns true when the image changed. */
  step(budgetMs: number): boolean {
    if (this.done) return false;
    const start = performance.now();
    const n = this.size;
    const water = WORLD.waterLevel;
    while (this.row < n && performance.now() - start < budgetMs) {
      const j = this.row;
      const z = this.world(j);
      for (let i = 0; i < n; i++) {
        const s = this.map.sample(this.world(i), z, this.sample);
        this.heights[j * n + i] = s.height;
        const px = (j * n + i) * 4;
        const c = this.color;
        if (s.height < water) {
          c.copy(WATER_SHALLOW).lerp(WATER_DEEP, Math.min(1, (water - s.height) / 14));
        } else {
          c.setRGB(0, 0, 0);
          let total = 0;
          for (let b = 0; b < BIOME_COUNT; b++) {
            const w = s.weights[b] ?? 0;
            if (w <= 0) continue;
            c.r += (MAP_COLORS[b]?.r ?? 0) * w;
            c.g += (MAP_COLORS[b]?.g ?? 0) * w;
            c.b += (MAP_COLORS[b]?.b ?? 0) * w;
            total += w;
          }
          if (total > 0) c.multiplyScalar(1 / total);
          if (s.height > 70) c.lerp(SNOW, Math.min(1, (s.height - 70) / 25));
          if (s.river > 0.5) c.lerp(WATER_SHALLOW, 0.85);
        }
        this.image.data[px] = c.r * 255;
        this.image.data[px + 1] = c.g * 255;
        this.image.data[px + 2] = c.b * 255;
        this.image.data[px + 3] = 255;
      }
      this.row++;
    }
    if (this.row === n) {
      this.shade();
      this.row++;
    }
    this.ctx.putImageData(this.image, 0, 0);
    return true;
  }

  /** Light from the north-west: slopes facing it get brighter, the others darker. */
  private shade(): void {
    const n = this.size;
    const cell = (WORLD.halfSize * 2) / n;
    for (let j = 1; j < n - 1; j++) {
      for (let i = 1; i < n - 1; i++) {
        const h = this.heights[j * n + i] ?? 0;
        if (h < WORLD.waterLevel) continue;
        const dx = ((this.heights[j * n + i + 1] ?? h) - (this.heights[j * n + i - 1] ?? h)) / (2 * cell);
        const dz = ((this.heights[(j + 1) * n + i] ?? h) - (this.heights[(j - 1) * n + i] ?? h)) / (2 * cell);
        const light = Math.max(0.55, Math.min(1.35, 1 - (dx + dz) * 1.6));
        const px = (j * n + i) * 4;
        for (let k = 0; k < 3; k++) this.image.data[px + k] = Math.min(255, (this.image.data[px + k] ?? 0) * light);
      }
    }
  }
}
