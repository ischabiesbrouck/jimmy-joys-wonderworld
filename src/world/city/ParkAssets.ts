import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { Random } from '../../core/Random';
import { FIN, type Finish, GRAIN } from '../../render/Finish';
import { LEAF, LeafSheets, leafMaterial } from '../../render/Foliage';
import { Parts } from '../../render/Parts';

/** What stands in parks and gardens: a playground, picnic tables, flowers, hedges, reeds and water lilies. */

const POST: Finish = [0x8a6240, 0.7, 0, GRAIN.y];
const PLANK: Finish = [0xa87a4e, 0.66, 0, GRAIN.x];
const PLANK_DARK: Finish = [0x8f6540, 0.68, 0, GRAIN.x];
const BEAM: Finish = [0x94683f, 0.7, 0, GRAIN.z];
const ZINC: Finish = [0x9aa1a7, 0.42, 0.75];
const RED: Finish = [0xc93a30, 0.38, 0.05];
const YELLOW: Finish = [0xe8b524, 0.38, 0.05];
const BLUE: Finish = [0x2f6fb8, 0.4, 0.05];
const GREEN: Finish = [0x4f9a48, 0.4, 0.05];
const SAND: Finish = [0xe2cd98, 0.95, 0, GRAIN.stone];

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** A bent tube through points. */
function pipe(p: Parts, f: Finish, points: THREE.Vector3[], r: number, segments = 14, sides = 8): void {
  p.fin(f, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, r, sides));
}

