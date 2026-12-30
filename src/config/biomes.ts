/**
 * Biome definitions: ground color and vegetation tables.
 * Pure data (no Three.js), so the terrain Web Worker can import it.
 */

export const Biome = {
  City: 0,
  Farm: 1,
  Forest: 2,
  Mountains: 3,
  Desert: 4,
  Beach: 5,
  Ocean: 6,
  Jungle: 7,
} as const;
export type BiomeIndex = (typeof Biome)[keyof typeof Biome];
export const BIOME_COUNT = 8;

export interface ColliderSpec {
  /** Cylinder radius and height at scale 1. */
  radius: number;
  height: number;
}

export interface VegetationEntry {
  /** AssetRegistry id. */
  asset: string;
  /** Relative pick weight within the biome. */
  weight: number;
  scale: readonly [number, number];
  collider?: ColliderSpec;
  minHeight?: number;
  maxHeight?: number;
  /** Max terrain gradient (rise / run) this plant may grow on. */
  maxSlope?: number;
}

export interface BiomeDef {
  key: string;
  ground: number;
  /** Probability that a scatter candidate becomes a plant. */
  coverage: number;
  vegetation: readonly VegetationEntry[];
}

const TREE: ColliderSpec = { radius: 0.3, height: 3 };
const PINE: ColliderSpec = { radius: 0.35, height: 3 };
const PALM: ColliderSpec = { radius: 0.25, height: 4 };
const ROCK: ColliderSpec = { radius: 0.7, height: 1 };

/** Indexed by {@link Biome}. */
export const BIOMES: readonly BiomeDef[] = [
  // City: kept clear; parks and street trees are placed by the CityGenerator (Phase 3).
  // Lawn green: lively but natural (was a pale mint that turned yellow-lime with the grass texture).
  { key: 'city', ground: 0x5d8d45, coverage: 0, vegetation: [] },
  {
    key: 'farm',
    ground: 0x93c35a,
    coverage: 0.05,
    vegetation: [
      { asset: 'prop.tree.round', weight: 2, scale: [0.8, 1.3], collider: TREE },
      { asset: 'veg.bush', weight: 3, scale: [0.7, 1.2] },
      { asset: 'veg.flowers', weight: 5, scale: [0.8, 1.3] },
    ],
  },
  {
    key: 'forest',
    ground: 0x4fa84a,
    coverage: 0.22,
    vegetation: [
      { asset: 'prop.tree.pine', weight: 5, scale: [0.9, 1.6], collider: PINE },
      { asset: 'prop.tree.round', weight: 3, scale: [0.9, 1.5], collider: TREE },
      { asset: 'veg.tree.birch', weight: 2, scale: [0.9, 1.3], collider: { radius: 0.2, height: 3 } },
      { asset: 'veg.bush', weight: 3, scale: [0.8, 1.4] },
      { asset: 'veg.mushroom', weight: 1, scale: [0.8, 1.4] },
      { asset: 'prop.rock', weight: 0.6, scale: [0.6, 1.4], collider: ROCK },
    ],
  },
  {
    key: 'mountains',
    ground: 0x86a36a,
    coverage: 0.1,
    vegetation: [
      { asset: 'prop.tree.pine', weight: 4, scale: [0.8, 1.4], collider: PINE, maxHeight: 70 },
      { asset: 'prop.rock', weight: 2, scale: [0.8, 2.0], collider: ROCK, maxSlope: 1.4 },
      { asset: 'veg.rock.snow', weight: 3, scale: [0.8, 1.8], collider: ROCK, minHeight: 78, maxSlope: 1.4 },
    ],
  },
  {
    key: 'desert',
    ground: 0xf0c677,
    coverage: 0.05,
    vegetation: [
      { asset: 'veg.cactus', weight: 3, scale: [0.8, 1.4], collider: { radius: 0.3, height: 2.5 } },
      { asset: 'veg.cactus.ball', weight: 2, scale: [0.8, 1.3] },
      { asset: 'veg.bush.dead', weight: 2, scale: [0.8, 1.3] },
      { asset: 'veg.rock.red', weight: 1.5, scale: [0.8, 2.2], collider: { radius: 0.8, height: 1.2 } },
    ],
  },
  {
    key: 'beach',
    ground: 0xf4dc9c,
    coverage: 0.04,
    vegetation: [
      { asset: 'veg.tree.palm', weight: 1, scale: [0.9, 1.3], collider: PALM, minHeight: 1.2 },
      { asset: 'veg.grass.beach', weight: 3, scale: [0.8, 1.3], minHeight: 0.8 },
    ],
  },
  { key: 'ocean', ground: 0xdcc58f, coverage: 0, vegetation: [] },
  {
    key: 'jungle',
    ground: 0x2f9e48,
    coverage: 0.32,
    vegetation: [
      { asset: 'veg.tree.jungle', weight: 4, scale: [0.9, 1.5], collider: { radius: 0.4, height: 4 } },
      { asset: 'veg.tree.palm', weight: 2, scale: [1.0, 1.4], collider: PALM },
      { asset: 'veg.fern', weight: 5, scale: [0.8, 1.5] },
      { asset: 'veg.flowers', weight: 2, scale: [0.8, 1.3] },
    ],
  },
];

/** Every vegetation asset id, in a stable order (index = slot in chunk payloads). */
export const VEGETATION_ASSETS: readonly string[] = [
  ...new Set(BIOMES.flatMap((biome) => biome.vegetation.map((entry) => entry.asset))),
];

/** Collider per vegetation asset index (first definition wins), or undefined for walk-through plants. */
export const VEGETATION_COLLIDERS: readonly (ColliderSpec | undefined)[] = VEGETATION_ASSETS.map(
  (asset) => BIOMES.flatMap((b) => b.vegetation).find((entry) => entry.asset === asset && entry.collider)?.collider,
);

/** Terrain colors that don't belong to a single biome. */
export const TERRAIN_COLORS = {
  rock: 0x9f9f9d,
  redRock: 0xcf7648,
  snow: 0xf4f8ff,
  seabed: 0xdcc58f,
  riverbed: 0x9cb59a,
  shoulder: 0x8f8676,
  pavement: 0xa6a39b,
  asphalt: 0x3a3d42,
} as const;
