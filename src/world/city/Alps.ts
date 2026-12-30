import * as THREE from 'three';
import { ALPS, CABLE, LAKE_RADIUS, PISTE, VILLAGE } from '../../config/alps';
import { Random } from '../../core/Random';
import type { SectorBuilders } from './Buildings';
import { type LandmarkOutput, turnedSolid } from './LandmarkKit';
import type { MeshBuilder, V3 } from './MeshBuilder';

type Sector = (x: number, z: number) => SectorBuilders;
type Height = (x: number, z: number) => number;

const WOOD = 0x8d5f3a;
const WOOD_DARK = 0x5e3f28;
const PLASTER = 0xf1ece0;
const STONE = 0xa9a49a;

/** Building at an angle: everything in the building's own coordinates (front = +z). */
class Turned {
  readonly m: THREE.Matrix4;
  private readonly v = new THREE.Vector3();
  constructor(readonly x: number, readonly y: number, readonly z: number, readonly yaw: number, readonly size = 1) {
    this.m = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(size, size, size)).setPosition(x, y, z);
  }

  at(x: number, y: number, z: number): V3 {
    this.v.set(x, y, z).applyMatrix4(this.m);
    return [this.v.x, this.v.y, this.v.z];
  }

  box(b: MeshBuilder, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tint: number): void {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const w = [z1 - z0, z1 - z0, x1 - x0, x1 - x0, x1 - x0, x1 - x0];
    const h = [y1 - y0, y1 - y0, z1 - z0, z1 - z0, y1 - y0, y1 - y0];
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w[Math.floor(i / 4)]! / 2, uv.getY(i) * h[Math.floor(i / 4)]! / 2);
    b.geometry(g, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).premultiply(this.m), tint);
  }

  geo(b: MeshBuilder, g: THREE.BufferGeometry, x: number, y: number, z: number, tint: number): void {
    b.geometry(g, new THREE.Matrix4().makeTranslation(x, y, z).premultiply(this.m), tint);
  }

  /** A gable roof with its ridge along z. */
  gable(b: SectorBuilders, hw: number, z0: number, z1: number, eave: number, ridge: number, tint: number, under: number): void {
    const len = Math.hypot(hw, ridge - eave);
    for (const s of [-1, 1]) {
      const [a, c, d, e] = [this.at(s * hw, eave, z0), this.at(s * hw, eave, z1), this.at(0, ridge, z1), this.at(0, ridge, z0)];
      const uv = [[z0 / 2, 0], [z1 / 2, 0], [z1 / 2, len / 2], [z0 / 2, len / 2]] as const;
      if (s > 0) b.roofTiles.quad(c, a, e, d, [uv[1], uv[0], uv[3], uv[2]], tint);
      else b.roofTiles.quad(a, c, d, e, uv, tint);
      const [a2, c2, d2, e2] = [this.at(s * hw, eave - 0.18, z0), this.at(s * hw, eave - 0.18, z1), this.at(0, ridge - 0.18, z1), this.at(0, ridge - 0.18, z0)];
      if (s > 0) b.detail.quad(a2, c2, d2, e2, uv, under);
      else b.detail.quad(c2, a2, e2, d2, [uv[1], uv[0], uv[3], uv[2]], under);
      // The boards along the gable ends and the gutter edge.
      for (const [p, q, p2, q2] of [[c, d, c2, d2], [e, a, e2, a2], [a, c, a2, c2]] as const) {
        b.detail.quad(p2, q2, q, p, uv, under);
        b.detail.quad(q2, p2, p, q, uv, under);
      }
    }
  }

  /** The triangle of wall under a gable. */
  tip(b: MeshBuilder, hw: number, z: number, y0: number, y1: number, front: boolean, tint: number): void {
    const [l, r, t] = [this.at(-hw, y0, z), this.at(hw, y0, z), this.at(0, y1, z)];
    const uv = [[-hw / 2, 0], [hw / 2, 0], [0, (y1 - y0) / 2]] as const;
    if (front) b.tri(l, r, t, uv, tint);
    else b.tri(r, l, t, uv, tint);
  }
}