/** Slide on a tower, swings, sandbox, seesaw and a spring duck (on a 14 × 12 m floor; solids are in Parks.ts). */
function playground(p: Parts): void {
  // The tower: four round posts, a deck, railings with a porthole, and a shingled roof.
  const [tx, tz] = [2.8, -4.2];
  for (const [dx, dz] of [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.78], [0.78, 0.78]] as const) {
    p.fin(POST, new THREE.CylinderGeometry(0.075, 0.085, 3.75, 12), [tx + dx, 1.875, tz + dz]);
    p.fin(ZINC, new THREE.CylinderGeometry(0.095, 0.1, 0.12, 12), [tx + dx, 0.06, tz + dz]);
  }
  for (let k = 0; k < 9; k++) p.soft(k & 1 ? PLANK : PLANK_DARK, 1.6, 0.05, 0.165, 0.01, [tx, 2.175, tz - 0.72 + k * 0.18]);
  for (const s of [-1, 1]) p.box(BEAM, 0.09, 0.14, 1.56, [tx + s * 0.7, 2.08, tz]);
  for (const s of [-1, 1]) {
    const panel = new THREE.Shape([new THREE.Vector2(-0.7, 0), new THREE.Vector2(0.7, 0), new THREE.Vector2(0.7, 0.72), new THREE.Vector2(-0.7, 0.72)]);
    panel.holes.push(new THREE.Path().absarc(0, 0.38, 0.2, 0, Math.PI * 2));
    p.fin(s > 0 ? BLUE : GREEN, new THREE.ExtrudeGeometry(panel, { depth: 0.03, bevelEnabled: false, curveSegments: 16 }), [tx + s * 0.78 - 0.015, 2.26, tz, 0, Math.PI / 2]);
    p.fin(ZINC, new THREE.TorusGeometry(0.2, 0.018, 6, 24).rotateY(Math.PI / 2), [tx + s * 0.78, 2.64, tz]);
  }
  for (const s of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const y = 3.62 + k * 0.17;
      const x = 1.08 - k * 0.19;
      p.box(k & 1 ? [0xa8342c, 0.62, 0, GRAIN.z] : [0xb93d33, 0.62, 0, GRAIN.z], 0.27, 0.03, 2.1, [tx + s * x, y, tz, 0, 0, -s * 0.73]);
    }
  }
  p.box([0xa8342c, 0.6, 0], 0.16, 0.05, 2.14, [tx, 4.62, tz]);
  for (const s of [-1, 1]) {
    const gable = new THREE.Shape([new THREE.Vector2(-0.9, 0), new THREE.Vector2(0.9, 0), new THREE.Vector2(0, 0.82)]);
    p.fin(YELLOW, new THREE.ExtrudeGeometry(gable, { depth: 0.03, bevelEnabled: false }), [tx, 3.7, tz + s * 0.78]);
  }
  // Ladder at the back; ropes to climb on one side.
  for (const s of [-1, 1]) p.tube(ZINC, v(tx + s * 0.28, 0, tz - 1.25), v(tx + s * 0.28, 3.05, tz - 0.82), 0.022);
  for (let k = 0; k < 7; k++) p.tube(k & 1 ? YELLOW : RED, v(tx - 0.28, 0.3 + k * 0.3, tz - 1.21 + k * 0.042), v(tx + 0.28, 0.3 + k * 0.3, tz - 1.21 + k * 0.042), 0.02);
  // The slide: a steel trough with coloured sides, flattening out at the foot.
  const run = new THREE.CubicBezierCurve3(v(0, 2.2, 0.78), v(0, 2.12, 1.4), v(0, 0.36, 3.6), v(0, 0.34, 5.1));
  const n = 18;
  const [pos, idx]: [number[], number[]] = [[], []];
  for (let k = 0; k <= n; k++) {
    const c = run.getPoint(k / n);
    for (let j = 0; j <= 6; j++) {
      const a = (j / 6 - 0.5) * 2;
      pos.push(tx + a * 0.27, c.y + Math.abs(a) ** 4 * 0.05, tz + c.z);
      if (k < n && j < 6) {
        const o = k * 7 + j;
        idx.push(o, o + 7, o + 1, o + 1, o + 7, o + 8);
      }
    }
  }
  const trough = new THREE.BufferGeometry();
  trough.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  trough.setIndex(idx);
  trough.computeVertexNormals();
  const under = trough.clone();
  under.setIndex([...idx].reverse());
  under.computeVertexNormals();
  p.fin([0xc3c8cc, 0.24, 0.85], trough);
  p.fin(ZINC, under, [0, -0.02, 0]);
  for (const s of [-1, 1]) {
    for (const [lift, r] of [[0.14, 0.035], [0.06, 0.03]] as const) {
      pipe(p, YELLOW, Array.from({ length: 10 }, (_, k) => run.getPoint(k / 9).add(v(tx + s * 0.29, lift, tz))), r, 24);
    }
    p.tube(ZINC, v(tx + s * 0.25, 0, tz + 4.75), v(tx + s * 0.25, 0.34, tz + 4.75), 0.025);
    p.tube(ZINC, v(tx + s * 0.25, 0, tz + 2.7), v(tx + s * 0.25, 1.12, tz + 2.7), 0.025);
    pipe(p, RED, [v(tx + s * 0.32, 2.2, tz + 0.78), v(tx + s * 0.32, 2.95, tz + 0.8), v(tx + s * 0.32, 2.9, tz + 1.2), v(tx + s * 0.31, 2.2, tz + 1.35)], 0.022);
  }

  // Swings: splayed legs, a bar, chains, rubber seats.
  const sz = 4;
  for (const x of [-6, -1.5]) {
    for (const s of [-1, 1]) {
      p.tube(RED, v(x, 2.55, sz), v(x, 0, sz + s * 0.95), 0.05, 12);
      p.fin(ZINC, new THREE.CylinderGeometry(0.09, 0.1, 0.05, 12), [x, 0.025, sz + s * 0.95]);
    }
    p.tube(RED, v(x, 1.1, sz - 0.54), v(x, 1.1, sz + 0.54), 0.03);
    p.fin(RED, new THREE.SphereGeometry(0.085, 12, 8), [x, 2.55, sz]);
  }
  p.tube(ZINC, v(-6, 2.55, sz), v(-1.5, 2.55, sz), 0.05, 12);
  for (const x of [-4.8, -2.8]) {
    for (const s of [-1, 1]) {
      p.fin(ZINC, new THREE.TorusGeometry(0.055, 0.014, 6, 14).rotateY(Math.PI / 2), [x + s * 0.24, 2.55, sz]);
      for (let k = 0; k < 24; k++) p.fin(ZINC, new THREE.TorusGeometry(0.018, 0.005, 4, 8).scale(0.75, 1.5, 1), [x + s * 0.24, 2.47 - k * 0.0785, sz, 0, k & 1 ? Math.PI / 2 : 0]);
    }
    pipe(p, [0x1f2225, 0.8, 0], [v(x - 0.25, 0.66, sz), v(x - 0.16, 0.565, sz), v(x + 0.16, 0.565, sz), v(x + 0.25, 0.66, sz)], 0.02, 10, 6);
    p.soft([0x1f2225, 0.8, 0], 0.4, 0.03, 0.17, 0.012, [x, 0.57, sz]);
  }

  // Sandbox: beams with seats on the corners, raked sand, a castle, a bucket and a spade.
  const [bx, bz] = [-4.75, -3.75];
  for (const s of [-1, 1]) {
    p.soft(PLANK, 3.5, 0.3, 0.12, 0.02, [bx, 0.15, bz + s * 1.69]);
    p.soft(BEAM, 0.12, 0.3, 3.5, 0.02, [bx + s * 1.69, 0.15, bz]);
    for (const t of [-1, 1]) p.fin(PLANK, new THREE.CylinderGeometry(0.42, 0.42, 0.045, 3).rotateY(Math.atan2(s, t) + Math.PI), [bx + s * 1.44, 0.32, bz + t * 1.44]);
  }
  const sand = new THREE.PlaneGeometry(3.3, 3.3, 16, 16).rotateX(-Math.PI / 2);
  const sp = sand.getAttribute('position');
  for (let i = 0; i < sp.count; i++) {
    const [x, z] = [sp.getX(i), sp.getZ(i)];
    sp.setY(i, 0.19 + Math.sin(x * 2.1 + z) * 0.025 + Math.sin(z * 3.3 - x) * 0.02 + 0.16 * Math.exp(-((x - 0.7) ** 2 + (z - 0.5) ** 2) * 2.4));
  }
  sand.computeVertexNormals();
  p.fin(SAND, sand, [bx, 0, bz]);
  for (const [x, z, h] of [[0.7, 0.5, 0.26], [0.5, 0.68, 0.17], [0.92, 0.62, 0.17], [0.72, 0.24, 0.17]] as const) {
    p.fin(SAND, new THREE.CylinderGeometry(0.085, 0.11, h, 14), [bx + x, 0.3 + h / 2, bz + z]);
    for (let k = 0; k < 4; k++) p.fin(SAND, new THREE.BoxGeometry(0.035, 0.035, 0.035), [bx + x + Math.cos(k * 1.571) * 0.065, 0.31 + h, bz + z + Math.sin(k * 1.571) * 0.065]);
  }
  p.fin(RED, new THREE.CylinderGeometry(0.12, 0.09, 0.2, 16, 1, true), [bx - 0.6, 0.3, bz - 0.4, 0.25]);
  p.fin(SAND, new THREE.CircleGeometry(0.11, 16).rotateX(-Math.PI / 2), [bx - 0.6, 0.36, bz - 0.38, 0.25]);
  p.fin(FIN.white, new THREE.TorusGeometry(0.12, 0.007, 5, 16, Math.PI), [bx - 0.6, 0.39, bz - 0.37, 0.6]);
  p.tube(BLUE, v(bx - 0.1, 0.23, bz - 0.8), v(bx + 0.18, 0.27, bz - 0.62), 0.013);
  p.fin(BLUE, new THREE.SphereGeometry(0.07, 10, 6).scale(1.3, 0.25, 0.9), [bx + 0.24, 0.265, bz - 0.58, 0, -0.55]);

  // Seesaw: a beam on a steel stand, seats and handles at the ends, tyres to land on.
  const [wx, wz] = [4.7, 3.5];
  const tilt = 0.13;
  p.fin(GREEN, new THREE.BoxGeometry(0.14, 0.1, 3.9), [wx, 0.58, wz, tilt]);
  for (const s of [-1, 1]) {
    p.tube(ZINC, v(wx + s * 0.22, 0, wz), v(wx + s * 0.1, 0.56, wz), 0.035);
    const end = (d: number, h: number): THREE.Vector3 => v(wx, 0.58 - Math.sin(tilt) * s * d + h, wz + Math.cos(tilt) * s * d);
    const [seat, bar] = [end(1.75, 0.075), end(1.35, 0)];
    p.soft(s > 0 ? RED : BLUE, 0.28, 0.05, 0.34, 0.02, [seat.x, seat.y, seat.z, tilt]);
    pipe(p, ZINC, [v(bar.x - 0.17, bar.y + 0.34, bar.z), v(bar.x - 0.1, bar.y + 0.36, bar.z), v(bar.x, bar.y + 0.05, bar.z), v(bar.x + 0.1, bar.y + 0.36, bar.z), v(bar.x + 0.17, bar.y + 0.34, bar.z)], 0.016, 22);
    p.fin(FIN.tyre, new THREE.TorusGeometry(0.2, 0.075, 8, 20), [wx, 0.03, wz + s * 1.8]);
  }
  p.tube(ZINC, v(wx - 0.13, 0.56, wz), v(wx + 0.13, 0.56, wz), 0.045, 12);

  // The duck on a spring.
  const [dx, dz] = [1.2, 2];
  p.fin(ZINC, new THREE.CylinderGeometry(0.2, 0.22, 0.03, 18), [dx, 0.015, dz]);
  const coil = Array.from({ length: 49 }, (_, k) => v(dx + Math.cos(k * 0.785) * 0.085, 0.03 + k * 0.0088, dz + Math.sin(k * 0.785) * 0.085));
  pipe(p, [0x23272b, 0.4, 0.6], coil, 0.014, 150, 6);
  const duck = new THREE.Shape();
  duck.moveTo(-0.5, 0.42);
  duck.bezierCurveTo(-0.48, 0.1, -0.25, 0, 0.02, 0);
  duck.bezierCurveTo(0.36, 0, 0.46, 0.2, 0.36, 0.42);
  duck.bezierCurveTo(0.3, 0.52, 0.52, 0.56, 0.48, 0.76);
  duck.bezierCurveTo(0.44, 0.96, 0.14, 0.95, 0.12, 0.74);
  duck.bezierCurveTo(0.11, 0.6, 0.14, 0.46, -0.04, 0.42);
  duck.bezierCurveTo(-0.2, 0.38, -0.32, 0.34, -0.5, 0.42);
  for (const s of [-1, 1]) {
    p.fin(YELLOW, new THREE.ExtrudeGeometry(duck, { depth: 0.022, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 14 }), [dx + s * 0.13 - 0.011, 0.5, dz, 0, -Math.PI / 2]);
    p.fin(FIN.black, new THREE.SphereGeometry(0.028, 10, 8).scale(0.5, 1, 1), [dx + s * 0.155, 1.31, dz + 0.34]);
    p.fin([0xe0741c, 0.45, 0], new THREE.ConeGeometry(0.05, 0.16, 8).rotateX(Math.PI / 2), [dx + s * 0.13, 1.23, dz + 0.55]);
    p.fin([0xd9a21a, 0.4, 0], new THREE.SphereGeometry(0.14, 12, 8).scale(0.15, 0.7, 1.3), [dx + s * 0.155, 0.72, dz - 0.08]);
    p.tube(ZINC, v(dx + s * 0.13, 1.02, dz + 0.2), v(dx + s * 0.32, 1.04, dz + 0.18), 0.016);
    p.tube(ZINC, v(dx + s * 0.13, 0.6, dz + 0.1), v(dx + s * 0.32, 0.6, dz + 0.1), 0.018);
  }
  p.soft(RED, 0.26, 0.045, 0.32, 0.018, [dx, 0.91, dz - 0.14]);
}

