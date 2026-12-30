import type { AvatarPose } from '../entities/AvatarAnimator';
import { WEATHER_KINDS, type WeatherKind } from '../systems/Weather';

/**
 * What players' games tell each other. Everything that comes in was sent by
 * another computer, so nothing is used before it has been checked here:
 * numbers are finite and within bounds, lists have a known length, and there
 * is no free text at all (names are numbers in a fixed list).
 */

/** Games with another number can't play together (it is part of the address they meet at). */
export const PROTOCOL = 2;
export const MAX_PLAYERS = 8;

export const POSES: readonly AvatarPose[] = [
  'idle', 'move', 'skid', 'air', 'jet', 'climb', 'swim', 'ride', 'glide', 'sit', 'tumble', 'stairsUp', 'stairsDown', 'fall', 'swing', 'sled', 'slip',
];

/** Things you do once: they go over the channel that never loses anything. */
export const MOVES = ['land', 'jump', 'flip', 'backflip', 'spin', 'superman', 'roll', 'wave', 'swing', 'twirl', 'toss', 'eight', 'tumble', 'cheer'] as const;
export type AvatarMove = (typeof MOVES)[number];

export const FLAG = { hidden: 1, glider: 2, jetpack: 4, thrust: 8, sled: 16, saber: 32, dancing: 64, tired: 128, phone: 256 } as const;

/** The numbers in a state, in the order they are sent, with the bounds each has to stay within. */
const FIELDS = {
  /** The sender's own clock (ms). */
  t: [0, 1e13],
  figure: [0, 15], outfit: [0, 63],
  /** Which room (0: outside), and the spot outside where you'd find this player. */
  room: [0, 0xffffffff], outX: [-6000, 6000], outZ: [-6000, 6000],
  /** Feet, or the vehicle being driven. */
  x: [-6000, 6000], y: [-500, 6000], z: [-6000, 6000],
  qx: [-1, 1], qy: [-1, 1], qz: [-1, 1], qw: [-1, 1],
  pose: [0, POSES.length - 1], speed: [0, 120], vy: [-120, 120], turn: [-30, 30],
  flags: [0, 511], saber: [0, 0xffffff], item: [-1, 63],
  /** Vehicle (-1: on foot): which model, its colour, which parked one it is (-1: from the dealer), and its steering. */
  car: [-1, 15], paint: [0, 0xffffff], parked: [-1, 255], drive: [-120, 120], steer: [-1.5, 1.5],
  /** Riding along with someone: whose car it is (-1: nobody's), and which seat. */
  rider: [-1, 1e6], seat: [0, 3],
} as const;

export type PlayerState = Record<keyof typeof FIELDS, number>;
const NAMES = Object.keys(FIELDS) as Array<keyof typeof FIELDS>;
const WHOLE = new Set<string>(['figure', 'outfit', 'room', 'pose', 'flags', 'saber', 'item', 'car', 'paint', 'parked', 'rider', 'seat']);

export function packState(s: PlayerState): number[] {
  return NAMES.map((k) => (WHOLE.has(k) ? s[k] : Math.round(s[k] * 1000) / 1000));
}

export function readState(data: unknown): PlayerState | null {
  if (!Array.isArray(data) || data.length !== NAMES.length) return null;
  const out = {} as PlayerState;
  for (const [i, k] of NAMES.entries()) {
    const v: unknown = data[i];
    const [min, max] = FIELDS[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return null;
    if (WHOLE.has(k) && !Number.isInteger(v)) return null;
    out[k] = v;
  }
  return out;
}

/** Time of day and weather: the same for everyone who plays together. */
export interface Sky {
  hour: number;
  cycle: boolean;
  weather: WeatherKind;
  cover: number;
}

export function readSky(data: unknown): Sky | null {
  const d = data as Partial<Record<keyof Sky, unknown>> | null;
  if (typeof d !== 'object' || d === null) return null;
  if (typeof d.hour !== 'number' || !(d.hour >= 0 && d.hour < 24)) return null;
  if (typeof d.cover !== 'number' || !(d.cover >= 0 && d.cover <= 1)) return null;
  if (typeof d.cycle !== 'boolean' || !WEATHER_KINDS.includes(d.weather as WeatherKind)) return null;
  return { hour: d.hour, cycle: d.cycle, weather: d.weather as WeatherKind, cover: d.cover };
}

export interface Member {
  id: number;
  /** Place in the list of names. */
  name: number;
}

export function readMembers(data: unknown, names: number): Member[] | null {
  if (!Array.isArray(data) || data.length > MAX_PLAYERS) return null;
  const out: Member[] = [];
  for (const m of data as Array<Partial<Member> | null>) {
    if (!isIndex(m?.id, 1e6) || !isIndex(m?.name, names)) return null;
    out.push({ id: m!.id!, name: m!.name! });
  }
  return out;
}

export const isIndex = (v: unknown, below: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < below;
export const isMove = (v: unknown): v is AvatarMove => (MOVES as readonly unknown[]).includes(v);

/** Parse a message from a channel: small, valid JSON, or nothing. */
export function parse(data: unknown): unknown {
  if (typeof data !== 'string' || data.length > 4000) return null;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return null;
  }
}

/** A short number for a text (FNV-1a). */
export function hash(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