function windowAt(t: Turned, b: SectorBuilders, x: number, y: number, z: number, s: 1 | -1, flowers: boolean, shutter: number): void {
  const f = (a: number, c: number): [number, number] => (s > 0 ? [z + a, z + c] : [z - c, z - a]);
  const [z0, z1] = f(0, 0.07);
  t.box(b.detail, x - 0.62, y - 0.08, z0, x + 0.62, y + 1.28, z1, 0xf4f0e6);
  const [g0, g1] = f(0.05, 0.1);
  for (const dx of [-0.28, 0.28]) t.box(b.glass, x + dx - 0.24, y + 0.02, g0, x + dx + 0.24, y + 1.18, g1, 0xffffff);
  const [s0, s1] = f(0, 0.09);
  for (const dx of [-0.95, 0.95]) t.box(b.detail, x + dx - 0.29, y - 0.04, s0, x + dx + 0.29, y + 1.24, s1, shutter);
  if (!flowers) return;
  const [f0, f1] = f(0.05, 0.36);
  t.box(b.detail, x - 0.7, y - 0.34, f0, x + 0.7, y - 0.1, f1, WOOD_DARK);
  for (let k = 0; k < 7; k++) t.geo(b.detail, new THREE.IcosahedronGeometry(0.13, 0), x - 0.6 + k * 0.2, y - 0.03 + (k % 2) * 0.05, (f0 + f1) / 2, k % 3 ? 0xc93a3a : 0x4c8a3c);
}

/** A mountain chalet: plaster below, timber above, a deep roof and a balcony with geraniums. */
function chalet(b: SectorBuilders, out: LandmarkOutput, x: number, z: number, size: number, yaw: number, rng: Random): void {
  const y = ALPS.village.h;
  const t = new Turned(x, y, z, yaw, size);
  const [hw, hd] = [4.4, 4.8];
  const wood = rng.pick([WOOD, 0x9c6b42, 0x7a5232]);
  const shutter = rng.pick([0x3f6b4a, 0x8c2f2a, 0x2f527a]);
  t.box(b.stone, -hw - 0.1, -0.4, -hd - 0.1, hw + 0.1, 0.5, hd + 0.1, STONE);
  t.box(b.detail, -hw, 0.5, -hd, hw, 2.9, hd, PLASTER);
  t.box(b.detail, -hw - 0.12, 2.9, -hd - 0.12, hw + 0.12, 5.4, hd + 0.12, wood);
  for (let k = 0; k < 7; k++) t.box(b.detail, -hw - 0.15, 3.1 + k * 0.34, -hd - 0.15, hw + 0.15, 3.13 + k * 0.34, hd + 0.15, WOOD_DARK);
  for (const s of [-1, 1]) t.tip(b.detail, hw + 0.12, s * (hd + 0.12), 5.4, 7.75, s > 0, wood);
  t.gable(b, hw + 1.5, -hd - 1.1, hd + 1.9, 4.75, 7.95, rng.pick([0x6b5648, 0x5c5f63, 0x7a4a38]), WOOD_DARK);
  // Beams under the roof at the front.
  for (const dx of [-3.4, 0, 3.4]) t.box(b.detail, dx - 0.12, 7.4 - Math.abs(dx) * 0.55, hd, dx + 0.12, 7.62 - Math.abs(dx) * 0.55, hd + 1.7, WOOD_DARK);
  // The balcony.
  t.box(b.detail, -hw, 2.85, hd, hw, 3, hd + 1.25, WOOD_DARK);
  t.box(b.detail, -hw, 3.85, hd + 1.12, hw, 3.95, hd + 1.25, WOOD_DARK);
  for (let k = 0; k <= 22; k++) t.box(b.detail, -hw + 0.05 + k * 0.39, 3, hd + 1.15, -hw + 0.15 + k * 0.39, 3.86, hd + 1.2, WOOD);
  t.box(b.detail, -hw + 0.2, 3.68, hd + 1.25, hw - 0.2, 3.9, hd + 1.52, WOOD_DARK);
  for (let k = 0; k < 26; k++) t.geo(b.detail, new THREE.IcosahedronGeometry(0.15, 0), -hw + 0.4 + k * 0.32, 3.98 + (k % 2) * 0.05, hd + 1.38, k % 4 ? 0xcc3b3b : 0x4c8a3c);
  // Door and windows.
  t.box(b.detail, -0.65, 0.5, hd, 0.65, 2.65, hd + 0.1, WOOD_DARK);
  t.box(b.detail, -0.5, 0.55, hd + 0.08, 0.5, 2.5, hd + 0.14, wood);
  t.box(b.stone, -1, -0.3, hd, 1, 0.48, hd + 0.9, STONE);
  for (const dx of [-2.6, 2.6]) {
    windowAt(t, b, dx, 1.1, hd, 1, true, shutter);
    windowAt(t, b, dx, 3.5, hd + 0.12, 1, false, shutter);
    windowAt(t, b, dx, 1.1, -hd, -1, false, shutter);
    windowAt(t, b, dx, 3.5, -hd - 0.12, -1, false, shutter);
  }
  t.box(b.glass, -0.5, 5.7, hd + 0.1, 0.5, 6.6, hd + 0.17, 0xffffff);
  // Chimney with a slab on top, and firewood against the side wall.
  t.box(b.stone, 1.6, 6, -2.2, 2.4, 8.6, -1.4, STONE);
  t.box(b.stone, 1.45, 8.6, -2.35, 2.55, 8.75, -1.25, 0x77736b);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 9; k++) t.geo(b.detail, new THREE.CylinderGeometry(0.14, 0.14, 0.7, 7).rotateZ(Math.PI / 2), hw + 0.42, 0.2 + r * 0.26, -2.2 + k * 0.28 + (r % 2) * 0.14, k % 3 ? 0xa9825a : 0xc29b70);
  turnedSolid(out, x, z, (hw * 2 + 0.3) * size, (hd * 2 + 0.3) * size, y - 0.5, y + 7.4 * size, yaw);
  const front = t.at(0, 0, hd + 2.4);
  out.pois({ kind: 'door', x: front[0], y, z: front[2], facing: yaw + Math.PI });
}

