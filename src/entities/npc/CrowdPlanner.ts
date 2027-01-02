import * as THREE from 'three';
import type { Random } from '../../core/Random';
import type { Poi, PoiKind } from '../../world/city/Poi';
import { ACCENTS, BOTTOMS, HAIR, JACKETS, SKIN, TOPS } from './NpcModel';
import { type NpcLook, Print } from './NpcRenderer';

type Weights = Record<PoiKind, number>;

/** Where people like to go, by time of day. */
const SCHEDULE: Array<{ from: number; to: number; weights: Weights }> = [
  { from: 6, to: 10, weights: { lobby: 3, busstop: 2, shop: 1, park: 1.2, bench: 0.5, fountain: 1, look: 0.5, door: 0.2 } },
  { from: 10, to: 17, weights: { lobby: 0.7, busstop: 1, shop: 3, park: 2.5, bench: 2, fountain: 2, look: 2, door: 0.5 } },
  { from: 17, to: 21, weights: { lobby: 0.3, busstop: 2.5, shop: 1.5, park: 1, bench: 1, fountain: 1.5, look: 1, door: 3 } },
  { from: 21, to: 30, weights: { lobby: 0.1, busstop: 2, shop: 0.3, park: 0.2, bench: 0.2, fountain: 0.5, look: 0.3, door: 5 } },
];

function weightsAt(hour: number): Weights {
  const h = hour < 6 ? hour + 24 : hour;
  return (SCHEDULE.find((s) => h >= s.from && h < s.to) ?? SCHEDULE[1])!.weights;
}

/** How many people are out, as a share of the maximum (fewer at night, and some stay in when it rains or snows). */
export function crowdDensity(hour: number, falling: boolean): number {
  let d: number;
  if (hour >= 8 && hour < 19) d = 1;
  else if (hour >= 6 && hour < 8) d = 0.35 + 0.65 * ((hour - 6) / 2);
  else if (hour >= 19 && hour < 22) d = 1 - 0.8 * ((hour - 19) / 3);
  else d = 0.15;
  return falling ? d * 0.7 : d;
}

function weighted<T>(items: ReadonlyArray<{ item: T; w: number }>, rng: Random): T | null {
  let total = 0;
  for (const e of items) total += e.w;
  let roll = rng.next() * total;
  for (const e of items) {
    roll -= e.w;
    if (roll <= 0) return e.item;
  }
  return items[0]?.item ?? null;
}

/**
 * Pick the next place to visit: first a kind of place from the schedule
 * (so the many shopfronts don't crowd out benches and parks), then one of
 * those, preferring a short walk (25–140 m) and skipping taken benches.
 */
export function pickDestination(
  pois: readonly Poi[],
  x: number,
  z: number,
  hour: number,
  raining: boolean,
  taken: ReadonlySet<Poi>,
  rng: Random,
): Poi | null {
  const weights = weightsAt(hour);
  const byKind = new Map<PoiKind, Array<{ item: Poi; w: number }>>();
  for (const poi of pois) {
    if (taken.has(poi)) continue;
    const d = Math.hypot(poi.x - x, poi.z - z);
    if (d < 8) continue;
    const list = byKind.get(poi.kind) ?? [];
    list.push({ item: poi, w: d < 25 ? 0.4 : d > 140 ? 0.2 : 1 });
    byKind.set(poi.kind, list);
  }
  const kinds: Array<{ item: PoiKind; w: number }> = [];
  for (const kind of byKind.keys()) {
    let w = weights[kind];
    if (raining && (kind === 'bench' || kind === 'park' || kind === 'look')) w *= 0.25;
    if (w > 0) kinds.push({ item: kind, w });
  }
  const kind = weighted(kinds, rng);
  return kind ? weighted(byKind.get(kind) ?? [], rng) : null;
}

/** How long an activity at a place lasts (seconds). */
export function stayTime(kind: PoiKind, rng: Random): number {
  switch (kind) {
    case 'bench': return rng.range(12, 32);
    case 'busstop': return rng.range(8, 22);
    case 'shop': return rng.range(4, 10);
    case 'fountain':
    case 'look': return rng.range(5, 12);
    case 'park': return rng.range(6, 16);
    default: return 1;
  }
}

