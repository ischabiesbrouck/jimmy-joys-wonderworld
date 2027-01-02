import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SurfaceBuilder } from '../render/SurfaceBuilder';

/**
 * Sculpted body parts shared by the playable figures and everybody in town: a head with a jaw, cheeks, eye sockets and
 * a nose, eyelids that close over the eyeball, ears, hands with fingers, shoes, and hair. Heads are modelled in head
 * units: 1 is half the width of the skull, the origin is the middle of the skull, +z is the face. The face itself
 * (brows, lips, blush) is painted on by the shader (see render/FaceShading), in the same units.
 */

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const deg = Math.PI / 180;

/** Where things are on a head (head units). */
export const EYE = { x: 0.35, y: 0.08, z: 0.715, r: 0.2 } as const;
/** Elevation of the edges of the open eyelids (radians, seen from the middle of the eye). */
export const LID = { upper: 0.72, lower: -0.62, over: 1.07 } as const;

export interface HeadShape {
  /** 0 a small pointed chin … 1 a broad jaw. */
  jaw: number;
  cheeks: number;
  nose: number;
  /** 0 a grown-up's … 1 a child's: a rounder, shorter face. */
  young: number;
}
export const ADULT_HEAD: HeadShape = { jaw: 0.5, cheeks: 0.8, nose: 1, young: 0.15 };

const blob = (x: number, y: number, cx: number, cy: number, sx: number, sy: number): number => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);

/** The surface of the skull (and, with `face`, the features) in direction `d` from the middle of the head. */
export function sculptHead(s: HeadShape, d: THREE.Vector3, out: THREE.Vector3, face = true): THREE.Vector3 {
  const down = Math.max(0, -d.y);
  const up = Math.max(0, d.y);
  const front = smoothstep(d.z, -0.1, 0.6);
  const narrow = lerp(0.3, 0.1, s.jaw) * (1 - 0.35 * s.young);
  const x = d.x * (0.97 - narrow * down ** 1.6 - 0.05 * front * up + 0.03 * s.young * Math.exp(-(((d.y + 0.2) / 0.35) ** 2)));
  let y = d.y * (1.06 + lerp(0.05, -0.05, s.young) * down);
  // The face is a little flatter than a ball; the back of the head is full and curves in to the neck.
  let z = d.z > 0 ? 0.94 * (1.12 * d.z - 0.12 * d.z ** 3) : d.z * (1.04 + 0.03 * up - 0.26 * down * down);
  if (face && d.z > 0) {
    const a = Math.abs(x);
    const on = smoothstep(d.z, 0.05, 0.45);
    // The nose: a bridge growing to a round tip, then back in under it, with the wings beside.
    const n = smoothstep(-y, -0.2, 0.14) * (1 - smoothstep(-y, 0.17, 0.3));
    const w = lerp(0.07, 0.105, n);
    let b = s.nose * (0.19 * n ** 1.5 * Math.exp(-((x / w) ** 2)) + 0.055 * blob(a, y, 0.1, -0.205, 0.05, 0.055));
    b -= 0.07 * blob(a, y, EYE.x, EYE.y, 0.18, 0.14);
    b += 0.028 * blob(a, y, 0.3, 0.32, 0.24, 0.09);
    b += 0.06 * s.cheeks * blob(a, y, 0.43, -0.21, 0.2, 0.17);
    b += 0.03 * blob(x, y, 0, -0.46, 0.3, 0.16);
    b += 0.026 * blob(x, y, 0, -0.435, 0.17, 0.04) + 0.032 * blob(x, y, 0, -0.55, 0.14, 0.05) - 0.022 * blob(x, y, 0, -0.487, 0.2, 0.018);
    b -= 0.024 * blob(x, y, 0, -0.66, 0.17, 0.045);
    b += 0.055 * blob(x, y, 0, -0.85, 0.19, 0.13);
    z += b * on;
    y -= 0.03 * blob(x, y, 0, -0.95, 0.25, 0.14) * on;
  }
  return out.set(x, y, z);
}

