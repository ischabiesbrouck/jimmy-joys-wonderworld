import { CITY } from '../../config/city';
import { Random } from '../../core/Random';
import { FacadeStyle } from './FacadeAtlas';
import { type Edge, baysOf, edgeBox, edges, frontEdge, onEdge, rectPlan } from './FacadeKit';
import type { MeshBuilder } from './MeshBuilder';
import type { PoiSink } from './Poi';
import { townStyle } from './TownStyle';

/** One merged builder per material, for one city sector. */
export interface SectorBuilders {
  facade: MeshBuilder;
  roofFlat: MeshBuilder;
  roofTiles: MeshBuilder;
  detail: MeshBuilder;
  /** Coursed stone with a scanned grain: piers, cornices, ledges. */
  stone: MeshBuilder;
  metal: MeshBuilder;
  /** Slim metal (mullions, railings, braces): same look, but too thin to be worth a shadow. */
  fine: MeshBuilder;
  asphalt: MeshBuilder;
  /** Paving slabs (uv in 3 m). */
  concrete: MeshBuilder;
  /** Clinker bricks (uv in 2 m). */
  clinker: MeshBuilder;
  /** Rolled gravel; the tint makes it a path, a play floor or soil (uv in 2 m). */
  gravel: MeshBuilder;
  /** Kerbs, gutters and covers from the street sheet. */
  street: MeshBuilder;
  markings: MeshBuilder;
  glass: MeshBuilder;
}

/** Axis-aligned solid box for physics (center + half extents). */
export interface BoxSpec {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** Standing at an angle: its real half sizes and heading (hx and hz above are the box round it). */
  turned?: { hx: number; hz: number; yaw: number };
}

/** A rectangular lot; `front` is the side facing the street. */
export interface Lot {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  front: 'n' | 's' | 'e' | 'w';
}

const G = CITY.groundY;
const FLOOR = CITY.floorHeight;

const SIDING_TINTS = [0xcfe3f5, 0xf5e6c8, 0xdcefd4, 0xf2d4d0, 0xffffff, 0xe8dcf0];
const ROOF_TINTS = [0xc0583e, 0x6b6f75, 0x8e5c44, 0x55636f];

/**
 * Facade walls of a box with UVs in window bays × floors, so windows line up
 * across stacked sections and every face shows whole bays.
 */
export function facadeBox(b: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, style: number, tint: number): void {
  const v0 = (y0 - G) / FLOOR;
  const v1 = (y1 - G) / FLOOR;
  const bays = (len: number): number => Math.max(1, Math.round(len / CITY.bayWidth));
  const bx = bays(x1 - x0);
  const bz = bays(z1 - z0);
  b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [[0, v0], [bx, v0], [bx, v1], [0, v1]], tint, style);
  b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [[0, v0], [bx, v0], [bx, v1], [0, v1]], tint, style);
  b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [[0, v0], [bz, v0], [bz, v1], [0, v1]], tint, style);
  b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [[0, v0], [bz, v0], [bz, v1], [0, v1]], tint, style);
}

/** Yaw that faces from the street toward the building on a lot. */
const FACE_IN: Record<Lot['front'], number> = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 };

/** A POI just outside the street-facing side of a footprint. */
export function frontPoi(pois: PoiSink | undefined, kind: 'shop' | 'lobby' | 'door', lot: Lot, x0: number, z0: number, x1: number, z1: number, y: number, along = 0): void {
  if (!pois) return;
  const cx = (x0 + x1) / 2 + (lot.front === 'n' || lot.front === 's' ? along : 0);
  const cz = (z0 + z1) / 2 + (lot.front === 'e' || lot.front === 'w' ? along : 0);
  const out = 1.2;
  const pos: Record<Lot['front'], [number, number]> = { n: [cx, z0 - out], s: [cx, z1 + out], e: [x1 + out, cz], w: [x0 - out, cz] };
  const [x, z] = pos[lot.front];
  pois({ kind, x, y, z, facing: FACE_IN[lot.front] });
}

