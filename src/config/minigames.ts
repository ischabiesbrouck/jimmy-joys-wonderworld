import type { StringKey } from '../core/I18n';

export type GameId = 'coins' | 'balloons' | 'fruit' | 'penalty' | 'parkour' | 'rings' | 'cones' | 'sled' | 'bells' | 'memory';

export interface GameDef {
  id: GameId;
  name: StringKey;
  /** One or two sentences: what to do. */
  how: StringKey;
  emoji: string;
  /** Where you ask for it. */
  x: number;
  z: number;
  facing: number;
  /** What earns one, two and three stars. */
  stars: readonly [number, number, number];
  /** Counted in seconds, and then less is better; otherwise points. */
  timed: boolean;
  /** Clothes and hair of whoever runs it. */
  look: { skin: number; top: number; bottom: number; hair: number; hairStyle: number; print?: number; accent?: number; jacket?: number; beard?: boolean; stubble?: number; age?: number; lips?: boolean; freckles?: boolean };
}

/** The games field south of the paddock: a lawn with a path along its north side. */
export const FIELD = {
  x0: 300,
  x1: 800,
  z0: 957,
  z1: 1062,
  path: { z0: 957, z1: 962 },
  coins: { x: 341, z: 1014, hx: 30, hz: 38 },
  balloons: { x: 414, z: 1010, hx: 17, hz: 17 },
  fruit: { x: 477, z: 1006, hx: 7, hz: 6 },
  goal: { x: 538, z: 1044, half: 3.2, height: 2.4, spot: 1032 },
  pad: { x: 716, z: 986 },
} as const;

/** The climbing course: middle, height above the lawn, width and depth; a flag is a place you come back to. */
export interface Platform {
  x: number;
  z: number;
  y: number;
  w: number;
  d: number;
  flag?: boolean;
}

export const PARKOUR: readonly Platform[] = [
  { x: 588, z: 992, y: 0.5, w: 4, d: 4, flag: true },
  { x: 594, z: 992, y: 1.2, w: 3, d: 3 },
  { x: 600, z: 994, y: 2, w: 2.6, d: 2.6 },
  { x: 606, z: 998, y: 2.8, w: 2.6, d: 2.6 },
  { x: 611, z: 1003, y: 3.4, w: 2.4, d: 2.4 },
  { x: 611, z: 1010, y: 4, w: 4, d: 4, flag: true },
  { x: 619.5, z: 1010, y: 4, w: 10, d: 0.9 },
  { x: 628.5, z: 1010, y: 4.6, w: 2.6, d: 2.6 },
  { x: 634, z: 1015, y: 5.4, w: 2.2, d: 2.2 },
  { x: 634, z: 1020.5, y: 6.1, w: 2.2, d: 2.2 },
  { x: 640, z: 1024, y: 6.6, w: 4, d: 4, flag: true },
  { x: 646, z: 1024, y: 7.2, w: 2, d: 2 },
  { x: 651, z: 1021, y: 7.9, w: 2, d: 2 },
  { x: 656, z: 1017.5, y: 8.6, w: 2, d: 2 },
  { x: 656, z: 1009, y: 8.6, w: 0.9, d: 12 },
  { x: 656, z: 1000, y: 9.2, w: 3, d: 3 },
  { x: 662, z: 1000, y: 10, w: 2.4, d: 2.4 },
  { x: 669, z: 1002, y: 10.6, w: 5, d: 5, flag: true },
];

/** The rings you fly through: x, height above the lawn, z. */
export const RINGS: ReadonlyArray<readonly [number, number, number]> = [
  [714, 6, 1008], [698, 11, 1030], [664, 18, 1038], [622, 20, 1012], [586, 17, 968], [548, 14, 924], [534, 13, 884], [562, 12, 856], [608, 14, 846], [656, 16, 872], [694, 13, 918], [714, 8, 954],
];

