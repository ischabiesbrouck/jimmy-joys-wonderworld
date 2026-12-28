import * as THREE from 'three';
import { CITY } from '../../config/city';
import type { Random } from '../../core/Random';
import type { BoxSpec, Lot, SectorBuilders } from './Buildings';
import { FacadeStyle } from './FacadeAtlas';
import type { MeshBuilder, V3 } from './MeshBuilder';

/**
 * Building blocks for facades on any convex floor plan. A plan is a list of corners [x, z] that starts at the
 * south-west corner and runs along the south side first, so every wall faces outward.
 */
export type Pt = readonly [number, number];
export type Plan = readonly Pt[];

const G = CITY.groundY;
const FLOOR = CITY.floorHeight;

export const rectPlan = (x0: number, z0: number, x1: number, z1: number): Plan => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];

/** A rectangle with its corners cut off. */
export const chamferPlan = (x0: number, z0: number, x1: number, z1: number, c: number): Plan => [
  [x0 + c, z1], [x1 - c, z1], [x1, z1 - c], [x1, z0 + c], [x1 - c, z0], [x0 + c, z0], [x0, z0 + c], [x0, z1 - c],
];

export function circlePlan(cx: number, cz: number, r: number, n: number): Plan {
  return Array.from({ length: n }, (_, i): Pt => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
  });
}

export function turnPlan(plan: Plan, cx: number, cz: number, angle: number): Plan {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return plan.map(([x, z]): Pt => [cx + (x - cx) * c + (z - cz) * s, cz - (x - cx) * s + (z - cz) * c]);
}

/** One wall of a plan: start corner, direction along it (left to right seen from outside), outward normal. */
export interface Edge {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  len: number;
}

export function edges(plan: Plan): Edge[] {
  return plan.map(([x, z], i) => {
    const [x2, z2] = plan[(i + 1) % plan.length]!;
    const len = Math.max(1e-4, Math.hypot(x2 - x, z2 - z));
    const tx = (x2 - x) / len;
    const tz = (z2 - z) / len;
    return { x, z, tx, tz, nx: -tz, nz: tx, len };
  });
}

/** The street-side wall of a rectangle. */
export function frontEdge(lot: Lot, x0: number, z0: number, x1: number, z1: number): Edge {
  return edges(rectPlan(x0, z0, x1, z1))[{ s: 0, e: 1, n: 2, w: 3 }[lot.front]]!;
}

/** Move every wall outward by d (inward when negative). */
export function growPlan(plan: Plan, d: number): Plan {
  const e = edges(plan);
  return plan.map(([x, z], i): Pt => {
    const p = e[(i + e.length - 1) % e.length]!;
    const n = e[i]!;
    const k = d / (1 + p.nx * n.nx + p.nz * n.nz);
    return [x + (p.nx + n.nx) * k, z + (p.nz + n.nz) * k];
  });
}

/** A point on a wall: a metres along it, o metres out from it, at height y. */
export const onEdge = (e: Edge, a: number, o: number, y: number): V3 => [e.x + e.tx * a + e.nx * o, y, e.z + e.tz * a + e.nz * o];

const NO_UV = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

/** A box fixed to a wall (its hidden back is left out). */
export function edgeBox(b: MeshBuilder, e: Edge, a0: number, a1: number, o0: number, o1: number, y0: number, y1: number, tint: number, bottom = false): void {
  const p = (a: number, o: number, y: number): V3 => onEdge(e, a, o, y);
  b.quad(p(a0, o1, y0), p(a1, o1, y0), p(a1, o1, y1), p(a0, o1, y1), NO_UV, tint);
  b.quad(p(a1, o1, y0), p(a1, o0, y0), p(a1, o0, y1), p(a1, o1, y1), NO_UV, tint);
  b.quad(p(a0, o0, y0), p(a0, o1, y0), p(a0, o1, y1), p(a0, o0, y1), NO_UV, tint);
  b.quad(p(a0, o1, y1), p(a1, o1, y1), p(a1, o0, y1), p(a0, o0, y1), NO_UV, tint);
  if (bottom) b.quad(p(a0, o0, y0), p(a1, o0, y0), p(a1, o1, y0), p(a0, o1, y0), NO_UV, tint);
}

export const baysOf = (len: number): number => Math.max(1, Math.round(len / CITY.bayWidth));

