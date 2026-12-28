import * as THREE from 'three';

/**
 * Car bodywork as smooth surfaces. A body is described the way a designer would: how high the bonnet, waist and boot
 * are along the car, how the sides swell and tuck in, how the corners round off in plan, and where the wheels are.
 * From that come one continuous skin (sides, shoulders, bonnet, boot, bumpers) with round wheel arches cut out, a
 * glasshouse with curved windows and pillars on top, and `patch`es: lamps, grilles and shut lines that follow the skin.
 *
 * Coordinates: +Z forward, +X the car's left, Y up, origin on the ground.
 */

type Fn = (v: number) => number;

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** A smooth curve through points (x ascending) that never overshoots them. */
export function curve(points: ReadonlyArray<readonly [number, number]>): Fn {
  const n = points.length;
  const d: number[] = [];
  for (let i = 0; i + 1 < n; i++) d.push((points[i + 1]![1] - points[i]![1]) / (points[i + 1]![0] - points[i]![0]));
  const m = points.map((_, i) => (i === 0 ? d[0]! : i === n - 1 ? d[n - 2]! : d[i - 1]! * d[i]! <= 0 ? 0 : (2 * d[i - 1]! * d[i]!) / (d[i - 1]! + d[i]!)));
  return (x) => {
    if (x <= points[0]![0]) return points[0]![1];
    if (x >= points[n - 1]![0]) return points[n - 1]![1];
    let i = 0;
    while (x > points[i + 1]![0]) i++;
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const h = x1 - x0;
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i]! + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * m[i + 1]!;
  };
}

/** Triangles sorted into named groups, with shared corners, so the shading runs smoothly from one group into the next. */
class Skin {
  private readonly pos: number[] = [];
  private readonly ids = new Map<string, number>();
  private readonly tris = new Map<string, number[]>();

