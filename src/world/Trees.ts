import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import { Random } from '../core/Random';
import { type BarkKind, LEAF, LeafSheets, barkMaterial, bough, leafMaterial } from '../render/Foliage';
import { Parts } from '../render/Parts';
import { blob } from './Shapes';

/** Trees and shrubs, near (`high`) and far (`low`). Origin at the foot of the trunk. */
export type Detail = 'high' | 'low';

type V3 = readonly [number, number, number];
type Path = ReadonlyArray<readonly [number, number, number, number]>;

const UP = new THREE.Vector3(0, 1, 0);

/** Greens from the shady inside to the sunlit outside of a crown. */
export type Greens = readonly [deep: number, mid: number, top: number];
export const GREENS = {
  oak: [0x24401c, 0x5b8a34, 0x9cbc4e],
  plane: [0x2a4a20, 0x679a3a, 0xa9c858],
  birch: [0x47662a, 0x8fb545, 0xc6d868],
  fir: [0x15301f, 0x37663f, 0x6f9a5c],
  jungle: [0x123a1c, 0x2f8038, 0x74b548],
  palm: [0x2f5a22, 0x64a03c, 0xabc85a],
  bush: [0x2a4c20, 0x5f9438, 0x9cc152],
} as const satisfies Record<string, Greens>;

interface Clump {
  at: THREE.Vector3;
  r: number;
}

interface CrownSpec {
  at: V3;
  /** Half width and half height of the whole crown. */
  size: readonly [number, number];
  clumps: number;
  /** Leaf sheets per clump, and how big they are. */
  sheets: number;
  sheet: number;
  greens: Greens;
  cell?: (typeof LEAF)[keyof typeof LEAF];
  seed: number;
  /** Lowest clump: −1 bottom … 1 top. */
  low?: number;
  /** Twigs hang down (birch). */
  hang?: number;
}

/** A crown of leafy twigs in clumps round a shady core. Returns the clumps, so boughs can grow toward them. */
function crown(p: Parts, spec: CrownSpec, d: Detail): Clump[] {
  const rng = new Random(spec.seed);
  const near = d === 'high';
  const centre = new THREE.Vector3(...spec.at);
  const [rx, ry] = spec.size;
  const low = spec.low ?? -0.55;
  const n = near ? spec.clumps : Math.max(3, Math.round(spec.clumps * 0.5));
  const clumps: Clump[] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * (1 - low);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * 2.399963 + spec.seed;
    const size = Math.min(rx, ry) * rng.range(0.44, 0.6) * (near ? 1 : 1.25);
    clumps.push({ at: new THREE.Vector3(Math.cos(a) * r * (rx - size * 0.7), y * (ry - size * 0.6), Math.sin(a) * r * (rx - size * 0.7)).add(centre), r: size });
  }
  const [deep, mid, top] = spec.greens.map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];
  const q = new THREE.Vector3();
  /** Light by how far out and how high in the crown a leaf is. */
  const tint = (pt: THREE.Vector3, out: THREE.Color): THREE.Color => {
    q.copy(pt).sub(centre);
    q.set(q.x / rx, q.y / ry, q.z / rx);
    const light = THREE.MathUtils.clamp(q.length() * 0.75 + q.y * 0.3 - 0.12, 0, 1);
    return light < 0.55 ? out.copy(deep).lerp(mid, light / 0.55) : out.copy(mid).lerp(top, (light - 0.55) / 0.45);
  };
  const sheets = new LeafSheets();
  const cell = spec.cell ?? LEAF.broad;
  sheets.solid(blob(Math.min(rx, ry) * 0.56, 1, 0.3, spec.seed), centre, (_, out) => out.copy(deep).multiplyScalar(0.85));
  const [dir, right, up, face] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const c of clumps) {
    sheets.solid(blob(c.r * (near ? 0.55 : 0.75), near ? 1 : 0, 0.35, spec.seed + c.r * 9), c.at, (pt, out) => tint(pt, out).lerp(deep, 0.45));
    const outward = c.at.clone().sub(centre).normalize();
    const count = near ? spec.sheets : Math.max(6, Math.round(spec.sheets * 0.42));
    for (let k = 0; k < count; k++) {
      // Spread over the clump, mostly on the side that shows.
      const y = 1 - ((k + 0.5) / count) * 1.85;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = k * 2.399963 + rng.range(0, 1);
      dir.set(Math.cos(a) * r, y, Math.sin(a) * r).addScaledVector(outward, 0.55).normalize();
      // The twig grows outward, its flat side partly turned to the viewer.
      up.copy(dir).addScaledVector(UP, rng.range(-0.1, 0.5) - (spec.hang ?? 0)).normalize();
      face.set(rng.range(-1, 1), rng.range(-0.4, 1), rng.range(-1, 1)).addScaledVector(dir, 0.5);
      right.crossVectors(face, up).normalize();
      face.crossVectors(right, up).normalize();
      const size = spec.sheet * rng.range(0.8, 1.2) * (near ? 1 : 1.45);
      const foot = c.at.clone().addScaledVector(dir, c.r * 0.72).addScaledVector(up, -size * 0.42);
      const bend = rng.range(-0.25, 0.25) * size;
      const [ru, uu, fu] = [right.clone(), up.clone(), face.clone()];
      sheets.sheet(
        cell, 1, near ? 2 : 1,
        (s, t) => foot.clone().addScaledVector(ru, (s * size) / 2).addScaledVector(uu, t * size).addScaledVector(fu, bend * Math.sin(Math.PI * t)),
        (pt, out) => out.copy(pt).sub(centre).normalize().multiplyScalar(0.9).add(q.copy(pt).sub(c.at).normalize().multiplyScalar(0.6)).addScaledVector(UP, 0.25),
        tint,
      );
    }
  }
  p.add(leafMaterial(p.a), sheets.build());
  return clumps;
}

