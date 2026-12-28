import * as THREE from 'three';
import type { Random } from '../../core/Random';
import type { Poi, PoiKind } from '../../world/city/Poi';
import { BOTTOMS, HAIR, SKIN, TOPS } from './NpcModel';
import type { NpcLook } from './NpcRenderer';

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
  const hair = child && HAIR[hairIndex] === 0xa0a0a0 ? HAIR[0] : HAIR[hairIndex];
  const elder = !child && hair === 0xa0a0a0;
  // Hair styles: 0 short, 1 long, 2 ponytail, 3 bun, 4 curly, 5 balding, 6 cap.
  const style = elder ? rng.pick([0, 3, 5, 5]) : child ? rng.pick([0, 1, 2, 2, 4, 6]) : rng.pick([0, 0, 1, 1, 2, 3, 4, 6]);
  const skirt = !elder && rng.chance(child ? 0.22 : 0.18);
  return {
    skin: c(SKIN),
    top: c(TOPS),
    bottom: c(skirt ? [0x7b4f9d, 0xd8322a, 0x2f6fd6, 0xff7eb6, 0x2e3a5a, 0xf2c230] : BOTTOMS),
    shoes: c([0x2a2a2a, 0xf2f2f2, 0x6b4a2e, 0x3355aa, 0xcc3333]),
    hair: new THREE.Color(hair),
    scale: child ? rng.range(0.6, 0.72) : rng.range(0.92, 1.06),
    hairStyle: style,
    build: child ? rng.range(0.92, 1.05) : rng.range(0.9, 1.2),
    skirt,
    glasses: rng.chance(elder ? 0.6 : child ? 0.1 : 0.18),
  };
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
