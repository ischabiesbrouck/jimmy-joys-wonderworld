/**
 * City layout constants. The city is a street grid centered on the origin
 * (block centers at multiples of `pitch`), sitting on the flat city biome.
 * Pure data: the terrain worker imports this too.
 */
export const CITY = {
  /** Block + street spacing (m). Block centers sit at (i · pitch, j · pitch). */
  pitch: 80,
  /** Asphalt width of city streets (2 lanes each way). */
  roadWidth: 12,
  /** Sidewalk ring width inside each block. */
  sidewalk: 3.5,
  /** Ground height of the flat city (matches the City biome height). */
  groundY: 2.2,
  curbHeight: 0.15,
  /** Blocks whose center is within this radius exist. */
  radius: 420,
  /** Block index range checked on each axis. */
  maxIndex: 5,
  downtownRadius: 170,
  midtownRadius: 310,
  floorHeight: 3.3,
  /** Width of one window bay on facades (m). */
  bayWidth: 3,
  streetlightSpacing: 32,
  /** Chance that a midtown/suburb block becomes a park. */
  parkChance: 0.1,
  /** City geometry is merged per sector of this size (m) for culling. */
  sectorSize: 256,
} as const;

export type LandmarkId =
  | 'plaza'
  | 'museum'
  | 'school'
  | 'fireStation'
  | 'trainStation'
  | 'zoo'
  | 'park'
  | 'harbor'
  | 'hospital'
  | 'policeStation'
  | 'garage'
  | 'portalTower'
  | 'home'
  | 'wasteCenter'
  | 'library'
  | ChurchLandmarkId
  | TownLandmarkId;

/** The five real churches (see config/churches.ts), each on its own block. */
export type ChurchLandmarkId = 'stPeter' | 'lateran' | 'notreDame' | 'stBavo' | 'antwerp';

/** Each town's own special place (placed per town in SITES, not in Wonder City). */
export type TownLandmarkId = 'treehouse' | 'bazaar' | 'fair' | 'castle' | 'saloon' | 'farm';

/** Block indices (i, j) reserved for landmarks. */
export const LANDMARK_BLOCKS: Record<Exclude<LandmarkId, TownLandmarkId>, readonly [number, number]> = {
  plaza: [0, 0],
  museum: [-2, 1],
  school: [-3, -2],
  fireStation: [2, 2],
  trainStation: [-5, 0],
  zoo: [0, -4],
  park: [-1, 2],
  harbor: [5, 0],
  hospital: [1, -2],
  policeStation: [-2, -1],
  garage: [2, -3],
  portalTower: [1, 1],
  home: [-4, 2],
  wasteCenter: [3, -4],
  library: [-1, -2],
  // The real churches: St Peter's on the avenue south of the plaza, the others around midtown.
  stPeter: [0, 3],
  notreDame: [3, 1],
  stBavo: [-3, 1],
  antwerp: [3, -1],
  lateran: [-3, 0],
};

/** In the other towns, the portal tower stands on this block (just north of the green). */
export const TOWN_PORTAL_BLOCK = [0, -1] as const;

/** Rounds the corners of a winding road (Catmull-Rom through the points). */
function winding(p: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b, c, d] = [p[Math.max(0, i - 1)]!, p[i]!, p[i + 1]!, p[Math.min(p.length - 1, i + 2)]!];
    const parts = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 8));
    for (let k = 0; k < parts; k++) {
      const t = k / parts;
      const f = (n: 0 | 1): number => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}

/**
 * Highway control points (x, z). Routes start/end on the edge streets of
 * settlements so they join the street grids.
 */
export const HIGHWAYS: ReadonlyArray<{ id: string; points: ReadonlyArray<readonly [number, number]> }> = [
  // Wonder City → Maple (forest town).
  { id: 'west', points: [[-446, 120], [-520, 120], [-900, 220], [-1300, 380], [-1700, 560], [-1880, 600], [-1954, 600]] },
  // Wonder City → mountain pass.
  { id: 'north', points: [[40, -446], [40, -520], [90, -900], [-60, -1400], [40, -1900], [0, -2300]] },
  // Wonder City → Dune (desert town), past the airport.
  { id: 'south', points: [[-40, 446], [-40, 520], [120, 900], [380, 1600], [620, 2150], [680, 2360], [680, 2434]] },
  // Wonder City → Seaside (coastal town).
  { id: 'east', points: [[446, -120], [520, -120], [900, -420], [1300, -760], [1620, -860], [1694, -860]] },
  // Wonder City → airport terminal.
  { id: 'airport', points: [[446, 120], [520, 120], [820, 520], [1100, 850], [1480, 1060], [1560, 1106]] },
  // Seaside → north coast (lighthouse at the end).
  { id: 'coast', points: [[2106, -860], [2180, -860], [2330, -1040], [2400, -1200]] },
  // Wonder City → Pinewood (forest town), and on from Pinewood south to Maple.
  { id: 'pinewood', points: [[-446, -40], [-520, -40], [-900, -150], [-1300, -280], [-1700, -360], [-1794, -360]] },
  { id: 'pinemaple', points: [[-1960, -194], [-1960, -120], [-2020, 20], [-2150, 150], [-2200, 200], [-2200, 274]] },
  // Dune → Cactus Creek (desert town in the west).
  { id: 'cactus', points: [[514, 2680], [440, 2680], [100, 2650], [-500, 2620], [-1000, 2640], [-1274, 2640]] },
  // Wonder City (south-west) → the theme park gate.
  { id: 'themepark', points: [[-120, 446], [-120, 520], [-300, 600], [-470, 660], [-540, 685], [-556, 685]] },
  // Wonder City (north-east exit) → Meadowbrook (farm town).
  { id: 'meadow', points: [[120, -446], [120, -520], [400, -700], [800, -900], [900, -1000], [944, -1010]] },
  // Wonder City (south) → the race track's paddock.
  { id: 'circuit', points: winding([[40, 446], [40, 520], [110, 640], [180, 780], [220, 880], [262, 932], [300, 940]]) },
  // On from the end of the mountain road: past the village and up the hairpin bends to the viewpoint.
  {
    id: 'pass',
    points: winding([
      [0, -2300], [30, -2390], [10, -2450], [0, -2490], [-44, -2506], [-100, -2528], [-170, -2545], [-250, -2578], [-288, -2624], [-250, -2664], [-180, -2676], [-122, -2706], [-146, -2750], [-220, -2766], [-312, -2776],
    ]),
  },
];

/** Flat, vegetation-free apron for the harbor quay (between the east street and the bay). */
export const HARBOR_ZONE = { x0: 426, x1: 528, z0: -66, z1: 66, blend: 10 } as const;

export const ROAD = {
  highwayWidth: 10,
  /** Terrain is fully flattened within this distance of a highway's center line… */
  flattenCore: 6.5,
  /** …and blends back to natural terrain over this distance. */
  flattenBlend: 20,
  /** Resampling step along highways (m). */
  sampleStep: 8,
  /** Maximum highway grade (rise / run). */
  maxGrade: 0.1,
  /** Highways never dip closer than this to the water surface (causeways over rivers). */
  minHeightAboveWater: 1.4,
} as const;
