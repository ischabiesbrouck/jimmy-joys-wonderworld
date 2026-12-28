import * as THREE from 'three';
import { CITY } from '../../config/city';
import { Random } from '../../core/Random';
import { STREET } from '../../render/GroundTextures';
import type { BoxSpec, SectorBuilders } from './Buildings';
import type { MeshBuilder, V2, V3 } from './MeshBuilder';

/**
 * Pavements as they are laid: granite kerbs a metre long that round the corners and slope down at the crossings,
 * studded slabs in front of them, a strip of clinkers where the lamps and trees stand, grey slabs for walking, and a
 * gutter with drains along the road.
 */

const G = CITY.groundY;
const TOP = G + CITY.curbHeight;
const ROAD = G + 0.03;
/** Half a block, and half its lawn or plot inside the pavement. */
const O = CITY.pitch / 2 - CITY.roadWidth / 2;
const INNER = O - CITY.sidewalk;
/** Corner radius; the clinker strip is as wide. */
const R = 1.4;
const KERB = 0.16;
const GUTTER = 0.3;
/** The zebra crossing meets the pavement from here to the corner. */
const CROSSING = O - 3.8;

const SHEET = 1024;
const white = 0xffffff;

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A level rectangle, facing up, with world-sized texture. */
function level(b: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y: number, tint: number, size: number): void {
  b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [[x0 / size, z1 / size], [x1 / size, z1 / size], [x1 / size, z0 / size], [x0 / size, z0 / size]], tint);
}

/** A picture from the street sheet, flat on the ground. */
function plate(b: MeshBuilder, cell: Cell, x: number, z: number, w: number, d: number, y: number): void {
  const [u0, v0, u1, v1] = [(cell.x + 1) / SHEET, (cell.y + 1) / SHEET, (cell.x + cell.w - 1) / SHEET, (cell.y + cell.h - 1) / SHEET];
  b.quad([x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2], [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], white);
}

