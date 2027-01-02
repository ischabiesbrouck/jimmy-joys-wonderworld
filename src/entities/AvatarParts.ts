import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetRegistry } from '../core/AssetRegistry';
import { Fabric, type FabricKind, characterMaterial } from '../render/CharacterShading';
import { eyeMaterial, faceMaterial } from '../render/FaceShading';
import { SurfaceBuilder } from '../render/SurfaceBuilder';
import { EYE, type HeadShape, LID, type ShoeParts, earGeometry, handGeometry, headGeometry, lashGeometry, lidGeometry, rod, shoeGeometry } from './BodyShapes';

/** What every playable figure is made of: the joints, limbs that bend, shoes, the backpack and a face. */

/** A mesh that casts and catches shadow. */
export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export const leather = (color: number, roughness = 0.6): THREE.Material => characterMaterial(color, Fabric.Leather, { roughness });

/** An own copy of a character material (the shared ones are cached per colour) that can carry vertex colours or a map. */
export function ownMaterial(color: number, fabric: FabricKind, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const base = characterMaterial(color, fabric, { roughness });
  const m = base.clone();
  m.onBeforeCompile = base.onBeforeCompile;
  m.customProgramCacheKey = () => `charTube${fabric}`;
  m.setValues(extra);
  return m;
}

export type Bones = Record<'body' | 'torso' | 'head' | 'armL' | 'armR' | 'elbowL' | 'elbowR' | 'legL' | 'legR' | 'kneeL' | 'kneeR' | 'ankleL' | 'ankleR', THREE.Bone>;

/**
 * The joints (rest pose: standing, arms hanging). The animator turns them, and legs and arms are skinned over them
 * so knees, elbows and hips bend smoothly. Everything hangs off a body bone at the hips, so the animator can
 * crouch, squash, lean into turns and flip the whole figure.
 */
export function avatarBones(root: THREE.Object3D, shoulder = 0.235): Bones {
  const bone = (name: keyof Bones, parent: THREE.Object3D, x: number, y: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, 0);
    parent.add(b);
    return b;
  };
  const body = bone('body', root, 0, 0.56);
  const torso = bone('torso', body, 0, -0.01);
  const leg = (s: 'L' | 'R', x: number): [THREE.Bone, THREE.Bone, THREE.Bone] => {
    const hip = bone(`leg${s}`, body, x, 0);
    const knee = bone(`knee${s}`, hip, 0, -0.26);
    return [hip, knee, bone(`ankle${s}`, knee, 0, -0.235)];
  };
  const arm = (s: 'L' | 'R', side: number): [THREE.Bone, THREE.Bone] => {
    const top = bone(`arm${s}`, torso, side * shoulder, 0.44);
    return [top, bone(`elbow${s}`, top, side * 0.01, -0.19)];
  };
  const [legL, kneeL, ankleL] = leg('L', 0.1);
  const [legR, kneeR, ankleR] = leg('R', -0.1);
  const [armL, elbowL] = arm('L', 1);
  const [armR, elbowR] = arm('R', -1);
  return { body, torso, head: bone('head', torso, 0, 0.72), armL, armR, elbowL, elbowR, legL, legR, kneeL, kneeR, ankleL, ankleR };
}

/**
 * A round tube skinned over a joint, so the limb bends smoothly instead of two parts hinging. It runs from `a`
 * down to `b` (root space, rest pose), `radius(u)` with u = 0 at `a` … 1 at `b`. Above the joint (u < `joint`)
 * it follows bone `upper`, below it bone `lower`, with a soft blend `blend` (in u) around the joint; near the top
 * it can lean partly on a `top` bone (the hips for a leg), up to `topWeight`. Vertex colours carry baked shade
 * inside the bend (the `crease` side: +1 front, −1 back) and at the top.
 */