/** Facade walls between two plans (same corner count), so towers can taper and twist. `cellFloors`: floors per texture cell. */
export function facadeWalls(b: SectorBuilders, lo: Plan, hi: Plan, y0: number, y1: number, style: number, tint: number, cellFloors = 1): void {
  const v0 = (y0 - G) / FLOOR / cellFloors;
  const v1 = (y1 - G) / FLOOR / cellFloors;
  lo.forEach((p, i) => {
    const j = (i + 1) % lo.length;
    const q = lo[j]!;
    const n = baysOf(Math.hypot(q[0] - p[0], q[1] - p[1]));
    const P = hi[i]!;
    const Q = hi[j]!;
    b.facade.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [Q[0], y1, Q[1]], [P[0], y1, P[1]], [[0, v0], [n, v0], [n, v1], [0, v1]], tint, style);
  });
}

/** Horizontal surface over a plan. */
export function capPlan(b: MeshBuilder, plan: Plan, y: number, tint: number, down = false): void {
  const p0 = plan[0]!;
  const uv = (p: Pt): readonly [number, number] => [p[0] / 4, p[1] / 4];
  for (let i = 1; i < plan.length - 1; i++) {
    const p1 = plan[down ? i + 1 : i]!;
    const p2 = plan[down ? i : i + 1]!;
    b.tri([p0[0], y, p0[1]], [p1[0], y, p1[1]], [p2[0], y, p2[1]], [uv(p0), uv(p1), uv(p2)], tint);
  }
}

/** A ledge or band all the way round: sticks out `out` metres from the plan. */
export function band(b: MeshBuilder, plan: Plan, out: number, y0: number, y1: number, tint: number, bottom = true): void {
  const o = growPlan(plan, out);
  o.forEach((p, i) => {
    const j = (i + 1) % o.length;
    const q = o[j]!;
    const ip = plan[i]!;
    const iq = plan[j]!;
    b.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], NO_UV, tint);
    b.quad([p[0], y1, p[1]], [q[0], y1, q[1]], [iq[0], y1, iq[1]], [ip[0], y1, ip[1]], NO_UV, tint);
    if (bottom) b.quad([ip[0], y0, ip[1]], [iq[0], y0, iq[1]], [q[0], y0, q[1]], [p[0], y0, p[1]], NO_UV, tint);
  });
}

/** A low wall round a roof: outside, inside and coping. */
export function parapet(b: MeshBuilder, plan: Plan, y: number, h: number, tint: number, t = 0.3): void {
  const inner = growPlan(plan, -t);
  plan.forEach((p, i) => {
    const j = (i + 1) % plan.length;
    const q = plan[j]!;
    const ip = inner[i]!;
    const iq = inner[j]!;
    b.quad([p[0], y, p[1]], [q[0], y, q[1]], [q[0], y + h, q[1]], [p[0], y + h, p[1]], NO_UV, tint);
    b.quad([iq[0], y, iq[1]], [ip[0], y, ip[1]], [ip[0], y + h, ip[1]], [iq[0], y + h, iq[1]], NO_UV, tint);
    b.quad([p[0], y + h, p[1]], [q[0], y + h, q[1]], [iq[0], y + h, iq[1]], [ip[0], y + h, ip[1]], NO_UV, tint);
  });
}

/** Vertical piers, fins or mullions on every wall, `step` metres apart (whole bays), optionally on the corners. */
export function piers(b: MeshBuilder, plan: Plan, y0: number, y1: number, step: number, width: number, out: number, tint: number, corner = 0, skip?: (x: number, z: number) => boolean): void {
  for (const e of edges(plan)) {
    const n = Math.max(1, Math.round(e.len / step));
    for (let i = 1; i < n; i++) {
      const a = (i * e.len) / n;
      if (skip?.(e.x + e.tx * a, e.z + e.tz * a)) continue;
      edgeBox(b, e, a - width / 2, a + width / 2, 0, out, y0, y1, tint);
    }
    if (corner > 0) {
      // Two arms that meet round the corner.
      edgeBox(b, e, -out, corner, 0, out, y0, y1, tint);
      edgeBox(b, e, e.len - corner, e.len + out, 0, out, y0, y1, tint);
    }
  }
}

const Z = new THREE.Vector3(0, 0, 1);
const dir = new THREE.Vector3();
const mid = new THREE.Vector3();
const quat = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);