/** A head; the grid is finest in the middle of the face. */
export function headGeometry(s: HeadShape, cols: number, rows: number): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  const d = new THREE.Vector3();
  const mid = 0.58;
  const warp = (u: number): number => u - (0.45 * (Math.sin(TAU * (u - mid)) + Math.sin(TAU * mid))) / TAU;
  b.grid(rows, cols, true, (r, c, out) => {
    const v = c * 2 - 1;
    const az = Math.PI * v * (0.4 + 0.6 * v * v);
    const pol = Math.PI * clamp(warp(r), 0.0005, 0.9995);
    d.set(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az));
    sculptHead(s, d, out);
  });
  return plain(b);
}

/** Just positions and normals (what merges easily). */
function plain(b: SurfaceBuilder): THREE.BufferGeometry {
  const g = b.build();
  g.deleteAttribute('color');
  return g;
}

/** An ear (side +1 left, −1 right): a rim round a hollow, and a lobe. */
export function earGeometry(side: number, w = 12, h = 9): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = Math.hypot((y - 0.08) / 0.72, (z - 0.05) / 0.66);
    const hollow = x > 0 ? 0.95 * (1 - smoothstep(r, 0.25, 0.95)) : 0;
    const lobe = smoothstep(-y, 0.2, 1);
    p.setXYZ(i, side * (x * 0.085 * (1 - hollow) * (1 - 0.3 * lobe)), y * 0.25, z * 0.155 * (1 - 0.38 * lobe) + 0.03 * lobe);
  }
  if (side < 0) flip(g);
  g.computeVertexNormals();
  // The outer side faces a little forward.
  return g.rotateY(-side * 0.32).rotateX(-0.12).translate(side * 0.985, -0.03, -0.06);
}

/** Turn all triangles round (after mirroring). */
function flip(g: THREE.BufferGeometry): void {
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i);
    ix.setX(i, ix.getX(i + 1));
    ix.setX(i + 1, a);
  }
}

/** A point on the eye: `phi` from the middle towards the corner (left/right), `theta` up from straight ahead. */
const onEye = (phi: number, theta: number, r: number, out: THREE.Vector3): THREE.Vector3 => out.set(Math.sin(phi) * r, Math.cos(phi) * Math.sin(theta) * r, Math.cos(phi) * Math.cos(theta) * r);

/**
 * An eyelid round an eye of radius 1 (middle at the origin). Its edge lies at elevation 0 and it reaches up to `reach`
 * (negative: a lower lid). Turning it round the x axis opens and closes the eye; the corners stay where they are.
 */
export function lidGeometry(reach: number, cols = 14, rows = 6, r: number = LID.over): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  const PHI = 84 * deg;
  const up = reach > 0;
  b.grid(rows + 1, cols, false, (t, c, out) => {
    const phi = lerp(PHI, -PHI, up ? c : 1 - c);
    // The first row is the edge itself, folded in to the eye.
    const row = Math.round(t * (rows + 1));
    if (row === 0) onEye(phi, 0, r - 0.075, out);
    else onEye(phi, (reach * (row - 1)) / rows, r + 0.012 * Math.exp(-(((row - 1.5) / 1.2) ** 2)), out);
  });
  return plain(b);
}

/** A line of lashes along the edge of the lid. */
export function lashGeometry(thick: number, long: number, cols = 14): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  b.grid(3, cols, false, (t, c, out) => {
    const phi = lerp(80, -80, c) * deg;
    const taper = Math.cos(phi) ** 0.8;
    const k = [0, 0, 1, 1][Math.round(t * 3)]!;
    const outer = t > 0.3 && t < 0.7;
    onEye(phi, (outer ? 1 : 0) * thick * taper + k * 0.01, LID.over + (outer ? long * taper * (1 + 0.5 * Math.abs(Math.sin(phi))) : 0.004), out);
    if (k && !outer) onEye(phi, thick * 1.5 * taper, LID.over + 0.004, out);
  });
  return plain(b);
}