function trunk(p: Parts, kind: BarkKind, color: number, path: Path, d: Detail, flare = 0.5): void {
  p.add(barkMaterial(p.a, kind), bough(path, color, d === 'high' ? 12 : 5, d === 'high' ? 10 : 3, d === 'high' ? flare : 0));
}

/** Boughs from the top of the trunk into the clumps. */
function boughs(p: Parts, kind: BarkKind, color: number, from: V3, radius: number, clumps: readonly Clump[], count: number): void {
  for (const { at } of clumps.slice(-count)) {
    const mid = [(from[0] + at.x) / 2, (from[1] + at.y) / 2 - 0.12, (from[2] + at.z) / 2] as const;
    p.add(barkMaterial(p.a, kind), bough([[...from, radius], [...mid, radius * 0.7], [at.x, at.y, at.z, radius * 0.35]], color, 6, 5));
  }
}

function broadTree(p: Parts, d: Detail, o: { height: number; lean: number; radius: number; bark?: BarkKind; color: number; crown: CrownSpec; boughs: number }): void {
  const h = o.height;
  trunk(p, o.bark ?? 'oak', o.color, [[0, -0.05, 0, o.radius], [o.lean * 0.3, h * 0.35, 0, o.radius * 0.78], [o.lean * 0.7, h * 0.7, o.lean * 0.3, o.radius * 0.66], [o.lean, h, 0, o.radius * 0.5]], d);
  const clumps = crown(p, o.crown, d);
  if (d === 'high') boughs(p, o.bark ?? 'oak', o.color, [o.lean * 0.8, h * 0.8, o.lean * 0.2], o.radius * 0.5, clumps, o.boughs);
}