/** Where the bell hangs in the chapel's tower (or would). */
export const BELFRY = { x: 0, y: 9.1, z: 5.2 } as const;
export const chapelYaw = Math.atan2(VILLAGE.square.x - VILLAGE.chapel.x, VILLAGE.square.z - VILLAGE.chapel.z);
/** A spot in the chapel's own coordinates (front = +z), in the world. */
export function chapelSpot(x: number, y: number, z: number): { x: number; y: number; z: number } {
  const p = new Turned(VILLAGE.chapel.x, ALPS.village.h, VILLAGE.chapel.z, chapelYaw).at(x, y, z);
  return { x: p[0], y: p[1], z: p[2] };
}

function chapel(b: SectorBuilders, out: LandmarkOutput): void {
  const y = ALPS.village.h;
  const { x, z } = VILLAGE.chapel;
  const t = new Turned(x, y, z, chapelYaw);
  t.box(b.stone, -3.7, -0.4, -6.2, 3.7, 0.5, 3.7, STONE);
  t.box(b.detail, -3.5, 0.5, -6, 3.5, 4.4, 3.5, PLASTER);
  for (const s of [-1, 1]) t.tip(b.detail, 3.5, s > 0 ? 3.5 : -6, 4.4, 8, s > 0, PLASTER);
  t.gable(b, 4.1, -6.5, 3.6, 3.95, 8.15, 0x4d5257, WOOD_DARK);
  // Arched windows along the sides.
  for (const s of [-1, 1]) {
    for (const dz of [-4.4, -1.8, 0.8]) {
      const [x0, x1] = s > 0 ? [3.5, 3.58] : [-3.58, -3.5];
      t.box(b.detail, x0, 1.5, dz - 0.5, x1, 3.3, dz + 0.5, 0xe0d8c6);
      t.box(b.glass, s > 0 ? 3.55 : -3.62, 1.6, dz - 0.38, s > 0 ? 3.62 : -3.55, 3.2, dz + 0.38, 0xffffff);
      t.geo(b.glass, new THREE.CylinderGeometry(0.38, 0.38, 0.07, 16).rotateZ(Math.PI / 2), s * 3.585, 3.2, dz, 0xffffff);
    }
  }
  // The tower: closed below, open round the bell, a pointed roof with a cross.
  t.box(b.stone, -1.9, -0.4, 3.3, 1.9, 0.6, 7.1, STONE);
  t.box(b.detail, -1.7, 0.6, 3.5, 1.7, 7.4, 6.9, PLASTER);
  t.box(b.stone, -1.85, 7.4, 3.35, 1.85, 7.65, 7.05, STONE);
  for (const dx of [-1.45, 1.45]) for (const dz of [3.75, 6.65]) t.box(b.detail, dx - 0.25, 7.65, dz - 0.25, dx + 0.25, 10.2, dz + 0.25, PLASTER);
  t.box(b.detail, -1.6, 9.95, 5.08, 1.6, 10.15, 5.32, WOOD_DARK);
  t.box(b.stone, -1.85, 10.2, 3.35, 1.85, 10.5, 7.05, STONE);
  t.geo(b.roofTiles, new THREE.ConeGeometry(2.75, 5, 4, 1).rotateY(Math.PI / 4), 0, 13, 5.2, 0x4d5257);
  t.box(b.metal, -0.06, 15.3, 5.14, 0.06, 17, 5.26, 0xd9b24a);
  t.box(b.metal, -0.5, 16.25, 5.14, 0.5, 16.37, 5.26, 0xd9b24a);
  // The door, and a little round window over it.
  t.box(b.detail, -0.95, 0.6, 6.9, 0.95, 3.1, 7, 0xe0d8c6);
  for (const s of [-1, 1]) t.box(b.detail, s > 0 ? 0.02 : -0.78, 0.6, 6.96, s > 0 ? 0.78 : -0.02, 2.95, 7.06, 0x6b3f26);
  t.geo(b.glass, new THREE.CylinderGeometry(0.55, 0.55, 0.08, 20).rotateX(Math.PI / 2), 0, 4.7, 6.92, 0xffffff);
  t.box(b.stone, -1.4, -0.3, 6.9, 1.4, 0.3, 8, STONE);
  const body = t.at(0, 0, -1.25);
  turnedSolid(out, body[0], body[2], 7.2, 9.7, y - 0.5, y + 7.5, chapelYaw);
  const tower = t.at(0, 0, 5.2);
  turnedSolid(out, tower[0], tower[2], 3.7, 3.7, y - 0.5, y + 7.65, chapelYaw);
  const door = t.at(0, 0, 9);
  out.pois({ kind: 'look', x: door[0], y, z: door[2], facing: chapelYaw + Math.PI });
}