/** A round, bending rod along `points`, with its radius at each point and rounded ends. */
export function rod(points: ReadonlyArray<THREE.Vector3>, radii: ReadonlyArray<number>, sides = 8, steps = 8, bump?: (t: number, a: number) => number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points as THREE.Vector3[], false, 'centripetal');
  const n = points.length - 1;
  const at = (t: number): number => {
    const i = Math.min(n - 1, Math.floor(t * n));
    return lerp(radii[i]!, radii[i + 1]!, t * n - i);
  };
  const frames = curve.computeFrenetFrames(steps, false);
  const b = new SurfaceBuilder();
  const rows = steps + 4;
  b.grid(rows, sides, true, (r, c, out) => {
    const row = Math.round(r * rows);
    // Two rows at either end make the round tip.
    const i = clamp(row - 2, 0, steps);
    const t = i / steps;
    const end = row < 2 ? 2 - row : row > steps + 2 ? row - steps - 2 : 0;
    const R = at(t);
    const k = end === 0 ? 1 : end === 1 ? 0.72 : 0.02;
    const push = (end === 0 ? 0 : end === 1 ? 0.68 : 0.98) * R * (row < 2 ? -1 : 1);
    const a = -c * TAU;
    const rr = R * k * (bump && !end ? 1 + bump(t, a) : 1);
    curve.getPointAt(t, out);
    out.addScaledVector(frames.tangents[i]!, push).addScaledVector(frames.normals[i]!, Math.cos(a) * rr).addScaledVector(frames.binormals[i]!, Math.sin(a) * rr);
  });
  return plain(b);
}

/**
 * A hand hanging from the wrist at the origin, 1 long: a palm turned to the thigh, four fingers a little curled, the
 * thumb in front. `side` +1 left, −1 right; `plump` makes the short, soft hand of a child.
 */
export function handGeometry(side: number, o: { plump?: number; detail?: number; curl?: number; mitten?: boolean } = {}): THREE.BufferGeometry {
  const { plump = 0, detail = 1, curl = 1, mitten = false } = o;
  const sides = detail > 1 ? 12 : detail > 0 ? 6 : 4;
  const steps = detail > 1 ? 10 : detail > 0 ? 4 : 2;
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(-side * x, y, z);
  const wide = lerp(0.215, 0.27, plump);
  const parts: THREE.BufferGeometry[] = [];
  // Palm: a soft slab from the wrist to the knuckles.
  const palm = new SurfaceBuilder();
  const rows = detail > 1 ? 14 : detail > 0 ? 6 : 3;
  const cols = detail > 1 ? 24 : detail > 0 ? 10 : 6;
  palm.grid(rows, cols, true, (t, c, out) => {
    const a = -c * TAU;
    const close = Math.sqrt(Math.max(0.0004, 1 - clamp((t - 0.78) / 0.22, 0, 1) ** 2));
    const w = lerp(lerp(0.155, 0.2, plump), wide, smoothstep(t, 0, 0.55)) * lerp(0.8, 1, close) * (t > 0.999 ? 0.1 : 1);
    const th = lerp(lerp(0.14, 0.17, plump), lerp(0.095, 0.13, plump), smoothstep(t, 0, 0.5)) * close;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // The ball of the thumb swells on the palm side.
    const ball = 0.05 * Math.exp(-(((t - 0.3) / 0.25) ** 2)) * Math.max(0, sa * 0.6 + 0.4) * Math.max(0, -ca * side * -1);
    out.set(Math.sign(ca) * Math.abs(ca) ** 0.8 * th - side * ball, 0.06 - 0.58 * t, Math.sign(sa) * Math.abs(sa) ** 0.8 * w);
  });
  parts.push(plain(palm));
  const radius = lerp(0.052, 0.07, plump);
  if (mitten) {
    const m = new THREE.SphereGeometry(1, detail > 1 ? 20 : 8, detail > 1 ? 14 : 6).scale(0.13, 0.3, wide * 1.08).rotateZ(-side * 0.12);
    parts.push(m.translate(-side * 0.02, -0.6, 0));
  } else {
    const lengths = [0.4, 0.46, 0.43, 0.34];
    for (let i = 0; i < 4; i++) {
      const z = lerp(wide - radius * 0.95, -wide + radius * 0.9, i / 3);
      const L = lengths[i]! * lerp(1, 0.86, plump);
      const bend = curl * (0.75 + i * 0.16);
      const y0 = -0.44 + (i === 3 ? 0.035 : 0);
      const fan = z * 0.1;
      parts.push(rod([
        V(0.005, y0, z),
        V(0.01 + 0.05 * bend, y0 - L * 0.42, z + fan * 0.5),
        V(0.03 + 0.14 * bend, y0 - L * 0.74, z + fan),
        V(0.05 + 0.26 * bend, y0 - L * (1 - 0.06 * bend), z + fan),
      ], [radius * 1.05, radius * 1.02, radius * 0.96, radius * 0.82], sides, steps));
    }
  }
  const tr = radius * 1.16;
  parts.push(rod([V(0.03, -0.1, wide * 0.55), V(0.06, -0.24, wide + 0.05), V(0.085, -0.36, wide + 0.085), V(0.1, -0.47, wide + 0.07)], [tr * 1.25, tr * 1.1, tr, tr * 0.82], sides, steps));
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return g;
}