/** Suburban house: siding walls, gable roof, door, chimney and a driveway. */
export function house(b: SectorBuilders, lot: Lot, rng: Random, boxes: BoxSpec[], pois?: PoiSink): void {
  const w = rng.range(8, 10);
  const d = rng.range(7.5, 9);
  const floors = rng.chance(0.7) ? 2 : 1;
  const cx = (lot.x0 + lot.x1) / 2;
  const cz = (lot.z0 + lot.z1) / 2;
  const alongX = lot.front === 'n' || lot.front === 's';
  const hw = (alongX ? w : d) / 2;
  const hd = (alongX ? d : w) / 2;
  // Set the house back from the front of the lot.
  const setback = 3.5;
  const ox = lot.front === 'e' ? lot.x1 - setback - hw : lot.front === 'w' ? lot.x0 + setback + hw : cx;
  const oz = lot.front === 's' ? lot.z1 - setback - hd : lot.front === 'n' ? lot.z0 + setback + hd : cz;
  const x0 = ox - hw;
  const x1 = ox + hw;
  const z0 = oz - hd;
  const z1 = oz + hd;
  const top = G + floors * FLOOR;
  const style = townStyle();
  const tint = rng.pick(style.siding ?? SIDING_TINTS);
  b.detail.box(x0 - 0.1, G - 0.2, z0 - 0.1, x1 + 0.1, G + 0.35, z1 + 0.1, 0x9c968c); // foundation
  if (style.flatRoof) {
    // Adobe / western: smooth walls, a flat roof with a little parapet.
    facadeBox(b.facade, x0, z0, x1, z1, G, top, style.falseFront ? FacadeStyle.Siding : FacadeStyle.Stucco, tint);
    b.roofFlat.box(x0 - 0.15, top, z0 - 0.15, x1 + 0.15, top + 0.25, z1 + 0.15, rng.pick(style.roofs ?? ROOF_TINTS));
    b.detail.box(x0 - 0.15, top + 0.25, z0 - 0.15, x1 + 0.15, top + 0.6, z0 + 0.1, tint);
    b.detail.box(x0 - 0.15, top + 0.25, z1 - 0.1, x1 + 0.15, top + 0.6, z1 + 0.15, tint);
    if (style.falseFront) {
      // A tall painted false front on the street side, like an old western town.
      const ff = 2.6;
      const sign = rng.pick([0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b]);
      if (lot.front === 's') b.detail.box(x0 - 0.2, top, z1 + 0.05, x1 + 0.2, top + ff, z1 + 0.25, tint);
      if (lot.front === 'n') b.detail.box(x0 - 0.2, top, z0 - 0.25, x1 + 0.2, top + ff, z0 - 0.05, tint);
      if (lot.front === 'e') b.detail.box(x1 + 0.05, top, z0 - 0.2, x1 + 0.25, top + ff, z1 + 0.2, tint);
      if (lot.front === 'w') b.detail.box(x0 - 0.25, top, z0 - 0.2, x0 - 0.05, top + ff, z1 + 0.2, tint);
      const s = 0.35;
      if (lot.front === 's') b.detail.box(ox - 2, top + 0.6, z1 + 0.26, ox + 2, top + 0.6 + 1.2, z1 + 0.3, sign);
      if (lot.front === 'n') b.detail.box(ox - 2, top + 0.6, z0 - 0.3, ox + 2, top + 0.6 + 1.2, z0 - 0.26, sign);
      if (lot.front === 'e') b.detail.box(x1 + 0.26, top + 0.6, oz - 2, x1 + 0.26 + s * 0.1, top + 1.8, oz + 2, sign);
      if (lot.front === 'w') b.detail.box(x0 - 0.26 - s * 0.1, top + 0.6, oz - 2, x0 - 0.26, top + 1.8, oz + 2, sign);
    }
  } else {
    facadeBox(b.facade, x0, z0, x1, z1, G, top, FacadeStyle.Siding, tint);
    const roof = rng.pick(style.roofs ?? ROOF_TINTS);
    gableRoof(b, x0, z0, x1, z1, top, alongX, roof, tint);
    carpentry(b, lot, x0, z0, x1, z1, floors, tint, roof);
  }

  // Front door + step, on the street side.
  const doorTint = rng.pick([0x8b3a2e, 0x2e4a6b, 0x355e3b, 0xf2f2f2, 0x6b4a8b]);
  frontDoor(b, frontEdge(lot, x0, z0, x1, z1), doorTint);

  // Chimney (gable roofs), with a cap.
  const chX = x0 + (x1 - x0) * rng.range(0.2, 0.8);
  const chZ = z0 + (z1 - z0) * rng.range(0.3, 0.7);
  if (!style.flatRoof) {
    b.detail.box(chX - 0.4, top, chZ - 0.4, chX + 0.4, top + 3.2, chZ + 0.4, 0x9a5a48);
    b.detail.box(chX - 0.5, top + 3.2, chZ - 0.5, chX + 0.5, top + 3.35, chZ + 0.5, 0x8a8680);
  }
  // A porch on the street side (some houses): a deck, posts and a little roof over the door.
  if (!style.flatRoof && rng.chance(0.55)) porch(b, lot.front, x0, z0, x1, z1, ox, oz, tint);
  // Window sills under the upstairs and downstairs windows on the street side.
  sills(b, lot.front, x0, z0, x1, z1, floors);

  // Driveway to the street.
  const dw = 3;
  const side = rng.chance(0.5) ? 1 : -1;
  if (alongX) {
    const dx = ox + side * (hw + dw / 2 + 0.5);
    const zs = lot.front === 's' ? [z0 + 1, lot.z1] : [lot.z0, z1 - 1];
    driveway(b, dx - dw / 2, zs[0] ?? z0, dx + dw / 2, zs[1] ?? z1);
  } else {
    const dz = oz + side * (hd + dw / 2 + 0.5);
    const xs = lot.front === 'e' ? [x0 + 1, lot.x1] : [lot.x0, x1 - 1];
    driveway(b, xs[0] ?? x0, dz - dw / 2, xs[1] ?? x1, dz + dw / 2);
  }
  frontPoi(pois, 'door', lot, x0, z0, x1, z1, G);
  boxes.push({ x: ox, y: (G + top) / 2, z: oz, hx: hw, hy: (top - G) / 2, hz: hd });
}

