import * as THREE from 'three';
import { Random } from '../../core/Random';
import type { SectorBuilders } from './Buildings';
import type { CityBlock } from './CityLayout';
import { flowerRings } from './ParkAssets';
import { G, IN, type LandmarkOutput, at, poiRing, solid } from './LandmarkKit';

const GRAVEL = 0xdcc8a2;
const EDGE = [0xb9b3a7, 0xa9a398, 0xc4beb2, 0xb0a99c] as const;
const PATH_Y = G + 0.04;

/** A straight gravel path between two rows of edging stones, lying level (x0 < x1, z0 < z1). */
export function gravelPath(b: SectorBuilders, x0: number, z0: number, x1: number, z1: number): void {
  b.gravel.quad([x0, PATH_Y, z1], [x1, PATH_Y, z1], [x1, PATH_Y, z0], [x0, PATH_Y, z0], [[x0 / 2, z1 / 2], [x1 / 2, z1 / 2], [x1 / 2, z0 / 2], [x0 / 2, z0 / 2]], GRAVEL);
  const alongX = x1 - x0 > z1 - z0;
  const [from, to] = alongX ? [x0, x1] : [z0, z1];
  const n = Math.round(to - from);
  const step = (to - from) / n;
  for (let i = 0; i < n; i++) {
    const [s, e] = [from + i * step + 0.006, from + (i + 1) * step - 0.006];
    for (const side of [0, 1]) {
      const c = alongX ? (side ? z1 : z0) : side ? x1 : x0;
      const y = PATH_Y + 0.025 + ((i * 7 + side * 3) % 5) * 0.004;
      if (alongX) b.gravel.box(s, G - 0.02, c - 0.05, e, y, c + 0.05, EDGE[(i + side) & 3]!, 2);
      else b.gravel.box(c - 0.05, G - 0.02, s, c + 0.05, y, e, EDGE[(i + side) & 3]!, 2);
    }
  }
}

/** Edging stones round a circle, except where `open` says a path comes in. */
function edgeRing(b: SectorBuilders, x: number, z: number, r: number, open: (px: number, pz: number) => boolean = () => false): void {
  const n = Math.round((Math.PI * 2 * r) / 0.8);
  const len = ((Math.PI * 2 * r) / n) * 0.985;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
    if (open(px, pz)) continue;
    b.gravel.geometry(new THREE.BoxGeometry(0.1, 0.12, len).rotateY(-a), at(px, PATH_Y - 0.035 + ((i * 7) % 5) * 0.004, pz), EDGE[i & 3]!);
  }
}

/** A looping gravel path and two straight paths to the sidewalk, edged with stones. */
function paths(b: SectorBuilders, out: LandmarkOutput, x: number, z: number, radius: number, play: number): void {
  /** On the floor of the playground. */
  const onFloor = (px: number, pz: number): boolean => Math.abs(px - play) < 7.1 && Math.abs(pz - z - 18) < 6.1;
  const n = 72;
  const w = 1.6;
  out.bare.push({ x, z, r0: radius - w, r1: radius + w }, { x0: x - 1.4, z0: z + radius, x1: x + 1.4, z1: z + IN }, { x0: x - IN, z0: z - 1.4, x1: x - radius, z1: z + 1.4 });
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const p = (a: number, r: number): [number, number, number] => [x + Math.cos(a) * r, PATH_Y, z + Math.sin(a) * r];
    const [p0, p1, p2, p3] = [p(a0, radius - w), p(a1, radius - w), p(a1, radius + w), p(a0, radius + w)];
    const uv = (q: readonly number[]): [number, number] => [q[0]! / 2, q[2]! / 2];
    // Counter-clockwise seen from above (so the quad faces up).
    b.gravel.quad(p0, p1, p2, p3, [uv(p0), uv(p1), uv(p2), uv(p3)], GRAVEL);
  }
  edgeRing(b, x, z, radius - w, onFloor);
  edgeRing(b, x, z, radius + w, (px, pz) => onFloor(px, pz) || (pz > z && Math.abs(px - x) < 1.4) || (px < x && Math.abs(pz - z) < 1.4));
  const start = Math.sqrt((radius + w) ** 2 - 1.4 ** 2);
  gravelPath(b, x - 1.4, z + start, x + 1.4, z + IN);
  gravelPath(b, x - IN, z - 1.4, x - start, z + 1.4);
}