/** A straight bar between two points (diagonals, handrails, crane arms). */
export function beam(b: MeshBuilder, p: V3, q: V3, w: number, h: number, tint: number): void {
  dir.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  const len = dir.length();
  if (len < 1e-3) return;
  quat.setFromUnitVectors(Z, dir.divideScalar(len));
  mid.set((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
  b.geometry(new THREE.BoxGeometry(w, h, len), new THREE.Matrix4().compose(mid, quat, ONE), tint);
}

/** Glass balustrade with a slim handrail. */
export function glassRail(b: SectorBuilders, plan: Plan, y: number, h = 1.05, tint = 0xc8ced4): void {
  for (const e of edges(plan)) {
    b.glass.quad(onEdge(e, 0, 0, y), onEdge(e, e.len, 0, y), onEdge(e, e.len, 0, y + h), onEdge(e, 0, 0, y + h), NO_UV, 0xffffff);
    edgeBox(b.fine, e, 0, e.len, -0.04, 0.03, y + h, y + h + 0.06, tint);
  }
}

/** Wrought-iron railing: two rails and slim uprights, along one wall. */
export function ironRail(b: MeshBuilder, e: Edge, a0: number, a1: number, o: number, y: number, h: number, tint: number, gap = 0.3): void {
  edgeBox(b, e, a0, a1, o - 0.04, o, y + h - 0.05, y + h, tint);
  edgeBox(b, e, a0, a1, o - 0.03, o, y + 0.08, y + 0.12, tint);
  const n = Math.max(1, Math.round((a1 - a0) / gap));
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    // (Two crossed faces are enough for a bar this thin.)
    b.quad(onEdge(e, a - 0.015, o, y), onEdge(e, a + 0.015, o, y), onEdge(e, a + 0.015, o, y + h), onEdge(e, a - 0.015, o, y + h), NO_UV, tint);
    b.quad(onEdge(e, a, o, y), onEdge(e, a, o - 0.03, y), onEdge(e, a, o - 0.03, y + h), onEdge(e, a, o, y + h), NO_UV, tint);
  }
}

/** A classical cornice: a frieze, a row of brackets and two stepped ledges. */
export function cornice(b: MeshBuilder, plan: Plan, y: number, size: number, tint: number, only?: Edge): void {
  band(b, plan, size * 0.18, y - size * 1.3, y - size * 1.1, tint);
  band(b, plan, size * 0.75, y - size * 0.42, y - size * 0.16, tint);
  band(b, plan, size, y - size * 0.16, y, tint);
  for (const e of only ? [only] : edges(plan)) {
    const n = Math.max(2, Math.round(e.len / (size * 0.95)));
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) * e.len) / n;
      edgeBox(b, e, a - size * 0.13, a + size * 0.13, 0, size * 0.62, y - size * 0.85, y - size * 0.42, tint, true);
    }
  }
}

/**
 * The stonework of a public building round a plain box: a plinth, corner stones or pilasters, a ledge at every
 * floor and a cornice with a parapet. `skip` keeps doors and porches clear.
 */
export function stonework(b: SectorBuilders, plan: Plan, y0: number, top: number, o: { trim: number; cornice?: number; pilasters?: number; quoins?: boolean; ledges?: number[]; skip?: (x: number, z: number) => boolean }): void {
  for (const e of edges(plan)) {
    // The plinth, in pieces so it can stop at a door.
    const n = Math.max(1, Math.round(e.len / 2));
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [(i * e.len) / n, ((i + 1) * e.len) / n];
      const m = (a0 + a1) / 2;
      if (!o.skip?.(e.x + e.tx * m, e.z + e.tz * m)) edgeBox(b.stone, e, i === 0 ? -0.18 : a0, i === n - 1 ? a1 + 0.18 : a1, 0, 0.18, y0, y0 + 0.75, o.trim);
    }
    if (o.quoins) {
      for (let y = y0 + 0.75, k = 0; y < top - 1; y += 0.55, k++) {
        const w = k % 2 === 0 ? 0.8 : 0.5;
        edgeBox(b.stone, e, -0.07, w, 0, 0.07, y, y + 0.48, o.trim);
        edgeBox(b.stone, e, e.len - w, e.len + 0.07, 0, 0.07, y, y + 0.48, o.trim);
      }
    }
  }
  if (o.pilasters) {
    piers(b.stone, plan, y0, top - 0.8, o.pilasters, 0.8, 0.28, o.trim, 1, o.skip);
    piers(b.stone, plan, top - 1.25, top - 0.8, o.pilasters, 1.1, 0.4, o.trim, 1.2, o.skip);
  }
  for (const y of o.ledges ?? []) band(b.stone, plan, 0.12, y - 0.13, y + 0.1, o.trim);
  const c = o.cornice ?? 0.6;
  if (c > 0) cornice(b.stone, plan, top + 0.2, c, o.trim);
  parapet(b.stone, plan, top + 0.2, 0.6, o.trim);
}

