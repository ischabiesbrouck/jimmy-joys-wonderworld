/**
 * The high mountains in the far north: a ring of peaks round a valley with
 * a village, a lake, a road with hairpin bends to a viewpoint, a cable car to
 * the summit and a sledge run back down. Pure data (the terrain worker
 * shapes the ground with it).
 */

/** Peaks: middle, height (m) and how wide the foot is. */
export const PEAKS: ReadonlyArray<{ x: number; z: number; h: number; r: number }> = [
  { x: 60, z: -3010, h: 330, r: 640 },
  { x: -470, z: -2900, h: 235, r: 430 },
  { x: 560, z: -2820, h: 265, r: 470 },
  { x: -820, z: -3180, h: 300, r: 520 },
  { x: 430, z: -3400, h: 300, r: 500 },
  { x: -260, z: -3420, h: 285, r: 470 },
  { x: 930, z: -3220, h: 255, r: 460 },
  { x: -960, z: -2620, h: 205, r: 390 },
  { x: 1010, z: -2560, h: 190, r: 360 },
];

/** Levelled spots; `h` is the height of the ground there. `dip`: a hollow in the middle (the lake). */
export interface Terrace {
  x: number;
  z: number;
  r: number;
  blend: number;
  h: number;
  dip?: number;
  /** It's the top of a mountain: the ground falls away from it this steeply. */
  crest?: number;
}

export const ALPS = {
  village: { x: 0, z: -2560, r: 74, blend: 70, h: 34 },
  lake: { x: 175, z: -2530, r: 50, blend: 45, h: 31, dip: 1.1 },
  viewpoint: { x: -318, z: -2778, r: 17, blend: 24, h: 104 },
  summit: { x: 60, z: -3010, r: 21, blend: 34, h: 306, crest: 0.62 },
  /** Nothing of this reaches further than here (saves work elsewhere). */
  bounds: { x0: -1500, x1: 1500, z0: -4000, z1: -2180 },
} as const;

export const TERRACES: readonly Terrace[] = [ALPS.village, ALPS.lake, ALPS.viewpoint, ALPS.summit];

/** Radius of the water in the hollow. */
export const LAKE_RADIUS = 40;

/** The sledge run, from the summit to the edge of the village. */
export const PISTE: ReadonlyArray<readonly [number, number]> = [
  [66, -2992], [96, -2962], [150, -2928], [196, -2884], [204, -2834], [170, -2792], [112, -2766], [66, -2734], [62, -2694], [84, -2656], [94, -2618], [98, -2582],
];

/** Cable car: the ropes run between these two stations (x, z). */
export const CABLE = {
  valley: { x: 34, z: -2622 },
  top: { x: 48, z: -2998 },
} as const;

/** The mountain chapel with its little bell tower, and what else stands in the village. */
export const VILLAGE = {
  chapel: { x: -34, z: -2598 },
  square: { x: 0, z: -2566 },
  /** Chalets round the square: x, z and how big. */
  chalets: [
    [-48, -2546, 1], [-56, -2572, 0.9], [-26, -2522, 0.95], [32, -2526, 1], [52, -2550, 0.95], [56, -2578, 1.05], [-6, -2610, 1.15],
  ] as ReadonlyArray<readonly [number, number, number]>,
} as const;