export const MINIGAMES: readonly GameDef[] = [
  { id: 'coins', name: 'gameCoins', how: 'gameCoinsHow', emoji: '🪙', x: 341, z: 968, facing: Math.PI, stars: [14, 24, 34], timed: false, look: { skin: 0xc68642, top: 0xe0a72c, bottom: 0x3b4a5a, hair: 0x2a1a12, hairStyle: 2, print: 1, accent: 0xf0ebdf, lips: true } },
  { id: 'balloons', name: 'gameBalloons', how: 'gameBalloonsHow', emoji: '🎈', x: 414, z: 968, facing: Math.PI, stars: [10, 18, 26], timed: false, look: { skin: 0xf1c9a5, top: 0xc4342c, bottom: 0x2a2d33, hair: 0xb8742a, hairStyle: 1, print: 4, accent: 0xf0ebdf, freckles: true } },
  { id: 'fruit', name: 'gameFruit', how: 'gameFruitHow', emoji: '🍎', x: 477, z: 968, facing: Math.PI, stars: [12, 20, 28], timed: false, look: { skin: 0xe0ac69, top: 0x3c7a4b, bottom: 0x6d4a33, hair: 0x8a8580, hairStyle: 5, print: 3, accent: 0xf0ebdf, beard: true, age: 2 } },
  { id: 'penalty', name: 'gamePenalty', how: 'gamePenaltyHow', emoji: '⚽', x: 538, z: 968, facing: Math.PI, stars: [2, 3, 4], timed: false, look: { skin: 0x8d5524, top: 0xf0eee8, bottom: 0x2c62a8, hair: 0x1d1512, hairStyle: 4, print: 2, accent: 0x2c62a8, stubble: 2 } },
  { id: 'parkour', name: 'gameParkour', how: 'gameParkourHow', emoji: '🧗', x: 584, z: 976, facing: Math.PI, stars: [75, 50, 34], timed: true, look: { skin: 0xf1c9a5, top: 0x6b4a8a, bottom: 0x2a2d33, hair: 0x5a3825, hairStyle: 3, print: 6, accent: 0xe3a72f } },
  { id: 'rings', name: 'gameRings', how: 'gameRingsHow', emoji: '🚀', x: 711, z: 972, facing: Math.PI, stars: [80, 55, 42], timed: true, look: { skin: 0xc68642, top: 0x2c62a8, bottom: 0xd9d5cc, hair: 0x1d1512, hairStyle: 1, print: 8, accent: 0xf0ebdf, lips: true } },
  { id: 'cones', name: 'gameCones', how: 'gameConesHow', emoji: '🚗', x: 400, z: 959, facing: Math.PI, stars: [55, 42, 34], timed: true, look: { skin: 0xe0ac69, top: 0xb5431f, bottom: 0x3b4a5a, hair: 0x2a1a12, hairStyle: 8, print: 7, stubble: 3 } },
  { id: 'sled', name: 'gameSled', how: 'gameSledHow', emoji: '🛷', x: 59, z: -2997, facing: 0.8, stars: [52, 42, 36], timed: true, look: { skin: 0xf1c9a5, top: 0xc4342c, bottom: 0x23506b, hair: 0xe0b45a, hairStyle: 9, print: 1, accent: 0xf0ebdf } },
  { id: 'bells', name: 'gameBells', how: 'gameBellsHow', emoji: '🔔', x: -22, z: -2585, facing: 0.6, stars: [4, 6, 9], timed: false, look: { skin: 0xe0ac69, top: 0x23506b, bottom: 0x3a2f28, hair: 0xd8d4cc, hairStyle: 5, jacket: 0x3a2f28, beard: true, age: 3 } },
  { id: 'memory', name: 'gameMemory', how: 'gameMemoryHow', emoji: '🃏', x: -64, z: -129, facing: 0, stars: [24, 18, 14], timed: false, look: { skin: 0x8d5524, top: 0x3c7a4b, bottom: 0x4d4238, hair: 0x1d1512, hairStyle: 3, print: 7, lips: true } },
];

/** Stars for a score (the memory game counts turns, so there less is better as well). */
export function starsFor(def: GameDef, score: number): number {
  const less = def.timed || def.id === 'memory';
  return def.stars.filter((s) => (less ? score <= s : score >= s)).length;
}

export const better = (def: GameDef, a: number, b: number): boolean => (def.timed || def.id === 'memory' ? a < b : a > b);
