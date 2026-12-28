import { CITY } from '../../config/city';
import type { Random } from '../../core/Random';
import { type BoxSpec, type Lot, type SectorBuilders, frontPoi } from './Buildings';
import { FacadeStyle } from './FacadeAtlas';
import {
  type Edge,
  type Plan,
  band,
  baysOf,
  beam,
  boxSpec,
  capPlan,
  cornice,
  edgeBox,
  edges,
  facadeWalls,
  frontEdge,
  growPlan,
  ironRail,
  onEdge,
  parapet,
  piers,
  rectPlan,
  roofGear,
} from './FacadeKit';
import type { PoiSink } from './Poi';

const G = CITY.groundY;
const FLOOR = CITY.floorHeight;
const AWNINGS = [0xc2473b, 0x2f7d5b, 0x35608f, 0xd39a35, 0x6b4a7d];
const STONE = [0xe9dfcb, 0xdcd0ba, 0xeae5da];

/**
 * Street buildings of 3 to 10 floors with shops below: brick tenements with fire escapes, plastered town houses
 * with iron balconies under a slate mansard, terracotta warehouses, and modern flats with glass balconies.
 * The street side gets the modelled detail; the other sides keep the main lines.
 */
export function midrise(b: SectorBuilders, lot: Lot, rng: Random, maxFloors: number, boxes: BoxSpec[], pois?: PoiSink): void {
  const x0 = lot.x0 + 0.6;
  const z0 = lot.z0 + 0.6;
  const x1 = lot.x1 - 0.6;
  const z1 = lot.z1 - 0.6;
  const floors = rng.int(4, maxFloors);
  const kind = rng.int(0, 3);
  const own = rng.fork(floors * 8 + kind);
  const plan = rectPlan(x0, z0, x1, z1);
  const front = frontEdge(lot, x0, z0, x1, z1);
  const top = G + floors * FLOOR;
  const trim = own.pick(STONE);
  shops(b, plan, front, own, trim);
  const roof = [brick, townhouse, flats, warehouse][kind]!(b, plan, front, floors, own, trim);
  frontPoi(pois, 'shop', lot, x0, z0, x1, z1, G + CITY.curbHeight, -3);
  frontPoi(pois, 'shop', lot, x0, z0, x1, z1, G + CITY.curbHeight, 3);
  if (roof === 'flat') roofGear(b, x0 + 0.6, z0 + 0.6, x1 - 0.6, z1 - 0.6, top, own, false);
  boxes.push(boxSpec(x0, G, z0, x1, roof === 'flat' ? top : top + MANSARD, z1));
}

type Roof = 'flat' | 'mansard';
const MANSARD = 2.9;

/** Ground floor: shop windows between stone pillars, a ledge, lamps and a striped awning. */
function shops(b: SectorBuilders, plan: Plan, front: Edge, rng: Random, trim: number): void {
  const y1 = G + FLOOR;
  facadeWalls(b, plan, plan, G, y1, FacadeStyle.Shop, rng.pick([0xffffff, 0xf2e2c8, 0xd9e2e0, 0xe8d2c4]));
  const n = baysOf(front.len);
  const bay = front.len / n;
  for (let i = 0; i <= n; i += 2) {
    const a = Math.min(front.len - 0.3, Math.max(0.3, i * bay));
    edgeBox(b.stone, front, a - 0.3, a + 0.3, 0, 0.22, G, y1 - 0.1, trim);
    edgeBox(b.stone, front, a - 0.38, a + 0.38, 0, 0.3, G, G + 0.7, trim);
    // A wall lamp on each pillar.
    edgeBox(b.metal, front, a - 0.09, a + 0.09, 0.22, 0.42, y1 - 1.05, y1 - 0.7, 0x2f3438, true);
    edgeBox(b.detail, front, a - 0.07, a + 0.07, 0.24, 0.4, y1 - 1.2, y1 - 1.05, 0xfff0c8, true);
  }
  band(b.stone, plan, 0.28, y1 - 0.12, y1 + 0.14, trim);
  // One awning per pair of bays, some shops go without.
  for (let i = 0; i + 2 <= n; i += 2) if (rng.chance(0.75)) awning(b, front, i * bay + 0.45, (i + 2) * bay - 0.45, y1 - 0.5, rng.pick(AWNINGS));
}