export interface ShoeShape {
  /** Back of the heel, tip of the toes (z), half the width, underside of the sole and height of the opening (y). */
  heel: number;
  toe: number;
  half: number;
  sole: number;
  top: number;
  /** Thickness of the sole. */
  thick: number;
  detail: number;
}

/** The parts of a shoe that stand for different materials. */
export interface ShoeParts {
  upper: THREE.BufferGeometry;
  sole: THREE.BufferGeometry;
  /** A rubber toe cap. */
  cap: THREE.BufferGeometry;
  laces: THREE.BufferGeometry;
  /** The padded edge round the ankle. */
  collar: THREE.BufferGeometry;
}

/** A shoe with a shaped last: narrow heel, wide ball, round toe, a sloping instep with laces over a tongue. */
export function shoeGeometry(s: ShoeShape): ShoeParts {
  const L = s.toe - s.heel;
  const fine = s.detail > 1;
  /** Half the width at u (0 heel … 1 toe), with round ends. */
  const width = (u: number): number => {
    const body = lerp(lerp(0.8, 0.74, smoothstep(u, 0.1, 0.36)), 1, smoothstep(u, 0.36, 0.7));
    const ends = Math.sqrt(Math.max(0, 1 - clamp((0.17 - u) / 0.17, 0, 1) ** 2)) * Math.sqrt(Math.max(0, 1 - clamp((u - 0.7) / 0.3, 0, 1) ** 2));
    return s.half * body * ends;
  };
  const floor = s.sole + s.thick;
  const tall = s.top - floor;
  const height = (u: number): number => {
    const body = lerp(1, 0.5, smoothstep(u, 0.36, 0.78));
    return tall * body * Math.sqrt(Math.max(0, 1 - clamp((0.06 - u) / 0.06, 0, 1) ** 2)) * Math.max(0, 1 - clamp((u - 0.74) / 0.26, 0, 1) ** 2.6) ** 0.5;
  };
  const spring = (u: number): number => 0.03 * L * smoothstep(u, 0.72, 1) ** 2;
  const shell = (from: number, rows: number, cols: number, grow: number, tallness: number): THREE.BufferGeometry => {
    const b = new SurfaceBuilder();
    b.grid(rows, cols, false, (r, c, out) => {
      const u = lerp(from, 1, r ** (from > 0 ? 1 : 1.1));
      const a = lerp(Math.PI, 0, c);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const W = width(u) + (u < 0.999 ? grow : 0);
      out.set(Math.sign(ca) * Math.abs(ca) ** 0.72 * W, floor - 0.004 + spring(u) + (height(u) * tallness + grow) * sa ** 0.85, s.heel + u * L + (u > 0.999 ? grow : 0));
    });
    return plain(b);
  };
  const upper = shell(0, fine ? 26 : s.detail > 0 ? 9 : 5, fine ? 22 : s.detail > 0 ? 9 : 6, 0, 1);
  const cap = shell(0.79, fine ? 12 : 4, fine ? 22 : 8, 0.0035, 1);
  // The sole: the outline with a rounded edge.
  const sole = new SurfaceBuilder();
  const ring: Array<[out: number, y: number]> = [[0, 0], [0.86, 0], [1, 0.25], [1.02, 0.7], [0.97, 1], [0.6, 1]];
  sole.grid(ring.length - 1, fine ? 48 : s.detail > 0 ? 18 : 10, true, (r, c, out) => {
    const [k, h] = ring[Math.round(r * (ring.length - 1))]!;
    const a = c * TAU;
    const u = 0.5 - 0.5 * Math.cos(a);
    const w = (width(u) + 0.06 * s.half) * Math.sign(Math.sin(a)) * (Math.abs(Math.sin(a)) < 1e-6 ? 0 : 1);
    const z = s.heel + 0.5 * L - (0.5 * L + 0.003) * Math.cos(a) * k;
    out.set(w * k, s.sole + h * s.thick + spring(u) * (k > 0.5 ? 1 : 0.4), z);
  });
  // Laces across the tongue.
  const laces: THREE.BufferGeometry[] = [];
  const count = fine ? 5 : s.detail > 0 ? 3 : 1;
  for (let i = 0; i < count; i++) {
    const u = lerp(0.42, 0.66, count > 1 ? i / (count - 1) : 0.5);
    const z = s.heel + u * L;
    const y = floor + height(u) + spring(u);
    const half = width(u) * 0.5;
    const drop = height(u) * 0.14;
    const r = s.half * (fine ? 0.062 : 0.085);
    laces.push(rod([new THREE.Vector3(-half, y - drop, z - 0.01 * L), new THREE.Vector3(0, y + r * 0.5, z), new THREE.Vector3(half, y - drop, z + 0.01 * L)], [r, r, r], fine ? 7 : 4, fine ? 8 : 2));
  }
  if (fine) {
    // A bow.
    const u = 0.4;
    const at = new THREE.Vector3(0, floor + height(u) + 0.004, s.heel + u * L);
    for (const side of [1, -1]) laces.push(rod([at, at.clone().add(new THREE.Vector3(side * 0.02, 0.008, 0.006)), at.clone().add(new THREE.Vector3(side * 0.035, -0.002, 0.012)), at.clone().add(new THREE.Vector3(side * 0.018, 0, 0.012)), at], [0.003, 0.0032, 0.0032, 0.0032, 0.003], 6, 14));
  }
  const collar = new THREE.TorusGeometry(1, 0.16, fine ? 10 : 5, fine ? 30 : 10).rotateX(Math.PI / 2).scale(s.half * 0.72, s.half * 0.95, s.half * 0.84).rotateX(0.1).translate(0, s.top - 0.006, s.heel + 0.235 * L);
  const merged = mergeGeometries(laces, false)!;
  laces.forEach((g) => g.dispose());
  return { upper, sole: plain(sole), cap, laces: merged, collar };
}