/** Pavement of one block (`lawn`: a ring round a lawn; otherwise paved to the middle). */
export function layBlock(b: SectorBuilders, boxes: BoxSpec[], x: number, z: number, lawn: boolean): void {
  const rng = new Random((Math.round(x) * 73856093) ^ (Math.round(z) * 19349663));
  const c = O - R;
  const solid = (x0: number, z0: number, x1: number, z1: number): void => {
    boxes.push({ x: x + (x0 + x1) / 2, y: (G - 0.2 + TOP) / 2, z: z + (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (TOP - G + 0.2) / 2, hz: (z1 - z0) / 2 });
  };
  if (lawn) {
    solid(-c, -O, c, -INNER);
    solid(-c, INNER, c, O);
    solid(-O, -c, -INNER, c);
    solid(INNER, -c, O, c);
  } else {
    solid(-c, -O, c, O);
    solid(-O, -c, -c, c);
    solid(c, -c, O, c);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const [dx, dz] of [[0.87, 0.5], [0.5, 0.87]] as const) {
        solid(Math.min(sx * c, sx * (c + R * dx)), Math.min(sz * c, sz * (c + R * dz)), Math.max(sx * c, sx * (c + R * dx)), Math.max(sz * c, sz * (c + R * dz)));
      }
    }
  }

  // Slabs to walk on.
  const slab = (x0: number, z0: number, x1: number, z1: number): void => level(b.concrete, x + x0, z + z0, x + x1, z + z1, TOP, 0xdcd8d0, 3);
  if (lawn) {
    slab(-c, -c, c, -INNER);
    slab(-c, INNER, c, c);
    slab(-c, -INNER, -INNER, INNER);
    slab(INNER, -INNER, c, INNER);
    // A narrow band of concrete keeps the slabs in place along the grass.
    const band = (x0: number, z0: number, x1: number, z1: number): void => b.concrete.box(x + x0, G - 0.05, z + z0, x + x1, TOP + 0.012, z + z1, 0xe6e2da, 3);
    const e = INNER - 0.08;
    band(-INNER, -INNER, INNER, -e);
    band(-INNER, e, INNER, INNER);
    band(-INNER, -e, -e, e);
    band(e, -e, INNER, e);
  } else slab(-c, -c, c, c);

  // Round the block, side by side: outward normal n, walking along t.
  for (let side = 0; side < 4; side++) {
    const a = (side * Math.PI) / 2;
    const n: V2 = [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
    const t: V2 = [-n[1], n[0]];
    const at = (s: number, off: number): V2 => [x + n[0] * (O + off) + t[0] * s, z + n[1] * (O + off) + t[1] * s];
    // Clinkers between the crossings, slabs in front of them.
    const strip = (s0: number, s1: number, builder: MeshBuilder, tint: number, size: number): void => {
      const [p, q] = [at(s0, -R), at(s1, -KERB)];
      level(builder, Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), TOP, tint, size);
    };
    strip(-CROSSING, CROSSING, b.clinker, white, 2);
    strip(-c, -CROSSING, b.concrete, 0xdcd8d0, 3);
    strip(CROSSING, c, b.concrete, 0xdcd8d0, 3);

    const pieces = Math.round((CROSSING * 2) / 2);
    const len = (CROSSING * 2) / pieces;
    for (let k = 0; k < pieces; k++) {
      const s = -CROSSING + k * len;
      kerb(b.street, at(s, 0), at(s + len, 0), n, n, rng.int(0, 3), 0, 1, false);
      const row = rng.int(0, 1);
      if (k % 10 === 5) {
        // A drain in the gutter.
        const [m0, m1] = [len / 2 - 0.25, len / 2 + 0.25];
        gutter(b.street, at(s, 0), at(s + m0, 0), n, n, row, 0, 0.37);
        gutter(b.street, at(s + m1, 0), at(s + len, 0), n, n, row, 0.63, 1);
        const [px, pz] = at(s + len / 2, GUTTER / 2);
        plate(b.street, STREET.drain, px, pz, n[0] ? GUTTER : 0.5, n[0] ? 0.5 : GUTTER, ROAD + 0.012);
      } else gutter(b.street, at(s, 0), at(s + len, 0), n, n, row, 0, 1);
    }
    // Sloping kerbs at both crossings, with studded slabs behind.
    for (const [s0, s1] of [[-c, -CROSSING], [CROSSING, c]] as const) {
      kerb(b.street, at(s0, 0), at(s1, 0), n, n, rng.int(0, 3), 0, 1, true);
      const w = (s1 - s0) / 4;
      for (let k = 0; k < 4; k++) {
        const [px, pz] = at(s0 + (k + 0.5) * w, -KERB - 0.02 - 0.3);
        plate(b.street, STREET.tactile, px, pz, 0.6, 0.6, TOP + 0.006);
      }
    }
    // The corner: slabs cut to a quarter circle, road below it.
    const [cx, cz] = [n[0] * c + t[0] * c, n[1] * c + t[1] * c];
    const [ox, oz] = [n[0] * O + t[0] * O, n[1] * O + t[1] * O];
    level(b.asphalt, x + Math.min(cx, ox), z + Math.min(cz, oz), x + Math.max(cx, ox), z + Math.max(cz, oz), ROAD, white, 8);
    const steps = 6;
    const row = rng.int(0, 3);
    for (let k = 0; k < steps; k++) {
      const dir = (i: number): V2 => {
        const f = a + ((i / steps) * Math.PI) / 2;
        return [Math.cos(f), Math.sin(f)];
      };
      const [d0, d1] = [dir(k), dir(k + 1)];
      const p = (d: V2, r: number): V2 => [x + cx + d[0] * r, z + cz + d[1] * r];
      const [m, i0, i1]: V2[] = [p(d0, 0), p(d0, R - KERB), p(d1, R - KERB)] as [V2, V2, V2];
      b.concrete.tri([m[0], TOP, m[1]], [i1[0], TOP, i1[1]], [i0[0], TOP, i0[1]], [[m[0] / 3, m[1] / 3], [i1[0] / 3, i1[1] / 3], [i0[0] / 3, i0[1] / 3]], 0xdcd8d0);
      kerb(b.street, p(d0, R), p(d1, R), d0, d1, row, k / steps, (k + 1) / steps, false);
      gutter(b.street, p(d0, R), p(d1, R), d0, d1, row & 1, k / steps, (k + 1) / steps);
    }
    // Hatches for cables and water, somewhere along the pavement.
    for (let k = 0; k < 2; k++) {
      const [px, pz] = at(rng.range(-24, 24), -rng.range(2.75, 3.0));
      plate(b.street, STREET.hatch, px, pz, 0.6, 0.6, TOP + 0.005);
    }
  }
}