/** A sloping canvas awning in stripes, with a valance. */
function awning(b: SectorBuilders, e: Edge, a0: number, a1: number, y: number, tint: number): void {
  const out = 1.45;
  const drop = 0.65;
  const n = Math.max(4, Math.round((a1 - a0) / 0.45));
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  for (let i = 0; i < n; i++) {
    const p = a0 + ((a1 - a0) * i) / n;
    const q = a0 + ((a1 - a0) * (i + 1)) / n;
    const c = i % 2 === 0 ? tint : 0xf4efe4;
    b.detail.quad(onEdge(e, p, out, y - drop), onEdge(e, q, out, y - drop), onEdge(e, q, 0.05, y), onEdge(e, p, 0.05, y), uv, c);
    b.detail.quad(onEdge(e, p, 0.05, y - 0.03), onEdge(e, q, 0.05, y - 0.03), onEdge(e, q, out, y - drop - 0.03), onEdge(e, p, out, y - drop - 0.03), uv, c);
    b.detail.quad(onEdge(e, p, out, y - drop - 0.25), onEdge(e, q, out, y - drop - 0.25), onEdge(e, q, out, y - drop), onEdge(e, p, out, y - drop), uv, c);
  }
  for (const a of [a0 + 0.05, a1 - 0.05]) beam(b.fine, onEdge(e, a, 0.05, y - drop - 0.2), onEdge(e, a, out - 0.05, y - drop), 0.04, 0.04, 0x3a3f44);
}

/** For every window bay on the street side above the shops. */
function eachBay(front: Edge, floors: number, fn: (centre: number, bay: number, y: number, floor: number, i: number) => void): void {
  const n = baysOf(front.len);
  const bay = front.len / n;
  for (let f = 1; f < floors; f++) for (let i = 0; i < n; i++) fn((i + 0.5) * bay, bay, G + f * FLOOR, f, i);
}

function brick(b: SectorBuilders, plan: Plan, front: Edge, floors: number, rng: Random, trim: number): Roof {
  const top = G + floors * FLOOR;
  facadeWalls(b, plan, plan, G + FLOOR, top, FacadeStyle.Brick, rng.pick([0xffffff, 0xe6d0c6, 0xcdb4aa, 0xf2e0d4]));
  eachBay(front, floors, (c, bay, y) => {
    edgeBox(b.stone, front, c - bay * 0.27, c + bay * 0.27, 0, 0.16, y + 0.58, y + 0.72, trim, true);
    edgeBox(b.stone, front, c - bay * 0.27, c + bay * 0.27, 0, 0.1, y + 2.72, y + 2.98, trim, true);
  });
  // Corner stones, alternately long and short.
  for (let y = G + FLOOR + 0.2, k = 0; y < top - 1.4; y += 0.55, k++) {
    const w = k % 2 === 0 ? 0.62 : 0.4;
    edgeBox(b.stone, front, -0.06, w, 0, 0.06, y, y + 0.48, trim);
    edgeBox(b.stone, front, front.len - w, front.len + 0.06, 0, 0.06, y, y + 0.48, trim);
  }
  if (floors > 5) band(b.stone, plan, 0.14, G + (floors - 1) * FLOOR - 0.14, G + (floors - 1) * FLOOR + 0.1, trim);
  cornice(b.stone, plan, top + 0.25, 0.75, trim, front);
  parapet(b.detail, plan, top, 0.85, 0x8c5a48);
  band(b.stone, plan, 0.08, top + 0.8, top + 0.95, trim);
  capPlan(b.roofFlat, plan, top, 0xe8e2d8);
  if (floors > 4 && rng.chance(0.7)) fireEscape(b, front, floors, rng.chance(0.5) ? 0.3 : 0.7);
  return 'flat';
}

/** Iron fire escape: a landing on every floor, joined by steep stairs. */
function fireEscape(b: SectorBuilders, e: Edge, floors: number, k: number): void {
  const iron = 0x2d3134;
  const c = Math.round((e.len * k) / CITY.bayWidth) * (e.len / baysOf(e.len));
  const [a0, a1, out] = [c - 2.6, c + 2.6, 1.15];
  for (let f = 1; f < floors; f++) {
    const y = G + f * FLOOR + 0.35;
    edgeBox(b.metal, e, a0, a1, 0, out, y - 0.06, y, iron, true);
    ironRail(b.fine, e, a0, a1, out, y, 1, iron, 0.4);
    for (const a of [a0, a1]) beam(b.fine, onEdge(e, a, 0.05, y - 0.8), onEdge(e, a, out - 0.05, y - 0.05), 0.05, 0.05, iron);
    for (const a of [a0, a1]) beam(b.fine, onEdge(e, a, 0, y + 0.97), onEdge(e, a, out, y + 0.97), 0.04, 0.04, iron);
    if (f < floors - 1) {
      const [p, q] = f % 2 === 0 ? [a0 + 0.8, a1 - 1.4] : [a1 - 0.8, a0 + 1.4];
      for (const o of [0.3, 0.85]) beam(b.fine, onEdge(e, p, o, y), onEdge(e, q, o, y + FLOOR), 0.05, 0.16, iron);
      for (let i = 1; i < 10; i++) {
        const a = p + ((q - p) * i) / 10;
        const h = y + (FLOOR * i) / 10;
        edgeBox(b.fine, e, a - 0.12, a + 0.12, 0.3, 0.85, h - 0.02, h, iron, true);
      }
    }
  }
}