/** Flat boulders laid round a pond, each its own size and shade. */
export function pondRim(b: SectorBuilders, x: number, z: number, r: number): void {
  const rng = new Random(Math.round(x * 13 + z * 7) >>> 0);
  let a = 0;
  while (a < Math.PI * 2 - 0.02) {
    const len = Math.min(rng.range(0.55, 1.15), (Math.PI * 2 - a) * r);
    const mid = a + len / r / 2;
    const [w, h] = [rng.range(0.55, 0.85), rng.range(0.24, 0.36)];
    const g = new THREE.IcosahedronGeometry(0.5, 2);
    const pos = g.getAttribute('position');
    const seed = rng.range(0, 9);
    for (let i = 0; i < pos.count; i++) {
      // Squared off like cut stone, then dented.
      const [px, py, pz] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const k = 0.5 / Math.max(Math.abs(px), Math.abs(py), Math.abs(pz), 0.31);
      const dent = 1 + Math.sin(px * 7 + seed) * 0.04 + Math.sin(pz * 9 + seed * 2) * 0.05;
      pos.setXYZ(i, px * (0.35 + 0.65 * k) * dent, py * (0.35 + 0.65 * k), pz * (0.35 + 0.65 * k) * dent);
    }
    g.computeVertexNormals();
    g.scale(w, h, len * 1.05).rotateY(-mid);
    b.gravel.geometry(g, at(x + Math.cos(mid) * (r + 0.05), G + 0.13, z + Math.sin(mid) * (r + 0.05)), rng.pick([0xd0cabc, 0xdcd5c5, 0xc2bdb1, 0xe2d9c6]));
    a += len / r;
  }
}

/** Pond with a rim of boulders (ducks live here), reeds and lilies, and spots to watch them from. */
function pond(b: SectorBuilders, out: LandmarkOutput, x: number, z: number, r: number): void {
  pondRim(b, x, z, r);
  out.pools.push({ x, y: G + 0.12, z, radius: r - 0.2 });
  for (let i = 0; i < 9; i++) {
    // Reeds stand in groups.
    const a = Math.floor(i / 3) * 2.2 + (i % 3) * 0.16 + 0.4;
    out.props.add('park.reeds', x + Math.cos(a) * (r - 0.75), G + 0.1, z + Math.sin(a) * (r - 0.75), i * 1.7, 0.85 + (i % 3) * 0.12);
    if (i < 5) out.props.add('park.lilies', x + Math.cos(i * 1.3 + 1) * r * 0.58, G + 0.12, z + Math.sin(i * 1.3 + 1) * r * 0.58, i * 2, 1);
  }
  poiRing(out, 'look', x, G, z, r + 1.6, 5);
}