/** A panelled door in a moulded frame with a little pediment, on two steps. */
function frontDoor(b: SectorBuilders, e: Edge, tint: number): void {
  const c = e.len / 2;
  const box = (a0: number, a1: number, o: number, y0: number, y1: number, color: number): void => edgeBox(b.detail, e, c + a0, c + a1, 0, o, G + y0, G + y1, color, true);
  box(-0.74, -0.5, 0.12, 0.3, 2.42, 0xfaf8f2);
  box(0.5, 0.74, 0.12, 0.3, 2.42, 0xfaf8f2);
  box(-0.86, 0.86, 0.2, 2.42, 2.62, 0xfaf8f2);
  box(-0.98, 0.98, 0.28, 2.62, 2.7, 0xfaf8f2);
  box(-0.5, 0.5, 0.05, 0.3, 2.42, tint);
  // Raised panels, a little brighter than the door.
  const lit = ((tint >> 1) & 0x7f7f7f) + 0x2a2a2a;
  for (const [a0, a1] of [[-0.4, -0.05], [0.05, 0.4]] as const) for (const [y0, y1] of [[0.45, 1.1], [1.25, 2.25]] as const) box(a0, a1, 0.075, y0, y1, lit);
  edgeBox(b.metal, e, c + 0.4, c + 0.46, 0, 0.13, G + 1.25, G + 1.31, 0xd8b45a);
  edgeBox(b.stone, e, c - 0.9, c + 0.9, 0, 0.75, G - 0.1, G + 0.3, 0xd2cabc);
  edgeBox(b.stone, e, c - 0.9, c + 0.9, 0.75, 1.15, G - 0.1, G + 0.15, 0xd2cabc);
}