function square(b: SectorBuilders, out: LandmarkOutput): void {
  const y = ALPS.village.h;
  const { x, z } = VILLAGE.square;
  const disc = new THREE.CylinderGeometry(15, 15, 0.24, 56);
  const [pos, uv] = [disc.getAttribute('position'), disc.getAttribute('uv') as THREE.BufferAttribute];
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (x + pos.getX(i)) / 3, (z + pos.getZ(i)) / 3);
  b.concrete.geometry(disc, new THREE.Matrix4().makeTranslation(x, y, z), 0xd9d0c0);
  out.boxes.push({ x, y, z, hx: 11, hy: 0.12, hz: 11 });
  // Stone trough with running water.
  b.stone.geometry(new THREE.CylinderGeometry(1.7, 1.8, 0.75, 8), new THREE.Matrix4().makeTranslation(x, y + 0.45, z), STONE);
  b.stone.geometry(new THREE.CylinderGeometry(0.22, 0.3, 1.9, 8), new THREE.Matrix4().makeTranslation(x, y + 1.3, z), STONE);
  b.detail.geometry(new THREE.SphereGeometry(0.3, 14, 10), new THREE.Matrix4().makeTranslation(x, y + 2.4, z), 0xd9b24a);
  out.pools.push({ x, y: y + 0.85, z, radius: 1.5 });
  out.boxes.push({ x, y: y + 0.4, z, hx: 1.5, hy: 0.4, hz: 1.5 });
  for (let k = 0; k < 5; k++) {
    const a = 0.5 + k * 1.26;
    out.props.add('city.bench', x + Math.sin(a) * 8, y + 0.12, z + Math.cos(a) * 8, a + Math.PI);
    out.props.add('city.parklamp', x + Math.sin(a + 0.4) * 11.5, y + 0.12, z + Math.cos(a + 0.4) * 11.5, 0);
  }
  for (let k = 0; k < 10; k++) out.pois({ kind: k % 2 ? 'look' : 'park', x: x + Math.sin(k * 0.63) * (4 + (k % 3) * 2), y: y + 0.12, z: z + Math.cos(k * 0.63) * (4 + (k % 3) * 2), facing: k * 0.63 + Math.PI });
  // The way in: a timber gate over the road's end.
  const gate = new Turned(8, y, -2502, 0);
  for (const s of [-1, 1]) gate.box(b.detail, s * 5 - 0.18, -0.3, -0.18, s * 5 + 0.18, 4.6, 0.18, WOOD_DARK);
  gate.box(b.detail, -5.4, 4.3, -0.22, 5.4, 5.4, 0.22, WOOD);
  out.signs.push({ text: 'placeAlps', x: 8, y: y + 4.85, z: -2502 + 0.24, rotY: 0, width: 5.2, background: '#5e3f28', foreground: '#f6efe0' });
  for (const s of [-1, 1]) turnedSolid(out, 8 + s * 5, -2502, 0.4, 0.4, y, y + 4.6, 0);
}