/** A fir: whorls of drooping branches, wide below, over a dark heart. */
function fir(p: Parts, d: Detail, height: number, width: number, from: number): void {
  const near = d === 'high';
  trunk(p, 'oak', 0x8a6248, [[0, -0.05, 0, height * 0.034], [0.02, height * 0.4, 0, height * 0.024], [0, height * 0.97, 0, height * 0.006]], d, 0.4);
  const rng = new Random(31);
  const [deep, mid, top] = GREENS.fir.map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];
  const sheets = new LeafSheets();
  const span = height - from;
  const reachAt = (y: number): number => width * (1 - (y - from) / span) ** 0.85 + 0.1;
  const heart = new THREE.ConeGeometry(width * (near ? 0.42 : 0.6), span * 0.95, near ? 9 : 6, 5).toNonIndexed();
  sheets.solid(heart, new THREE.Vector3(0, from + span * 0.47, 0), (_, out) => out.copy(deep).lerp(mid, 0.25));
  const tint = (pt: THREE.Vector3, out: THREE.Color): THREE.Color => {
    const light = THREE.MathUtils.clamp(Math.hypot(pt.x, pt.z) / Math.max(0.2, reachAt(pt.y)), 0, 1) * 0.85 + ((pt.y - from) / span) * 0.15;
    return light < 0.6 ? out.copy(deep).lerp(mid, light / 0.6) : out.copy(mid).lerp(top, (light - 0.6) / 0.4);
  };
  const levels = near ? 19 : 8;
  for (let l = 0; l < levels; l++) {
    const y = from + (l / levels) ** 0.92 * span * 0.95;
    const reach = reachAt(y) * (near ? 1 : 1.08);
    const count = Math.max(4, Math.round((near ? 9 : 7) * (1 - (l / levels) * 0.45)));
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + l * 1.1 + rng.range(-0.15, 0.15);
      const len = reach * rng.range(0.88, 1.12);
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const wide = Math.max(0.26, len * (near ? 0.46 : 0.6));
      const lift = rng.range(0.05, 0.2) * len;
      const droop = len * rng.range(0.42, 0.58);
      // Folded along the branch like a roof, tip sagging.
      sheets.sheet(
        LEAF.fir, 2, near ? 2 : 1,
        (s, t) => new THREE.Vector3(cx * t * len - cz * s * wide, y + 0.12 + lift * t - droop * t * t - Math.abs(s) * wide * 0.42, cz * t * len + cx * s * wide),
        (pt, out) => out.set(pt.x, Math.hypot(pt.x, pt.z) * 0.55 + 0.25, pt.z),
        tint,
      );
    }
  }
  // The leader.
  for (let k = 0; k < (near ? 3 : 1); k++) {
    const a = (k / 3) * Math.PI;
    sheets.sheet(LEAF.fir, 1, 1, (s, t) => new THREE.Vector3(Math.cos(a) * s * 0.24, height * 0.88 + t * height * 0.15, Math.sin(a) * s * 0.24), (pt, out) => out.set(pt.x, 0.3, pt.z), (_, out) => out.copy(mid));
  }
  p.add(leafMaterial(p.a), sheets.build());
}

/** Arching fronds from one point (palm crowns, ferns). */
function fronds(p: Parts, at: V3, count: number, length: number, width: number, rise: readonly [number, number], droop: number, greens: Greens, d: Detail, seed = 5): void {
  const rng = new Random(seed);
  const [deep, mid, top] = greens.map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];
  const sheets = new LeafSheets();
  for (let k = 0; k < count; k++) {
    const a = k * 2.399963 + rng.range(-0.1, 0.1);
    const age = k / Math.max(1, count - 1);
    const up = THREE.MathUtils.lerp(rise[1], rise[0], age);
    const len = length * rng.range(0.85, 1.1);
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const fall = droop * rng.range(0.85, 1.2);
    const dir = Math.cos(up);
    sheets.sheet(
      LEAF.frond, 2, d === 'high' ? 6 : 3,
      (s, t) => {
        const out = len * (dir * t - 0.12 * t * t);
        return new THREE.Vector3(at[0] + cx * out - cz * s * width, at[1] + len * Math.sin(up) * t - fall * t * t - Math.abs(s) * width * (0.35 + t * 0.3), at[2] + cz * out + cx * s * width);
      },
      (pt, out) => out.set((pt.x - at[0]) * 0.35, 0.8, (pt.z - at[2]) * 0.35),
      (pt, out) => {
        const t = THREE.MathUtils.clamp(Math.hypot(pt.x - at[0], pt.z - at[2]) / length, 0, 1);
        out.copy(deep).lerp(mid, Math.min(1, t * 2.5 + 0.15));
        return out.lerp(top, (1 - age) * 0.5 * t);
      },
    );
  }
  p.add(leafMaterial(p.a), sheets.build());
}

function palm(p: Parts, d: Detail, height: number, bend: number): void {
  trunk(p, 'palm', 0xb09a7c, [[0, -0.05, 0, 0.24], [bend * 0.12, height * 0.33, 0, 0.17], [bend * 0.45, height * 0.68, 0, 0.145], [bend, height, 0, 0.13]], d, 0.45);
  const top = [bend, height, 0] as const;
  fronds(p, top, d === 'high' ? 17 : 9, 2.7, 0.52, [-0.25, 1.15], 1.35, GREENS.palm, d);
  if (d === 'high') {
    for (let i = 0; i < 5; i++) p.fin([0x6b4a2e, 0.7, 0], new THREE.SphereGeometry(0.115, 9, 7).scale(1, 1.15, 1), [bend + Math.cos(i * 1.26) * 0.19, height - 0.16 - (i % 2) * 0.07, Math.sin(i * 1.26) * 0.19]);
  }
}