/** A picnic table: planks on splayed legs, bolted, with a bench on either side (along x). */
function picnic(p: Parts): void {
  for (let k = 0; k < 6; k++) p.soft(k & 1 ? PLANK : PLANK_DARK, 2 - (k % 3) * 0.008, 0.042, 0.14, 0.008, [(k % 2) * 0.004, 0.755, -0.37 + k * 0.148]);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 2; k++) p.soft(k ? PLANK : PLANK_DARK, 2, 0.042, 0.14, 0.008, [0, 0.45, s * (0.68 + k * 0.15)]);
    const x = s * 0.72;
    p.soft(BEAM, 0.045, 0.095, 0.82, 0.008, [x, 0.688, 0]);
    p.soft(BEAM, 0.045, 0.095, 1.72, 0.008, [x + s * 0.046, 0.382, 0]);
    for (const t of [-1, 1]) {
      p.soft([0x94683f, 0.7, 0, GRAIN.y], 0.045, 0.84, 0.095, 0.008, [x, 0.37, t * 0.5, -t * 0.46]);
      for (const [y, z] of [[0.688, 0.35], [0.382, 0.5]] as const) p.fin(ZINC, new THREE.CylinderGeometry(0.016, 0.016, 0.012, 6).rotateZ(Math.PI / 2), [x + s * (y > 0.5 ? 0.026 : 0.072), y, t * z]);
    }
    p.soft(PLANK_DARK, 0.7, 0.045, 0.08, 0.008, [x - s * 0.3, 0.53, 0, 0, 0, s * 0.62]);
    for (let k = 0; k < 6; k++) for (const o of [-0.03, 0.03]) p.fin(ZINC, new THREE.CylinderGeometry(0.007, 0.007, 0.004, 6), [x, 0.777, -0.37 + k * 0.148 + o]);
  }
}