export function skinnedTube(opts: {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: (u: number) => number;
  joint: number;
  blend: number;
  upper: number;
  lower: number;
  top?: { bone: number; until: number; weight: number };
  crease: 1 | -1;
  /** Front-to-back thickness relative to the width (may change along the tube). */
  depth?: number | ((u: number) => number);
  rings?: number;
  sides?: number;
  /** Sideways shift along the tube (m): a shoulder running in to the neck. */
  shift?: (u: number) => number;
  /** How deep the cloth creases at the joint and the lower end (0: bare skin). */
  folds?: number;
}): THREE.BufferGeometry {
  const rings = opts.rings ?? 20;
  const sides = opts.sides ?? 22;
  const fold: number[] = [];
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const si: number[] = [];
  const sw: number[] = [];
  const axis = opts.b.clone().sub(opts.a);
  const len = axis.length();
  const smooth = (e0: number, e1: number, x: number): number => {
    const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    const rad = opts.radius(u);
    const depth = typeof opts.depth === 'function' ? opts.depth(u) : opts.depth ?? 0.95;
    // Slope of the radius along the tube, for the normals.
    const du = 0.01;
    const slope = (opts.radius(Math.min(1, u + du)) - opts.radius(Math.max(0, u - du))) / ((Math.min(1, u + du) - Math.max(0, u - du)) * len);
    const lowerW = smooth(opts.joint - opts.blend, opts.joint + opts.blend, u);
    const topW = opts.top ? (1 - smooth(0, opts.top.until, u)) * opts.top.weight : 0;
    for (let s = 0; s <= sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const cx = Math.sin(ang);
      const cz = Math.cos(ang);
      const c = opts.a.clone().addScaledVector(axis, u);
      pos.push(c.x + cx * rad + (opts.shift?.(u) ?? 0), c.y, c.z + cz * rad * depth);
      const along = u * len;
      const crease = Math.exp(-((((u - opts.joint) * len) / 0.055) ** 2)) + 0.7 * Math.exp(-(((along - len) / 0.035) ** 2)) + 0.5 * Math.exp(-(((along - 0.05) / 0.035) ** 2));
      fold.push((opts.folds ?? 0) * crease, along, ang);
      const n = new THREE.Vector3(cx, slope, cz / depth).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(s / sides, 1 - u);
      // Baked shade: inside the bend of the joint, and a little at the very top (under the hem/sleeve).
      const bend = Math.exp(-(((u - opts.joint) / 0.07) ** 2)) * Math.max(0, cz * opts.crease);
      const k = 1 - 0.28 * bend - 0.12 * (1 - smooth(0, 0.1, u));
      col.push(k, k, k);
      const wTop = topW;
      const wUpper = (1 - lowerW) * (1 - wTop);
      const wLower = lowerW * (1 - wTop);
      if (opts.top) {
        si.push(opts.upper, opts.lower, opts.top.bone, 0);
        sw.push(wUpper, wLower, wTop, 0);
      } else {
        si.push(opts.upper, opts.lower, 0, 0);
        sw.push(wUpper, wLower, 0, 0);
      }
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const i = r * (sides + 1) + s;
      const j = i + sides + 1;
      idx.push(i, j, i + 1, i + 1, j, j + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (opts.folds) g.setAttribute('aFold', new THREE.Float32BufferAttribute(fold, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  return g;
}

/** Piecewise-linear radius profile: [u, radius] pairs, u ascending. */
export function profile(points: ReadonlyArray<readonly [number, number]>): (u: number) => number {
  return (u) => {
    for (let i = 1; i < points.length; i++) {
      const [u1, r1] = points[i]!;
      const [u0, r0] = points[i - 1]!;
      if (u <= u1) {
        const t = (u - u0) / Math.max(1e-6, u1 - u0);
        const s = t * t * (3 - 2 * t);
        return r0 + (r1 - r0) * s;
      }
    }
    return points[points.length - 1]![1];
  };
}

/** A torso: a turned profile of [radius, height] pairs (from the hips up), flattened front to back. */
export class TorsoShape {
  readonly profile: ReadonlyArray<readonly [number, number]>;
  readonly depth: number;

  constructor(profile: ReadonlyArray<readonly [number, number]>, depth: number) {
    this.profile = profile;
    this.depth = depth;
  }

  geometry(sides = 32): THREE.BufferGeometry {
    // (The turned profile is smoothed: no edges from ring to ring.)
    const line = this.outline();
    const g = new THREE.LatheGeometry(line, sides).scale(1, 1, this.depth);
    // Cloth creases round the waist and under the arms.
    const p = g.getAttribute('position');
    const fold = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const a = Math.atan2(p.getX(i), p.getZ(i));
      fold[i * 3] = 0.75 * Math.exp(-(((y - 0.12) / 0.07) ** 2)) + 0.6 * Math.exp(-(((y - 0.4) / 0.05) ** 2)) * Math.sin(a) ** 2;
      fold[i * 3 + 1] = y;
      fold[i * 3 + 2] = i < line.length ? 0 : a;
    }
    g.setAttribute('aFold', new THREE.BufferAttribute(fold, 3));
    return g;
  }

  /** Radius at height y (on the profile's outer side). */
  r(y: number): number {
    for (let i = 2; i < this.profile.length; i++) {
      const [r1, y1] = this.profile[i]!;
      const [r0, y0] = this.profile[i - 1]!;
      if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
    }
    return 0;
  }

  /** The smoothed outline, as it is turned. */
  private outline(): THREE.Vector2[] {
    return new THREE.SplineCurve(this.profile.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(this.profile.length * 4).map((p) => p.setX(Math.max(0, p.x)));
  }

  /** Height of the shoulders where they are r wide: the way up to the neck. */
  top(r: number): number {
    const line = this.outline();
    for (let i = line.length - 1; i > 1; i--) {
      const a = line[i]!;
      const b = line[i - 1]!;
      if (r <= b.x) return a.y + ((b.y - a.y) * (r - a.x)) / Math.max(1e-6, b.x - a.x);
    }
    return this.profile[1]![1];
  }

  /** Front surface at (x, y). */
  z(x: number, y: number): number {
    const r = this.r(y);
    return this.depth * Math.sqrt(Math.max(0, r * r - x * x));
  }

  /** Outward surface normal of the front at (x, y) (horizontal: the profile's slope is small there). */
  normal(x: number, y: number): THREE.Vector3 {
    const r = Math.max(1e-3, this.r(y));
    const b = this.depth * r;
    return new THREE.Vector3(x / (r * r), 0, this.z(x, y) / (b * b)).normalize();
  }

  /** Lay something on the front of the torso at (x, y), turned along with the surface. */
  place<T extends THREE.Object3D>(torso: THREE.Object3D, obj: T, x: number, y: number, lift: number): T {
    const n = this.normal(x, y);
    obj.position.set(x, y, this.z(x, y)).addScaledVector(n, lift);
    obj.rotation.y = Math.atan2(n.x, n.z);
    torso.add(obj);
    return obj;
  }
}

/**
 * A backpack strap at x: up the front of the chest (from height `from`), over the top of the shoulder, down the back
 * to where the pack hides it; a flat band `width` wide lying on the shirt, with rounded edges in the shading.
 */
export function strapGeometry(shape: TorsoShape, x: number, width: number, from = 0.11): THREE.BufferGeometry {
  const lift = 0.005;
  const thick = 0.009;
  let yTop = 0.5;
  while (yTop < 0.545 && shape.r(yTop + 0.002) > Math.abs(x) + 0.004) yTop += 0.002;
  const pts: THREE.Vector3[] = [];
  const nrm: THREE.Vector3[] = [];
  const push = (y: number, back: boolean): void => {
    const n = shape.normal(x, y);
    if (back) n.z = -n.z;
    // Near the top of the shoulder the surface turns upward.
    const up = THREE.MathUtils.smoothstep(y, yTop - 0.05, yTop);
    n.lerp(new THREE.Vector3(0, 1, 0), up * 0.85).normalize();
    pts.push(new THREE.Vector3(x, y, (back ? -1 : 1) * shape.z(x, y)).addScaledVector(n, lift + thick / 2));
    nrm.push(n);
  };
  for (let i = 0; i <= 14; i++) push(from + ((yTop - 0.004 - from) * i) / 14, false);
  pts.push(new THREE.Vector3(x, yTop + lift + thick / 2, 0));
  nrm.push(new THREE.Vector3(0, 1, 0));
  for (let i = 0; i <= 5; i++) push(yTop - 0.004 - ((yTop - 0.004 - 0.4) * i) / 5, true);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const W = new THREE.Vector3(1, 0, 0);
  // Four faces along the path: outer, inner, and the two edges.
  // [fn, fw]: the outer (+n) and inner (−n) faces, then the two edges (±W).
  const faces: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [fn, fw] of faces) {
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const n = nrm[i]!;
      const faceN = fn !== 0 ? n.clone().multiplyScalar(fn) : W.clone().multiplyScalar(fw);
      for (const s of [-1, 1]) {
        const v = p.clone();
        if (fn !== 0) v.addScaledVector(n, (fn * thick) / 2).addScaledVector(W, (s * width) / 2);
        else v.addScaledVector(W, (fw * width) / 2).addScaledVector(n, (s * thick) / 2);
        pos.push(v.x, v.y, v.z);
        nor.push(faceN.x, faceN.y, faceN.z);
      }
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = base + i * 2;
      const flip = fn > 0 || fw < 0;
      if (flip) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Collects skinned parts (geometry in root space, rest pose) and binds them to the joints at the end. */
export class LimbSkinner {
  readonly bones: THREE.Bone[];
  /** Index of each joint, for the skin weights. */
  readonly index: Record<string, number>;
  private readonly root: THREE.Object3D;
  private readonly meshes: THREE.SkinnedMesh[] = [];

  constructor(root: THREE.Object3D, bones: Bones) {
    this.root = root;
    root.updateMatrixWorld(true);
    this.bones = [bones.body, bones.legL, bones.kneeL, bones.legR, bones.kneeR, bones.armL, bones.elbowL, bones.armR, bones.elbowR, bones.torso];
    this.index = Object.fromEntries(this.bones.map((b, i) => [b.name, i]));
  }

  /** A joint's place in the rest pose. */
  at(name: string, dy = 0): THREE.Vector3 {
    return this.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, dy, 0));
  }

  add(geometry: THREE.BufferGeometry, material: THREE.Material): void {
    const m = new THREE.SkinnedMesh(geometry, material);
    m.castShadow = true;
    m.receiveShadow = true;
    // The bones move it far from its rest bounds (flips, dives): never cull it.
    m.frustumCulled = false;
    this.root.add(m);
    this.meshes.push(m);
  }

  bind(): void {
    const skeleton = new THREE.Skeleton(this.bones);
    for (const m of this.meshes) m.bind(skeleton);
  }
}

/** A flat band or a lock: an oval cross-section swept along `path`, lying on the surface whose normals are given. */
export function sweep(b: SurfaceBuilder, path: ReadonlyArray<THREE.Vector3>, normals: ReadonlyArray<THREE.Vector3>, width: (t: number) => number, thick: (t: number) => number, square: number, color?: (t: number, k: THREE.Color) => void): void {
  const n = path.length - 1;
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  const nor = new THREE.Vector3();
  b.grid(n, 12, true, (r, c, out, k) => {
    const i = Math.round(r * n);
    tan.copy(path[Math.min(n, i + 1)]!).sub(path[Math.max(0, i - 1)]!).normalize();
    side.crossVectors(normals[i]!, tan).normalize();
    nor.crossVectors(tan, side);
    const a = -c * Math.PI * 2;
    // `square` < 1 makes the oval boxier (a folded band instead of a lock of hair).
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    out.copy(path[i]!)
      .addScaledVector(side, (Math.sign(ca) * Math.abs(ca) ** square * width(r)) / 2)
      .addScaledVector(nor, (Math.sign(sa) * Math.abs(sa) ** square * thick(r)) / 2);
    color?.(r, k);
  });
}

/**
 * Let a coat or a skirt (geometry in torso space) hang from the torso: from the waist down it goes with the hips, and
 * towards the `hem` with the legs (up to `legs`), so it falls right when walking and sitting.
 */
export function skinCoat(g: THREE.BufferGeometry, limbs: LimbSkinner, torsoY: number, hem: number, legs: number): THREE.BufferGeometry {
  const { smoothstep } = THREE.MathUtils;
  const p = g.getAttribute('position');
  const si: number[] = [];
  const sw: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const low = 1 - smoothstep(y, -0.02, 0.12);
    const leg = legs * (1 - smoothstep(y, hem, 0.04));
    const left = smoothstep(p.getX(i), -0.09, 0.09);
    si.push(limbs.index.torso!, limbs.index.body!, limbs.index.legL!, limbs.index.legR!);
    sw.push((1 - low) * (1 - leg), low * (1 - leg), leg * left, leg * (1 - left));
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g.translate(0, torsoY, 0);
}

/** A figure's shoe, in parts (made once). */
let last: ShoeParts | null = null;
const shoe = (): ShoeParts => (last ??= shoeGeometry({ heel: -0.088, toe: 0.166, half: 0.067, sole: -0.075, top: 0.034, thick: 0.034, detail: 2 }));

/** A sneaker on the ankle: a shaped upper with a heel tab and side stripe, a rubber sole and toe cap, laces in a bow. */
export function addShoe(ankle: THREE.Object3D, color: number, sole = 0xf4f4f0): void {
  const s = shoe();
  const upper = leather(color, 0.5);
  const rubber = characterMaterial(sole, Fabric.Leather, { roughness: 0.75 });
  const darker = leather(new THREE.Color(color).multiplyScalar(0.6).getHex(), 0.6);
  ankle.add(mesh(s.upper.clone(), upper), mesh(s.sole.clone(), rubber), mesh(s.cap.clone(), rubber), mesh(s.laces.clone(), characterMaterial(sole, Fabric.Cotton, { roughness: 0.9 })), mesh(s.collar.clone(), darker));
  // A tread line round the sole, the heel tab, and two slanting bars on either side.
  ankle.add(mesh(new RoundedBoxGeometry(0.034, 0.05, 0.012, 2, 0.005).rotateX(-0.06), darker, 0, 0.0, -0.088));
  for (const side of [1, -1]) {
    for (const z of [0.018, 0.042]) ankle.add(mesh(rod([new THREE.Vector3(side * 0.0505, -0.036, z + 0.012), new THREE.Vector3(side * 0.051, -0.014, z), new THREE.Vector3(side * 0.04, 0.01, z - 0.012)], [0.0045, 0.005, 0.004], 6, 6), rubber));
  }
}

/** A boot's foot, a smart shoe or a bare foot in a sandal, from the same last. */
export function addPlainShoe(ankle: THREE.Object3D, upper: THREE.Material | null, sole: THREE.Material, laces?: THREE.Material): void {
  const s = shoe();
  if (upper) ankle.add(mesh(s.upper.clone(), upper));
  ankle.add(mesh(s.sole.clone(), sole));
  if (laces) ankle.add(mesh(s.laces.clone(), laces));
}

/** A hand with fingers at the end of the forearm (`side` +1 left, −1 right), or a glove. */
export function addHand(elbow: THREE.Object3D, side: number, material: THREE.Material, size = 1): void {
  const k = 0.148 * size;
  elbow.add(mesh(handGeometry(side, { plump: 0.75, detail: 2, curl: 0.85 }).scale(k, k, k), material, 0, -0.203, 0.002));
}

/** A turned-down collar: standing round the neck, folded over onto the shoulders, with a point on either side of the opening. */
export function addCollar(torso: THREE.Object3D, shape: TorsoShape, material: THREE.MeshStandardMaterial, open = 0.3): void {
  const { lerp, smoothstep } = THREE.MathUtils;
  const b = new SurfaceBuilder();
  b.grid(16, 64, false, (t, c, out) => {
    const a = lerp(open, Math.PI * 2 - open, c);
    const point = Math.exp(-((Math.min(a - open, Math.PI * 2 - open - a) / 0.34) ** 2));
    if (t <= 0.3) {
      const q = t / 0.3;
      const r = lerp(0.066, 0.079, q);
      out.set(Math.sin(a) * r, lerp(0.522, 0.557, q), Math.cos(a) * r * 0.94);
      return;
    }
    const q = (t - 0.3) / 0.7;
    const r = lerp(0.085, 0.132 + 0.034 * point, q);
    out.set(Math.sin(a) * r, shape.top(r) + lerp(0.019, 0.012, q), Math.cos(a) * r * lerp(0.94, shape.depth + 0.05, smoothstep(q, 0, 0.8)));
  });
  const m = material.clone();
  m.onBeforeCompile = material.onBeforeCompile;
  m.customProgramCacheKey = material.customProgramCacheKey;
  m.side = THREE.DoubleSide;
  torso.add(mesh(b.build(), m));
}

/** A turned-up hem round a leg: a band with rounded edges, `r` round and `h` high. */
export function cuffGeometry(r: number, h: number): THREE.BufferGeometry {
  const y = h / 2;
  return new THREE.LatheGeometry([[r - 0.012, -y], [r, -y], [r + 0.0035, -y + 0.002], [r + 0.0045, -y + 0.006], [r + 0.0035, y - 0.006], [r + 0.002, y - 0.002], [r - 0.002, y], [r - 0.012, y - 0.002]].map(([x, v]) => new THREE.Vector2(x, v)), 32);
}

/** The radius of a trouser leg at its very top: there the two meet in the middle, from mid-thigh they stand apart. */
export const HIP = 0.097;
/** … for which they lean in a little there (for the left or the right leg, along the tube). */
export const hipShift = (left: boolean) => (u: number): number => (left ? -1 : 1) * 0.006 * (1 - THREE.MathUtils.smoothstep(u, 0.12, 0.36));

/** The seat of the trousers: it closes the waist and slants back to the crotch, where the legs meet. */
export function seatGeometry(width = 1): THREE.BufferGeometry {
  const line = new THREE.SplineCurve([[0.0005, -0.078], [0.07, -0.074], [0.125, -0.058], [0.165, -0.03], [0.178, 0.0], [0.165, 0.03], [0.0005, 0.035]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(24);
  const g = new THREE.LatheGeometry(line.map((p) => p.setX(Math.max(0.0005, p.x))), 36);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * width, p.getY(i), p.getZ(i) * (0.1 + 0.5 * THREE.MathUtils.smoothstep(p.getY(i), -0.075, 0)));
  g.computeVertexNormals();
  return g;
}

/**
 * Backpack with a flap and a rolled sleeping mat. It hangs from a pivot at the shoulders so it can swing and bounce
 * (secondary motion in the animator).
 */
export function addBackpack(a: AssetRegistry, torso: THREE.Object3D, o: { bag: number; flap: number; ties: number; mat?: number }): void {
  const cloth = (color: number): THREE.Material => characterMaterial(color, Fabric.Cotton, { roughness: 0.85 });
  const pack = new THREE.Group();
  pack.name = 'pack';
  pack.position.set(0, 0.45, -0.14);
  torso.add(pack);
  pack.add(mesh(new RoundedBoxGeometry(0.32, 0.36, 0.14, 4, 0.05), cloth(o.bag), 0, -0.18, -0.05));
  pack.add(mesh(new RoundedBoxGeometry(0.33, 0.12, 0.15, 3, 0.04), leather(o.flap), 0, -0.04, -0.05));
  if (o.mat !== undefined) pack.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.36, 14).rotateZ(Math.PI / 2), characterMaterial(o.mat, Fabric.Knit, { roughness: 0.9 }), 0, 0.05, -0.06));
  pack.add(mesh(new RoundedBoxGeometry(0.16, 0.1, 0.05, 2, 0.02), leather(o.flap), 0, -0.25, -0.13));
  // Ties round the rolled mat, and a buckle on the flap.
  if (o.mat !== undefined) for (const tx of [-0.12, 0.12]) pack.add(mesh(new THREE.TorusGeometry(0.062, 0.008, 6, 16).rotateY(Math.PI / 2), leather(o.ties), tx, 0.05, -0.06));
  pack.add(mesh(new RoundedBoxGeometry(0.04, 0.03, 0.012, 2, 0.005), a.material(0xd8dde3, { roughness: 0.3, metalness: 0.8 }), 0, -0.07, 0.03));
}

/** Half the width of a figure's head (m). */
export const HEAD = 0.21;

export interface FaceLook {
  shape: HeadShape;
  skin: number;
  iris: number;
  brow: number;
  lips: number;
  blush: number;
  freckles: number;
  /** Brow thickness and arch, how coloured the lips are, and how much of the teeth a smile shows. */
  paint: [number, number, number, number];
  /** Length of the lashes (of the eye's radius) and their colour. */
  lashes: number;
  lashColor: number;
  /** The smile at rest (0 straight … 1 broad). */
  smile: number;
}

/**
 * A sculpted head with its face. The animator moves eyelids and eyes, and sets brows and mouth through the nodes it
 * looks for (browL, smile, mouthO …); those are invisible here, the painted face follows them.
 */
export function addFace(head: THREE.Object3D, o: FaceLook): void {
  const skin = characterMaterial(o.skin, Fabric.Skin, { roughness: 0.55 });
  const { material, mood } = faceMaterial({ skin: o.skin, brow: o.brow, lips: o.lips, blush: o.blush, freckles: o.freckles, shape: o.paint, unit: HEAD });
  const parts = [headGeometry(o.shape, 104, 72), earGeometry(1, 28, 20), earGeometry(-1, 28, 20)];
  const shape = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  const face = mesh(shape.scale(HEAD, HEAD, HEAD), material);

  const control = (name: string, x = 0, y = 0, z = 0): THREE.Object3D => {
    const n = new THREE.Object3D();
    n.name = name;
    n.position.set(x, y, z);
    head.add(n);
    return n;
  };
  const smile = control('smile');
  const mouthO = control('mouthO');
  mouthO.scale.setScalar(0.001);
  const brow = control('browL', 0, 0.075);
  brow.rotation.z = 0.15;
  control('browR', 0, 0.075);
  face.onBeforeRender = () => {
    // (Back from the sizes the animator gives the mouth to how much it grins, and how startled it is.)
    const q = smile.scale.y / Math.max(smile.scale.x, 1e-3);
    const grin = THREE.MathUtils.clamp((q - 1) / (0.6 - 0.35 * q), 0, 1);
    const startled = THREE.MathUtils.clamp((1 - smile.scale.x / (1 + 0.35 * grin)) / 0.9, 0, 1);
    mood.set(
      (o.smile + (1.1 - o.smile) * grin) * (1 - startled) - 0.75 * startled,
      Math.min(1.2, mouthO.scale.x * 0.85 + grin * 0.28),
      (brow.position.y - 0.075) / HEAD,
      (brow.rotation.z - 0.15) * 3,
    );
  };
  head.add(face);

  const R = EYE.r * HEAD;
  const lashes = characterMaterial(o.lashColor, Fabric.Plain, { roughness: 0.7 });
  for (const side of [1, -1] as const) {
    const n = side > 0 ? 'L' : 'R';
    const put = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = head): THREE.Mesh => {
      const part = mesh(g, m);
      if (parent === head) {
        part.position.set(side * EYE.x * HEAD, EYE.y * HEAD, EYE.z * HEAD);
        part.scale.setScalar(R);
      }
      parent.add(part);
      return part;
    };
    put(new THREE.SphereGeometry(1, 32, 24), eyeMaterial(o.iris)).name = `iris${n}`;
    const lid = put(lidGeometry(2.1, 30, 12), skin);
    lid.name = `lid${n}`;
    lid.rotation.x = -LID.upper;
    put(lashGeometry(0.06 + o.lashes * 0.5, o.lashes, 26), lashes, lid);
    put(lidGeometry(-1.3, 30, 8, LID.over - 0.012), skin).rotation.x = -LID.lower;
  }
  // The neck, running out to the shoulders.
  const line = new THREE.SplineCurve([[0.088, -0.222], [0.066, -0.2], [0.056, -0.165], [0.054, -0.13], [0.058, -0.07]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(12);
  head.add(mesh(new THREE.LatheGeometry(line, 28).scale(1, 1, 0.94), skin, 0, 0, -0.004));
}
