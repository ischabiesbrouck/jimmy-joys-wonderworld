import { CITY, ROAD } from '../../config/city';
import type { Random } from '../../core/Random';
import type { Highway } from '../roads/RoadNetwork';
import type { BoxSpec, SectorBuilders } from './Buildings';
import { SITES } from '../../config/sites';
import { townStyle } from './TownStyle';
import { CityLayout } from './CityLayout';
import { coverStreet, layBlock } from './Pavement';
import type { PoiSink } from './Poi';
import { MeshBuilder, type V3 } from './MeshBuilder';

/** Receives instanced prop placements (streetlights, trees, benches…). */
export interface PropSink {
  add(asset: string, x: number, y: number, z: number, rotY: number, scale?: number): void;
}

const G = CITY.groundY;
const HALF = CITY.pitch / 2;
const RW = CITY.roadWidth / 2;
/** Half the length of a street segment between two intersections. */
const SEG = HALF - RW;
const ROAD_Y = G + 0.03;
const MARK_Y = G + 0.05;
const WHITE = 0xf2f2ee;
const YELLOW = 0xf2c230;

/**
 * Bus-stop shelters of a block: on its +Z sidewalk for two in five blocks
 * and on its −Z sidewalk for another one in five (so most streets get a
 * stop in at least one direction). `rotY` turns the shelter to face its street.
 */
export function busStopsOf(block: { kind: string; i: number; j: number; x: number; z: number }): Array<{ x: number; z: number; rotY: number }> {
  if (block.kind === 'park') return [];
  const k = (((block.i * 7 + block.j * 3) % 5) + 5) % 5;
  const out: Array<{ x: number; z: number; rotY: number }> = [];
  if (k === 0 || k === 3) out.push({ x: block.x + 8, z: block.z + SEG - 1.6, rotY: 0 });
  if (k === 1 || k === 3) out.push({ x: block.x - 8, z: block.z - SEG + 1.6, rotY: Math.PI });
  return out;
}

/** Flat, upward-facing quad (x0..x1 × z0..z1) at height y. */
function flat(b: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y: number, tint: number, uvSize: number): void {
  const u = (v: number): number => v / uvSize;
  b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [[u(x0), u(z1)], [u(x1), u(z1)], [u(x1), u(z0)], [u(x0), u(z0)]], tint);
}

/** A street segment along one axis: `vertical` = runs along Z at x = pos. */
function segmentMarkings(b: MeshBuilder, pos: number, center: number, vertical: boolean): void {
  const rect = (a0: number, a1: number, c0: number, c1: number, tint: number): void => {
    if (vertical) flat(b, c0, a0, c1, a1, MARK_Y, tint, 1);
    else flat(b, a0, c0, a1, c1, MARK_Y, tint, 1);
  };
  const start = center - SEG + 5;
  const end = center + SEG - 5;
  // Double yellow center line.
  rect(start, end, pos - 0.22, pos - 0.1, YELLOW);
  rect(start, end, pos + 0.1, pos + 0.22, YELLOW);
  // Dashed lane dividers.
  for (let a = start + 1; a + 3 < end; a += 9) {
    rect(a, a + 3, pos - 3.08, pos - 2.92, WHITE);
    rect(a, a + 3, pos + 2.92, pos + 3.08, WHITE);
  }
  // Zebra crosswalks and stop lines at both ends.
  for (const [edge, dir] of [[center - SEG, 1], [center + SEG, -1]] as const) {
    const a0 = edge + dir * 0.8;
    const a1 = edge + dir * 3.8;
    for (let c = -RW + 0.6; c < RW - 0.4; c += 1.2) rect(Math.min(a0, a1), Math.max(a0, a1), pos + c, pos + c + 0.6, WHITE);
    const s = edge + dir * 4.4;
    const side = dir > 0 ? 1 : -1;
    rect(Math.min(s, s + dir * 0.4), Math.max(s, s + dir * 0.4), side > 0 ? pos : pos - RW + 0.3, side > 0 ? pos + RW - 0.3 : pos, WHITE);
  }
}