/** One blade or petal: a folded strip from `from`, bending toward `to`. */
function leaf(p: Parts, f: Finish, foot: THREE.Vector3, dir: number, length: number, width: number, arch: number): void {
  const [c, s] = [Math.cos(dir), Math.sin(dir)];
  const [pos, idx]: [number[], number[]] = [[], []];
  const n = 3;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const out = length * arch * t * t;
    const y = length * (t - 0.28 * arch * t * t);
    const w = width * Math.sin(Math.PI * Math.min(0.97, 0.18 + t * 0.8));
    for (const e of [-1, 0, 1]) pos.push(foot.x + c * (out - Math.abs(e) * -w * 0.25) - s * e * w, foot.y + y, foot.z + s * (out - Math.abs(e) * -w * 0.25) + c * e * w);
    if (k < n) for (const j of [0, 1]) idx.push(k * 3 + j, k * 3 + j + 1, k * 3 + j + 3, k * 3 + j + 1, k * 3 + j + 4, k * 3 + j + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Seen from both sides.
  g.setIndex([...idx, ...[...idx].reverse()]);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => [-c * 0.5, 0.86, -s * 0.5][i % 3]!), 3));
  p.fin(f, g);
}

const STEM: Finish = [0x557f35, 0.7, 0];
const LEAFY: Finish = [0x4a7a3a, 0.62, 0];

