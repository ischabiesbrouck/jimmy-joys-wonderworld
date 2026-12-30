import * as THREE from 'three';
import { CIRCUIT, START_S, TRACK, onTrack, trackAt } from '../../config/circuit';
import { Random } from '../../core/Random';
import type { SectorBuilders } from './Buildings';
import { G, type LandmarkOutput, solid, turnedSolid } from './LandmarkKit';
import type { MeshBuilder, V3 } from './MeshBuilder';

const ROAD_Y = G + 0.04;
const MARK_Y = G + 0.06;
const WHITE = 0xf2f2ee;
const RED = 0xc4342c;
const H = CIRCUIT.half;

/** Rows of the stands: [x0, x1] along the main straight; each row is a step back and up. */
export const STANDS = [[466, 536], [574, 652]] as const;
export const STAND = { z: 913.4, rows: 5, step: 1.35, rise: 0.55 } as const;

type Sector = (x: number, z: number) => SectorBuilders;

function slab(b: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y: number, tint: number, uv = 8): void {
  const u = (v: number): number => v / uv;
  b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [[u(x0), u(z1)], [u(x1), u(z1)], [u(x1), u(z0)], [u(x0), u(z0)]], tint);
}

/** A strip of the lap between two distances to the right of the middle. */
function strip(b: MeshBuilder, i: number, r0: number, r1: number, y: number, tint: number, uv = 8): void {
  const n = TRACK.points.length;
  const at = (k: number, r: number): V3 => {
    const p = TRACK.points[k % n]!;
    return [p.x - p.dz * r, y, p.z + p.dx * r];
  };
  const v0 = TRACK.points[i]!.s / uv;
  const v1 = v0 + 2 / uv;
  b.quad(at(i, r0), at(i, r1), at(i + 1, r1), at(i + 1, r0), [[r0 / uv, v0], [r1 / uv, v0], [r1 / uv, v1], [r0 / uv, v1]], tint);
}

function lap(sector: Sector, out: LandmarkOutput): void {
  const n = TRACK.points.length;
  TRACK.points.forEach((p, i) => {
    const b = sector(p.x, p.z);
    strip(b.asphalt, i, -H, H, ROAD_Y, 0xe2e2e6);
    for (const side of [-1, 1]) {
      strip(b.markings, i, side > 0 ? H - 0.45 : -H + 0.25, side > 0 ? H - 0.25 : -H + 0.45, MARK_Y, WHITE, 1);
      // Red and white kerbs along the bends.
      if (Math.abs(p.bend) > 0.011) strip(b.markings, i, side > 0 ? H - 0.2 : -H - 1, side > 0 ? H + 1 : -H + 0.2, MARK_Y + 0.015, i % 2 ? RED : WHITE, 1);
    }
  });

  // The wall round it: red and white blocks, with tyres in front of it on the outside of the bends.
  const tyre = new THREE.CylinderGeometry(0.42, 0.42, 0.95, 12);
  for (let i = 0; i < n; i += 2) {
    const p = TRACK.points[i]!;
    const q = TRACK.points[(i + 2) % n]!;
    for (const side of [-1, 1]) {
      const w = CIRCUIT.wall * side;
      const a = [p.x - p.dz * w, p.z + p.dx * w] as const;
      const c = [q.x - q.dz * w, q.z + q.dx * w] as const;
      const mx = (a[0] + c[0]) / 2;
      const mz = (a[1] + c[1]) / 2;
      // Not across another part of the lap, nor across the lanes to the paddock.
      const near = onTrack(mx, mz);
      if (near && near.away < CIRCUIT.wall - 1.2) continue;
      if (mz > 900 && CIRCUIT.lanes.some(([x0, x1]) => mx > x0 - 2 && mx < x1 + 2)) continue;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.4) continue;
      const yaw = Math.atan2(c[0] - a[0], c[1] - a[1]);
      const b = sector(mx, mz);
      const turn = new THREE.Matrix4().makeRotationY(yaw).setPosition(mx, G + 0.42, mz);
      b.detail.geometry(new THREE.BoxGeometry(0.4, 0.84, len + 0.06), turn, (i / 2) % 2 ? 0xc9473e : 0xf0eee8);
      turnedSolid(out, mx, mz, 0.5, len + 0.1, G - 0.2, G + 1.3, yaw);
      if (Math.abs(p.bend) > 0.014 && Math.sign(p.bend) === side) {
        const inward = w - side * 0.75;
        for (const s of [0, 0.5]) {
          const x = p.x + (q.x - p.x) * s - p.dz * inward;
          const z = p.z + (q.z - p.z) * s + p.dx * inward;
          b.detail.geometry(tyre.clone(), new THREE.Matrix4().makeTranslation(x, G + 0.47, z), (i + s * 4) % 6 < 2 ? 0xe8e6e0 : 0x26272a);
        }
      }
    }
  }
  tyre.dispose();
}