/** What makes a wooden house look built: corner boards, a frieze, gutters with downpipes, shutters and a dormer. */
function carpentry(b: SectorBuilders, lot: Lot, x0: number, z0: number, x1: number, z1: number, floors: number, wall: number, roof: number): void {
  const top = G + floors * FLOOR;
  const own = new Random(Math.abs(Math.round(x0 * 31 + z0 * 17)) + 5);
  const white = wall === 0xffffff ? 0xe6e2d8 : 0xfaf8f2;
  const front = frontEdge(lot, x0, z0, x1, z1);
  const walls = edges(rectPlan(x0, z0, x1, z1));
  for (const e of walls) {
    edgeBox(b.detail, e, -0.05, 0.16, 0, 0.05, G + 0.35, top, white);
    edgeBox(b.detail, e, e.len - 0.16, e.len + 0.05, 0, 0.05, G + 0.35, top, white);
    const eaves = Math.abs(e.nx * front.nx + e.nz * front.nz) > 0.5;
    if (!eaves) continue;
    edgeBox(b.detail, e, 0, e.len, 0, 0.06, top - 0.5, top - 0.2, white);
    // Gutter along the eaves, with a downpipe at one end.
    edgeBox(b.metal, e, -0.45, e.len + 0.45, 0.42, 0.56, top - 0.38, top - 0.24, 0xd5d9dc, true);
    edgeBox(b.metal, e, e.len - 0.3, e.len - 0.21, 0.04, 0.13, G + 0.2, top - 0.45, 0xd5d9dc);
  }
  // Louvred shutters beside the windows on the street side.
  const n = baysOf(front.len);
  const bay = front.len / n;
  if (own.chance(0.6)) {
    const color = own.pick([0x3f5f4c, 0x34506e, 0x7a3b32, 0x4a4f55]);
    for (let f = 0; f < floors; f++) {
      for (let i = 0; i < n; i++) {
        const c = (i + 0.5) * bay;
        if (f === 0 && Math.abs(c - front.len / 2) < bay * 0.9) continue;
        for (const k of [-1, 1]) {
          const m = c + k * bay * 0.275;
          const y = G + f * FLOOR;
          edgeBox(b.detail, front, m - bay * 0.06, m + bay * 0.06, 0, 0.06, y + 0.98, y + 2.5, color);
          for (const h of [1.06, 1.8]) edgeBox(b.detail, front, m - bay * 0.043, m + bay * 0.043, 0.06, 0.075, y + h, y + h + 0.62, color + 0x0c0c0c);
        }
      }
    }
  }
  if (own.chance(0.5)) dormer(b, front, top, own.chance(0.5) ? [0.5] : [0.27, 0.73], Math.abs(front.nx) > 0.5 ? x1 - x0 : z1 - z0, wall, white, roof);
}

/** Little gabled windows in the roof, facing the street. */
function dormer(b: SectorBuilders, e: Edge, top: number, places: number[], span: number, wall: number, trim: number, roof: number): void {
  // The roof plane rises from 0.3 m below the eaves (0.45 m out) to 0.42 × the span at the ridge.
  const o = -0.55;
  const pitch = (span * 0.42 + 0.3) / (span / 2 + 0.45);
  const y0 = top - 0.3 + (0.45 - o) * pitch;
  const y1 = y0 + 1.25;
  const yr = y1 + 0.6;
  const w = 0.75;
  const back = (y: number): number => 0.45 - (y - top + 0.3) / pitch;
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  for (const k of places) {
    const c = e.len * k;
    b.facade.quad(onEdge(e, c - w, o, y0), onEdge(e, c + w, o, y0), onEdge(e, c + w, o, y1), onEdge(e, c - w, o, y1), [[0.27, 0.24], [0.73, 0.24], [0.73, 0.82], [0.27, 0.82]], wall, FacadeStyle.Siding);
    b.detail.tri(onEdge(e, c - w, o, y1), onEdge(e, c + w, o, y1), onEdge(e, c, o, yr), [[0, 0], [1, 0], [0.5, 1]], trim);
    for (const s of [-1, 1]) {
      const cheek = [onEdge(e, c + s * w, o, y0), onEdge(e, c + s * w, back(y1), y1), onEdge(e, c + s * w, o, y1)] as const;
      const tuv = [[0, 0], [1, 1], [0, 1]] as const;
      if (s > 0) b.detail.tri(cheek[0], cheek[1], cheek[2], tuv, wall);
      else b.detail.tri(cheek[0], cheek[2], cheek[1], tuv, wall);
      const eave = [onEdge(e, c + s * (w + 0.15), o + 0.15, y1 - 0.1), onEdge(e, c + s * (w + 0.15), back(y1), y1 - 0.1)] as const;
      const ridge = [onEdge(e, c, o + 0.15, yr + 0.04), onEdge(e, c, back(yr), yr + 0.04)] as const;
      if (s > 0) b.roofTiles.quad(eave[0], eave[1], ridge[1], ridge[0], uv, roof);
      else b.roofTiles.quad(eave[1], eave[0], ridge[0], ridge[1], uv, roof);
    }
  }
}