/** A clump of plants about 40 cm across. */
function tulips(color: number): (p: Parts) => void {
  return (p) => {
    const rng = new Random(color);
    const petals: Finish = [color, 0.5, 0];
    const cup = new THREE.LatheGeometry([[0.004, 0], [0.026, 0.008], [0.036, 0.03], [0.033, 0.056], [0.022, 0.076]].map(([r, y]) => new THREE.Vector2(r, y)), 6);
    for (let k = 0; k < 6; k++) {
      const a = k * 2.4;
      const r = 0.05 + 0.13 * Math.sqrt(k / 6);
      const at = v(Math.cos(a) * r, 0, Math.sin(a) * r);
      const h = rng.range(0.27, 0.38);
      const top = v(at.x + rng.range(-0.025, 0.025), h, at.z + rng.range(-0.025, 0.025));
      p.tube(STEM, at, top, 0.0065, 5);
      p.fin(petals, cup.clone(), [top.x, h - 0.004, top.z, rng.range(-0.15, 0.15), a]);
      for (const s of [0, 2.6]) leaf(p, LEAFY, at, a + s + rng.range(-0.3, 0.3), rng.range(0.2, 0.28), 0.02, rng.range(0.4, 0.8));
    }
    cup.dispose();
  };
}

function lavender(p: Parts): void {
  const rng = new Random(12);
  for (let k = 0; k < 18; k++) {
    const a = k * 2.4;
    const r = 0.17 * Math.sqrt(k / 18);
    const out = 0.35 * (r / 0.17);
    const h = rng.range(0.3, 0.42);
    const foot = v(Math.cos(a) * r * 0.5, 0, Math.sin(a) * r * 0.5);
    const tip = v(foot.x + Math.cos(a) * out * h * 0.6, h, foot.z + Math.sin(a) * out * h * 0.6);
    p.tube([0x7d9170, 0.75, 0], foot, tip, 0.004, 4);
    const dir = tip.clone().sub(foot).normalize();
    for (let j = 0; j < 4; j++) {
      const at = tip.clone().addScaledVector(dir, -0.012 * j * 1.9);
      p.fin([j & 1 ? 0x7a62b8 : 0x8d76c9, 0.7, 0], new THREE.OctahedronGeometry(0.0125 - Math.abs(j - 1.6) * 0.0015, 0), [at.x, at.y, at.z, 0, j]);
    }
    if (k % 2 === 0) leaf(p, [0x8a9c80, 0.75, 0], foot, a, rng.range(0.14, 0.2), 0.008, 0.7);
  }
}