/** Sandbox, slide, swings, seesaw and a spring duck on a rubber floor (the model is `park.playground`). */
function playground(b: SectorBuilders, out: LandmarkOutput, x: number, z: number): void {
  out.bare.push({ x0: x - 7, z0: z - 6, x1: x + 7, z1: z + 6 });
  const floor = (x0: number, z0: number, x1: number, z1: number, y: number, tint: number): void =>
    b.gravel.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [[x0 / 1.4, z1 / 1.4], [x1 / 1.4, z1 / 1.4], [x1 / 1.4, z0 / 1.4], [x0 / 1.4, z0 / 1.4]], tint);
  floor(x - 7, z - 6, x + 7, z + 6, G + 0.05, 0xb8644a);
  // Blue and green rounds under the swings, the seesaw and the slide.
  for (const [cx, cz, r, tint] of [[-3.75, 4, 1.9, 0x5f8fb0], [4.7, 3.5, 2.1, 0x7fa864], [2.8, 0.7, 1.3, 0x5f8fb0]] as const) {
    const g = new THREE.CircleGeometry(r, 36).rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 1.4, uv.getY(i) * r * 1.4);
    b.gravel.geometry(g, at(x + cx, G + 0.056, z + cz), tint);
  }
  for (const [x0, z0, x1, z1] of [[-7.1, -6.1, 7.1, -6], [-7.1, 6, 7.1, 6.1], [-7.1, -6, -7, 6], [7, -6, 7.1, 6]] as const) b.gravel.box(x + x0, G - 0.02, z + z0, x + x1, G + 0.075, z + z1, 0xb9b3a7, 2);
  out.props.add('park.playground', x, G + 0.05, z, 0);
  solid(out, x + 2, G, z - 5, x + 3.6, G + 2.2, z - 3.4);
  solid(out, x - 6.1, G, z + 3.85, x - 5.9, G + 2.6, z + 4.15);
  solid(out, x - 1.6, G, z + 3.85, x - 1.4, G + 2.6, z + 4.15);
  out.pois({ kind: 'park', x: x - 1, y: G, z: z, facing: 0 });
  out.pois({ kind: 'park', x: x + 4, y: G, z: z - 1, facing: Math.PI });
}

/** A round bed of flowers in dark soil, edged with small boulders. */
function flowerBed(b: SectorBuilders, out: LandmarkOutput, x: number, z: number, r: number, rng: Random): void {
  out.bare.push({ x, z, r0: 0, r1: r + 0.25 });
  const soil = new THREE.SphereGeometry(r, 28, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const [pos, uv] = [soil.getAttribute('position'), soil.getAttribute('uv') as THREE.BufferAttribute];
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2, pos.getZ(i) / 2);
  b.gravel.geometry(soil.scale(1, 0.24 / r, 1), at(x, G + 0.02, z), 0x4f3a2b);
  const n = Math.round((Math.PI * 2 * r) / 0.31);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const g = new THREE.IcosahedronGeometry(0.16, 1).rotateX(rng.range(0, 6)).rotateZ(rng.range(0, 6)).scale(rng.range(0.7, 1), rng.range(0.5, 0.8), rng.range(0.95, 1.2)).rotateY(-a + rng.range(-0.2, 0.2));
    b.gravel.geometry(g, at(x + Math.cos(a) * (r + 0.06), G + 0.06, z + Math.sin(a) * (r + 0.06)), EDGE[rng.int(0, 3)]!);
  }
  for (const f of flowerRings(r, rng)) out.props.add(f.id, x + f.x, G + 0.02 + 0.24 * Math.sqrt(Math.max(0, 1 - (f.x * f.x + f.z * f.z) / (r * r))) - 0.03, z + f.z, f.rot, f.scale);
}

/** Picnic table with two benches (seats count as bench spots). */
function picnicTable(out: LandmarkOutput, x: number, z: number): void {
  out.props.add('park.picnic', x, G, z, 0);
  solid(out, x - 1, G, z - 0.9, x + 1, G + 0.78, z + 0.9);
}

/** Ice-cream cart with a striped umbrella. */
function iceCreamCart(b: SectorBuilders, out: LandmarkOutput, x: number, z: number): void {
  b.detail.box(x - 0.9, G + 0.35, z - 0.5, x + 0.9, G + 1.1, z + 0.5, 0xfff4e0);
  b.metal.geometry(new THREE.TorusGeometry(0.3, 0.05, 6, 16), at(x - 0.6, G + 0.3, z + 0.52), 0x3a3f45);
  b.metal.geometry(new THREE.TorusGeometry(0.3, 0.05, 6, 16), at(x + 0.6, G + 0.3, z + 0.52), 0x3a3f45);
  b.metal.box(x - 0.03, G + 1.1, z - 0.03, x + 0.03, G + 2.4, z + 0.03, 0x9aa0a8);
  for (let i = 0; i < 8; i++) {
    const cone = new THREE.ConeGeometry(1.3, 0.5, 8, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4);
    b.detail.geometry(cone, at(x, G + 2.55, z), i % 2 === 0 ? 0xff7eb6 : 0xffffff);
  }
  solid(out, x - 0.9, G, z - 0.5, x + 0.9, G + 1.1, z + 0.5);
  out.pois({ kind: 'look', x, y: G, z: z + 1.4, facing: Math.PI });
}