/** Map "along the front" (a) and "out from the front" (o) to world x/z boxes for one front side. */
function frontBox(builder: MeshBuilder, front: Lot['front'], x0: number, z0: number, x1: number, z1: number, a0: number, a1: number, o0: number, o1: number, y0: number, y1: number, color: number): void {
  if (front === 's') builder.box(a0, y0, z1 + o0, a1, y1, z1 + o1, color);
  if (front === 'n') builder.box(a0, y0, z0 - o1, a1, y1, z0 - o0, color);
  if (front === 'e') builder.box(x1 + o0, y0, a0, x1 + o1, y1, a1, color);
  if (front === 'w') builder.box(x0 - o1, y0, a0, x0 - o0, y1, a1, color);
}

function porch(b: SectorBuilders, front: Lot['front'], x0: number, z0: number, x1: number, z1: number, ox: number, oz: number, tint: number): void {
  const along = front === 'n' || front === 's' ? ox : oz;
  const half = 1.9;
  const depth = 1.8;
  const box = (builder: MeshBuilder, a0: number, a1: number, o0: number, o1: number, y0: number, y1: number, color: number): void =>
    frontBox(builder, front, x0, z0, x1, z1, along + a0, along + a1, o0, o1, y0, y1, color);
  box(b.detail, -half, half, 0, depth, G, G + 0.35, 0xbdb6aa); // deck
  box(b.detail, -half - 0.1, half + 0.1, 0, depth + 0.15, G + 2.55, G + 2.75, tint === 0xffffff ? 0xe8e4dc : 0xffffff); // fascia / roof edge
  box(b.roofTiles, -half - 0.2, half + 0.2, -0.05, depth + 0.3, G + 2.75, G + 2.85, 0x55636f); // little roof
  for (const a of [-half + 0.12, half - 0.12]) box(b.detail, a - 0.09, a + 0.09, depth - 0.2, depth - 0.02, G + 0.35, G + 2.55, 0xffffff); // posts
  // Steps down to the path.
  box(b.detail, -0.7, 0.7, depth, depth + 0.4, G, G + 0.18, 0xa9a297);
}

function sills(b: SectorBuilders, front: Lot['front'], x0: number, z0: number, x1: number, z1: number, floors: number): void {
  const a0 = front === 'n' || front === 's' ? x0 : z0;
  const a1 = front === 'n' || front === 's' ? x1 : z1;
  const bays = Math.max(1, Math.round((a1 - a0) / CITY.bayWidth));
  const bw = (a1 - a0) / bays;
  for (let f = 0; f < floors; f++) {
    const y = G + f * FLOOR + 0.95;
    for (let i = 0; i < bays; i++) {
      const c = a0 + (i + 0.5) * bw;
      // (Not over the front door.)
      if (f === 0 && Math.abs(c - (a0 + a1) / 2) < bw * 0.6) continue;
      frontBox(b.detail, front, x0, z0, x1, z1, c - bw * 0.3, c + bw * 0.3, 0, 0.12, y - 0.08, y, 0xf2efe8);
    }
  }
}

function driveway(b: SectorBuilders, x0: number, z0: number, x1: number, z1: number): void {
  const y = G + 0.04;
  b.concrete.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [[x0 / 3, z1 / 3], [x1 / 3, z1 / 3], [x1 / 3, z0 / 3], [x0 / 3, z0 / 3]], 0xd8d4cc);
}