/** Marigolds, begonias: round heads over a cushion of leaves. */
function cushion(color: number, heart: number): (p: Parts) => void {
  return (p) => {
    const rng = new Random(color);
    for (let k = 0; k < 11; k++) leaf(p, [k & 1 ? 0x3f6f30 : 0x4f8038, 0.65, 0], v(0, 0.01, 0), k * 2.4, rng.range(0.13, 0.21), 0.026, 1.1);
    for (let k = 0; k < 8; k++) {
      const a = k * 2.4 + 0.4;
      const r = 0.16 * Math.sqrt((k + 0.4) / 8);
      const h = 0.21 - r * 0.45 + rng.range(-0.015, 0.02);
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      for (const [size, lift, n] of [[0.045, 0, 8], [0.028, 0.009, 5]] as const) {
        for (let j = 0; j < n; j++) {
          const b = (j / n) * Math.PI * 2 + lift * 60;
          p.fin([color, 0.6, 0], new THREE.CircleGeometry(size * 0.4, 4).rotateX(-Math.PI / 2 + 0.3), [x + Math.sin(b) * size * 0.64, h + lift, z + Math.cos(b) * size * 0.64, 0, b]);
        }
      }
      p.fin([heart, 0.7, 0], new THREE.SphereGeometry(0.012, 6, 4), [x, h + 0.013, z]);
    }
  };
}

/** A clump from further off: a tuft of green under a few dabs of colour. */
function dabs(color: number, height: number, green: number): (p: Parts) => void {
  return (p) => {
    p.fin([green, 0.8, 0], new THREE.ConeGeometry(0.17, height * 0.8, 5, 1, true).rotateX(Math.PI), [0, height * 0.4, 0]);
    for (let k = 0; k < 5; k++) {
      const a = k * 2.4;
      const r = 0.15 * Math.sqrt((k + 0.3) / 5);
      p.fin([color, 0.6, 0], new THREE.OctahedronGeometry(0.052, 0).scale(1, 0.8, 1), [Math.cos(a) * r, height * (0.9 + (k % 2) * 0.12), Math.sin(a) * r]);
    }
  };
}

