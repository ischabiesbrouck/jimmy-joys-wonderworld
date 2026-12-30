import * as THREE from 'three';
import { CITY } from '../../config/city';
import type { StringKey } from '../../core/I18n';
import type { BoxSpec } from './Buildings';
import type { PoiKind, PoiSink } from './Poi';
import type { PropSink } from './Streets';

/** A painted sign (text comes from i18n). Faces +Z before rotation. */
export interface SignSpec {
  text: StringKey;
  x: number;
  y: number;
  z: number;
  rotY: number;
  width: number;
  background: string;
  foreground: string;
}

/** Small water surfaces (fountain, ponds). */
export interface PoolSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** A hidden spot with a secret (the park stones where the lightsaber easter egg lives). */
export interface SecretSpec {
  x: number;
  y: number;
  z: number;
}

/**
 * Ground covered by something built on a lawn (a path, a play floor, a
 * sandbox): no grass grows there. Either a rectangle or a ring (r0 = 0 for a disc).
 */
export type BareSpec =
  | { x0: number; z0: number; x1: number; z1: number }
  | { x: number; z: number; r0: number; r1: number };

/** Whether (x, z) lies in a bare-ground shape (with `margin` metres around it). */
export function inBare(s: BareSpec, x: number, z: number, margin = 0): boolean {
  if ('x0' in s) return x > Math.min(s.x0, s.x1) - margin && x < Math.max(s.x0, s.x1) + margin && z > Math.min(s.z0, s.z1) - margin && z < Math.max(s.z0, s.z1) + margin;
  const d = Math.hypot(x - s.x, z - s.z);
  return d > s.r0 - margin && d < s.r1 + margin;
}

/** Rough centre and reach of a bare-ground shape (for nearby lookups). */
export function bareBounds(s: BareSpec): { x: number; z: number; radius: number } {
  if ('x0' in s) return { x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, radius: Math.hypot(s.x1 - s.x0, s.z1 - s.z0) / 2 };
  return { x: s.x, z: s.z, radius: s.r1 };
}

/** Everything a landmark builder can emit besides geometry. */
export interface LandmarkOutput {
  boxes: BoxSpec[];
  props: PropSink;
  signs: SignSpec[];
  pools: PoolSpec[];
  pois: PoiSink;
  secrets: SecretSpec[];
  /** Lawn areas covered by paths, floors or sand (no grass there). */
  bare: BareSpec[];
}

export const G = CITY.groundY;
/** Top of sidewalks / paved block slabs. */
export const TOP = G + CITY.curbHeight;
/** Half-size of a block's interior (inside the sidewalk ring). */
export const IN = CITY.pitch / 2 - CITY.roadWidth / 2 - CITY.sidewalk;

const m4 = new THREE.Matrix4();
export const at = (x: number, y: number, z: number): THREE.Matrix4 => m4.clone().makeTranslation(x, y, z);

/** A ring of POIs around a point, each facing the center (fountains, pens, gazebos). */
export function poiRing(out: LandmarkOutput, kind: PoiKind, x: number, y: number, z: number, radius: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const px = x + Math.sin(a) * radius;
    const pz = z + Math.cos(a) * radius;
    out.pois({ kind, x: px, y, z: pz, facing: Math.atan2(x - px, z - pz) });
  }
}

/** A solid standing at an angle: `w` wide (its own x), `d` deep (its own z), from `y0` to `y1`. */
export function turnedSolid(out: LandmarkOutput, x: number, z: number, w: number, d: number, y0: number, y1: number, yaw: number): void {
  const [c, s] = [Math.abs(Math.cos(yaw)), Math.abs(Math.sin(yaw))];
  out.boxes.push({ x, y: (y0 + y1) / 2, z, hx: (w * c + d * s) / 2, hy: (y1 - y0) / 2, hz: (w * s + d * c) / 2, turned: { hx: w / 2, hz: d / 2, yaw } });
}

/** Record an axis-aligned solid for physics. */
export function solid(out: LandmarkOutput, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  out.boxes.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });
}