/** Gravel paths from the square to everything worth walking to, and a timber fence along the meadow. */
function paths(sector: Sector, out: LandmarkOutput): void {
  const y = ALPS.village.h + 0.05;
  const from = VILLAGE.square;
  const door = chapelSpot(0, 0, 8);
  const strip = (x0: number, z0: number, x1: number, z1: number, w: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const t = new Turned(x0, y, z0, Math.atan2(x1 - x0, z1 - z0));
    sector(x0, z0).gravel.quad(t.at(-w, 0, len), t.at(w, 0, len), t.at(w, 0, 0), t.at(-w, 0, 0), [[0, len / 2], [w, len / 2], [w, 0], [0, 0]], 0xd8cbb0);
    for (let d = 1; d < len; d += 2) {
      const p = t.at(0, 0, d);
      out.bare.push({ x: p[0], z: p[2], r0: 0, r1: w });
    }
  };
  strip(from.x + 4, from.z + 14, 8, -2496, 2.6);
  strip(from.x - 9, from.z - 9, door.x, door.z, 1.6);
  strip(from.x + 9, from.z - 11, CABLE.valley.x - 0.5, CABLE.valley.z + 6, 1.6);
  strip(from.x + 14, from.z + 6, ALPS.lake.x - LAKE_RADIUS - 4, ALPS.lake.z, 1.4);
  for (const [x, z, size] of VILLAGE.chalets) {
    const a = Math.atan2(from.x - x, from.z - z);
    const d = Math.hypot(from.x - x, from.z - z);
    strip(x + Math.sin(a) * 5.8 * size, z + Math.cos(a) * 5.8 * size, from.x - Math.sin(a) * Math.min(14, d - 7), from.z - Math.cos(a) * Math.min(14, d - 7), 1.1);
  }
  for (let k = 0; k < 26; k++) {
    // Along the edge of the meadow, left and right of the gate.
    const a = (k < 13 ? 0.28 : -0.2) + (k < 13 ? 1 : -1) * (k % 13) * 0.052;
    const [x, z] = [ALPS.village.x + Math.sin(a) * 68, ALPS.village.z + Math.cos(a) * 68];
    const t = new Turned(x, ALPS.village.h, z, a);
    const b = sector(x, z);
    t.box(b.detail, -0.09, -0.3, -0.09, 0.09, 1.1, 0.09, WOOD_DARK);
    for (const h of [0.45, 0.85]) t.box(b.detail, -1.85, h, -0.05, 1.85, h + 0.13, 0.03, WOOD);
  }
}

function lake(b: SectorBuilders, out: LandmarkOutput): void {
  const { x, z, h } = ALPS.lake;
  out.pools.push({ x, y: h - 0.24, z, radius: LAKE_RADIUS });
  // A jetty and a few benches on the shore.
  const t = new Turned(x - LAKE_RADIUS - 2, h, z, Math.PI / 2);
  for (let k = 0; k < 30; k++) t.box(b.detail, -1.1, 0.12, k * 0.42, 1.1, 0.2, k * 0.42 + 0.38, k % 3 ? WOOD : 0x9c6b42);
  for (let k = 0; k < 5; k++) for (const s of [-1, 1]) t.box(b.detail, s * 1 - 0.09, -1.2, k * 2.9 + 0.2, s * 1 + 0.09, 0.75, k * 2.9 + 0.38, WOOD_DARK);
  const mid = t.at(0, 0, 6.3);
  turnedSolid(out, mid[0], mid[2], 2.2, 12.6, h - 0.6, h + 0.2, Math.PI / 2);
  for (const a of [-2.4, -0.8, 0.9, 2.2]) out.props.add('city.bench', x + Math.sin(a) * (LAKE_RADIUS + 4.5), h, z + Math.cos(a) * (LAKE_RADIUS + 4.5), a + Math.PI);
  for (const a of [-2, 0.2, 1.7]) out.pois({ kind: 'look', x: x + Math.sin(a) * (LAKE_RADIUS + 3), y: h, z: z + Math.cos(a) * (LAKE_RADIUS + 3), facing: a + Math.PI });
}

