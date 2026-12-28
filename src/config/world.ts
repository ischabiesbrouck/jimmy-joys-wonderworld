/**
 * World size, streaming and macro layout. Everything is derived
 * deterministically from `WORLD.seed`: same seed, same world.
 *
 * Coordinates: meters, +X east, +Z south, +Y up. Sea level is y = 0.
 *
 *            north (−Z): snowy mountains
 *   west (−X): forest    [ city + farm ring ]    east (+X): beach, bay, ocean → jungle island
 *            south (+Z): desert & canyons
 */
export const WORLD = {
  seed: 20260926,
  /** The world spans [−halfSize, +halfSize] on X and Z (≈ 8 × 8 km). */
  halfSize: 4096,
  chunkSize: 128,
  /** Grid segments per chunk edge at full detail (2 m spacing). */
  chunkSegments: 64,
  /** Chebyshev chunk radii around the player's chunk. */
  loadRadius: 3,
  unloadRadius: 5,
  physicsRadius: 1,
  /** LOD by chunk distance: ≤ lod0Radius full, ≤ lod1Radius half, beyond quarter detail. */
  lod0Radius: 1,
  lod1Radius: 2,
  waterLevel: 0,
  /** Skirts hang below chunk edges to hide cracks between LOD levels. */
  skirtDepth: 8,
  /** Main-thread time (ms) per frame for building chunk meshes; at least one is always built. */
  meshBuildBudgetMs: 3,
  /** Minimum seconds between vegetation rebuilds, so a burst of arriving chunks costs one rebuild. */
  vegetationRebuildInterval: 0.3,
  /** Trees/rocks within this radius (m) of the player get physics colliders. */
  propColliderRadius: 40,
  /** City solids (buildings, sidewalks, landmark parts) within this radius (m) get colliders. */
  cityColliderRadius: 70,
  /** Refresh that set after moving this far (m). */
  propColliderRefreshDistance: 6,
  /** Candidate spacing (m) for vegetation scatter. */
  vegetationSpacing: 4,
} as const;

export const LAYOUT = {
  /** Farmland ring around the main city. (Cities and towns themselves are in config/sites.ts.) */
  farm: { radius: 1300, blend: 350 },
  /** East coastline: x = baseX − bayDepth · exp(−(z / bayWidth)²). The bay reaches the city harbor. */
  coast: { baseX: 2700, bayDepth: 2100, bayWidth: 700 },
  /** Distance from the center where the square-ish world island meets the sea. */
  edge: 3950,
  beachWidth: 160,
  island: { x: 3420, z: 2300, radius: 420 },
  /** Biome transitions along an axis: [start, full]. */
  mountainsZ: [-1100, -1900],
  desertZ: [1300, 2100],
  forestX: [-900, -1700],
  snowLine: 85,
  /** Player spawn: the heart of the city. */
  spawn: { x: 0, z: 0 },
} as const;
