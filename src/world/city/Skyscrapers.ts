import * as THREE from 'three';
import { CITY } from '../../config/city';
import { Random } from '../../core/Random';
import { type BoxSpec, type Lot, type SectorBuilders, frontPoi } from './Buildings';
import { FacadeStyle } from './FacadeAtlas';
import {
  type Plan,
  type Pt,
  band,
  beam,
  boxSpec,
  capPlan,
  chamferPlan,
  circlePlan,
  cornice,
  edgeBox,
  edges,
  facadeWalls,
  frontEdge,
  glassRail,
  growPlan,
  helipad,
  onEdge,
  parapet,
  piers,
  rectPlan,
  roofCrane,
  roofGear,
  turnPlan,
} from './FacadeKit';
import type { PoiSink } from './Poi';

const G = CITY.groundY;
const FLOOR = CITY.floorHeight;
/** The lobby is two floors high. */
const LOBBY = 2;

/**
 * Downtown skyscrapers, each modelled on a kind of building you find in real cities. Every tower stands on a
 * rectangular, double-height lobby (so doors, people and interiors fit), and goes its own way above it.
 */
type Kind = 'curtain' | 'deco' | 'classic' | 'bronze' | 'diagrid' | 'round' | 'waves' | 'twist';
const KINDS: readonly Kind[] = ['deco', 'curtain', 'waves', 'bronze', 'diagrid', 'classic', 'round', 'twist'];
/** Shapes that suit a tower that has a whole block to itself. */
const GRAND: readonly Kind[] = ['deco', 'round', 'curtain', 'diagrid', 'twist'];

const GLASS = [0x9fc4dc, 0x9ccbc4, 0xc9d6df, 0x86a9cc, 0xb9c9c2];
const LIMESTONE = [0xf0e4cd, 0xe4d3b8, 0xe9e2d4, 0xd8b99a];

interface Site {
  b: SectorBuilders;
  lot: Lot;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
  floors: number;
  rng: Random;
  boxes: BoxSpec[];
}

const yOf = (floor: number): number => G + floor * FLOOR;

export function tower(b: SectorBuilders, lot: Lot, rng: Random, height: number, boxes: BoxSpec[], pois?: PoiSink): void {
  const x0 = lot.x0 + 1.5;
  const z0 = lot.z0 + 1.5;
  const x1 = lot.x1 - 1.5;
  const z1 = lot.z1 - 1.5;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // Which tower: fixed by the place, and always different from its neighbours on the block.
  const half = CITY.pitch / 2;
  const bx = Math.floor((cx + half) / CITY.pitch);
  const bz = Math.floor((cz + half) / CITY.pitch);
  const spin = Math.abs(bx * 5 + bz * 11 + bx * bz * 3);
  const grand = x1 - x0 > 40;
  const quadrant = (cx > bx * CITY.pitch ? 1 : 0) + (cz > bz * CITY.pitch ? 2 : 0);
  const kind = grand ? GRAND[spin % GRAND.length]! : KINDS[(spin + quadrant * 3) % KINDS.length]!;
  const s: Site = {
    b, lot, x0, z0, x1, z1, cx, cz, w: x1 - x0, d: z1 - z0,
    floors: Math.max(10, Math.round(height / FLOOR)),
    rng: new Random((spin + 1) * 7919 + quadrant * 131), boxes,
  };
  frontPoi(pois, 'lobby', lot, x0, z0, x1, z1, G + CITY.curbHeight);
  BUILD[kind](s);
}

/** The double-height lobby with a canopy over the door. Pillars stay clear of the entrance. */
function lobby(s: Site, tint: number, stone: boolean, pier: number): Plan {
  const { b } = s;
  const plan = rectPlan(s.x0, s.z0, s.x1, s.z1);
  const y1 = yOf(LOBBY);
  facadeWalls(b, plan, plan, G, y1, FacadeStyle.Lobby, tint, LOBBY);
  const f = frontEdge(s.lot, s.x0, s.z0, s.x1, s.z1);
  const door = onEdge(f, f.len / 2, 0, 0);
  const clear = (x: number, z: number): boolean => Math.hypot(x - door[0], z - door[2]) < 3;
  const skin = stone ? b.stone : b.metal;
  piers(skin, plan, G, y1, CITY.bayWidth * 2, stone ? 0.9 : 0.35, 0.35, pier, stone ? 1.1 : 0.4, clear);
  band(skin, plan, 0.45, y1 - 0.5, y1, pier);
  // Canopy: a thin steel leaf on two rods, with a lit-looking pale soffit.
  const m = f.len / 2;
  edgeBox(b.metal, f, m - 4, m + 4, 0, 3, G + 4.1, G + 4.3, 0x3a4046);
  edgeBox(b.detail, f, m - 3.8, m + 3.8, 0, 2.8, G + 4.05, G + 4.1, 0xf4efe2, true);
  for (const a of [m - 3.4, m + 3.4]) beam(b.fine, onEdge(f, a, 2.7, G + 4.3), onEdge(f, a, 0.3, y1 - 0.3), 0.06, 0.06, 0x9aa1a8);
  return plan;
}