/** The line itself, the places on the grid, and the frame over the road that the lights hang on. */
function start(sector: Sector, out: LandmarkOutput): void {
  const line = trackAt(START_S);
  const b = sector(line.x, line.z);
  for (let row = 0; row < 3; row++) {
    for (let k = 0; k < 13; k++) {
      const z0 = line.z - H + k;
      slab(b.markings, line.x - 1.5 + row, z0, line.x - 0.5 + row, z0 + 1, MARK_Y + 0.01, (row + k) % 2 ? 0x1d1f22 : WHITE, 1);
    }
  }
  for (let k = 0; k < 6; k++) {
    const g = gridPlace(k);
    slab(b.markings, g.x + 2.5, g.z - 1.4, g.x + 2.7, g.z + 1.4, MARK_Y + 0.01, WHITE, 1);
    for (const s of [-1, 1]) slab(b.markings, g.x + 1, g.z + s * 1.3 - 0.1, g.x + 2.7, g.z + s * 1.3 + 0.1, MARK_Y + 0.01, WHITE, 1);
  }
  for (const s of [-1, 1]) {
    const z = line.z + s * 10;
    b.metal.box(line.x - 0.35, G, z - 0.35, line.x + 0.35, G + 7.6, z + 0.35, 0x3b4046);
    solid(out, line.x - 0.4, G, z - 0.4, line.x + 0.4, G + 7.6, z + 0.4);
  }
  b.metal.box(line.x - 0.3, G + 6.2, line.z - 10, line.x + 0.3, G + 7.6, line.z + 10, 0x2b2f35, 1, true);
  for (const [dx, rot] of [[-0.32, -Math.PI / 2], [0.32, Math.PI / 2]] as const) {
    out.signs.push({ text: 'signCircuitStart', x: line.x + dx, y: G + 6.9, z: line.z, rotY: rot, width: 7, background: '#20242a', foreground: '#ffffff' });
  }
}

/** Where car `k` stands before the start (0 is the front). */
export function gridPlace(k: number): { x: number; z: number; facing: number } {
  const p = trackAt(START_S - 6 - k * 6.5, k % 2 ? 2.8 : -2.8);
  return { x: p.x, z: p.z, facing: p.facing };
}

function paddock(sector: Sector, out: LandmarkOutput): void {
  const p = CIRCUIT.paddock;
  for (let x = p.x0 - 4; x < p.x1; x += 64) slab(sector(x, 940).asphalt, x, p.z0, Math.min(p.x1, x + 64), p.z1, ROAD_Y - 0.01, 0xffffff);
  for (const [x0, x1] of CIRCUIT.lanes) slab(sector(x0, 910).asphalt, x0, 900, x1, p.z0, ROAD_Y - 0.015, 0xffffff);
  // Garages with coloured doors.
  const colors = [0xc4342c, 0x2c62a8, 0xe0a72c, 0x3c7a4b, 0xd9d5cc, 0x6b4a8a];
  for (let k = 0; k < 8; k++) {
    const x0 = 508 + k * 9;
    const b = sector(x0, 950);
    b.concrete.box(x0, G, 947, x0 + 9, G + 4.4, 956, 0xe6e2d8, 3);
    b.detail.box(x0 + 1.2, G, 946.85, x0 + 7.8, G + 3.2, 947, colors[k % colors.length]!);
    for (let y = 0.7; y < 3.2; y += 0.62) b.fine.box(x0 + 1.2, G + y, 946.8, x0 + 7.8, G + y + 0.04, 946.86, 0x3b4046);
    b.roofFlat.box(x0 - 0.1, G + 4.4, 945.6, x0 + 9.1, G + 4.75, 956.3, 0x6b6f75);
  }
  solid(out, 508, G, 947, 580, G + 4.75, 956);
  out.signs.push({ text: 'signCircuit', x: 544, y: G + 5.6, z: 946.9, rotY: Math.PI, width: 16, background: '#b5431f', foreground: '#ffffff' });
  sector(544, 947).metal.box(535, G + 4.7, 946.95, 553, G + 7.2, 947.2, 0x3b4046);
  // Marked parking places.
  for (let k = 0; k < 9; k++) {
    const x = 330 + k * 3.4;
    slab(sector(x, 950).markings, x - 0.06, 949, x + 0.06, 955, MARK_Y, WHITE, 1);
  }
  // The marshal's table with a parasol.
  const d = CIRCUIT.desk;
  const b = sector(d.x, d.z);
  b.detail.box(d.x - 1.1, G + 0.72, d.z - 1.7, d.x + 1.1, G + 0.8, d.z - 0.9, 0xb98a52);
  for (const sx of [-1, 1]) b.detail.box(d.x + sx * 1 - 0.05, G, d.z - 1.65, d.x + sx * 1 + 0.05, G + 0.72, d.z - 0.95, 0x6b5a40);
  b.metal.geometry(new THREE.CylinderGeometry(0.04, 0.04, 2.7, 8), new THREE.Matrix4().makeTranslation(d.x, G + 1.35, d.z - 1.9), 0xd8dde3);
  b.detail.geometry(new THREE.ConeGeometry(1.9, 0.6, 8), new THREE.Matrix4().makeTranslation(d.x, G + 2.8, d.z - 1.9), 0xc4342c);
  solid(out, d.x - 1.1, G, d.z - 2, d.x + 1.1, G + 0.8, d.z - 0.9);
  // Way in from the road.
  const g = sector(CIRCUIT.gate.x, 940);
  for (const z of [933, 947]) {
    g.concrete.box(299.4, G, z - 0.6, 300.6, G + 5.4, z + 0.6, 0xe6e2d8, 2);
    solid(out, 299.4, G, z - 0.6, 300.6, G + 5.4, z + 0.6);
  }
  g.metal.box(299.7, G + 5.4, 932.4, 300.3, G + 6.9, 947.6, 0x3b4046, 1, true);
  out.signs.push({ text: 'signCircuit', x: 299.65, y: G + 6.15, z: 940, rotY: -Math.PI / 2, width: 7.6, background: '#b5431f', foreground: '#ffffff' });
}