function townhouse(b: SectorBuilders, plan: Plan, front: Edge, floors: number, rng: Random, trim: number): Roof {
  const top = G + floors * FLOOR;
  const tint = rng.pick([0xfff4e0, 0xffe6d2, 0xf2f2e2, 0xf6d9c8, 0xe2ecee, 0xf7e6b8]);
  facadeWalls(b, plan, plan, G + FLOOR, top, FacadeStyle.Stucco, tint);
  // French balconies: a long one on the first and the top floor, small ones in between.
  const iron = 0x25292c;
  const rows = new Set([1, floors - 1]);
  for (const f of rows) {
    const y = G + f * FLOOR + 0.12;
    edgeBox(b.stone, front, 0.5, front.len - 0.5, 0, 0.8, y - 0.16, y, trim, true);
    ironRail(b.fine, front, 0.55, front.len - 0.55, 0.76, y, 0.95, iron, 0.22);
    for (const a of [0.55, front.len - 0.55]) beam(b.fine, onEdge(front, a, 0, y + 0.93), onEdge(front, a, 0.76, y + 0.93), 0.04, 0.04, iron);
  }
  eachBay(front, floors, (c, bay, y, f) => {
    if (rows.has(f)) {
      edgeBox(b.stone, front, c - bay * 0.32, c - bay * 0.26, 0, 0.55, y - 0.5, y - 0.04, trim, true);
      edgeBox(b.stone, front, c + bay * 0.26, c + bay * 0.32, 0, 0.55, y - 0.5, y - 0.04, trim, true);
    } else {
      edgeBox(b.stone, front, c - bay * 0.24, c + bay * 0.24, 0, 0.3, y + 0.52, y + 0.64, trim, true);
      ironRail(b.fine, front, c - bay * 0.22, c + bay * 0.22, 0.28, y + 0.64, 0.5, iron, 0.18);
    }
    // A moulded hood over the window.
    edgeBox(b.stone, front, c - bay * 0.25, c + bay * 0.25, 0, 0.2, y + 2.86, y + 3, trim, true);
  });
  cornice(b.stone, plan, top + 0.15, 0.6, trim, front);
  mansard(b, plan, front, top + 0.15, rng.pick([0x59626b, 0x4c555e, 0x6b6f73]), tint, trim);
  return 'mansard';
}

/** A steep slate roof with dormers on the street side and a zinc top. */
function mansard(b: SectorBuilders, plan: Plan, front: Edge, y: number, slate: number, wall: number, trim: number): void {
  const lean = 1.25;
  const h = MANSARD - 0.15;
  const up = growPlan(plan, -lean);
  const slope = Math.hypot(lean, h);
  plan.forEach((p, i) => {
    const j = (i + 1) % plan.length;
    const [q, P, Q] = [plan[j]!, up[i]!, up[j]!];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    b.roofTiles.quad([p[0], y, p[1]], [q[0], y, q[1]], [Q[0], y + h, Q[1]], [P[0], y + h, P[1]], [[0, 0], [len / 2, 0], [(len - lean) / 2, slope / 2], [lean / 2, slope / 2]], slate);
  });
  capPlan(b.roofFlat, up, y + h, 0xb8c0c4);
  band(b.fine, up, 0.12, y + h - 0.12, y + h + 0.1, 0x8d979e);
  const n = baysOf(front.len);
  const bay = front.len / n;
  const uv = (f: number, g: number): readonly [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]] => [[0.26, f], [0.74, f], [0.74, g], [0.26, g]];
  for (let i = 0; i < n; i++) {
    const c = (i + 0.5) * bay;
    const [w, o, y0, y1] = [0.72, -0.12, y + 0.25, y + 2.25];
    // The dormer: a window (a cut-out of the plaster facade cell), cheeks and a little curved-looking hood.
    b.facade.quad(onEdge(front, c - w, o, y0), onEdge(front, c + w, o, y0), onEdge(front, c + w, o, y1), onEdge(front, c - w, o, y1), uv(0.19, 0.84), wall, FacadeStyle.Stucco);
    edgeBox(b.detail, front, c - w - 0.1, c - w, o - 1.2, o + 0.04, y0, y1, trim);
    edgeBox(b.detail, front, c + w, c + w + 0.1, o - 1.2, o + 0.04, y0, y1, trim);
    edgeBox(b.metal, front, c - w - 0.22, c + w + 0.22, o - 1.3, o + 0.18, y1, y1 + 0.14, 0x8d979e, true);
    edgeBox(b.metal, front, c - w * 0.7, c + w * 0.7, o - 1.3, o + 0.1, y1 + 0.14, y1 + 0.26, 0x8d979e);
  }
  // Chimney stacks on the party walls.
  for (const e of edges(plan)) {
    if (Math.abs(e.nx * front.nx + e.nz * front.nz) > 0.5) continue;
    const a = e.len * 0.5;
    edgeBox(b.stone, e, a - 0.9, a + 0.9, -0.75, -0.05, y, y + h + 1.1, 0xd8c8ae);
    for (const k of [-0.55, 0, 0.55]) edgeBox(b.detail, e, a + k - 0.13, a + k + 0.13, -0.53, -0.27, y + h + 1.1, y + h + 1.5, 0xb5643f);
  }
}