/**
 * City streets: asphalt segments and intersections (no overlaps, so no
 * z-fighting), markings, curbed sidewalks, and prop placements.
 */
export function buildCityStreets(
  layout: CityLayout,
  site: number,
  sectorFor: (x: number, z: number) => SectorBuilders,
  boxes: BoxSpec[],
  props: PropSink,
  pois: PoiSink,
  rng: Random,
): void {
  const center = SITES[site];
  if (!center) return;
  const n = Math.ceil(center.radius / CITY.pitch);
  const ox = center.x;
  const oz = center.z;
  const vertical = (li: number, k: number): boolean => layout.exists(site, li, k) || layout.exists(site, li + 1, k);
  const horizontal = (k: number, lj: number): boolean => layout.exists(site, k, lj) || layout.exists(site, k, lj + 1);

  for (let line = -n - 1; line <= n; line++) {
    const pos = line * CITY.pitch + HALF;
    for (let k = -n; k <= n; k++) {
      const c = k * CITY.pitch;
      if (vertical(line, k)) {
        const b = sectorFor(ox + pos, oz + c);
        flat(b.asphalt, ox + pos - RW, oz + c - SEG, ox + pos + RW, oz + c + SEG, ROAD_Y, 0xffffff, 8);
        segmentMarkings(b.markings, ox + pos, oz + c, true);
        coverStreet(b, ox + pos, oz + c, true);
        streetProps(props, ox + pos, oz + c, true, layout, rng);
      }
      if (horizontal(k, line)) {
        const b = sectorFor(ox + c, oz + pos);
        flat(b.asphalt, ox + c - SEG, oz + pos - RW, ox + c + SEG, oz + pos + RW, ROAD_Y, 0xffffff, 8);
        segmentMarkings(b.markings, oz + pos, ox + c, false);
        coverStreet(b, oz + pos, ox + c, false);
        streetProps(props, oz + pos, ox + c, false, layout, rng);
      }
    }
  }
  // Intersections.
  for (let li = -n - 1; li <= n; li++) {
    for (let lj = -n - 1; lj <= n; lj++) {
      const x = ox + li * CITY.pitch + HALF;
      const z = oz + lj * CITY.pitch + HALF;
      if (vertical(li, lj) || vertical(li, lj + 1) || horizontal(li, lj) || horizontal(li + 1, lj)) {
        flat(sectorFor(x, z).asphalt, x - RW, z - RW, x + RW, z + RW, ROAD_Y, 0xffffff, 8);
      }
    }
  }

  // Sidewalks: full slab for paved blocks, a ring around lawns.
  for (const block of layout.blocks) {
    if (block.site !== site) continue;
    const b = sectorFor(block.x, block.z);
    const top = G + CITY.curbHeight;
    layBlock(b, boxes, block.x, block.z, CityLayout.isGreen(block));
    // A bus stop on some blocks (buses stop here; people get on and off).
    for (const stop of busStopsOf(block)) {
      props.add('city.busstop', stop.x, top, stop.z, stop.rotY);
      const back = stop.rotY === 0 ? -0.4 : 0.4;
      pois({ kind: 'busstop', x: stop.x, y: top, z: stop.z + back, facing: stop.rotY });
    }
  }
}