/** A saguaro: ribbed columns with spines on the ribs, and a flower. */
function cactus(p: Parts, height: number, seed = 0): void {
  const green = new THREE.Color(0x4f7f42);
  const pale = new THREE.Color(0xa7b77a);
  const material = p.a.material(0xffffff, { vertexColors: true, roughness: 0.78 });
  const column = (path: Path, ribs: number, cap = true): void => {
    const line = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const len = line.getLength();
    const r = path[0]![3];
    const sides = ribs * 4;
    const rings = Math.max(6, Math.round(len * 5));
    const g = new THREE.PlaneGeometry(1, 1, sides, rings);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    const colors = new Float32Array(pos.count * 3);
    const [pt, t, u, w, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
    for (let i = 0; i < pos.count; i++) {
      const v = 1 - (1 - uv.getY(i)) ** 2;
      const a = uv.getX(i) * Math.PI * 2;
      line.getPoint(v, pt);
      line.getTangent(v, t);
      u.set(0, 0, 1).cross(t).normalize();
      w.copy(t).cross(u).normalize();
      // Rounded top.
      const end = cap ? Math.max(0, 1 - ((1 - v) * len) / (r * 1.1)) : 0;
      const ridge = 0.5 + 0.5 * Math.cos(a * ribs);
      const radius = r * Math.sqrt(Math.max(0, 1 - end * end)) * (0.84 + 0.16 * ridge);
      pt.addScaledVector(u, Math.cos(a) * radius).addScaledVector(w, -Math.sin(a) * radius);
      pos.setXYZ(i, pt.x, pt.y, pt.z);
      c.copy(green).multiplyScalar(0.5 + 0.5 * ridge).lerp(pale, ridge ** 6 * 0.55);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    p.add(material, g);
    // Spines in stars along the ribs.
    const spines = new THREE.BufferGeometry();
    const sp: number[] = [];
    for (let k = 0; k < ribs; k++) {
      for (let h = 0.12 + (k % 2) * 0.09; h < len - r * 0.8; h += 0.2) {
        line.getPoint(h / len, pt);
        line.getTangent(h / len, t);
        u.set(0, 0, 1).cross(t).normalize();
        w.copy(t).cross(u).normalize();
        const a = (k / ribs) * Math.PI * 2;
        const out = u.multiplyScalar(Math.cos(a)).addScaledVector(w, -Math.sin(a));
        const at = pt.clone().addScaledVector(out, r * 0.99);
        for (let j = 0; j < 3; j++) {
          const tip = at.clone().addScaledVector(out, 0.05).addScaledVector(t, (j - 1) * 0.045);
          sp.push(at.x + t.x * 0.005, at.y + t.y * 0.005, at.z + t.z * 0.005, at.x - t.x * 0.005, at.y - t.y * 0.005, at.z - t.z * 0.005, tip.x, tip.y, tip.z);
        }
      }
    }
    spines.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    spines.computeVertexNormals();
    p.add(p.a.material(0xd9cfae, { roughness: 0.7, side: THREE.DoubleSide }), spines);
  };
  const s = height / 3.8;
  const lean = seed * 0.05;
  column([[0, -0.05, 0, 0.32 * s], [lean, height * 0.5, 0, 0.32 * s], [lean, height, 0, 0.32 * s]], 13);
  column([[0.2 * s, 1.45 * s, 0, 0.2 * s], [0.62 * s, 1.5 * s, 0, 0.2 * s], [0.86 * s, 1.85 * s, 0, 0.2 * s], [0.88 * s, 2.95 * s, 0, 0.2 * s]], 9);
  column([[-0.2 * s, 2.05 * s, 0.03, 0.17 * s], [-0.52 * s, 2.1 * s, 0.05, 0.17 * s], [-0.7 * s, 2.4 * s, 0.06, 0.17 * s], [-0.71 * s, 3.2 * s, 0.06, 0.17 * s]], 9);
  for (const [x, y, z] of [[lean, height, 0], [0.88 * s, 2.95 * s, 0]] as const) {
    for (let k = 0; k < 7; k++) p.fin([0xe88aa8, 0.6, 0], new THREE.ConeGeometry(0.035 * s, 0.13 * s, 5).rotateX(Math.PI).translate(0, 0.06 * s, 0).rotateZ(0.65).rotateY((k / 7) * Math.PI * 2), [x, y - 0.01, z]);
    p.fin([0xf0c64a, 0.6, 0], new THREE.SphereGeometry(0.035 * s, 7, 5), [x, y + 0.05 * s, z]);
  }
}

/** Iron grate round a street tree: soil, rings and spokes in a square frame. */
function grate(p: Parts): void {
  const iron = [0x33302d, 0.62, 0.5] as const;
  p.fin([0x2c221a, 1, 0], new THREE.CircleGeometry(0.72, 24).rotateX(-Math.PI / 2), [0, 0.012, 0]);
  for (const s of [-1, 1]) {
    p.box(iron, 1.5, 0.05, 0.07, [0, 0.02, s * 0.715]);
    p.box(iron, 0.07, 0.05, 1.36, [s * 0.715, 0.02, 0]);
  }
  for (let r = 0.27; r < 0.7; r += 0.075) p.fin(iron, new THREE.RingGeometry(r, r + 0.045, 28).rotateX(-Math.PI / 2), [0, 0.03, 0]);
  for (let k = 0; k < 8; k++) p.box(iron, 0.44, 0.012, 0.05, [Math.cos((k * Math.PI) / 4) * 0.48, 0.028, -Math.sin((k * Math.PI) / 4) * 0.48, 0, (k * Math.PI) / 4]);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) p.fin(iron, new THREE.CircleGeometry(0.16, 3).rotateX(-Math.PI / 2), [x * 0.6, 0.031, z * 0.6, 0, Math.atan2(-z, x)]);
}

const cityTree = (p: Parts, d: Detail): void =>
  broadTree(p, d, {
    height: 3.1, lean: 0.06, radius: 0.15, color: 0xa08c74, boughs: 5,
    crown: { at: [0.06, 4.05, 0], size: [1.7, 1.65], clumps: 13, sheets: 22, sheet: 0.86, greens: GREENS.plane, seed: 9 },
  });

export const TREES: Record<string, (p: Parts, d: Detail) => void> = {
  'city.tree': (p, d) => {
    cityTree(p, d);
    if (d === 'high') grate(p);
  },
  'city.tree.lawn': cityTree,
  'city.pine': (p, d) => fir(p, d, 6.4, 1.6, 1.1),
  'city.palm': (p, d) => palm(p, d, 5.5, 0.5),
  'city.cactus': (p) => cactus(p, 3.8),
  'prop.tree.round': (p, d) =>
    broadTree(p, d, {
      height: 2.7, lean: 0.12, radius: 0.27, color: 0x8d755c, boughs: 6,
      crown: { at: [0.08, 3.75, 0], size: [2.15, 1.65], clumps: 14, sheets: 23, sheet: 0.98, greens: GREENS.oak, seed: 1 },
    }),
  'prop.tree.pine': (p, d) => fir(p, d, 6.2, 1.85, 0.8),
  'veg.tree.birch': (p, d) =>
    broadTree(p, d, {
      height: 4.4, lean: 0.2, radius: 0.12, bark: 'birch', color: 0xf4f1ea, boughs: 5,
      crown: { at: [0.15, 4.0, 0], size: [1.15, 1.9], clumps: 12, sheets: 20, sheet: 0.78, greens: GREENS.birch, cell: LEAF.small, seed: 4, low: -0.75, hang: 0.45 },
    }),
  'town.tree.giant': giant,
  'veg.tree.palm': (p, d) => palm(p, d, 4.7, 0.95),
  'veg.tree.jungle': (p, d) => {
    broadTree(p, d, {
      height: 5.2, lean: 0.25, radius: 0.4, color: 0x9c8468, boughs: 7,
      crown: { at: [0.2, 5.9, 0], size: [3.0, 1.45], clumps: 16, sheets: 22, sheet: 1.2, greens: GREENS.jungle, seed: 6, low: -0.35 },
    });
    if (d === 'high') {
      // Buttress roots.
      for (let k = 0; k < 5; k++) {
        const a = k * 1.257 + 0.4;
        p.add(barkMaterial(p.a), bough([[Math.cos(a) * 1.0, -0.1, Math.sin(a) * 1.0, 0.07], [Math.cos(a) * 0.55, 0.22, Math.sin(a) * 0.55, 0.13], [Math.cos(a) * 0.2, 1.1, Math.sin(a) * 0.2, 0.12]], 0x9c8468, 7, 6));
      }
    }
  },
  'veg.bush': (p, d) => void crown(p, { at: [0.05, 0.42, 0.05], size: [0.95, 0.55], clumps: 6, sheets: 14, sheet: 0.52, greens: GREENS.bush, cell: LEAF.small, seed: 3, low: -0.2 }, d),
  'veg.fern': (p, d) => fronds(p, [0, 0.05, 0], 11, 1.05, 0.2, [0.35, 1.2], 0.75, GREENS.jungle, d),
  'veg.cactus': (p) => cactus(p, 2.7),
};

/** The tree a kitten climbed: airy, with one bare bough sticking out where it sits. */
export function catTree(a: AssetRegistry): { tree: THREE.Group; perch: THREE.Vector3 } {
  const p = new Parts(a);
  broadTree(p, 'high', {
    height: 4.3, lean: 0.12, radius: 0.2, color: 0x9a8267, boughs: 6,
    crown: { at: [0.42, 5.75, 0], size: [1.75, 1.5], clumps: 13, sheets: 22, sheet: 0.9, greens: GREENS.plane, seed: 14, low: -0.4 },
  });
  p.add(barkMaterial(a), bough([[0.06, 3.3, 0, 0.11], [-0.7, 4.2, 0.08, 0.09], [-1.2, 4.93, 0.15, 0.075], [-1.75, 5.25, 0.2, 0.03]], 0x9a8267, 8, 8));
  return { tree: p.build(new THREE.Group()), perch: new THREE.Vector3(-1.15, 5.0, 0.15) };
}

/** The giant of the forest town: a trunk you can walk round, great boughs (one carries the swing) and a wide crown. */
function giant(p: Parts): void {
  const bark = 0x8d755c;
  trunk(p, 'oak', bark, [[0, -0.1, 0, 2.05], [0.1, 5, 0, 1.6], [-0.1, 10, 0.1, 1.45], [0, 15, 0, 1.0]], 'high', 0.12);
  const clumps = crown(p, { at: [0, 16.2, 0], size: [9.6, 6.6], clumps: 30, sheets: 30, sheet: 2.5, greens: GREENS.oak, seed: 21, low: -0.45 }, 'high');
  boughs(p, 'oak', bark, [0, 11.8, 0], 0.7, clumps, 11);
  p.add(barkMaterial(p.a), bough([[-0.3, 4.9, 0.9, 0.5], [-1.9, 6.1, 4.1, 0.36], [-5.2, 6.15, 6.05, 0.24], [-9.2, 6.9, 6.6, 0.09]], bark, 10, 14));
  for (let k = 0; k < 7; k++) {
    const a = k * 0.898 + 0.3;
    const at = (r: number, y: number, w: number): [number, number, number, number] => [Math.cos(a) * r, y, Math.sin(a) * r, w];
    p.add(barkMaterial(p.a), bough([at(4.1, -0.25, 0.14), at(2.9, 0.12, 0.34), at(1.9, 1.1, 0.42), at(1.4, 2.6, 0.3)], bark, 8, 7));
  }
}

/** Trees with a separate model for far away (registered as `${id}#lod`). */
export const TREE_LODS = ['city.tree', 'city.tree.lawn', 'city.pine', 'city.palm', 'prop.tree.round', 'prop.tree.pine', 'veg.tree.birch', 'veg.tree.palm', 'veg.tree.jungle'];

export function registerTrees(assets: AssetRegistry): void {
  const make = (id: string, build: (p: Parts, d: Detail) => void, d: Detail): void =>
    assets.register(d === 'high' ? id : `${id}#lod`, (a) => {
      const p = new Parts(a);
      build(p, d);
      return p.build(new THREE.Group());
    });
  for (const [id, build] of Object.entries(TREES)) {
    make(id, build, 'high');
    if (TREE_LODS.includes(id)) make(id, build, 'low');
  }
}