// ---- hair ----------------------------------------------------------------------------------------

/** Values by azimuth (degrees from the front, both sides alike), smoothly in between. */
export function byAzimuth(points: ReadonlyArray<readonly [number, number]>): (az: number) => number {
  return (az) => {
    const a = Math.abs(Math.atan2(Math.sin(az), Math.cos(az))) / deg;
    for (let i = 1; i < points.length; i++) {
      const [a1, v1] = points[i]!;
      const [a0, v0] = points[i - 1]!;
      if (a <= a1) return lerp(v0, v1, smoothstep(a, a0, a1));
    }
    return points[points.length - 1]![1];
  };
}

/** The usual hairline, as an angle down from the crown (degrees): forehead, temples, sideburns, behind the ears, nape. */
export const HAIRLINE: ReadonlyArray<readonly [number, number]> = [[0, 53], [28, 54], [50, 60], [66, 84], [80, 99], [92, 78], [104, 92], [125, 116], [180, 126]];

export interface HairShell {
  /** Where the hair ends, and (for a bald crown) where it begins: degrees down from the crown, by azimuth. */
  edge: (az: number) => number;
  from?: (az: number) => number;
  /** How far it stands off the head, t from 0 at the crown to 1 at the edge. */
  lift: (az: number, t: number, d: THREE.Vector3) => number;
  rows: number;
  cols: number;
  /** How far the edge stays off the skin (0: it grows out of it). */
  edgeLift?: number;
}