export const boxSpec = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): BoxSpec => ({
  x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2,
});

const place = (x: number, y: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, y, z);

/** A cooling tower: a louvred box with a round fan on top. */
function coolingTower(b: SectorBuilders, x: number, y: number, z: number, s: number): void {
  const plan = rectPlan(x - s, z - s, x + s, z + s);
  facadeWalls(b, plan, plan, y + 0.3, y + 2.2, FacadeStyle.Louvre, 0xffffff);
  b.metal.box(x - s - 0.05, y, z - s - 0.05, x + s + 0.05, y + 0.3, z + s + 0.05, 0x5a6168);
  b.metal.box(x - s - 0.05, y + 2.2, z - s - 0.05, x + s + 0.05, y + 2.35, z + s + 0.05, 0xa8aeb4);
  b.metal.geometry(new THREE.CylinderGeometry(s * 0.8, s * 0.86, 0.5, 20, 1, true), place(x, y + 2.6, z), 0x9aa1a8);
  b.detail.geometry(new THREE.CircleGeometry(s * 0.8, 20).rotateX(-Math.PI / 2), place(x, y + 2.62, z), 0x24282c);
  for (const r of [0, Math.PI / 2]) b.metal.geometry(new THREE.BoxGeometry(s * 1.55, 0.04, 0.22).rotateY(r + 0.4), place(x, y + 2.75, z), 0xb8bec4);
}

/** A wooden water tank on steel legs, with hoops and a pointed lid. */
export function waterTank(b: SectorBuilders, x: number, y: number, z: number): void {
  b.detail.geometry(new THREE.CylinderGeometry(1.3, 1.36, 2.7, 20), place(x, y + 3.4, z), 0x7d5a3e);
  for (const h of [2.4, 3.1, 3.8, 4.5]) b.metal.geometry(new THREE.CylinderGeometry(1.37, 1.38, 0.06, 20, 1, true), place(x, y + h, z), 0x4a4e52);
  b.detail.geometry(new THREE.ConeGeometry(1.5, 1.1, 20), place(x, y + 5.3, z), 0x51402f);
  for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] as const) b.metal.box(x + ox - 0.07, y, z + oz - 0.07, x + ox + 0.07, y + 2.05, z + oz + 0.07, 0x4c5054);
  beam(b.fine, [x - 0.9, y + 0.2, z + 0.9], [x + 0.9, y + 1.9, z + 0.9], 0.05, 0.05, 0x4c5054);
  beam(b.fine, [x + 0.9, y + 0.2, z - 0.9], [x - 0.9, y + 1.9, z - 0.9], 0.05, 0.05, 0x4c5054);
}

/** Tilted solar panels in rows. */
function solar(b: SectorBuilders, x0: number, z0: number, x1: number, z1: number, y: number): void {
  for (let z = z0 + 0.6; z < z1 - 1; z += 1.9) {
    b.metal.quad([x0, y + 0.25, z + 1.1], [x1, y + 0.25, z + 1.1], [x1, y + 0.8, z], [x0, y + 0.8, z], NO_UV, 0x1d2f4a);
    b.detail.quad([x1, y, z], [x0, y, z], [x0, y + 0.8, z], [x1, y + 0.8, z], NO_UV, 0x8a9096);
  }
}

/**
 * Everything that stands on a real flat roof, inside the given rectangle: a louvred plant room in the middle,
 * cooling towers, ducts and a stair hut round it.
 */