function viewpoint(b: SectorBuilders, out: LandmarkOutput): void {
  const { x, z, h, r } = ALPS.viewpoint;
  for (let k = 0; k < 22; k++) {
    const a = -2.6 + k * 0.17;
    const [px, pz] = [x + Math.sin(a) * (r - 1), z + Math.cos(a) * (r - 1)];
    const t = new Turned(px, h, pz, a);
    t.box(b.stone, -1.45, -0.5, -0.25, 1.45, 0.95, 0.25, k % 2 ? STONE : 0xb5b0a5);
    turnedSolid(out, px, pz, 2.9, 0.5, h - 0.5, h + 1.1, a);
  }
  for (const a of [-1.9, -0.9]) out.props.add('city.bench', x + Math.sin(a) * (r - 4), h, z + Math.cos(a) * (r - 4), a);
  const s = new Turned(x - 3, h, z + 9, 0.3);
  s.box(b.detail, -1.6, 0, -0.1, -1.4, 2.4, 0.1, WOOD_DARK);
  s.box(b.detail, 1.4, 0, -0.1, 1.6, 2.4, 0.1, WOOD_DARK);
  s.box(b.detail, -1.9, 1.3, -0.08, 1.9, 2.3, 0.08, WOOD);
  const sign = s.at(0, 1.8, 0.1);
  out.signs.push({ text: 'placeViewpoint', x: sign[0], y: sign[1], z: sign[2], rotY: 0.3, width: 3.4, background: '#5e3f28', foreground: '#f6efe0' });
  out.pois({ kind: 'look', x: x - 8, y: h, z: z + 5, facing: -1 });
}

function summit(b: SectorBuilders, out: LandmarkOutput): void {
  const { x, z, h } = ALPS.summit;
  // The summit cross, on a heap of stones.
  const rng = new Random(77);
  for (let k = 0; k < 34; k++) {
    const a = rng.range(0, 6.28);
    const r = rng.range(0, 1.9);
    b.stone.geometry(new THREE.DodecahedronGeometry(rng.range(0.25, 0.55), 0), new THREE.Matrix4().makeTranslation(x + Math.sin(a) * r, h + 0.75 - r * 0.38, z - 6 + Math.cos(a) * r), k % 2 ? STONE : 0x8f8b83);
  }
  b.detail.box(x - 0.17, h, z - 6.17, x + 0.17, h + 7.4, z - 5.83, WOOD_DARK);
  b.detail.box(x - 1.75, h + 5.1, z - 6.15, x + 1.75, h + 5.44, z - 5.85, WOOD_DARK);
  out.boxes.push({ x, y: h + 1, z: z - 6, hx: 1, hy: 1, hz: 1 });
  for (const a of [2.2, 3.4, 4.4]) out.props.add('city.bench', x + Math.sin(a) * 13, h, z + Math.cos(a) * 13, a);
  for (let k = 0; k < 16; k++) {
    // A railing round the back, open towards the sledge run and the cable car.
    const a = 1.9 + k * 0.17;
    const t = new Turned(x + Math.sin(a) * 19, h, z + Math.cos(a) * 19, a);
    t.box(b.fine, -1.65, 1.02, -0.05, 1.65, 1.12, 0.05, 0x6d5a48);
    t.box(b.fine, -1.65, 0.55, -0.04, 1.65, 0.62, 0.04, 0x6d5a48);
    t.box(b.detail, -0.07, -0.4, -0.07, 0.07, 1.12, 0.07, WOOD_DARK);
    turnedSolid(out, x + Math.sin(a) * 19, z + Math.cos(a) * 19, 3.4, 0.2, h - 0.4, h + 1.15, a);
  }
  const p = new Turned(66, h, -2996, 0.4);
  p.box(b.detail, -0.08, -0.3, -0.08, 0.08, 2.9, 0.08, WOOD_DARK);
  p.box(b.detail, -1.3, 2, 0.05, 1.3, 2.7, 0.13, WOOD);
  const sign = p.at(0, 2.35, 0.15);
  out.signs.push({ text: 'signPiste', x: sign[0], y: sign[1], z: sign[2], rotY: 0.4, width: 2.4, background: '#2c62a8', foreground: '#ffffff' });
  for (const a of [2.6, 3.8, 0.6]) out.pois({ kind: 'look', x: x + Math.sin(a) * 11, y: h, z: z + Math.cos(a) * 11, facing: a });
}