/** Two metres of clipped hedge (along x). */
function hedge(p: Parts, near: boolean): void {
  const rng = new Random(44);
  const [deep, mid, top] = [0x1f3a19, 0x44752f, 0x7ba548].map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];
  const [L, H, W] = [2, 0.82, 0.66];
  const tint = (at: THREE.Vector3, out: THREE.Color): THREE.Color => {
    const light = THREE.MathUtils.clamp(at.y / H, 0, 1);
    return light < 0.6 ? out.copy(deep).lerp(mid, light / 0.6) : out.copy(mid).lerp(top, (light - 0.6) / 0.4);
  };
  const sheets = new LeafSheets();
  sheets.solid(new THREE.BoxGeometry(L, H * 0.92, W * 0.84, 4, 2, 1), v(0, H * 0.46, 0), (at, out) => tint(at, out).lerp(deep, 0.35));
  const count = near ? 150 : 46;
  const size = near ? 0.3 : 0.5;
  for (let k = 0; k < count; k++) {
    // On the top and the two long sides, standing out a little.
    const face = k % 5 < 2 ? 0 : k % 5 < 4 ? (k & 1 ? 1 : -1) : k & 2 ? 2 : -2;
    const n = face === 0 ? v(0, 1, 0) : Math.abs(face) === 1 ? v(0, 0, face) : v(Math.sign(face), 0, 0);
    const at = face === 0
      ? v(rng.range(-L / 2, L / 2), H * 0.93, rng.range(-W / 2, W / 2) * 0.86)
      : Math.abs(face) === 1 ? v(rng.range(-L / 2, L / 2), rng.range(0.06, H * 0.94), (face * W * 0.84) / 2) : v((Math.sign(face) * L) / 2, rng.range(0.06, H * 0.94), rng.range(-W / 2, W / 2) * 0.8);
    const right = v(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).cross(n).normalize();
    const up = n.clone().cross(right).addScaledVector(n, rng.range(0.15, 0.55)).normalize();
    const s2 = size * rng.range(0.8, 1.2);
    const foot = at.clone().addScaledVector(up, -s2 / 2).addScaledVector(n, 0.03);
    sheets.sheet(LEAF.small, 1, 1, (s, t) => foot.clone().addScaledVector(right, (s * s2) / 2).addScaledVector(up, t * s2), (_, out) => out.copy(n).addScaledVector(up, 0.25), tint);
  }
  p.add(leafMaterial(p.a), sheets.build());
}

/** Reeds and bulrushes at the water's edge. */
function reeds(p: Parts): void {
  const rng = new Random(5);
  for (let k = 0; k < 22; k++) {
    const a = k * 2.4;
    const r = 0.3 * Math.sqrt(k / 22);
    leaf(p, [k % 3 ? 0x5f8a3c : 0x86a04c, 0.68, 0], v(Math.cos(a) * r, -0.15, Math.sin(a) * r), a + rng.range(-0.6, 0.6), rng.range(0.7, 1.25), 0.014, rng.range(0.12, 0.45));
  }
  for (let k = 0; k < 4; k++) {
    const [x, z] = [rng.range(-0.2, 0.2), rng.range(-0.2, 0.2)];
    const h = rng.range(1.05, 1.35);
    p.tube(STEM, v(x, -0.15, z), v(x, h, z), 0.007, 5);
    p.fin([0x5a3a22, 0.95, 0], new THREE.CapsuleGeometry(0.02, 0.11, 4, 8), [x, h - 0.05, z]);
    p.tube([0xb39a62, 0.8, 0], v(x, h, z), v(x, h + 0.09, z), 0.004, 4);
  }
}