/** Two stands along the main straight, looking north over the start. */
function stands(sector: Sector, out: LandmarkOutput): void {
  for (const [x0, x1] of STANDS) {
    for (let r = 0; r < STAND.rows; r++) {
      const z = STAND.z + r * STAND.step;
      const y = G + 0.5 + r * STAND.rise;
      for (let x = x0; x < x1; x += 35) {
        const b = sector(x, z);
        const xe = Math.min(x1, x + 35);
        b.concrete.box(x, G, z, xe, y, z + STAND.step, 0xd8d3c8, 3);
        for (let s = x + 0.35; s < xe - 0.4; s += 0.9) b.detail.box(s, y, z + 0.75, s + 0.62, y + 0.42, z + 1.2, r % 2 ? 0x2c62a8 : 0xf0eee8);
      }
      solid(out, x0, G, z, x1, y, z + STAND.step);
    }
    // Roof on posts at the back.
    const zb = STAND.z + STAND.rows * STAND.step;
    for (let x = x0 + 1; x <= x1 - 1; x += 11) {
      const b = sector(x, zb);
      b.metal.box(x - 0.14, G, zb + 0.1, x + 0.14, G + 7.2, zb + 0.4, 0x8e949a);
      b.metal.box(x - 0.1, G + 6.7, STAND.z - 0.6, x + 0.1, G + 7, zb + 0.4, 0x8e949a);
    }
    for (let x = x0 - 0.5; x < x1; x += 35) sector(x, zb).metal.box(x, G + 7, STAND.z - 1, Math.min(x1 + 0.5, x + 35), G + 7.2, zb + 0.8, 0xe8e4da, 1, true);
    for (let k = 0; k < 6; k++) out.pois({ kind: 'look', x: x0 + 6 + k * 10, y: G, z: STAND.z - 1.1, facing: Math.PI });
  }
}

/** Trees, flags, lamps and boards round about. */
function surroundings(sector: Sector, out: LandmarkOutput): void {
  const rng = new Random(0xc1c);
  const z = CIRCUIT.zone;
  for (let k = 0; k < 230; k++) {
    const x = rng.range(z.x0 + 3, z.x1 - 3);
    const y = rng.range(z.z0 + 3, 908);
    const near = onTrack(x, y);
    const turn = rng.range(0, 6.28);
    const size = rng.range(0.8, 1.3);
    const kind = rng.next();
    if ((near && near.away < CIRCUIT.wall + 4) || (x > 440 && x < 680 && y > 860)) continue;
    out.props.add(kind < 0.55 ? 'prop.tree.round' : kind < 0.8 ? 'veg.tree.birch' : 'veg.bush', x, G, y, turn, size);
    if (kind < 0.8) solid(out, x - 0.25, G, y - 0.25, x + 0.25, G + 3, y + 0.25);
  }
  const colors = [0xc4342c, 0xe0a72c, 0x2c62a8, 0x3c7a4b];
  for (let k = 0; k < 14; k++) {
    const x = 456 + k * 15.4;
    const b = sector(x, 882);
    b.metal.geometry(new THREE.CylinderGeometry(0.05, 0.07, 6.5, 8), new THREE.Matrix4().makeTranslation(x, G + 3.25, 882.5), 0xe8ecf0);
    b.detail.box(x, G + 5.2, 882.47, x + 1.7, G + 6.3, 882.53, colors[k % 4]!);
  }
  for (let s = 40; s < TRACK.length; s += 78) {
    const p = trackAt(s, -(CIRCUIT.wall + 1.4));
    const near = onTrack(p.x, p.z);
    if (near && near.away < CIRCUIT.wall) continue;
    out.props.add('city.streetlight', p.x, G, p.z, Math.atan2(-Math.cos(p.facing), -Math.sin(p.facing)) + Math.PI / 2, 1.15);
  }
}

/** The race track with everything that stands round it. */
export function buildCircuit(sector: Sector, out: LandmarkOutput): void {
  lap(sector, out);
  start(sector, out);
  paddock(sector, out);
  stands(sector, out);
  surroundings(sector, out);
}