/** Gable roof with overhang; the ridge runs along the longer side. */
export function gableRoof(b: SectorBuilders, x0: number, z0: number, x1: number, z1: number, y: number, ridgeAlongX: boolean, roofTint: number, wallTint: number): void {
  const o = 0.45;
  const span = ridgeAlongX ? z1 - z0 : x1 - x0;
  const rise = span * 0.42;
  const r = y + rise;
  const uv = (u: number, v: number): readonly [number, number] => [u / 2, v / 2];
  // Give the roof thickness: a boarded underside, white bargeboards on the gable ends and a ridge cap.
  const plan = edges(rectPlan(x0, z0, x1, z1));
  const [e1, e2] = ridgeAlongX ? [plan[1]!, plan[3]!] : [plan[0]!, plan[2]!];
  const flat = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  const t = 0.24;
  const long = ridgeAlongX ? x1 - x0 : z1 - z0;
  for (const e of [e1, e2]) {
    // (Seen from this gable: the left and right eaves, and the ridge above the middle.)
    const ridge = [e.len / 2, r] as const;
    for (const a of [-o, e.len + o]) {
      const l = a < 0 ? [a, y - 0.3] as const : ridge;
      const q = a < 0 ? ridge : [a, y - 0.3] as const;
      b.detail.quad(onEdge(e, l[0], o, l[1] - t), onEdge(e, q[0], o, q[1] - t), onEdge(e, q[0], o, q[1]), onEdge(e, l[0], o, l[1]), flat, 0xf6f3ec);
    }
    // One underside per gable covers the slope on its left, along the whole roof.
    b.detail.quad(onEdge(e, -o, -long - o, y - 0.3 - t), onEdge(e, ridge[0], -long - o, r - t), onEdge(e, ridge[0], o, r - t), onEdge(e, -o, o, y - 0.3 - t), flat, 0xe9e5db);
  }
  const capY = r + 0.07;
  if (ridgeAlongX) b.detail.box(x0 - o, r - 0.08, (z0 + z1) / 2 - 0.14, x1 + o, capY, (z0 + z1) / 2 + 0.14, roofTint);
  else b.detail.box((x0 + x1) / 2 - 0.14, r - 0.08, z0 - o, (x0 + x1) / 2 + 0.14, capY, z1 + o, roofTint);
  if (ridgeAlongX) {
    const zm = (z0 + z1) / 2;
    const slope = Math.hypot(span / 2 + o, rise);
    b.roofTiles.quad([x0 - o, y - 0.3, z1 + o], [x1 + o, y - 0.3, z1 + o], [x1 + o, r, zm], [x0 - o, r, zm], [uv(0, 0), uv(x1 - x0 + 2 * o, 0), uv(x1 - x0 + 2 * o, slope), uv(0, slope)], roofTint);
    b.roofTiles.quad([x1 + o, y - 0.3, z0 - o], [x0 - o, y - 0.3, z0 - o], [x0 - o, r, zm], [x1 + o, r, zm], [uv(0, 0), uv(x1 - x0 + 2 * o, 0), uv(x1 - x0 + 2 * o, slope), uv(0, slope)], roofTint);
    const vg = (y - G) / FLOOR;
    const vr = (r - G) / FLOOR;
    const bays = Math.max(1, Math.round((z1 - z0) / CITY.bayWidth));
    b.facade.tri([x1, y, z1], [x1, y, z0], [x1, r, zm], [[0, vg], [bays, vg], [bays / 2, vr]], wallTint, FacadeStyle.Siding);
    b.facade.tri([x0, y, z0], [x0, y, z1], [x0, r, zm], [[0, vg], [bays, vg], [bays / 2, vr]], wallTint, FacadeStyle.Siding);
  } else {
    const xm = (x0 + x1) / 2;
    const slope = Math.hypot(span / 2 + o, rise);
    b.roofTiles.quad([x1 + o, y - 0.3, z1 + o], [x1 + o, y - 0.3, z0 - o], [xm, r, z0 - o], [xm, r, z1 + o], [uv(0, 0), uv(z1 - z0 + 2 * o, 0), uv(z1 - z0 + 2 * o, slope), uv(0, slope)], roofTint);
    b.roofTiles.quad([x0 - o, y - 0.3, z0 - o], [x0 - o, y - 0.3, z1 + o], [xm, r, z1 + o], [xm, r, z0 - o], [uv(0, 0), uv(z1 - z0 + 2 * o, 0), uv(z1 - z0 + 2 * o, slope), uv(0, slope)], roofTint);
    const vg = (y - G) / FLOOR;
    const vr = (r - G) / FLOOR;
    const bays = Math.max(1, Math.round((x1 - x0) / CITY.bayWidth));
    b.facade.tri([x0, y, z1], [x1, y, z1], [xm, r, z1], [[0, vg], [bays, vg], [bays / 2, vr]], wallTint, FacadeStyle.Siding);
    b.facade.tri([x1, y, z0], [x0, y, z0], [xm, r, z0], [[0, vg], [bays, vg], [bays / 2, vr]], wallTint, FacadeStyle.Siding);
  }
}