/** Kerb from p to q (outer edge), `n0`/`n1` pointing at the road. A low one slopes out over the gutter. */
function kerb(b: MeshBuilder, p: V2, q: V2, n0: V2, n1: V2, kind: number, u0: number, u1: number, low: boolean): void {
  const r = STREET.kerb(kind);
  const v = (px: number): number => (r.y + px) / SHEET;
  const on = (e: V2, n: V2, off: number, y: number): V3 => [e[0] + n[0] * off, y, e[1] + n[1] * off];
  const band = (o0: number, y0: number, o1: number, y1: number, v0: number, v1: number): void =>
    b.quad(on(p, n0, o0, y0), on(q, n1, o0, y0), on(q, n1, o1, y1), on(p, n0, o1, y1), [[u0, v(v0)], [u1, v(v0)], [u1, v(v1)], [u0, v(v1)]], white);
  if (low) {
    band(-KERB, TOP + 0.003, -0.05, TOP - 0.002, 2, r.top);
    band(-0.05, TOP - 0.002, GUTTER, ROAD + 0.015, 2, r.top);
    band(GUTTER, ROAD + 0.015, GUTTER + 0.01, ROAD - 0.02, r.edge, r.edge + 4);
    // Its two ends.
    for (const [e, n] of [[p, n0], [q, n1]] as const) {
      const [hi, lo, out] = [on(e, n, -0.05, TOP - 0.002), on(e, n, -0.05, ROAD - 0.02), on(e, n, GUTTER, ROAD + 0.01)];
      const uv = [[0.1, v(4)], [0.1, v(r.top)], [0.25, v(r.top)]] as const;
      if (e === p) b.tri(hi, out, lo, [uv[0], uv[2], uv[1]], white);
      else b.tri(hi, lo, out, [uv[0], uv[1], uv[2]], white);
    }
    return;
  }
  band(-KERB, TOP + 0.003, -0.025, TOP + 0.003, 2, r.top - 3);
  band(-0.025, TOP + 0.003, 0, TOP - 0.022, r.top - 3, r.edge);
  band(0, TOP - 0.022, 0, ROAD - 0.02, r.edge, r.h - 2);
}

function gutter(b: MeshBuilder, p: V2, q: V2, n0: V2, n1: V2, kind: number, u0: number, u1: number): void {
  const r = STREET.gutter(kind);
  const [v0, v1] = [(r.y + 2) / SHEET, (r.y + r.h - 2) / SHEET];
  const y = ROAD + 0.01;
  b.quad([p[0], y, p[1]], [q[0], y, q[1]], [q[0] + n1[0] * GUTTER, y, q[1] + n1[1] * GUTTER], [p[0] + n0[0] * GUTTER, y, p[1] + n0[1] * GUTTER], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], white);
}

/** Manhole covers in the lanes of a street segment. */
export function coverStreet(b: SectorBuilders, pos: number, center: number, vertical: boolean): void {
  const rng = new Random((Math.round(pos) * 83492791) ^ (Math.round(center) * 2971215073) ^ (vertical ? 1 : 0));
  const m = STREET.manhole;
  for (let k = 0; k < 2; k++) {
    const along = center + rng.range(3, 24) * (k ? 1 : -1);
    const across = pos + (rng.chance(0.5) ? 1.5 : 4.4) * (rng.chance(0.5) ? 1 : -1);
    const g = new THREE.CircleGeometry(0.4, 24).rotateX(-Math.PI / 2).rotateY(rng.range(0, 6));
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (m.x + 4 + uv.getX(i) * (m.w - 8)) / SHEET, (m.y + 4 + (1 - uv.getY(i)) * (m.h - 8)) / SHEET);
    b.street.geometry(g, new THREE.Matrix4().makeTranslation(vertical ? across : along, ROAD + 0.012, vertical ? along : across), white);
  }
}