/** Streetlights, trees, hydrants and bins along one street segment. */
function streetProps(props: PropSink, pos: number, center: number, vertical: boolean, layout: CityLayout, rng: Random): void {
  const top = G + CITY.curbHeight;
  const place = (along: number, offset: number): [number, number] =>
    vertical ? [pos + offset, center + along] : [center + along, pos + offset];
  // Streetlights on alternating sides; the arm reaches over the road.
  for (const [along, side] of [[-17, 1], [17, -1]] as const) {
    const off = side * (RW + 0.8);
    const [x, z] = place(along, off);
    const rot = vertical ? (side > 0 ? Math.PI : 0) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
    props.add('city.streetlight', x, top, z, rot);
    props.add('city.lightpool', x, top, z, rot);
  }
  // Street trees on busier sidewalks.
  const block = layout.nearestBlock(...place(0, RW + 2));
  const leafy = block && (block.kind === 'downtown' || block.kind === 'midtown' || block.landmark === 'plaza');
  for (const side of [1, -1]) {
    if (leafy) {
      for (const along of [-26, 0, 26]) {
        const [x, z] = place(along, side * (RW + 2.2));
        props.add(townStyle().tree, x, top, z, rng.range(0, Math.PI * 2), rng.range(0.85, 1.15));
      }
    }
    if (rng.chance(0.3)) {
      const [x, z] = place(rng.range(-20, 20), side * (RW + 0.7));
      props.add(rng.chance(0.5) ? 'city.hydrant' : 'city.bin', x, top, z, rng.range(0, Math.PI * 2));
    }
  }
}

export interface HighwayPiece {
  asphalt: MeshBuilder;
  markings: MeshBuilder;
  /** Roughly the middle of the piece (x, z). */
  center: [number, number];
}

/** Highway ribbon pieces (asphalt + markings) with streetlights, split for culling. */
export function buildHighway(hw: Highway, props: PropSink): HighwayPiece[] {
  const pieces: HighwayPiece[] = [];
  const pts = hw.points;
  const half = ROAD.highwayWidth / 2;
  const side = (i: number): [number, number] => {
    const p = pts[Math.max(0, i - 1)];
    const q = pts[Math.min(pts.length - 1, i + 1)];
    if (!p || !q) return [1, 0];
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    return [-dz / len, dx / len];
  };
  const at = (i: number, offset: number, lift: number): V3 => {
    const p = pts[i];
    const [sx, sz] = side(i);
    return p ? [p.x + sx * offset, p.h + lift, p.z + sz * offset] : [0, 0, 0];
  };

  const fresh = (i: number): HighwayPiece => {
    const p = pts[Math.min(pts.length - 1, i + 8)] ?? pts[0];
    return { asphalt: new MeshBuilder(), markings: new MeshBuilder(), center: [p?.x ?? 0, p?.z ?? 0] };
  };
  let piece = fresh(0);
  let along = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const v0 = along / 8;
    const v1 = (along + len) / 8;
    piece.asphalt.quad(at(i, -half, 0.04), at(i, half, 0.04), at(i + 1, half, 0.04), at(i + 1, -half, 0.04), [[0, v0], [ROAD.highwayWidth / 8, v0], [ROAD.highwayWidth / 8, v1], [0, v1]], 0xffffff);
    const strip = (o0: number, o1: number, tint: number): void =>
      piece.markings.quad(at(i, o0, 0.06), at(i, o1, 0.06), at(i + 1, o1, 0.06), at(i + 1, o0, 0.06), [[0, 0], [1, 0], [1, 1], [0, 1]], tint);
    strip(-half + 0.35, -half + 0.5, WHITE);
    strip(half - 0.5, half - 0.35, WHITE);
    if (Math.floor(along / 6) % 2 === 0) strip(-0.08, 0.08, YELLOW);
    if (i % 8 === 4) {
      const s = (i / 8) % 2 < 1 ? 1 : -1;
      const [x, y, z] = at(i, s * (half + 0.9), 0);
      const [sx, sz] = side(i);
      // Local +X (the lamp arm) must point back toward the road center: −s·side.
      props.add('city.streetlight', x, y, z, Math.atan2(sz * s, -sx * s));
      props.add('city.lightpool', x, y, z, Math.atan2(sz * s, -sx * s));
    }
    along += len;
    if ((i + 1) % 16 === 0) {
      pieces.push(piece);
      piece = fresh(i + 1);
    }
  }
  if (!piece.asphalt.empty) pieces.push(piece);
  return pieces;
}

