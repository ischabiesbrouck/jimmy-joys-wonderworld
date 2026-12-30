import { BIOMES, BIOME_COUNT, Biome, TERRAIN_COLORS, VEGETATION_ASSETS } from '../config/biomes';
import { LAYOUT, WORLD } from '../config/world';
import { lerp, smoothstep } from '../core/MathUtils';
import { Random } from '../core/Random';
import { type BiomeMap, createSample } from './BiomeMap';
import type { GroundKind } from './city/CityLayout';

/** Vertices per chunk edge at full detail. */
export const GRID = WORLD.chunkSegments + 1;
export const CELL = WORLD.chunkSize / WORLD.chunkSegments;
/** Floats per vegetation instance: x, y, z, rotationY, scale (world space). */
export const VEG_STRIDE = 5;

export interface ChunkRequest {
  id: number;
  seed: number;
  cx: number;
  cz: number;
}

/** Everything the main thread needs to build a chunk. Arrays are transferable. */
export interface ChunkPayload {
  cx: number;
  cz: number;
  /** GRID × GRID heights, row-major by z: index = iz * GRID + ix. */
  heights: Float32Array;
  /** Unit normals per vertex (× 3), computed from a bordered grid so chunk seams are invisible. */
  normals: Float32Array;
  /** Linear RGB per vertex (× 3). */
  colors: Float32Array;
  /** Surface material weights per vertex (× 4, 0..255): grass, rock, sand, snow. */
  surface: Uint8Array;
  minHeight: number;
  maxHeight: number;
  /** One array per VEGETATION_ASSETS entry (stride VEG_STRIDE). */
  vegetation: Float32Array[];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function hexToLinear(hex: number): [number, number, number] {
  return [
    srgbToLinear(((hex >> 16) & 255) / 255),
    srgbToLinear(((hex >> 8) & 255) / 255),
    srgbToLinear((hex & 255) / 255),
  ];
}

const BIOME_RGB = BIOMES.map((b) => hexToLinear(b.ground));
const ROCK = hexToLinear(TERRAIN_COLORS.rock);
const RED_ROCK = hexToLinear(TERRAIN_COLORS.redRock);
const SNOW = hexToLinear(TERRAIN_COLORS.snow);
const SEABED = hexToLinear(TERRAIN_COLORS.seabed);
const RIVERBED = hexToLinear(TERRAIN_COLORS.riverbed);
const SHOULDER = hexToLinear(TERRAIN_COLORS.shoulder);
const PAVEMENT = hexToLinear(TERRAIN_COLORS.pavement);
const ASPHALT = hexToLinear(TERRAIN_COLORS.asphalt);

function mix(out: number[], color: readonly number[], t: number): void {
  for (let i = 0; i < 3; i++) out[i] = lerp(out[i] ?? 0, color[i] ?? 0, t);
}

/** Stable per-chunk seed. */
function chunkSeed(seed: number, cx: number, cz: number): number {
  let h = seed ^ Math.imul(cx, 0x27d4eb2d) ^ Math.imul(cz, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * Generate one chunk: heights and normals (from a bordered grid), vertex
 * colors (biome blend, rock on slopes, snow, wet sand, road shoulders and
 * city pavement) and deterministic vegetation placements.
 */
export function generateChunk(map: BiomeMap, seed: number, cx: number, cz: number): ChunkPayload {
  const x0 = cx * WORLD.chunkSize;
  const z0 = cz * WORLD.chunkSize;
  const P = GRID + 2;
  const padded = new Float32Array(P * P);
  const weights = new Float32Array(GRID * GRID * BIOME_COUNT);
  const rivers = new Float32Array(GRID * GRID);
  const roads = new Float32Array(GRID * GRID);
  const runs = new Float32Array(GRID * GRID);
  const sample = createSample();

  for (let pz = 0; pz < P; pz++) {
    for (let px = 0; px < P; px++) {
      map.sample(x0 + (px - 1) * CELL, z0 + (pz - 1) * CELL, sample);
      padded[pz * P + px] = sample.height;
      const ix = px - 1;
      const iz = pz - 1;
      if (ix >= 0 && iz >= 0 && ix < GRID && iz < GRID) {
        weights.set(sample.weights, (iz * GRID + ix) * BIOME_COUNT);
        rivers[iz * GRID + ix] = sample.river;
        roads[iz * GRID + ix] = sample.road;
        runs[iz * GRID + ix] = sample.piste;
      }
    }
  }

  const heights = new Float32Array(GRID * GRID);
  const normals = new Float32Array(GRID * GRID * 3);
  const slopes = new Float32Array(GRID * GRID);
  const colors = new Float32Array(GRID * GRID * 3);
  const surface = new Uint8Array(GRID * GRID * 4);
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  const rgb = [0, 0, 0];

  for (let iz = 0; iz < GRID; iz++) {
    for (let ix = 0; ix < GRID; ix++) {
      const p = (iz + 1) * P + (ix + 1);
      const h = padded[p] ?? 0;
      const i = iz * GRID + ix;
      heights[i] = h;
      minHeight = Math.min(minHeight, h);
      maxHeight = Math.max(maxHeight, h);
      const dx = ((padded[p + 1] ?? h) - (padded[p - 1] ?? h)) / (2 * CELL);
      const dz = ((padded[p + P] ?? h) - (padded[p - P] ?? h)) / (2 * CELL);
      const inv = 1 / Math.hypot(dx, 1, dz);
      normals[i * 3] = -dx * inv;
      normals[i * 3 + 1] = inv;
      normals[i * 3 + 2] = -dz * inv;
      const slope = Math.hypot(dx, dz);
      slopes[i] = slope;

      // Biome blend.
      rgb[0] = rgb[1] = rgb[2] = 0;
      for (let b = 0; b < BIOME_COUNT; b++) {
        const wb = weights[i * BIOME_COUNT + b] ?? 0;
        if (wb <= 0) continue;
        const c = BIOME_RGB[b] ?? ROCK;
        rgb[0] += c[0] * wb;
        rgb[1] += c[1] * wb;
        rgb[2] += c[2] * wb;
      }
      const x = x0 + ix * CELL;
      const z = z0 + iz * CELL;
      const tint = map.tint(x, z);
      const desert = weights[i * BIOME_COUNT + Biome.Desert] ?? 0;

      // Steep ground shows bare rock (red in the desert canyons).
      const rock = smoothstep(0.65, 1.1, slope);
      if (rock > 0) mix(rgb, desert > 0.5 ? RED_ROCK : ROCK, rock);
      // Snow caps above the snow line, thinner on cliffs.
      const snow = Math.max(smoothstep(0.35, 0.7, runs[i] ?? 0), smoothstep(LAYOUT.snowLine, LAYOUT.snowLine + 15, h + tint * 8) * (1 - 0.7 * smoothstep(1.2, 1.8, slope)));
      if (snow > 0) mix(rgb, SNOW, snow);
      // Wet sand / river pebbles near and below the waterline.
      const under = smoothstep(0.8, -1.0, h - WORLD.waterLevel);
      if (under > 0) mix(rgb, (rivers[i] ?? 0) > 0.2 ? RIVERBED : SEABED, under);
      // Gravel shoulders along highways.
      const road = roads[i] ?? 0;
      if (road > 0) mix(rgb, SHOULDER, smoothstep(0.2, 0.7, road));
      // City pavement under sidewalks and streets (lawns stay green).
      const kind: GroundKind = (weights[i * BIOME_COUNT + Biome.City] ?? 0) > 0.3 ? map.layout.groundAt(x, z) : 'none';
      if (kind === 'street') mix(rgb, ASPHALT, 1);
      else if (kind === 'sidewalk' || kind === 'paved') mix(rgb, PAVEMENT, 1);

      // Surface material weights for the terrain shader: grass, rock, sand, snow.
      const sandy = Math.min(
        1,
        (weights[i * BIOME_COUNT + Biome.Beach] ?? 0) + (weights[i * BIOME_COUNT + Biome.Ocean] ?? 0) + desert * (1 - rock) + under,
      );
      let sRock = rock;
      let sSnow = snow;
      let sSand = sandy * (1 - rock) * (1 - snow);
      let sGrass = Math.max(0, 1 - sRock - sSnow - sSand);
      if (kind !== 'none' && kind !== 'grass') sRock = 1, sSnow = 0, sSand = 0, sGrass = 0;
      const sum = sGrass + sRock + sSand + sSnow || 1;
      surface[i * 4] = (sGrass / sum) * 255;
      surface[i * 4 + 1] = (sRock / sum) * 255;
      surface[i * 4 + 2] = (sSand / sum) * 255;
      surface[i * 4 + 3] = (sSnow / sum) * 255;

      const shade = 1 + 0.07 * tint;
      colors[i * 3] = (rgb[0] ?? 0) * shade;
      colors[i * 3 + 1] = (rgb[1] ?? 0) * shade;
      colors[i * 3 + 2] = (rgb[2] ?? 0) * shade;
    }
  }

  const vegetation = scatterVegetation(map, seed, cx, cz, heights, slopes);
  return { cx, cz, heights, normals, colors, surface, minHeight, maxHeight, vegetation };
}

/** Bilinear height inside a chunk grid (local coordinates in meters). */
export function gridHeight(heights: Float32Array, lx: number, lz: number): number {
  const fx = Math.min(Math.max(lx / CELL, 0), GRID - 1.0001);
  const fz = Math.min(Math.max(lz / CELL, 0), GRID - 1.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const i = iz * GRID + ix;
  const h00 = heights[i] ?? 0;
  const h10 = heights[i + 1] ?? h00;
  const h01 = heights[i + GRID] ?? h00;
  const h11 = heights[i + GRID + 1] ?? h00;
  return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
}

function scatterVegetation(
  map: BiomeMap,
  seed: number,
  cx: number,
  cz: number,
  heights: Float32Array,
  slopes: Float32Array,
): Float32Array[] {
  const rng = new Random(chunkSeed(seed, cx, cz));
  const lists: number[][] = VEGETATION_ASSETS.map(() => []);
  const assetIndex = new Map(VEGETATION_ASSETS.map((id, i) => [id, i] as const));
  const spacing = WORLD.vegetationSpacing;
  const cells = WORLD.chunkSize / spacing;
  const sample = createSample();

  for (let gz = 0; gz < cells; gz++) {
    for (let gx = 0; gx < cells; gx++) {
      // Always draw the same number of randoms per candidate so results never shift.
      const jx = rng.next();
      const jz = rng.next();
      const rBiome = rng.next();
      const rCover = rng.next();
      const rEntry = rng.next();
      const rScale = rng.next();
      const rRot = rng.next();

      const lx = (gx + jx) * spacing;
      const lz = (gz + jz) * spacing;
      const x = cx * WORLD.chunkSize + lx;
      const z = cz * WORLD.chunkSize + lz;
      const h = gridHeight(heights, lx, lz);
      if (h < WORLD.waterLevel + 0.5) continue;
      map.sample(x, z, sample);
      if (sample.river > 0.1 || sample.road > 0.02 || sample.bare > 0.4) continue;
      if ((sample.weights[Biome.City] ?? 0) > 0.05) continue;

      const biome = pickWeighted(sample.weights, rBiome);
      const def = BIOMES[biome];
      if (!def || rCover >= def.coverage || def.vegetation.length === 0) continue;
      const entry = pickEntry(def.vegetation, rEntry);
      const slope = slopes[Math.round(lz / CELL) * GRID + Math.round(lx / CELL)] ?? 0;
      if (slope > (entry.maxSlope ?? 0.8)) continue;
      if (entry.minHeight !== undefined && h < entry.minHeight) continue;
      if (entry.maxHeight !== undefined && h > entry.maxHeight) continue;

      const index = assetIndex.get(entry.asset);
      if (index === undefined) continue;
      lists[index]?.push(x, h - 0.05, z, rRot * Math.PI * 2, lerp(entry.scale[0], entry.scale[1], rScale));
    }
  }
  return lists.map((list) => new Float32Array(list));
}

function pickWeighted(weights: Float32Array, r: number): number {
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i] ?? 0;
    if (r < acc) return i;
  }
  return weights.length - 1;
}

function pickEntry<T extends { weight: number }>(entries: readonly T[], r: number): T {
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  let acc = 0;
  for (const entry of entries) {
    acc += entry.weight / total;
    if (r < acc) return entry;
  }
  return entries[entries.length - 1] as T;
}