  v(x: number, y: number, z: number): number {
    const key = `${Math.round(x * 5000)},${Math.round(y * 5000)},${Math.round(z * 5000)}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.pos.length / 3;
      this.pos.push(x, y, z);
      this.ids.set(key, id);
    }
    return id;
  }

  tri(group: string, a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) return;
    let list = this.tris.get(group);
    if (!list) this.tris.set(group, (list = []));
    list.push(a, b, c);
  }

  /** Corners counter-clockwise seen from outside (`flip` for the mirrored side). */
  quad(group: string, a: number, b: number, c: number, d: number, flip = false): void {
    if (flip) {
      this.tri(group, a, c, b);
      this.tri(group, a, d, c);
    } else {
      this.tri(group, a, b, c);
      this.tri(group, a, c, d);
    }
  }

  build(): Map<string, THREE.BufferGeometry> {
    const nor = new Float32Array(this.pos.length);
    const p = this.pos;
    const A = new THREE.Vector3();
    const B = new THREE.Vector3();
    const C = new THREE.Vector3();
    for (const list of this.tris.values()) {
      for (let i = 0; i < list.length; i += 3) {
        const [a, b, c] = [list[i]! * 3, list[i + 1]! * 3, list[i + 2]! * 3];
        A.set(p[a]!, p[a + 1]!, p[a + 2]!);
        B.set(p[b]!, p[b + 1]!, p[b + 2]!).sub(A);
        C.set(p[c]!, p[c + 1]!, p[c + 2]!).sub(A);
        B.cross(C);
        for (const k of [a, b, c]) {
          nor[k]! += B.x;
          nor[k + 1]! += B.y;
          nor[k + 2]! += B.z;
        }
      }
    }
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [group, list] of this.tris) {
      const pos = new Float32Array(list.length * 3);
      const n = new Float32Array(list.length * 3);
      list.forEach((id, i) => {
        A.set(nor[id * 3]!, nor[id * 3 + 1]!, nor[id * 3 + 2]!).normalize().toArray(n, i * 3);
        pos.set([p[id * 3]!, p[id * 3 + 1]!, p[id * 3 + 2]!], i * 3);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
      out.set(group, g);
    }
    return out;
  }
}

export interface BodyShape {
  rear: number;
  front: number;
  /** Half the greatest width. */
  half: number;
  /** Bottom edge, and the height of the bonnet, waistline and boot at the car's side, along the car. */
  sill: Fn;
  deck: Fn;
  /** How the side rolls over into the deck (width, height). */
  roll: readonly [number, number];
  /** Where the side is widest (0 sill … 1 shoulder), and how far it tucks in below and leans in above that. */
  waist: number;
  tuck: number;
  lean: number;
  /** A pressed line along the side at the widest point. */
  crease?: number;
  /** Rounding of the corners in plan (width, length). */
  frontCorner: readonly [number, number];
  rearCorner: readonly [number, number];
  /** How far the middle of the bumpers stands out, and how the ends fall back with height. */
  bulge: readonly [front: number, rear: number];
  nose: Fn;
  tail: Fn;
  axles: readonly number[];
  axleY: number;
  archR: number;
  flare: number;
  /** Bonnet and boot are a little higher in the middle. */
  crown: number;
  /** No deck here: the cabin is open from above (glasshouse). */
  open?: readonly [number, number];
  /** Front doors: cut out of the side between these (groups "L:paint" and "R:paint"). */
  door?: readonly [number, number];
}

type P2 = readonly [number, number];
export type Face = 'front' | 'rear' | 'left' | 'right' | 'deck';

export class CarBody {
  readonly s: BodyShape;
  private readonly fine: boolean;

  constructor(shape: BodyShape, fine = true) {
    this.s = shape;
    this.fine = fine;
  }

  private ends(z: number): [front: number, rear: number] {
    const reach = 0.5;
    return [smooth((z - (this.s.front - reach)) / reach), smooth((this.s.rear + reach - z) / reach)];
  }

  /** Half width in plan, before the shape of the side. */
  private plan(z: number): number {
    const { front, rear, half, frontCorner: f, rearCorner: r } = this.s;
    const round = (d: number, [rx]: readonly [number, number]): number => rx * (1 - Math.sqrt(1 - clamp(d, 0, 1) ** 2));
    const mid = (z - (front + rear) / 2) / ((front - rear) / 2);
    return half - 0.025 * mid * mid - round((z - (front - f[1])) / f[1], f) - round((rear + r[1] - z) / r[1], r);
  }

  /** Half the body's width at station z and height y. */
  halfWidth(z: number, y: number): number {
    const s = this.s;
    const sill = s.sill(z);
    const deck = s.deck(z);
    const shoulder = deck - s.roll[1];
    const t = (Math.min(y, shoulder) - sill) / Math.max(0.05, shoulder - sill);
    let x = this.plan(z);
    if (t < s.waist) x -= s.tuck * ((s.waist - t) / s.waist) ** 2;
    else x -= s.lean * ((t - s.waist) / (1 - s.waist)) ** 2;
    if (s.crease) x += s.crease * Math.exp(-(((t - s.waist) / 0.07) ** 2));
    for (const c of s.axles) x += s.flare * Math.exp(-(((Math.hypot(z - c, y - s.axleY) - s.archR) / 0.075) ** 2));
    if (y > shoulder) x -= s.roll[0] * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, (y - shoulder) / s.roll[1]) ** 2)));
    return x;
  }

  deckY(x: number, z: number): number {
    const edge = this.halfWidth(z, this.s.deck(z));
    const [f, r] = this.ends(z);
    return this.s.deck(z) + this.s.crown * (1 - Math.min(1, x / edge) ** 2) * (1 - Math.max(f, r));
  }

  /** Station z → real z at height y; `across` 0 middle … 1 side. */
  private slide(z: number, y: number, across: number): number {
    const [f, r] = this.ends(z);
    const b = 1 - across * across;
    return z + f * (this.s.bulge[0] * b - this.s.nose(y)) - r * (this.s.bulge[1] * b - this.s.tail(y));
  }

  /** Front (dir 1) or rear (−1) face at (x, y). */
  private endZ(x: number, y: number, dir: 1 | -1): number {
    const s = this.s;
    const end = dir > 0 ? s.front : s.rear;
    const ax = Math.abs(x);
    const inside = (z: number): boolean => y <= s.deck(z) + 1e-4 && ax <= this.halfWidth(z, y) + 1e-4;
    if (inside(end)) return this.slide(end, y, ax / this.halfWidth(end, y));
    let a = end - dir * 0.75;
    let b = end;
    for (let i = 0; i < 18; i++) {
      const m = (a + b) / 2;
      if (inside(m)) a = m;
      else b = m;
    }
    return this.slide(a, y, Math.min(1, ax / this.halfWidth(a, y)));
  }

  /** A point on the skin: (x, y) on the ends, (z, y) on the sides, (x, z) on the deck. */
  at(face: Face, u: number, v: number): THREE.Vector3 {
    if (face === 'front') return new THREE.Vector3(u, v, this.endZ(u, v, 1));
    if (face === 'rear') return new THREE.Vector3(u, v, this.endZ(u, v, -1));
    if (face === 'deck') return new THREE.Vector3(u, this.deckY(u, v), this.slide(v, this.s.deck(v), Math.min(1, Math.abs(u) / this.halfWidth(v, this.s.deck(v)))));
    return new THREE.Vector3((face === 'left' ? 1 : -1) * this.halfWidth(u, v), v, this.slide(u, v, 1));
  }

  /**
   * A panel lying on the skin: four corners (bottom-first, u ascending: [u0,v0], [u1,v0], [u1,v1], [u0,v1]) in the
   * face's own coordinates, lifted by `lift`.
   */
  patch(face: Face, corners: readonly [P2, P2, P2, P2], lift = 0.005, nu = 6, nv = 2): THREE.BufferGeometry {
    const g = new THREE.PlaneGeometry(1, 1, nu, nv);
    const pos = g.getAttribute('position');
    const [a, b, c, d] = corners;
    for (let i = 0; i < pos.count; i++) {
      const s = pos.getX(i) + 0.5;
      const t = pos.getY(i) + 0.5;
      const u = lerp(lerp(a[0], b[0], s), lerp(d[0], c[0], s), t);
      const v = lerp(lerp(a[1], b[1], s), lerp(d[1], c[1], s), t);
      const p = this.at(face, u, v);
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    if (face === 'rear' || face === 'left' || face === 'deck') {
      const idx = g.getIndex()!;
      for (let i = 0; i < idx.count; i += 3) {
        const k = idx.getX(i);
        idx.setX(i, idx.getX(i + 1));
        idx.setX(i + 1, k);
      }
      // (Pictures stay readable from outside.)
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    g.computeVertexNormals();
    const n = g.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + n.getX(i) * lift, pos.getY(i) + n.getY(i) * lift, pos.getZ(i) + n.getZ(i) * lift);
    return g;
  }

  /** A thin line (shut line, moulding) along points on a face. */
  line(face: Face, points: readonly P2[], width = 0.009, lift = 0.003): THREE.BufferGeometry[] {
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
      const [p, q] = [points[i]!, points[i + 1]!];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const nx = (-(q[1] - p[1]) / len) * (width / 2);
      const ny = ((q[0] - p[0]) / len) * (width / 2);
      out.push(this.patch(face, [[p[0] - nx, p[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], [p[0] + nx, p[1] + ny]], lift, Math.max(1, Math.ceil(len / 0.12)), 1));
    }
    return out;
  }

  /** The skin itself. Groups: "paint", and with doors "L:paint" (+X) and "R:paint" (−X); "lip" is inside the arches. */
  build(): Map<string, THREE.BufferGeometry> {
    const s = this.s;
    const skin = new Skin();
    // Stations along the car: close together where it curves.
    const zs = new Set<number>();
    const add = (z: number): void => void zs.add(Math.round(clamp(z, s.rear, s.front) * 2000) / 2000);
    const arc = this.fine ? 8 : 3;
    for (let i = 0; i <= arc; i++) {
      const c = Math.sin((i / arc) * (Math.PI / 2));
      add(s.front - s.frontCorner[1] * (1 - c));
      add(s.rear + s.rearCorner[1] * (1 - c));
    }
    const round = this.fine ? 18 : 6;
    const arches: Array<[number, number]> = s.axles.map((c) => [c - s.archR, c + s.archR]);
    for (const c of s.axles) {
      for (let i = 0; i <= round; i++) add(c + Math.cos((i / round) * Math.PI) * s.archR);
      add(c - s.archR - 0.002);
      add(c + s.archR + 0.002);
      if (this.fine) for (const o of [0.07, 0.14]) add(c - s.archR - o), add(c + s.archR + o);
    }
    if (s.door) s.door.forEach(add);
    if (s.open) s.open.forEach(add);
    const step = this.fine ? 0.16 : 0.5;
    for (let z = s.rear; z < s.front; z += step) if (!arches.some(([a, b]) => z > a - 0.05 && z < b + 0.05)) add(z);
    const st = [...zs].sort((a, b) => a - b);

    const side = this.fine ? [0, 0.1, 0.24, 0.4, s.waist - 0.09, s.waist, s.waist + 0.09, 0.85, 1] : [0, 0.1, s.waist, 1];
    const rolls = this.fine ? 3 : 1;
    const across = this.fine ? [0.75, 0.4, 0] : [0];
    const archAt = (z: number): number => {
      let y = -1;
      for (const c of s.axles) if (Math.abs(z - c) <= s.archR + 0.0006) y = Math.max(y, s.axleY + Math.sqrt(Math.max(0, s.archR ** 2 - (z - c) ** 2)));
      return y;
    };
    // One ring per station: [x, y, across-fraction for the end bulge].
    const rings = st.map((z) => {
      const sill = s.sill(z);
      const deck = s.deck(z);
      const shoulder = deck - s.roll[1];
      const cut = archAt(z);
      const ring: Array<[number, number, number]> = side.map((t) => {
        const y = Math.max(sill + t * (shoulder - sill), cut);
        return [this.halfWidth(z, y), y, 1];
      });
      for (let k = 1; k <= rolls; k++) {
        const y = shoulder + s.roll[1] * Math.sin((k / rolls) * (Math.PI / 2));
        ring.push([this.halfWidth(z, y), y, 1]);
      }
      const edge = ring[ring.length - 1]![0];
      for (const f of across) ring.push([edge * f, this.deckY(edge * f, z), f]);
      return ring;
    });
    const upper = side.length + rolls;
    for (const m of [1, -1] as const) {
      const ids = rings.map((ring, i) => ring.map(([x, y, f]) => skin.v(m * x, y, this.slide(st[i]!, y, f))));
      for (let i = 0; i + 1 < st.length; i++) {
        const mid = (st[i]! + st[i + 1]!) / 2;
        const isDoor = s.door && mid > s.door[0] && mid < s.door[1];
        const isOpen = s.open && mid > s.open[0] && mid < s.open[1];
        for (let j = 0; j + 1 < rings[i]!.length; j++) {
          if (isOpen && j >= upper - 1) continue;
          const group = isDoor && j >= 1 && j < upper - 1 ? (m > 0 ? 'L:paint' : 'R:paint') : 'paint';
          // Seen from +X, forward is to the left.
          skin.quad(group, ids[i + 1]![j]!, ids[i]![j]!, ids[i]![j + 1]!, ids[i + 1]![j + 1]!, m < 0);
        }
      }
    }
    // The bumpers close the ends.
    const spans = this.fine ? [-1, -0.75, -0.4, 0, 0.4, 0.75, 1] : [-1, 0, 1];
    for (const dir of [1, -1] as const) {
      const ring = rings[dir > 0 ? rings.length - 1 : 0]!;
      const z = dir > 0 ? s.front : s.rear;
      const rows = ring.slice(0, upper).map(([x, y]) => spans.map((f) => skin.v(f * x, y, this.slide(z, y, Math.abs(f)))));
      for (let j = 0; j + 1 < rows.length; j++) for (let k = 0; k + 1 < spans.length; k++) skin.quad('paint', rows[j]![k]!, rows[j]![k + 1]!, rows[j + 1]![k + 1]!, rows[j + 1]![k]!, dir < 0);
    }
    const out = skin.build();

    // The folded edge inside each wheel arch.
    const lip = new Skin();
    const n = this.fine ? 20 : 6;
    for (const c of s.axles) {
      for (const m of [1, -1] as const) {
        const pts: number[][] = [];
        for (let i = 0; i <= n + 2; i++) {
          const down = i === 0 || i === n + 2;
          const a = ((i - 1) / n) * Math.PI;
          const z = down ? c + (i === 0 ? 1 : -1) * s.archR : c + Math.cos(a) * s.archR;
          const y = down ? s.sill(z) : s.axleY + Math.sin(a) * s.archR;
          const x = this.halfWidth(z, y);
          pts.push([lip.v(m * x, y, this.slide(z, y, 1)), lip.v(m * (x - 0.09), y, this.slide(z, y, 1))]);
        }
        for (let i = 0; i + 1 < pts.length; i++) lip.quad('lip', pts[i]![0]!, pts[i]![1]!, pts[i + 1]![1]!, pts[i + 1]![0]!, m > 0);
      }
    }
    const l = lip.build().get('lip');
    if (l) out.set('lip', l);
    return out;
  }
}

/** One stretch of the glasshouse's side, from the windscreen pillar back: up to `q` (0 front … 1 rear). */
export interface HousePane {
  q: number;
  mat: 'paint' | 'black' | 'glass';
  /** Part of the front door (swings with it). */
  door?: boolean;
}

export interface HouseShape {
  /** Bottom and top of the windscreen, bottom and top of the rear window (z). */
  cowl: number;
  base: number;
  top: readonly [front: number, rear: number];
  roof: number;
  /** How far the sides lean in at the roof, and how much they bow out on the way. */
  inset: number;
  bow: number;
  /** The roof is higher in the middle, and drops a little toward the windscreen and the back. */
  crown: number;
  drop: readonly [front: number, rear: number];
  bulge: readonly [front: number, rear: number];
  side: readonly HousePane[];
  rear: 'glass' | 'paint';
  /** Height of the window's upper edge (0 waist … 1 roof edge), default 0.9. */
  head?: number;
}

/** Cabin above the waistline of `body`. Groups: "paint", "black", "glass", and with "L:"/"R:" for the front doors. */
export function buildHouse(body: CarBody, h: HouseShape, fine = true): Map<string, THREE.BufferGeometry> {
  const skin = new Skin();
  const head = h.head ?? 0.9;
  const rows = fine ? [0, 0.055, 0.085, 0.3, 0.6, head - 0.03, head, 1] : [0, 0.07, head, 1];
  const rowKind = (v: number): 'edge' | 'rim' | 'pane' => (v < rows[1]! || v > head ? 'edge' : fine && (v < rows[2]! || v > head - 0.03) ? 'rim' : 'pane');
  const deck = body.s.deck;
  const yTop = (q: number): number => h.roof - h.drop[0] * (1 - q) ** 4 - h.drop[1] * q ** 4;
  const side = (q: number, v: number): [number, number, number] => {
    const z0 = lerp(h.cowl, h.base, q);
    const z = lerp(z0, lerp(h.top[0], h.top[1], q), v);
    const x = body.halfWidth(z0, deck(z0)) - 0.006 - h.inset * v + h.bow * Math.sin(Math.PI * v) - 0.02 * v * (2 * q - 1) ** 4;
    return [x, lerp(deck(z0) - 0.012, yTop(q), v), z];
  };
  const id = ([x, y, z]: [number, number, number], m = 1): number => skin.v(m * x, y, z);

  // Sides.
  const qs: Array<{ q: number; pane: HousePane; rim: boolean }> = [];
  let from = 0;
  for (const pane of h.side) {
    const cuts = pane.mat === 'glass' && fine ? [0, 0.012, 0.35 * (pane.q - from), 0.7 * (pane.q - from), pane.q - from - 0.012, pane.q - from] : [0, pane.q - from];
    for (let i = 0; i + 1 < cuts.length; i++) qs.push({ q: from + cuts[i]!, pane, rim: pane.mat === 'glass' && fine && (i === 0 || i === cuts.length - 2) });
    from = pane.q;
  }
  for (const m of [1, -1] as const) {
    for (let i = 0; i < qs.length; i++) {
      const { q, pane, rim } = qs[i]!;
      const next = qs[i + 1]?.q ?? 1;
      for (let r = 0; r + 1 < rows.length; r++) {
        const [v0, v1] = [rows[r]!, rows[r + 1]!];
        const kind = rowKind((v0 + v1) / 2);
        const mat = pane.mat === 'paint' || kind === 'edge' ? 'paint' : pane.mat === 'black' || kind === 'rim' || rim ? 'black' : 'glass';
        const door = pane.door && (v0 + v1) / 2 < head ? (m > 0 ? 'L:' : 'R:') : '';
        skin.quad(door + mat, id(side(q, v0), m), id(side(next, v0), m), id(side(next, v1), m), id(side(q, v1), m), m < 0);
      }
    }
  }
  // Windscreen, rear window and roof.
  const ss = fine ? [-1, -0.94, -0.915, -0.55, 0, 0.55, 0.915, 0.94, 1] : [-1, -0.92, 0, 0.92, 1];
  const crown = (s: number): number => h.crown * (1 - s ** 4);
  const end = (q: 0 | 1, s: number, v: number): number => {
    const [x, y, z] = side(q, v);
    const dir = q === 0 ? 1 : -1;
    const low = q === 0 ? body.deckY(s * x, Math.min(h.cowl + 0.02, body.s.front - 0.5)) - deck(h.cowl) : 0;
    return skin.v(s * x, y + crown(s) * v + low * (1 - v), z + dir * h.bulge[q] * (1 - s * s));
  };
  for (const q of [0, 1] as const) {
    for (let k = 0; k + 1 < ss.length; k++) {
      const ms = Math.abs(ss[k]! + ss[k + 1]!) / 2;
      for (let r = 0; r + 1 < rows.length; r++) {
        const kind = rowKind((rows[r]! + rows[r + 1]!) / 2);
        const low = rows[r + 1]! <= rows[1]!;
        const mat = q === 1 && h.rear === 'paint' ? 'paint' : ms > 0.935 || (kind === 'edge' && !low) ? 'paint' : low || kind === 'rim' || (fine && ms > 0.91) ? 'black' : 'glass';
        skin.quad(mat, end(q, ss[k]!, rows[r]!), end(q, ss[k + 1]!, rows[r]!), end(q, ss[k + 1]!, rows[r + 1]!), end(q, ss[k]!, rows[r + 1]!), q === 1);
      }
    }
  }
  const cuts = new Set([0, 0.06, 0.2, 0.4, 0.6, 0.8, 0.94, 1, ...qs.map((e) => e.q)]);
  const roofQ = fine ? [...cuts].sort((a, b) => a - b) : [...new Set([0, 0.5, 1, ...qs.map((e) => e.q)])].sort((a, b) => a - b);
  const top = (q: number, s: number): number => {
    const [x, y, z] = side(q, 1);
    const b = 1 - s * s;
    return skin.v(s * x, y + crown(s), z + b * (h.bulge[0] * (1 - q) ** 3 - h.bulge[1] * q ** 3));
  };
  for (let i = 0; i + 1 < roofQ.length; i++) {
    for (let k = 0; k + 1 < ss.length; k++) skin.quad('paint', top(roofQ[i]!, ss[k]!), top(roofQ[i]!, ss[k + 1]!), top(roofQ[i + 1]!, ss[k + 1]!), top(roofQ[i + 1]!, ss[k]!));
  }
  return skin.build();
}