/**
 * The secret: a little ring of mossy standing stones around a flat stone,
 * tucked into a corner of the park. (The glowing crystal on top and the
 * three-jump easter egg live in systems/SaberSecret.)
 */
export function secretStone(b: SectorBuilders, out: LandmarkOutput, x: number, z: number): void {
  out.bare.push({ x, z, r0: 0, r1: 0.95 });
  b.detail.geometry(new THREE.CylinderGeometry(0.75, 0.9, 0.22, 9), at(x, G + 0.11, z), 0x8a8f86);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const h = 0.9 + (i % 3) * 0.25;
    const stone = new THREE.CylinderGeometry(0.16, 0.24, h, 6).rotateZ(Math.sin(i * 2.1) * 0.12);
    b.detail.geometry(stone, at(x + Math.cos(a) * 1.7, G + h / 2, z + Math.sin(a) * 1.7), 0x7d8278);
    b.detail.geometry(new THREE.SphereGeometry(0.17, 7, 5).scale(1, 0.4, 1), at(x + Math.cos(a) * 1.7, G + h, z + Math.sin(a) * 1.7), 0x5f8a3a);
  }
  out.secrets.push({ x, y: G + 0.22, z });
}

/**
 * A neighbourhood park: a looping path with benches, a duck pond, a
 * playground, flower beds, picnic tables, an ice-cream cart and trees.
 * Layout varies per block (mirrored and shuffled by the block's seed).
 * One corner hides a secret stone.
 */
export function buildPark(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, rng: Random): void {
  const { x, z } = k;
  const flip = rng.chance(0.5) ? 1 : -1;
  const sx = x - 25 * flip;
  const sz = z - 26;
  secretStone(b, out, sx, sz);
  paths(b, out, x, z, 17, x - 15 * flip);
  pond(b, out, x + 17 * flip * 0.05, z - 3, rng.range(5.5, 7));
  playground(b, out, x - 15 * flip, z + 18);
  flowerBed(b, out, x + 20 * flip, z + 20, 2.2, rng);
  flowerBed(b, out, x - 22 * flip, z - 20, 1.8, rng);
  picnicTable(out, x + 22 * flip, z - 12);
  picnicTable(out, x + 24 * flip, z - 4);
  // A clipped hedge behind the playground.
  for (let i = 0; i < 6; i++) out.props.add('park.hedge', x - 15 * flip - 5 + i * 2, G, z + 26.4, 0);
  if (rng.chance(0.6)) iceCreamCart(b, out, x + 6 * flip, z + 22);
  // Benches along the path, facing inward toward the pond.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const bx = x + Math.cos(a) * 19.4;
    const bz = z + Math.sin(a) * 19.4;
    out.props.add('city.bench', bx, G, bz, Math.atan2(x - bx, z - bz));
  }
  for (const [px, pz, f] of [[-12, -12, 0], [12, 10, 0], [0, 12, 0]] as const) out.pois({ kind: 'park', x: x + px * flip, y: G, z: z + pz, facing: f });
  // Trees around the edge, clear of the paths and the playground.
  for (let i = 0; i < 26; i++) {
    const tx = x + rng.range(-IN + 2, IN - 2);
    const tz = z + rng.range(-IN + 2, IN - 2);
    const r = Math.hypot(tx - x, tz - z);
    if (Math.abs(r - 17) < 3.5 || r < 10 || Math.abs(tx - x) < 2.5 || Math.abs(tz - z) < 2.5) continue;
    if (Math.abs(tx - (x - 15 * flip)) < 9 && Math.abs(tz - (z + 18)) < 8) continue;
    if (Math.hypot(tx - sx, tz - sz) < 3.5) continue;
    out.props.add('city.tree', tx, G, tz, rng.range(0, 6), rng.range(1, 1.6));
  }
}