/** Hair lying over the head, thinning out to nothing at the hairline. */
export function hairShell(s: HeadShape, o: HairShell): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  const d = new THREE.Vector3();
  const skin = new THREE.Vector3();
  b.grid(o.rows, o.cols, true, (r, c, out) => {
    const az = c * TAU;
    const a0 = o.from ? o.from(az) * deg : 0.001;
    const pol = lerp(a0, o.edge(az) * deg, r);
    d.set(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az));
    sculptHead(s, d, skin, false);
    const rim = (1 - r ** 7) * (o.from ? Math.min(1, r * 5) : 1);
    const lift = o.lift(az, r, d) * rim + (o.edgeLift ?? -0.012) * (1 - rim);
    out.copy(skin).addScaledVector(d, lift);
  });
  return plain(b);
}

/** A point `lift` off the head in direction `d`. */
export function onHead(s: HeadShape, d: THREE.Vector3, lift: number, out = new THREE.Vector3()): THREE.Vector3 {
  const n = d.clone().normalize();
  return sculptHead(s, n, out, false).addScaledVector(n, lift);
}

/** A lock of hair along points near the head: widest in the middle, flat against the head, ending in a point. */
export function lock(points: ReadonlyArray<THREE.Vector3>, width: number, thick: number, o: { steps?: number; sides?: number; tip?: number; center?: THREE.Vector3 } = {}): THREE.BufferGeometry {
  const { steps = 7, sides = 6, tip = 0.05, center } = o;
  const path = new THREE.CatmullRomCurve3(points as THREE.Vector3[], false, 'centripetal').getPoints(steps);
  const b = new SurfaceBuilder();
  const t3 = new THREE.Vector3();
  const side = new THREE.Vector3();
  const nor = new THREE.Vector3();
  b.grid(steps, sides, true, (r, c, out) => {
    const i = Math.round(r * steps);
    const p = path[i]!;
    t3.copy(path[Math.min(steps, i + 1)]!).sub(path[Math.max(0, i - 1)]!).normalize();
    nor.copy(p);
    if (center) nor.sub(center);
    side.crossVectors(nor, t3).normalize();
    nor.crossVectors(t3, side);
    const swell = Math.max(tip, Math.sin(Math.PI * lerp(0.16, 0.985, r)) ** 0.7);
    const a = -c * TAU;
    out.copy(p).addScaledVector(side, Math.cos(a) * width * 0.5 * swell).addScaledVector(nor, Math.sin(a) * thick * 0.5 * swell);
  });
  return plain(b);
}