export function roofGear(b: SectorBuilders, x0: number, z0: number, x1: number, z1: number, y: number, rng: Random, big: boolean, boxes?: BoxSpec[]): void {
  const w = x1 - x0;
  const d = z1 - z0;
  if (w < 5 || d < 5) return;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  if (big && w > 11 && d > 11) {
    const hx = w * rng.range(0.2, 0.26);
    const hz = d * rng.range(0.2, 0.26);
    const h = FLOOR * rng.pick([1, 1, 2]);
    const plan = rectPlan(cx - hx, cz - hz, cx + hx, cz + hz);
    facadeWalls(b, plan, plan, y, y + h, FacadeStyle.Louvre, 0xffffff);
    capPlan(b.roofFlat, plan, y + h, 0xd8d8d8);
    band(b.fine, plan, 0.12, y + h - 0.2, y + h + 0.05, 0x7c848b);
    boxes?.push(boxSpec(cx - hx, y, cz - hz, cx + hx, y + h, cz + hz));
    for (const k of [-0.5, 0.5]) coolingTower(b, cx + k * hx, y + h, cz, Math.min(1.5, hx * 0.42));
  } else if (rng.chance(0.55)) {
    waterTank(b, x0 + w * 0.27, y, z0 + d * 0.3);
  } else if (rng.chance(0.6)) {
    solar(b, x0 + 1.2, z0 + 1.2, cx - 0.4, z1 - 1.2, y);
  }
  // Stair hut with a door.
  const sx = x1 - 3.4;
  const sz = z1 - 3.2;
  b.detail.box(sx - 1.2, y, sz - 1.6, sx + 1.2, y + 2.6, sz + 1.6, 0xa9a49b);
  b.metal.box(sx - 1.4, y + 2.6, sz - 1.8, sx + 1.4, y + 2.75, sz + 1.8, 0x6a7178);
  b.metal.box(sx - 1.24, y, sz - 0.5, sx - 1.2, y + 2.05, sz + 0.5, 0x59636c);
  // A duct along one side with an upturned end, and a few vents.
  const dz = z0 + 1.7;
  b.metal.box(cx - w * 0.12, y + 0.35, dz - 0.35, x1 - 1.6, y + 1, dz + 0.35, 0xb4bac0);
  b.metal.box(cx - w * 0.12 - 0.7, y + 0.35, dz - 0.35, cx - w * 0.12, y + 1.9, dz + 0.35, 0xb4bac0);
  for (let i = 0; i < 3; i++) {
    const vx = cx + (i - 1) * w * 0.16;
    b.metal.geometry(new THREE.CylinderGeometry(0.16, 0.16, 0.9, 10), place(vx, y + 0.45, z1 - 1.3), 0x8d949b);
    b.metal.geometry(new THREE.CylinderGeometry(0.26, 0.26, 0.12, 10), place(vx, y + 0.95, z1 - 1.3), 0x757c83);
  }
}

/** Helipad: a raised round deck with its circle and H. */
export function helipad(b: SectorBuilders, x: number, y: number, z: number, r: number): void {
  b.detail.geometry(new THREE.CylinderGeometry(r, r - 0.4, 0.5, 40), place(x, y + 1.05, z), 0x5d656c);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.metal.box(x + Math.cos(a) * r * 0.7 - 0.12, y, z + Math.sin(a) * r * 0.7 - 0.12, x + Math.cos(a) * r * 0.7 + 0.12, y + 0.85, z + Math.sin(a) * r * 0.7 + 0.12, 0x8a9096);
  }
  const top = y + 1.32;
  b.markings.geometry(new THREE.RingGeometry(r - 0.7, r - 0.35, 40).rotateX(-Math.PI / 2), place(x, top, z), 0xffffff);
  for (const [ax, w, d] of [[-1, 0.4, 2.8], [1, 0.4, 2.8], [0, 1.7, 0.4]] as const) b.markings.geometry(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), place(x + ax, top, z), 0xffd23f);
}

/** The window washers' crane: a turntable, a mast and an arm that reaches over the edge. */
export function roofCrane(b: SectorBuilders, x: number, y: number, z: number, reachX: number, reachZ: number): void {
  b.metal.box(x - 0.9, y, z - 0.9, x + 0.9, y + 0.8, z + 0.9, 0xc9a23a);
  b.metal.box(x - 0.25, y + 0.8, z - 0.25, x + 0.25, y + 3.2, z + 0.25, 0xd8dcdf);
  beam(b.fine, [x - reachX * 0.25, y + 3, z - reachZ * 0.25], [x + reachX, y + 3.9, z + reachZ], 0.3, 0.35, 0xd8dcdf);
  beam(b.fine, [x + reachX, y + 3.9, z + reachZ], [x + reachX, y + 2.6, z + reachZ], 0.05, 0.05, 0x3a3f44);
}