/** Lily pads with their notch, and one flower. */
function lilies(p: Parts): void {
  const rng = new Random(8);
  for (let k = 0; k < 6; k++) {
    const a = k * 2.4;
    const r = 0.62 * Math.sqrt(k / 6);
    const s = rng.range(0.15, 0.24);
    p.fin([k & 1 ? 0x4c8440 : 0x5f9748, 0.42, 0], new THREE.CylinderGeometry(s, s * 0.96, 0.012, 20, 1, false, 0.2, Math.PI * 2 - 0.45), [Math.cos(a) * r, 0.012 + (k % 3) * 0.003, Math.sin(a) * r, 0, a]);
  }
  for (const [n, len, tilt] of [[9, 0.12, 0.5], [7, 0.1, 0.95], [5, 0.07, 1.25]] as const) {
    for (let j = 0; j < n; j++) p.fin([tilt < 0.6 ? 0xf0b6cc : 0xfbe6ee, 0.5, 0], new THREE.SphereGeometry(len / 2, 8, 6).scale(0.34, 0.16, 1).translate(0, 0, len / 2).rotateX(-tilt), [0.12, 0.03, 0.05, 0, (j / n) * Math.PI * 2 + tilt]);
  }
  p.fin([0xf0c23a, 0.6, 0], new THREE.SphereGeometry(0.02, 8, 6), [0.12, 0.075, 0.05]);
}

const BUILDERS: Record<string, (p: Parts) => void> = {
  'park.playground': playground,
  'park.picnic': picnic,
  'park.hedge': (p) => hedge(p, true),
  'park.hedge#lod': (p) => hedge(p, false),
  'park.reeds': reeds,
  'park.lilies': lilies,
  'park.tulip.red': tulips(0xc8262a),
  'park.tulip.yellow': tulips(0xf0bd22),
  'park.tulip.pink': tulips(0xe0789c),
  'park.lavender': lavender,
  'park.marigold': cushion(0xec8a1c, 0xb35a10),
  'park.begonia': cushion(0xf2eef0, 0xf0c23a),
  'park.tulip.red#lod': dabs(0xc8262a, 0.32, 0x4a7a3a),
  'park.tulip.yellow#lod': dabs(0xf0bd22, 0.32, 0x4a7a3a),
  'park.tulip.pink#lod': dabs(0xe0789c, 0.32, 0x4a7a3a),
  'park.lavender#lod': dabs(0x8068be, 0.33, 0x7d9170),
  'park.marigold#lod': dabs(0xec8a1c, 0.18, 0x477434),
  'park.begonia#lod': dabs(0xf2eef0, 0.18, 0x477434),
};

export function registerParkAssets(assets: AssetRegistry): void {
  for (const [id, build] of Object.entries(BUILDERS)) {
    assets.register(id, (a) => {
      const p = new Parts(a);
      build(p);
      return p.build(new THREE.Group());
    });
  }
}

/** Where the flowers of a round bed go: rings of one kind each, tallest in the middle. */
export function flowerRings(radius: number, rng: Random): Array<{ id: string; x: number; z: number; rot: number; scale: number }> {
  const out: Array<{ id: string; x: number; z: number; rot: number; scale: number }> = [];
  const tall = ['park.tulip.red', 'park.tulip.yellow', 'park.tulip.pink', 'park.lavender'];
  const low = ['park.marigold', 'park.begonia'];
  const first = rng.int(0, 3);
  const edge = rng.int(0, 1);
  const rings = Math.max(1, Math.floor((radius - 0.15) / 0.36));
  for (let k = 0; k <= rings; k++) {
    const r = k * ((radius - 0.22) / rings);
    const n = k === 0 ? 1 : Math.round((Math.PI * 2 * r) / 0.36);
    const id = k === rings ? low[edge]! : tall[(first + Math.floor(k / 2)) % tall.length]!;
    for (let j = 0; j < n; j++) {
      const a = ((j + rng.range(-0.18, 0.18)) / n) * Math.PI * 2;
      out.push({ id, x: Math.cos(a) * r, z: Math.sin(a) * r, rot: rng.range(0, Math.PI * 2), scale: rng.range(1.05, 1.35) });
    }
  }
  return out;
}