/** Hair hanging down behind and beside the face: a sheet of `length` from ear height, curling in a little at the ends, with an inside. */
export function curtain(s: HeadShape, o: { from: number; length: number; rows: number; cols: number; lift: number; wave: number; tuck?: number; top?: number }): THREE.BufferGeometry {
  const d = new THREE.Vector3();
  const top = o.top ?? 0.42;
  const A = o.from * deg;
  const edge = new THREE.Vector3();
  const layer = (inside: boolean) => (r: number, col: number, out: THREE.Vector3): void => {
    const c = inside ? 1 - col : col;
    const az = lerp(A, TAU - A, c);
    const y = top - o.length * r;
    // Round the head as far down as its widest part, straight down from there.
    const ny = clamp(Math.max(y, -0.12), -0.9, 0.95);
    const h = Math.sqrt(1 - ny * ny);
    d.set(h * Math.sin(az), ny, h * Math.cos(az));
    sculptHead(s, d, edge, false);
    const wave = Math.sin(az * 11 + r * 2.4) * o.wave * (0.3 + r);
    const ends = (o.tuck ?? 0.1) * smoothstep(r, 0.7, 1);
    // (It comes out from under the hair on the crown, where that thins out.)
    // At the front edge it turns in to the cheek; over the ears it bulges.
    const rim = smoothstep(Math.min(c, 1 - c), 0, 0.06);
    const ear = 0.1 * Math.exp(-(((Math.min(az, TAU - az) / deg - 92) / 27) ** 2) - (y / 0.34) ** 2);
    const k = 1 + lerp(-0.02, o.lift * lerp(0.25, 1, rim), smoothstep(top - y, 0, 0.8)) + ear + (wave - ends) * rim - (inside ? 0.05 * rim : 0);
    out.set(edge.x * k, y + 0.03 * Math.sin(az * 7) * r, edge.z * k - 0.02 * r);
  };
  const sheets = [false, true].map((inside) => {
    const b = new SurfaceBuilder();
    b.grid(o.rows, o.cols, false, layer(inside));
    return plain(b);
  });
  const g = mergeGeometries(sheets, false)!;
  sheets.forEach((s2) => s2.dispose());
  return g;
}

/** A beard along the jaw, with a moustache. */
export function beardGeometry(s: HeadShape, fine: boolean): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  const d = new THREE.Vector3();
  const p = new THREE.Vector3();
  const A = 98 * deg;
  b.grid(fine ? 9 : 4, fine ? 30 : 14, false, (r, c, out) => {
    const az = lerp(-A, A, c);
    const a = Math.abs(az) / deg;
    // Upper edge: under the lip, up past the corners of the mouth, along the cheek to the sideburn.
    const upper = lerp(lerp(126, 109, smoothstep(a, 12, 27)), 84, smoothstep(a, 42, 96));
    const lower = lerp(158, 122, smoothstep(a, 20, 98));
    const pol = lerp(upper, lower, r) * deg;
    d.set(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az));
    sculptHead(s, d, p);
    const body = Math.sin(Math.PI * clamp(r * 0.93 + 0.05, 0, 1)) ** 0.6 * (1 - smoothstep(a, 80, 98) * 0.6);
    out.copy(p).addScaledVector(d, lerp(-0.02, 0.075, body) + 0.008 * Math.sin(az * 31 + r * 3) * body);
  });
  const parts = [plain(b)];
  for (const side of [1, -1]) {
    const pts = [[0.015, -0.33], [0.13, -0.36], [0.25, -0.43], [0.32, -0.53]].map(([x, y]) => {
      const q = new THREE.Vector3(side * x!, y! / 1.07, 0);
      q.z = Math.sqrt(1 - q.x * q.x - q.y * q.y);
      return sculptHead(s, q.normalize(), new THREE.Vector3()).addScaledVector(q, 0.015);
    });
    parts.push(lock(pts, 0.1, 0.06, { steps: fine ? 8 : 4, sides: fine ? 7 : 5, tip: 0.12 }));
  }
  const g = mergeGeometries(parts, false)!;
  parts.forEach((q) => q.dispose());
  return g;
}