/** A random friendly look: adults and children, varied skin, hair and clothes. */
export function randomLook(rng: Random): NpcLook {
  const child = rng.chance(0.2);
  const c = (list: readonly number[]): THREE.Color => new THREE.Color(rng.pick(list as number[]));
  const hairIndex = rng.int(0, HAIR.length - 1);
  // Grey hair only for adults.
  let hair = child && HAIR[hairIndex] === 0xa0a0a0 ? HAIR[0] : HAIR[hairIndex];
  const elder = !child && hair === 0xa0a0a0;
  // Hair styles: 0 short, 1 long, 2 ponytail, 3 bun, 4 curly, 5 balding, 6 baseball cap, 7 bob, 8 swept up, 9 woolly hat, 10 plaits.
  const style = elder ? rng.pick([0, 3, 5, 5, 7]) : child ? rng.pick([0, 1, 2, 4, 6, 7, 8, 9, 10, 10]) : rng.pick([0, 0, 0, 1, 1, 2, 3, 4, 6, 7, 8, 8, 9]);
  const skirt = !elder && rng.chance(child ? 0.22 : 0.18);
  const skin = c(SKIN);
  // Dark skin goes with dark hair (or grey), not with blond or red.
  if (skin.r < 0.6 && hair !== 0xa0a0a0 && hair !== 0x2b1d14) hair = hairIndex % 2 ? 0x2b1d14 : 0x1c1c1c;
  const top = c(TOPS);
  // A second colour that stands out from the top.
  let accent = c(ACCENTS);
  for (let i = 0; i < 4 && Math.abs(accent.r - top.r) + Math.abs(accent.g - top.g) + Math.abs(accent.b - top.b) < 0.35; i++) accent = c(ACCENTS);
  // Long hair, a bob, a bun or plaits go with coloured lips now and then, short hair with stubble or a beard.
  const longHair = [1, 2, 3, 7, 10].includes(style);
  const bristly = !child && !longHair && !skirt;
  const beard = bristly && rng.chance(elder ? 0.4 : 0.22);
  const jacket = !skirt && rng.chance(child ? 0.16 : 0.28) ? c(JACKETS) : undefined;
  const hoodie = !jacket && rng.chance(child ? 0.22 : 0.14);
  return {
    skin,
    top,
    bottom: c(skirt ? [0x7b4f9d, 0xd8322a, 0x2f6fd6, 0xff7eb6, 0x2e3a5a, 0xf2c230] : BOTTOMS),
    shoes: c([0x2a2a2a, 0xe8e6e0, 0x6b4a2e, 0x3355aa, 0xb8392f, 0x4a6b52]),
    hair: new THREE.Color(hair),
    scale: child ? rng.range(0.6, 0.72) : rng.range(0.92, 1.06),
    hairStyle: style,
    build: child ? rng.range(0.92, 1.05) : rng.range(0.9, 1.2),
    skirt,
    glasses: rng.chance(elder ? 0.6 : child ? 0.1 : 0.18),
    print: hoodie ? Print.None : rng.pick(child ? [1, 1, 2, 4, 5, 5, 5, 6, 6, 8, 0] : elder ? [0, 0, 3, 3, 7, 7, 1] : [0, 0, 1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 8]),
    accent,
    jacket,
    hoodie,
    longSleeves: hoodie || undefined,
    scarf: !hoodie && rng.chance(elder ? 0.2 : 0.07),
    pack: rng.chance(child ? 0.3 : 0.12),
    beard,
    stubble: bristly && !beard ? rng.int(0, 3) : 0,
    freckles: rng.chance(child ? 0.35 : 0.14) && skin.r + skin.g > 1.1,
    age: elder ? rng.int(2, 3) : child ? 0 : rng.pick([0, 0, 0, 1]),
    lips: !child && longHair && rng.chance(0.65),
  };
}

/** Nothing worn over or on the clothes: for a uniform, a habit, a wedding dress. */
export function plainClothes(look: NpcLook): NpcLook {
  look.print = Print.None;
  look.jacket = look.accent = undefined;
  look.hoodie = look.scarf = look.pack = false;
  return look;
}

/** Put on a uniform. `head` is the colour of a cap, or (one of the natural colours) of the hair. */
export function inUniform(look: NpcLook, top: number, bottom: number, head?: number): NpcLook {
  plainClothes(look);
  look.top.setHex(top);
  look.bottom.setHex(bottom);
  if (head !== undefined && !HAIR.includes(head)) {
    look.hairStyle = 6;
    look.accent = new THREE.Color(head);
  } else {
    if (look.hairStyle === 6 || look.hairStyle === 9) look.hairStyle = 0;
    if (head !== undefined) look.hair.setHex(head);
  }
  return look;
}

/** Grey hair means an older person: they walk a little slower and stooped. */
export function isElder(look: NpcLook): boolean {
  return look.scale > 0.8 && look.hair.getHex() === 0xa0a0a0;
}

/** Emoji small talk (language-free, so every child can read it). */
export const CHAT_LINES = ['😄', '☕', '🐶', '⚽', '🍦', '🌻', '🎵', '📚', '🌈', '🍕', '🚲', '🎈', '😂', '👍', '🐱', '🌞', '🎨', '🍰'];
export const RAIN_LINES = ['☔', '🌧️', '😅', '☕'];
export const SNOW_LINES = ['❄️', '⛄', '😍', '🧤', '🧣'];
export const NIGHT_LINES = ['🌙', '⭐', '😴', '🍵'];
