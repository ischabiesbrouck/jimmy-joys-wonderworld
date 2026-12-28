/**
 * Settlements and special zones of the world. Pure data (the terrain
 * worker reads it to flatten and color the ground).
 *
 *                      N  mountains
 *        maple (forest town)     seaside (coastal town)
 *   W  forest      WONDER CITY + bay/harbor   ocean  E
 *                        airport
 *                     dune (desert town)       jungle island
 *                      S  desert
 */
import type { StringKey } from '../core/I18n';
import type { TownStyleId } from '../world/city/TownStyle';
import type { LandmarkId } from './city';

export interface CitySite {
  id: string;
  name: StringKey;
  x: number;
  z: number;
  /** Blocks whose center is within this radius exist. */
  radius: number;
  /** Terrain is flat (street level) out to radius + this, then blends back to nature. */
  blend: number;
  downtownRadius: number;
  midtownRadius: number;
  /** Only the main city has the landmark set (museum, zoo, harbor, …). */
  landmarks: boolean;
  /** Towns: the block (i, j) with the car garage (Wonder City's is a landmark). */
  garage?: readonly [number, number];
  /**
   * The town's street plan: round (every block within the radius), a cross
   * (two main streets), long along X (a coastal strip) or along Z (one long
   * main street), or a diamond.
   */
  shape?: 'round' | 'cross' | 'longX' | 'longZ' | 'diamond';
  /** House colors, roofs and trees. */
  style?: TownStyleId;
  /** Share of ordinary blocks that are parks (default CITY.parkChance). */
  parkChance?: number;
  /** The town's own special place (a landmark block). */
  special?: { id: LandmarkId; block: readonly [number, number] };
}

export const SITES: readonly CitySite[] = [
  { id: 'wonder', name: 'siteWonder', x: 0, z: 0, radius: 420, blend: 120, downtownRadius: 170, midtownRadius: 310, landmarks: true },
  { id: 'maple', name: 'siteMaple', x: -2240, z: 560, radius: 250, blend: 110, downtownRadius: 0, midtownRadius: 100, landmarks: false, garage: [1, 0], shape: 'round', style: 'forest', parkChance: 0.3, special: { id: 'treehouse', block: [-1, 1] } },
  { id: 'dune', name: 'siteDune', x: 720, z: 2640, radius: 230, blend: 110, downtownRadius: 0, midtownRadius: 110, landmarks: false, garage: [1, 0], shape: 'cross', style: 'desert', parkChance: 0.05, special: { id: 'bazaar', block: [0, 1] } },
  { id: 'seaside', name: 'siteSeaside', x: 1900, z: -900, radius: 220, blend: 100, downtownRadius: 0, midtownRadius: 90, landmarks: false, garage: [-1, 0], shape: 'longX', style: 'coast', special: { id: 'fair', block: [1, 1] } },
  // Newer towns: in the forest, in the desert and among the northern farms.
  { id: 'pinewood', name: 'sitePinewood', x: -2000, z: -400, radius: 230, blend: 110, downtownRadius: 0, midtownRadius: 100, landmarks: false, garage: [1, 0], shape: 'diamond', style: 'pine', special: { id: 'castle', block: [-1, 0] } },
  { id: 'cactus', name: 'siteCactus', x: -1400, z: 2600, radius: 220, blend: 110, downtownRadius: 0, midtownRadius: 100, landmarks: false, garage: [1, 0], shape: 'longZ', style: 'western', parkChance: 0.05, special: { id: 'saloon', block: [0, 1] } },
  { id: 'meadow', name: 'siteMeadow', x: 1150, z: -1050, radius: 200, blend: 110, downtownRadius: 0, midtownRadius: 90, landmarks: false, garage: [-1, 0], shape: 'round', style: 'farm', parkChance: 0.2, special: { id: 'farm', block: [1, 1] } },
];

/**
 * The theme park, south-west of Wonder City: a flat zone with the gate on
 * its east side (the park road from the city ends there).
 */
export const THEMEPARK = {
  zone: { x0: -830, x1: -560, z0: 560, z1: 810, blend: 70 },
  gate: { x: -566, z: 685 },
  /** Paved paths [x0, z0, x1, z1]: the avenue from the gate, a loop round the back, the way up to the coaster station. */
  paths: [
    [-820, 679, -560, 691],
    [-820, 679, -808, 800],
    [-820, 788, -590, 800],
    [-602, 685, -590, 800],
    [-722, 657, -710, 679],
    [-746, 655, -694, 662],
    [-693, 776, -667, 792],
    [-793, 692, -777, 708],
  ],
  /** Round paved plazas [x, z, r] under the carousel, swing ride and drop tower, and round the fountain. */
  plazas: [
    [-690, 720, 11],
    [-640, 745, 13],
    [-760, 775, 8],
    [-620, 720, 7],
  ],
} as const;

/** Is (x, z) on one of the fun park's paved paths or plazas? */
export function onThemeParkPath(x: number, z: number): boolean {
  for (const [x0, z0, x1, z1] of THEMEPARK.paths) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return true;
  for (const [px, pz, r] of THEMEPARK.plazas) if ((x - px) ** 2 + (z - pz) ** 2 <= r * r) return true;
  return false;
}

/** Airport: a flat zone with runway, taxiway, apron, terminal, tower and hangars. */
export const AIRPORT = {
  zone: { x0: 900, x1: 2300, z0: 1110, z1: 1490, blend: 70 },
  runway: { x0: 1000, x1: 2200, z0: 1350, z1: 1400 },
  taxiway: { x0: 1060, x1: 2140, z0: 1276, z1: 1294 },
  connectors: [1100, 1600, 2100] as readonly number[],
  apron: { x0: 1340, x1: 1820, z0: 1180, z1: 1276 },
  terminal: { x0: 1420, x1: 1700, z0: 1128, z1: 1172 },
  tower: { x: 1780, z: 1150 },
  hangars: [1880, 1990] as readonly number[],
  helipad: { x: 1250, z: 1220 },
  /** Gate stands in front of the terminal: airliners park here nose-in (heading π) at z = gateZ. */
  gates: [1470, 1530, 1590, 1650] as readonly number[],
  gateZ: 1202,
  /** Shopping mall next to the terminal (landside door on the z0 side). */
  mall: { x0: 1712, x1: 1768, z0: 1118, z1: 1166 },
  /** Radar tower and the little fire-watch tower. */
  radar: { x: 1300, z: 1150 },
  watchTower: { x: 2120, z: 1180 },
} as const;