/** The rope's height along the way: the tightest line that stays well above the ground. */
export interface Rope {
  /** Points on it, from the valley up: metres along, and height. */
  line: Array<{ u: number; y: number }>;
  length: number;
}

export function ropeLine(height: Height): Rope {
  const { valley, top } = CABLE;
  const length = Math.hypot(top.x - valley.x, top.z - valley.z);
  const ground = (u: number): number => height(valley.x + ((top.x - valley.x) * u) / length, valley.z + ((top.z - valley.z) * u) / length);
  /** How high the rope has to be here: the cabin's own height at a station, well clear of the rocks further on. */
  const need = (u: number): number => ground(u) + 5.4 + 7 * Math.min(1, Math.max(0, Math.min(u, length - u) - 4) / 26);
  const nodes = Array.from({ length: 10 }, (_, k) => ({ u: (k / 9) * length, y: need((k / 9) * length) }));
  let hull: Array<{ u: number; y: number }> = nodes;
  for (let pass = 0; pass < 12; pass++) {
    // (Upper hull: where it bends, a pylon carries it.)
    hull = [];
    for (const p of nodes) {
      while (hull.length >= 2) {
        const [a, b] = [hull[hull.length - 2]!, hull[hull.length - 1]!];
        if ((b.y - a.y) * (p.u - a.u) > (p.y - a.y) * (b.u - a.u)) break;
        hull.pop();
      }
      hull.push(p);
    }
    // Rocks between two supports: lift the one that is nearest (the stations stay as they are).
    let clear = true;
    for (let u = 3; u < length - 3; u += 3) {
      const short = need(u) - ropeAt({ line: hull, length }, u).y;
      if (short <= 0) continue;
      clear = false;
      const n = nodes[Math.min(8, Math.max(1, Math.round((u / length) * 9)))]!;
      n.y += short * 0.7;
    }
    if (clear) break;
  }
  return { line: hull, length };
}

export function ropeAt(rope: Rope, u: number): { x: number; y: number; z: number } {
  const { valley, top } = CABLE;
  const k = u / rope.length;
  let i = 0;
  while (i < rope.line.length - 2 && rope.line[i + 1]!.u < u) i++;
  const [a, b] = [rope.line[i]!, rope.line[i + 1]!];
  const t = (u - a.u) / (b.u - a.u || 1);
  // (A rope hangs a little between its supports.)
  const sag = Math.min(4, (b.u - a.u) * 0.018) * 4 * t * (1 - t);
  return { x: valley.x + (top.x - valley.x) * k, y: a.y + (b.y - a.y) * t - sag, z: valley.z + (top.z - valley.z) * k };
}

/** From the middle to each rope. */
export const ROPE_GAP = 2.6;

function cableCar(sector: Sector, out: LandmarkOutput, height: Height): void {
  const rope = ropeLine(height);
  const { valley, top } = CABLE;
  const yaw = Math.atan2(top.x - valley.x, top.z - valley.z);
  // Stations: a floor, two walls and a roof; open at both ends.
  for (const [s, h, turn, name] of [[valley, height(valley.x, valley.z), yaw, 'signCableUp'], [top, height(top.x, top.z), yaw + Math.PI, 'signCableDown']] as const) {
    const b = sector(s.x, s.z);
    const t = new Turned(s.x, h, s.z, turn);
    t.box(b.concrete, -5, -5, -6, 5, 0.12, 3.4, 0xd5cfc2);
    for (const d of [-1, 1]) {
      t.box(b.detail, d * 4.8 - 0.2, 0.12, -6, d * 4.8 + 0.2, 6.4, 2.6, PLASTER);
      t.box(b.detail, d * 4.8 - 0.26, 3.4, -6.05, d * 4.8 + 0.26, 6.4, 2.65, WOOD);
      const w = t.at(d * 4.8, 0, -1.7);
      turnedSolid(out, w[0], w[2], 0.5, 8.6, h - 1, h + 6.4, turn);
    }
    t.gable(b, 6, -7, 3.6, 6.1, 8.9, 0x5c5f63, WOOD_DARK);
    t.tip(b.detail, 5, -6, 6.4, 8.6, false, WOOD);
    const f = t.at(0, 0, -1.3);
    turnedSolid(out, f[0], f[2], 10, 9.4, h - 1.5, h + 0.12, turn);
    t.box(b.detail, -3, 5, -6.3, 3, 6, -6.1, WOOD_DARK);
    const sg = t.at(0, 5.5, -6.34);
    out.signs.push({ text: name, x: sg[0], y: sg[1], z: sg[2], rotY: turn + Math.PI, width: 5, background: '#2c62a8', foreground: '#ffffff' });
  }
  // Pylons where the rope bends, and the two ropes themselves.
  for (const p of rope.line.slice(1, -1)) {
    const q = ropeAt(rope, p.u);
    const g = height(q.x, q.z);
    const b = sector(q.x, q.z);
    const t = new Turned(q.x, 0, q.z, yaw);
    t.geo(b.metal, new THREE.CylinderGeometry(0.35, 0.8, q.y - g + 1.5, 10), 0, (q.y + g) / 2 - 0.5, 0, 0x9aa4a8);
    t.box(b.metal, -ROPE_GAP - 0.5, q.y - 0.05, -0.3, ROPE_GAP + 0.5, q.y + 0.4, 0.3, 0x6d767b);
    turnedSolid(out, q.x, q.z, 1.2, 1.2, g - 1, q.y, yaw);
  }
  const parts = 40;
  for (let k = 0; k < parts; k++) {
    const a = ropeAt(rope, (k / parts) * rope.length);
    const c = ropeAt(rope, ((k + 1) / parts) * rope.length);
    const len = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z);
    const mid = new THREE.Vector3((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(c.x - a.x, c.y - a.y, c.z - a.z).normalize());
    for (const s of [-1, 1]) {
      const at = mid.clone().add(new THREE.Vector3(Math.cos(yaw) * s * ROPE_GAP, 0, -Math.sin(yaw) * s * ROPE_GAP));
      sector(mid.x, mid.z).fine.geometry(new THREE.CylinderGeometry(0.045, 0.045, len, 5), new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)), 0x33373b);
    }
  }
}