/** The lobby's roof, when the tower above is narrower: a paved terrace with hedges. */
function terrace(s: Site, plan: Plan, y: number, trim: number, stone: boolean, hedge = true): void {
  const { b } = s;
  capPlan(b.roofFlat, plan, y, 0xe4e0d8);
  parapet(stone ? b.stone : b.metal, plan, y, 0.9, trim);
  if (!hedge) return;
  for (const e of edges(growPlan(plan, -0.45))) {
    if (e.len < 7) continue;
    for (const k of [0.25, 0.75]) {
      const a = e.len * k;
      edgeBox(b.stone, e, a - 1.6, a + 1.6, -0.75, 0, y, y + 0.45, 0xd8d0c2);
      edgeBox(b.detail, e, a - 1.5, a + 1.5, -0.68, -0.07, y + 0.45, y + 1.15, 0x4f7a3c);
    }
  }
}

const solidRect = (s: Site, x0: number, z0: number, x1: number, z1: number, f0: number, f1: number): void => {
  s.boxes.push(boxSpec(x0, yOf(f0), z0, x1, yOf(f1), z1));
};

const BUILD: Record<Kind, (s: Site) => void> = {
  /** Glass curtain wall with cut corners, louvred plant floors and a slanted glass top. */
  curtain(s) {
    const { b, rng } = s;
    const tint = rng.pick(GLASS);
    const fin = rng.pick([0x8b949c, 0x59626b, 0xb9c0c6]);
    const base = lobby(s, 0xffffff, false, fin);
    const c = Math.min(s.w, s.d) * 0.14;
    const plan = chamferPlan(s.x0, s.z0, s.x1, s.z1, c);
    terrace(s, base, yOf(LOBBY), fin, false, false);
    const mids = s.floors > 24 ? [Math.round(s.floors * 0.36), Math.round(s.floors * 0.7)] : [Math.round(s.floors * 0.55)];
    let from = LOBBY;
    for (const m of [...mids, s.floors]) {
      facadeWalls(b, plan, plan, yOf(from), yOf(m), FacadeStyle.Glass, tint);
      piers(b.fine, plan, yOf(from), yOf(m), CITY.bayWidth, 0.1, 0.24, fin, 0.12);
      if (m < s.floors) {
        facadeWalls(b, plan, plan, yOf(m), yOf(m + 1), FacadeStyle.Louvre, 0xe8ecef);
        for (const f of [m, m + 1]) band(b.fine, plan, 0.3, yOf(f) - 0.1, yOf(f) + 0.1, fin);
      }
      from = m + 1;
    }
    // The glass runs on past the roof as a screen that slopes up to one side.
    const y = yOf(s.floors);
    const lift = s.w * 0.34;
    const up = rng.chance(0.5) ? 1 : -1;
    const topOf = (p: Pt): number => y + 1.4 + lift * (0.5 + (up * (p[0] - s.cx)) / s.w);
    const inner = growPlan(plan, -0.25);
    plan.forEach((p, i) => {
      const j = (i + 1) % plan.length;
      const q = plan[j]!;
      const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / CITY.bayWidth));
      const v = (h: number): number => (h - G) / FLOOR;
      const [yp, yq] = [topOf(p), topOf(q)];
      b.facade.quad([p[0], y, p[1]], [q[0], y, q[1]], [q[0], yq, q[1]], [p[0], yp, p[1]], [[0, v(y)], [n, v(y)], [n, v(yq)], [0, v(yp)]], tint, FacadeStyle.Glass);
      const [ip, iq] = [inner[i]!, inner[j]!];
      b.metal.quad([iq[0], y, iq[1]], [ip[0], y, ip[1]], [ip[0], yp, ip[1]], [iq[0], yq, iq[1]], [[0, 0], [1, 0], [1, 1], [0, 1]], 0x7a838b);
      beam(b.fine, [p[0], yp, p[1]], [q[0], yq, q[1]], 0.3, 0.3, fin);
    });
    capPlan(b.roofFlat, plan, y, 0xffffff);
    roofGear(b, s.x0 + c, s.z0 + c, s.x1 - c, s.z1 - c, y, rng, true, s.boxes);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, LOBBY);
    solidRect(s, s.x0 + c, s.z0, s.x1 - c, s.z1, LOBBY, s.floors);
    solidRect(s, s.x0, s.z0 + c, s.x1, s.z1 - c, LOBBY, s.floors);
  },

  /** Art deco: limestone that steps back as it climbs, with soaring piers, a stepped crown and a needle. */
  deco(s) {
    const { b, rng } = s;
    const tint = rng.pick(LIMESTONE);
    lobby(s, 0xfff4e0, true, tint);
    const steps = s.floors > 22 ? [0.3, 0.55, 0.8, 1] : [0.45, 0.78, 1];
    const inset = Math.min(s.w, s.d) * (s.floors > 22 ? 0.085 : 0.1);
    let { x0, z0, x1, z1 } = s;
    let from = LOBBY;
    solidRect(s, x0, z0, x1, z1, 0, LOBBY);
    for (const k of steps) {
      const to = Math.round(LOBBY + (s.floors - LOBBY) * k);
      const plan = rectPlan(x0, z0, x1, z1);
      facadeWalls(b, plan, plan, yOf(from), yOf(to), FacadeStyle.Deco, tint);
      // Piers on every bay line shoot up past the parapet.
      piers(b.stone, plan, yOf(from), yOf(to) + 1.7, CITY.bayWidth, 0.62, 0.42, tint, 1.2);
      band(b.stone, plan, 0.2, yOf(to) - 0.35, yOf(to) + 0.1, tint);
      parapet(b.stone, plan, yOf(to), 1.1, tint);
      capPlan(b.roofFlat, plan, yOf(to), 0xe4dccb);
      solidRect(s, x0, z0, x1, z1, from, to);
      from = to;
      if (k < 1) {
        x0 += inset;
        z0 += inset;
        x1 -= inset;
        z1 -= inset;
      }
    }
    // Stepped crown: stone blocks with fluted sides, a bronze cap and the needle.
    let y = yOf(s.floors);
    let hw = (x1 - x0) / 2 - 1.6;
    let hd = (z1 - z0) / 2 - 1.6;
    for (let i = 0; i < 4 && Math.min(hw, hd) > 1; i++) {
      const h = 4.6 - i * 0.7;
      const plan = rectPlan(s.cx - hw, s.cz - hd, s.cx + hw, s.cz + hd);
      facadeWalls(b, plan, plan, y, y + h, FacadeStyle.Ashlar, tint);
      piers(b.stone, plan, y, y + h + 0.5, 1.6, 0.5, 0.3, tint, 0.6);
      capPlan(b.stone, plan, y + h, tint);
      s.boxes.push(boxSpec(s.cx - hw, y, s.cz - hd, s.cx + hw, y + h, s.cz + hd));
      y += h;
      hw *= 0.68;
      hd *= 0.68;
    }
    const r = Math.min(hw, hd) * 1.1;
    const n = 13 + s.floors * 0.25;
    b.metal.geometry(new THREE.CylinderGeometry(r * 0.35, r, r * 2.4, 8).rotateY(Math.PI / 8), at(s.cx, y + r * 1.2, s.cz), 0xb08d57);
    b.metal.geometry(new THREE.CylinderGeometry(0.06, r * 0.3, n, 8), at(s.cx, y + r * 2.4 + n / 2, s.cz), 0xc8a56a);
  },

  /** Early skyscraper: stone base, a shaft of terracotta bays and a heavy cornice. */
  classic(s) {
    const { b, rng } = s;
    const tint = rng.pick([0xfff6e6, 0xf2dcc0, 0xe9c9ab, 0xf4efe6]);
    const trim = rng.pick([0xf0e6d2, 0xe6dac4]);
    const plan = lobby(s, 0xfff0d8, true, trim);
    const top = s.floors;
    const cap = top - 3;
    facadeWalls(b, plan, plan, yOf(LOBBY), yOf(top), FacadeStyle.Terracotta, tint);
    // Base: two floors with heavy rusticated piers, then a ledge.
    piers(b.stone, plan, yOf(LOBBY), yOf(4), CITY.bayWidth, 0.7, 0.3, trim, 1.3);
    band(b.stone, plan, 0.55, yOf(4) - 0.35, yOf(4), trim);
    band(b.stone, plan, 0.35, yOf(4) - 0.7, yOf(4) - 0.35, trim);
    // Shaft: slim piers between every pair of bays. Capital: a ledge, deeper piers and the cornice.
    piers(b.stone, plan, yOf(4), yOf(cap), CITY.bayWidth, 0.42, 0.22, trim, 0.9);
    band(b.stone, plan, 0.4, yOf(cap) - 0.2, yOf(cap) + 0.15, trim);
    piers(b.stone, plan, yOf(cap) + 0.15, yOf(top) - 1.4, CITY.bayWidth, 0.6, 0.38, trim, 1.1);
    cornice(b.stone, plan, yOf(top) + 0.3, 1.25, trim);
    parapet(b.stone, plan, yOf(top) + 0.3, 0.9, trim);
    capPlan(b.roofFlat, plan, yOf(top), 0xf0e8da);
    roofGear(b, s.x0 + 1, s.z0 + 1, s.x1 - 1, s.z1 - 1, yOf(top), rng, true, s.boxes);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, top);
  },

  /** International style: a pure bronze slab ribbed with I-beams. */
  bronze(s) {
    const { b, rng } = s;
    const dark = rng.chance(0.4);
    const metal = dark ? 0x3a3d40 : 0x7a5d3f;
    const plan = lobby(s, dark ? 0xd8e0e4 : 0xffe8c8, false, metal);
    const top = s.floors;
    facadeWalls(b, plan, plan, yOf(LOBBY), yOf(top - 2), FacadeStyle.Bronze, dark ? 0x8d9aa4 : 0xc99f6c);
    facadeWalls(b, plan, plan, yOf(top - 2), yOf(top), FacadeStyle.Louvre, dark ? 0x9aa2a8 : 0xb08d68);
    piers(b.fine, plan, yOf(LOBBY), yOf(top) + 0.6, CITY.bayWidth / 2, 0.13, 0.28, metal, 0.35);
    band(b.fine, plan, 0.32, yOf(top) + 0.2, yOf(top) + 1, metal);
    parapet(b.fine, plan, yOf(top), 1, metal);
    capPlan(b.roofFlat, plan, yOf(top), 0xd0d0d0);
    roofGear(b, s.x0 + 1, s.z0 + 1, s.x1 - 1, s.z1 - 1, yOf(top), rng, true, s.boxes);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, top);
  },

  /** Glass held up by a white steel lattice on the outside. */
  diagrid(s) {
    const { b, rng } = s;
    const steel = rng.pick([0xf2f4f5, 0xd9dee2]);
    const base = lobby(s, 0xffffff, false, steel);
    const y0 = yOf(LOBBY);
    terrace(s, base, y0, steel, false, false);
    const plan = rectPlan(s.x0 + 0.6, s.z0 + 0.6, s.x1 - 0.6, s.z1 - 0.6);
    const step = 4;
    const levels = Math.max(2, Math.floor((s.floors - LOBBY) / step));
    const top = LOBBY + levels * step;
    facadeWalls(b, plan, plan, y0, yOf(top), FacadeStyle.Glass, rng.pick(GLASS));
    const fat = s.w > 40 ? 0.6 : 0.42;
    for (const e of edges(plan)) {
      const n = Math.max(2, Math.round(e.len / 7));
      const cell = e.len / n;
      for (let l = 0; l < levels; l++) {
        const [ya, yb] = [yOf(LOBBY + l * step), yOf(LOBBY + (l + 1) * step)];
        for (let i = 0; i < n; i++) {
          // Diamonds: the crossing points shift half a cell every level.
          const m = (i + 0.5) * cell;
          const [p, q] = l % 2 === 0 ? [ya, yb] : [yb, ya];
          beam(b.fine, onEdge(e, i * cell, 0.25, p), onEdge(e, m, 0.25, q), fat, fat, steel);
          beam(b.fine, onEdge(e, (i + 1) * cell, 0.25, p), onEdge(e, m, 0.25, q), fat, fat, steel);
        }
      }
    }
    for (let l = 1; l <= levels; l++) band(b.fine, plan, 0.3, yOf(LOBBY + l * step) - 0.14, yOf(LOBBY + l * step) + 0.14, steel);
    const y = yOf(top);
    capPlan(b.roofFlat, plan, y, 0xffffff);
    glassRail(b, growPlan(plan, -0.2), y, 1.3);
    if (s.w > 40) {
      helipad(b, s.cx + s.w * 0.24, y, s.cz, 8);
      roofGear(b, s.x0 + 1.5, s.z0 + 5, s.cx, s.z1 - 1.5, y, rng, true, s.boxes);
    } else roofGear(b, s.x0 + 1.5, s.z0 + 1.5, s.x1 - 1.5, s.z1 - 1.5, y, rng, true, s.boxes);
    roofCrane(b, s.x0 + 3.2, y, s.z0 + 3.2, -3.4, -3.4);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, LOBBY);
    solidRect(s, s.x0 + 0.6, s.z0 + 0.6, s.x1 - 0.6, s.z1 - 0.6, LOBBY, top);
  },

  /** A round tower that swells a little in the middle, ringed with slim ledges and crowned with fins. */
  round(s) {
    const { b, rng } = s;
    const tint = rng.pick(GLASS);
    const trim = rng.pick([0xe4e8ea, 0xb8a88c]);
    const base = lobby(s, 0xffffff, true, 0xe2dacb);
    terrace(s, base, yOf(LOBBY), 0xe2dacb, true);
    const R = Math.min(s.w, s.d) / 2 - 0.4;
    const sides = s.w > 40 ? 48 : 32;
    const radius = (f: number): number => {
      const t = (f - LOBBY) / (s.floors - LOBBY);
      return R * (0.86 + 0.13 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.12)) - 0.12 * t * t * t);
    };
    const at0 = (f: number): Plan => circlePlan(s.cx, s.cz, radius(f), sides);
    const step = 2;
    for (let f = LOBBY; f < s.floors; f += step) {
      const g = Math.min(s.floors, f + step);
      facadeWalls(b, at0(f), at0(g), yOf(f), yOf(g), FacadeStyle.Glass, tint);
      band(b.fine, at0(g), 0.32, yOf(g) - 0.09, yOf(g) + 0.09, trim);
    }
    const y = yOf(s.floors);
    const roof = at0(s.floors);
    capPlan(b.roofFlat, roof, y, 0xffffff);
    parapet(b.fine, roof, y, 1.2, trim);
    // Crown of fins that lean inward.
    const r = radius(s.floors);
    for (let i = 0; i < sides / 2; i++) {
      const a = (i / (sides / 2)) * Math.PI * 2;
      const [sx, cz] = [Math.sin(a), Math.cos(a)];
      beam(b.fine, [s.cx + sx * r, y, s.cz + cz * r], [s.cx + sx * r * 0.82, y + r * 0.75, s.cz + cz * r * 0.82], 0.22, 0.4, trim);
    }
    band(b.fine, circlePlan(s.cx, s.cz, r * 0.82, sides), 0.2, y + r * 0.75 - 0.2, y + r * 0.75 + 0.1, trim);
    const g = r * 0.5;
    roofGear(b, s.cx - g, s.cz - g, s.cx + g, s.cz + g, y, rng, true, s.boxes);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, LOBBY);
    for (const [kx, kz] of [[0.9, 0.38], [0.38, 0.9], [0.68, 0.68]] as const) solidRect(s, s.cx - R * kx, s.cz - R * kz, s.cx + R * kx, s.cz + R * kz, LOBBY, s.floors);
  },

  /** Apartments behind balconies whose edges ripple from floor to floor, like wind over water. */
  waves(s) {
    const { b, rng } = s;
    const white = rng.pick([0xf4f3ef, 0xe9e4da]);
    const base = lobby(s, 0xfff2dc, true, 0xdfd8ca);
    terrace(s, base, yOf(LOBBY), 0xdfd8ca, true, false);
    const inset = 2;
    const plan = rectPlan(s.x0 + inset, s.z0 + inset, s.x1 - inset, s.z1 - inset);
    facadeWalls(b, plan, plan, yOf(LOBBY), yOf(s.floors), FacadeStyle.Loft, 0xffffff);
    const walls = edges(plan);
    const per = 10;
    const phase = rng.range(0, 6);
    for (let f = LOBBY + 1; f <= s.floors; f++) {
      const y = yOf(f);
      const edge: Pt[] = [];
      const back: Pt[] = [];
      walls.forEach((e, k) => {
        for (let i = 0; i < per; i++) {
          const a = (i / per) * e.len;
          const wave = 0.5 + 0.5 * Math.sin((a / e.len) * Math.PI * 2 + k * 1.7 + phase + f * 0.24) * Math.cos(f * 0.13 + k);
          const o = 0.45 + 1.25 * wave;
          // At a corner, step out along both walls.
          const prev = walls[(k + 3) % 4]!;
          const p = onEdge(e, a, o, 0);
          edge.push(i === 0 ? [p[0] + prev.nx * o, p[2] + prev.nz * o] : [p[0], p[2]]);
          const q = onEdge(e, a, 0, 0);
          back.push([q[0], q[2]]);
        }
      });
      edge.forEach((p, i) => {
        const j = (i + 1) % edge.length;
        const [q, ip, iq] = [edge[j]!, back[i]!, back[j]!];
        const uv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
        b.detail.quad([p[0], y - 0.2, p[1]], [q[0], y - 0.2, q[1]], [q[0], y + 0.05, q[1]], [p[0], y + 0.05, p[1]], uv, white);
        b.detail.quad([p[0], y + 0.05, p[1]], [q[0], y + 0.05, q[1]], [iq[0], y + 0.05, iq[1]], [ip[0], y + 0.05, ip[1]], uv, white);
        b.detail.quad([ip[0], y - 0.2, ip[1]], [iq[0], y - 0.2, iq[1]], [q[0], y - 0.2, q[1]], [p[0], y - 0.2, p[1]], uv, white);
        if (f < s.floors) b.glass.quad([p[0], y + 0.05, p[1]], [q[0], y + 0.05, q[1]], [q[0], y + 1.05, q[1]], [p[0], y + 1.05, p[1]], uv, 0xffffff);
      });
    }
    const y = yOf(s.floors) + 0.05;
    capPlan(b.roofFlat, plan, y, 0xf0ece4);
    parapet(b.detail, plan, y, 1, white);
    roofGear(b, s.x0 + inset + 0.6, s.z0 + inset + 0.6, s.x1 - inset - 0.6, s.z1 - inset - 0.6, y, rng, true, s.boxes);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, LOBBY);
    solidRect(s, s.x0 + inset, s.z0 + inset, s.x1 - inset, s.z1 - inset, LOBBY, s.floors);
  },

  /** Every floor turned a little further than the one below. */
  twist(s) {
    const { b, rng } = s;
    const tint = rng.pick(GLASS);
    const trim = 0xe8ecee;
    const base = lobby(s, 0xffffff, false, 0xb9c0c6);
    terrace(s, base, yOf(LOBBY), 0xb9c0c6, false);
    const h = (Math.min(s.w, s.d) / 2) * 0.8;
    const square = chamferPlan(s.cx - h, s.cz - h, s.cx + h, s.cz + h, h * 0.24);
    const turn = (rng.chance(0.5) ? 1 : -1) * (Math.PI / 180) * 78;
    const plan = (f: number): Plan => {
      const t = (f - LOBBY) / (s.floors - LOBBY);
      return turnPlan(square, s.cx, s.cz, turn * t * t * (3 - 2 * t));
    };
    for (let f = LOBBY; f < s.floors; f++) {
      // Each floor stands straight; the turn shows in the steps between them.
      const p = plan(f);
      facadeWalls(b, p, p, yOf(f), yOf(f + 1), FacadeStyle.Glass, tint);
      band(b.fine, p, 0.42, yOf(f + 1) - 0.14, yOf(f + 1) + 0.12, trim);
    }
    const top = plan(s.floors - 1);
    const y = yOf(s.floors);
    capPlan(b.roofFlat, top, y, 0xffffff);
    glassRail(b, growPlan(top, 0.2), y + 0.12, 1.5);
    const g = h * 0.62;
    if (s.w > 40) helipad(b, s.cx, y, s.cz, Math.min(8, g));
    else roofGear(b, s.cx - g, s.cz - g, s.cx + g, s.cz + g, y, rng, true, s.boxes);
    solidRect(s, s.x0, s.z0, s.x1, s.z1, 0, LOBBY);
    solidRect(s, s.cx - h * 0.88, s.cz - h * 0.88, s.cx + h * 0.88, s.cz + h * 0.88, LOBBY, s.floors);
  },
};

const at = (x: number, y: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, y, z);