function flats(b: SectorBuilders, plan: Plan, front: Edge, floors: number, rng: Random, _trim: number): Roof {
  const top = G + floors * FLOOR;
  const loft = rng.chance(0.6);
  facadeWalls(b, plan, plan, G + FLOOR, top, loft ? FacadeStyle.Loft : FacadeStyle.Modern, rng.pick([0xffffff, 0xf2ece2, 0xdfe4e6, 0xe8d8c8]));
  const accent = rng.pick([0xa9734a, 0x5c666e, 0xb8553c, 0x8a9a86]);
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  eachBay(front, floors, (c, bay, y, f, i) => {
    // Balconies hang in a checkerboard; between them a coloured panel runs up the wall.
    if ((i + f) % 2 === 0) {
      const [a0, a1, out] = [c - bay * 0.48, c + bay * 0.48, 1.35];
      edgeBox(b.detail, front, a0, a1, 0, out, y - 0.18, y + 0.04, 0xe9e7e2, true);
      b.glass.quad(onEdge(front, a0, out - 0.04, y), onEdge(front, a1, out - 0.04, y), onEdge(front, a1, out - 0.04, y + 1.05), onEdge(front, a0, out - 0.04, y + 1.05), uv, 0xffffff);
      b.glass.quad(onEdge(front, a1, out, y), onEdge(front, a1, 0, y), onEdge(front, a1, 0, y + 1.05), onEdge(front, a1, out, y + 1.05), uv, 0xffffff);
      b.glass.quad(onEdge(front, a0, 0, y), onEdge(front, a0, out, y), onEdge(front, a0, out, y + 1.05), onEdge(front, a0, 0, y + 1.05), uv, 0xffffff);
      edgeBox(b.metal, front, a0, a1, out - 0.07, out, y + 1.05, y + 1.11, 0x6a7279);
    } else {
      edgeBox(b.detail, front, c + bay * 0.42, c + bay * 0.5, 0, 0.12, y + 0.05, y + FLOOR - 0.18, accent);
    }
  });
  for (let f = 2; f < floors; f++) band(b.detail, plan, 0.08, G + f * FLOOR - 0.12, G + f * FLOOR + 0.04, 0xe9e7e2);
  band(b.detail, plan, 0.2, top - 0.25, top + 0.05, 0xe9e7e2);
  parapet(b.detail, plan, top, 0.9, accent);
  capPlan(b.roofFlat, plan, top, 0xffffff);
  return 'flat';
}

function warehouse(b: SectorBuilders, plan: Plan, front: Edge, floors: number, rng: Random, trim: number): Roof {
  const top = G + floors * FLOOR;
  facadeWalls(b, plan, plan, G + FLOOR, top, FacadeStyle.Terracotta, rng.pick([0xfff6e6, 0xe9c9ab, 0xd99f7c, 0xf0e2cc]));
  piers(b.stone, plan, G + FLOOR, top - 1, CITY.bayWidth, 0.42, 0.26, trim, 0.7);
  band(b.stone, plan, 0.34, G + 2 * FLOOR - 0.16, G + 2 * FLOOR + 0.08, trim);
  if (floors > 5) band(b.stone, plan, 0.34, G + (floors - 1) * FLOOR - 0.16, G + (floors - 1) * FLOOR + 0.08, trim);
  cornice(b.stone, plan, top + 0.25, 0.95, trim, front);
  parapet(b.stone, plan, top + 0.25, 0.7, trim);
  // A raised gable block over the middle of the street side.
  const m = front.len / 2;
  edgeBox(b.stone, front, m - 3.2, m + 3.2, -0.4, 0.1, top + 0.25, top + 1.6, trim);
  edgeBox(b.stone, front, m - 1.8, m + 1.8, -0.4, 0.1, top + 1.6, top + 2.2, trim);
  capPlan(b.roofFlat, plan, top, 0xe8e2d8);
  return 'flat';
}