/** On the sledge run, or right beside it. */
function onRun(x: number, z: number): boolean {
  for (let i = 0; i + 1 < PISTE.length; i++) {
    const [[ax, az], [bx, bz]] = [PISTE[i]!, PISTE[i + 1]!];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    if (Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) < 13) return true;
  }
  return false;
}

/** Pines and flowers on the levelled ground, where the terrain itself grows nothing. */
function greenery(out: LandmarkOutput, height: Height): void {
  const rng = new Random(0xa1b5);
  const v = ALPS.village;
  const busy = [...VILLAGE.chalets.map(([x, z]) => [x, z, 9] as const), [VILLAGE.chapel.x, VILLAGE.chapel.z, 12] as const, [VILLAGE.square.x, VILLAGE.square.z, 17] as const, [CABLE.valley.x, CABLE.valley.z, 12] as const, [8, -2502, 14] as const];
  for (let k = 0; k < 190; k++) {
    const a = rng.range(0, Math.PI * 2);
    const r = 26 + 78 * Math.sqrt(rng.next());
    const [x, z] = [v.x + Math.sin(a) * r, v.z + Math.cos(a) * r];
    const size = rng.range(0.8, 1.45);
    const pine = r > 62 || rng.chance(0.25);
    if (busy.some(([bx, bz, br]) => Math.hypot(x - bx, z - bz) < br) || z > -2512 || (x > 60 && z < -2600) || onRun(x, z) || Math.hypot(x - ALPS.lake.x, z - ALPS.lake.z) < 52) continue;
    const y = height(x, z);
    if (pine) {
      out.props.add('prop.tree.pine', x, y - 0.1, z, a, size);
      turnedSolid(out, x, z, 0.6, 0.6, y, y + 3, 0);
    } else out.props.add('veg.flowers', x, y, z, a, size);
  }
}

/** Everything people built in the high mountains. */
export function buildAlps(sector: Sector, out: LandmarkOutput, height: Height): void {
  const b = sector(VILLAGE.square.x, VILLAGE.square.z);
  const rng = new Random(0xc4a1);
  for (const [x, z, size] of VILLAGE.chalets) chalet(sector(x, z), out, x, z, size, Math.atan2(VILLAGE.square.x - x, VILLAGE.square.z - z), rng);
  chapel(sector(VILLAGE.chapel.x, VILLAGE.chapel.z), out);
  square(b, out);
  paths(sector, out);
  lake(sector(ALPS.lake.x, ALPS.lake.z), out);
  viewpoint(sector(ALPS.viewpoint.x, ALPS.viewpoint.z), out);
  summit(sector(ALPS.summit.x, ALPS.summit.z), out);
  cableCar(sector, out, height);
  greenery(out, height);
}
