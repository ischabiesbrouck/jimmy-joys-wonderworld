import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Color region per vertex; each pedestrian picks their own colors per
 * region. EyeWhite and Mouth have fixed colors; the shader also uses the
 * eye regions for blinking and the mouth for talking. Sleeve is the lower arm:
 * skin with short sleeves, the top's color with long ones.
 */
export const Region = { Skin: 0, Top: 1, Bottom: 2, Shoes: 3, Hair: 4, Eyes: 5, EyeWhite: 6, Mouth: 7, Sleeve: 8 } as const;

/** Adult proportions (m). Children are the same model scaled down. */
export const HIP_Y = 0.9;
export const SHOULDER_Y = 1.4;
export const SHOULDER_X = 0.187;
export const LEG_X = 0.095;
/** Neck pivot above the hips, upper arm and thigh lengths (to the elbow and knee). */
export const NECK_Y = 0.6;
export const UPPER_ARM = 0.29;
export const THIGH = 0.44;
/** Eye and mouth heights in head space (the shader blinks and talks around these). */
export const EYE_Y = 0.155;
export const MOUTH_Y = 0.075;

/** Hair styles: short, long, ponytail, bun, curly, balding, cap. */
export const HAIR_STYLES = 7;

/** Waist joint above the hips (the chest turns and tilts here, against the pelvis). */
export const WAIST_Y = 0.1;
/** Ankle below the knee (the foot rolls from heel to toe here). */
export const SHIN = 0.4;

/** Where the sole is, below the ankle: its height, and the back of the heel and the tip of the toes (z). */
export const SOLE = { y: -0.072, heel: -0.08, toe: 0.155 } as const;

/**
 * The body is a few smooth shapes that bend instead of hinge. Each vertex carries a bend weight: 0 follows the
 * part's first bone, 1 its second (hips → chest, thigh → shin, upper arm → forearm), in between a mix. Every shape
 * is modelled in its first bone's space, in the rest pose (standing, arms hanging).
 */
export interface NpcParts {
  /** Shirt, neck, collar and trouser seat: hips → chest. */
  torso: THREE.BufferGeometry;
  /** Sleeve, lower arm and hand: upper arm (pivot at the shoulder) → forearm. */
  arm: THREE.BufferGeometry;
  /** Trouser leg and sock: thigh (pivot at the hip joint) → shin. */
  leg: THREE.BufferGeometry;
  /** A skirt, and a priest's cassock to the ankles: hips → the thighs. */
  skirt: THREE.BufferGeometry;
  robe: THREE.BufferGeometry;
  /** Shoe with its sole; pivot at the ankle. */
  foot: THREE.BufferGeometry;
  /** Head with a face (eyes, brows, nose, mouth, ears); pivot at the neck. */
  head: THREE.BufferGeometry;
  /** One geometry per hair style; pivot at the neck. */
  hair: THREE.BufferGeometry[];
  /** Glasses (pivot at the neck). */
  glasses: THREE.BufferGeometry;
  /** A white clerical collar (in hip space, following the chest). */
  collar: THREE.BufferGeometry;
  /** A habit: the hood round the neck and down the back (follows the chest); the scapular over the chest and over the
   * robe; the knotted cord round the waist; a sister's veil (head space). */
  hood: THREE.BufferGeometry;
  scapular: THREE.BufferGeometry;
  apron: THREE.BufferGeometry;
  cord: THREE.BufferGeometry;
  veil: THREE.BufferGeometry;
  /** In the right hand (forearm space): a phone, a cup of coffee. */
  phone: THREE.BufferGeometry;
  cup: THREE.BufferGeometry;
  /** What a priest wears at Mass, over a white alb: the chasuble with its golden cross (follows the chest). */
  chasuble: THREE.BufferGeometry;
}

/** Give a shape its color region and bend weight (one number, or by height). */
function tag(geometry: THREE.BufferGeometry, region: number, x = 0, y = 0, z = 0, bend: number | ((y: number) => number) = 0): THREE.BufferGeometry {
  const g = (geometry.index ? geometry.toNonIndexed() : geometry) as THREE.BufferGeometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  g.translate(x, y, z);
  const pos = g.getAttribute('position');
  const part = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    part[i * 2] = region;
    part[i * 2 + 1] = typeof bend === 'number' ? bend : bend(pos.getY(i));
  }
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2));
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('NPC part merge failed');
  const indexed = mergeVertices(merged, 1e-5);
  merged.dispose();
  indexed.computeBoundingSphere();
  return indexed;
}

/**
 * A smooth round tube down the Y axis through [radius, height] points (top first), `depth` times as deep as it is
 * wide (a number, or by height); `z` shifts its middle forward or back by height (a calf, a belly). With `arc` only
 * the strip between two angles (0 = the front).
 */
function tube(points: ReadonlyArray<readonly [number, number]>, opts: { depth?: number | ((y: number) => number); sides?: number; steps?: number; z?: (y: number) => number; arc?: readonly [number, number] } = {}): THREE.BufferGeometry {
  const { depth: deep = 1, sides = 14, steps = points.length * 2, z, arc } = opts;
  const curve = new THREE.CatmullRomCurve3(points.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'centripetal');
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const d = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let r = 0; r <= steps; r++) {
    curve.getPoint(r / steps, p);
    curve.getTangent(r / steps, d);
    const radius = Math.max(0.0005, p.x);
    const mid = z?.(p.y) ?? 0;
    const depth = typeof deep === 'number' ? deep : deep(p.y);
    for (let s = 0; s <= sides; s++) {
      const a = arc ? arc[0] + (s / sides) * (arc[1] - arc[0]) : (s / sides) * Math.PI * 2;
      pos.push(Math.sin(a) * radius, p.y, Math.cos(a) * radius * depth + mid);
      n.set(-Math.sin(a) * d.y, d.x, (-Math.cos(a) * d.y) / depth).normalize();
      nor.push(n.x, n.y, n.z);
      if (r < steps && s < sides) {
        const i = r * (sides + 1) + s;
        const j = i + sides + 1;
        idx.push(i, j, i + 1, i + 1, j, j + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

const sphere = (r: number, w = 12, h = 8): THREE.SphereGeometry => new THREE.SphereGeometry(r, w, h);
/** The top part of a sphere (hair caps), tilted back a little. */
const cap = (r: number, open: number, tilt = -0.3): THREE.BufferGeometry => new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI * open).rotateX(tilt);
/** A bend weight going from 0 at height `from` to 1 at height `to`. */
const bendBetween = (from: number, to: number) => (y: number): number => {
  const t = THREE.MathUtils.clamp((y - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The skull: a ball, narrowing toward the chin. */
function skull(): THREE.BufferGeometry {
  const g = sphere(0.125, 20, 14).scale(1, 1.08, 0.98);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const down = Math.max(0, -pos.getY(i) / 0.135);
    pos.setX(i, pos.getX(i) * (1 - 0.14 * down * down));
    // The back of the head curves in to the neck; the face stays put.
    if (pos.getZ(i) < 0) pos.setZ(i, pos.getZ(i) * (1 - 0.16 * down));
  }
  g.computeVertexNormals();
  return g;
}

/** Build the shared part geometries (smooth, about 4,000 triangles per person). */
export function buildNpcParts(): NpcParts {
  // Shirt: from the neck over sloping shoulders and chest to a loose hem over the trousers, bending at the waist.
  const waist = bendBetween(-0.02, 0.26);
  const torso = merge([
    tag(
      tube([[0.046, 0.607], [0.075, 0.598], [0.13, 0.581], [0.18, 0.552], [0.212, 0.5], [0.218, 0.44], [0.212, 0.37], [0.198, 0.28], [0.186, 0.19], [0.184, 0.1], [0.193, 0.03], [0.202, -0.035], [0.198, -0.046], [0.178, -0.04]], {
        depth: (y) => 0.62 + 0.11 * bendBetween(0.2, -0.02)(y),
        sides: 20,
        steps: 20,
        z: (y) => 0.008 * Math.sin(THREE.MathUtils.clamp((y + 0.05) / 0.65, 0, 1) * Math.PI) - 0.006 * bendBetween(0.35, 0.6)(y),
      }),
      Region.Top, 0, 0, 0, waist,
    ),
    tag(new THREE.CylinderGeometry(0.047, 0.056, 0.12, 14, 1, true), Region.Skin, 0, 0.62, 0, 1),
    tag(new THREE.TorusGeometry(0.06, 0.013, 8, 18).rotateX(Math.PI / 2).scale(1, 1, 0.92), Region.Top, 0, 0.603, 0, 1),
    // The trouser seat, rounded between the legs.
    tag(tube([[0.168, 0.02], [0.179, -0.035], [0.176, -0.08], [0.148, -0.112], [0.085, -0.131], [0.001, -0.136]], { depth: 0.68, sides: 18, steps: 7 }), Region.Bottom),
  ]);

  // Arm: a sleeve with a rounded shoulder and a hem, then the lower arm (skin, or a long sleeve) and a soft mitten hand.
  const elbow = bendBetween(-UPPER_ARM + 0.07, -UPPER_ARM - 0.07);
  const arm = merge([
    tag(tube([[0.001, 0.058], [0.034, 0.05], [0.056, 0.029], [0.0655, -0.006], [0.066, -0.06], [0.0635, -0.13], [0.0645, -0.185], [0.0645, -0.199], [0.052, -0.198]], { sides: 12, steps: 11 }), Region.Top),
    tag(
      tube([[0.052, -0.17], [0.051, -0.225], [0.05, -0.27], [0.05, -0.31], [0.0495, -0.36], [0.044, -0.43], [0.0365, -0.5], [0.035, -0.53]], { sides: 10, steps: 12 }),
      Region.Sleeve, 0, 0, 0, elbow,
    ),
    // Palm facing the thigh, fingers a little curled, a thumb in front.
    tag(sphere(0.04, 10, 7).scale(0.66, 1.05, 0.98), Region.Skin, 0, -0.562, 0.003, 1),
    tag(new THREE.CapsuleGeometry(0.0225, 0.026, 3, 8).rotateX(Math.PI / 2).scale(0.82, 1.65, 1).rotateX(-0.22), Region.Skin, 0, -0.603, 0.01, 1),
    tag(new THREE.CapsuleGeometry(0.0115, 0.036, 2, 6).rotateX(-0.55), Region.Skin, 0, -0.568, 0.043, 1),
  ]);

  // Trouser leg: full thigh, slimmer knee, a little calf at the back, the hem resting on the shoe.
  const knee = bendBetween(-THIGH + 0.085, -THIGH - 0.085);
  const leg = merge([
    tag(
      tube([[0.001, 0.055], [0.046, 0.046], [0.072, 0.016], [0.084, -0.03], [0.088, -0.09], [0.084, -0.19], [0.077, -0.31], [0.0735, -0.38], [0.072, -0.44], [0.072, -0.5], [0.0735, -0.56], [0.07, -0.65], [0.066, -0.74], [0.0675, -0.8], [0.068, -0.812], [0.052, -0.81]], {
        sides: 12,
        steps: 20,
        depth: 1.04,
        z: (y) => 0.007 * Math.exp(-(((y + THIGH) / 0.07) ** 2)) - 0.009 * Math.exp(-(((y + 0.57) / 0.1) ** 2)),
      }),
      Region.Bottom, 0, 0, 0, knee,
    ),
    tag(new THREE.CylinderGeometry(0.043, 0.045, 0.09, 12, 1, true), Region.EyeWhite, 0, -0.82, 0, 1),
  ]);

  // Shoe: a rounded heel and toe on a light oval sole.
  const foot = merge([
    tag(sphere(0.058, 12, 7).scale(0.94, 0.86, 1.08), Region.Shoes, 0, -0.018, -0.012),
    tag(sphere(0.06, 12, 7).scale(0.96, 0.7, 1.4), Region.Shoes, 0, -0.03, 0.07),
    tag(new THREE.CylinderGeometry(0.0575, 0.06, 0.022, 20).scale(1, 1, 1.98), Region.EyeWhite, 0, -0.061, 0.0375),
  ]);

  const head = merge([
    tag(skull(), Region.Skin, 0, 0.14, 0),
    // Eyes: a white, a big dark iris and a little catch-light, so they look friendly and alive; brows and ears.
    ...[1, -1].flatMap((s) => [
      tag(sphere(0.024, 10, 7).scale(1, 1.12, 0.6), Region.EyeWhite, s * 0.045, EYE_Y, 0.108),
      tag(sphere(0.0185, 10, 7).scale(1, 1.1, 0.45), Region.Eyes, s * 0.045, EYE_Y - 0.002, 0.119),
      tag(sphere(0.0055, 6, 4), Region.EyeWhite, s * 0.045 - 0.006, EYE_Y + 0.006, 0.127),
      tag(new THREE.CapsuleGeometry(0.0048, 0.03, 2, 6).rotateZ(Math.PI / 2 - s * 0.14), Region.Hair, s * 0.047, EYE_Y + 0.037, 0.117),
      tag(sphere(0.03, 8, 6).scale(0.45, 1, 0.7), Region.Skin, s * 0.122, 0.14, 0),
    ]),
    tag(sphere(0.0175, 8, 6).scale(1, 0.9, 1.15), Region.Skin, 0, 0.115, 0.124),
    // A gentle smile (an arc; talking stretches it open).
    tag(new THREE.TorusGeometry(0.022, 0.006, 6, 14, Math.PI).rotateZ(Math.PI), Region.Mouth, 0, MOUTH_Y + 0.012, 0.111),
  ]);

  const hair = [
    // 0 short, with a swept fringe
    merge([tag(cap(0.133, 0.54), Region.Hair, 0, 0.157, -0.012), tag(sphere(0.05, 12, 8).scale(1.95, 0.7, 1.15).rotateZ(-0.12), Region.Hair, 0.012, 0.236, 0.056)]),
    // 1 long: cap plus hair down the back to the shoulders
    merge([tag(cap(0.136, 0.6), Region.Hair, 0, 0.155, -0.012), tag(new RoundedBoxGeometry(0.25, 0.26, 0.08, 3, 0.038), Region.Hair, 0, 0.06, -0.085)]),
    // 2 ponytail
    merge([tag(cap(0.134, 0.56), Region.Hair, 0, 0.155, -0.01), tag(sphere(0.04), Region.Hair, 0, 0.19, -0.135), tag(new THREE.CapsuleGeometry(0.03, 0.12, 4, 10).rotateX(0.35), Region.Hair, 0, 0.11, -0.16)]),
    // 3 bun on top
    merge([tag(cap(0.134, 0.56), Region.Hair, 0, 0.155, -0.01), tag(sphere(0.055, 14, 10), Region.Hair, 0, 0.29, -0.04)]),
    // 4 curly: a bumpy round mop
    merge([tag(new THREE.IcosahedronGeometry(0.142, 2).scale(1, 0.82, 1), Region.Hair, 0, 0.215, -0.03), ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => tag(sphere(0.047, 8, 6), Region.Hair, Math.cos(k * 0.698) * 0.105, 0.222 + (k % 3) * 0.018, Math.sin(k * 0.698) * 0.1 - 0.02))]),
    // 5 balding: hair only around the sides and back
    merge([tag(new THREE.SphereGeometry(0.131, 16, 6, Math.PI * 0.87, Math.PI * 1.26, Math.PI * 0.4, Math.PI * 0.2), Region.Hair, 0, 0.14, 0)]),
    // 6 baseball cap (in the hair color) with a visor
    merge([tag(cap(0.138, 0.5, -0.15), Region.Hair, 0, 0.16, -0.005), tag(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 18, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.95).rotateX(0.14), Region.Hair, 0, 0.212, 0.1)]),
  ];

  const glasses = merge([
    ...[1, -1].map((s) => tag(new THREE.TorusGeometry(0.028, 0.0045, 6, 18), Region.Eyes, s * 0.046, EYE_Y, 0.128)),
    tag(new THREE.BoxGeometry(0.03, 0.006, 0.006), Region.Eyes, 0, EYE_Y + 0.008, 0.13),
    ...[1, -1].map((s) => tag(new THREE.BoxGeometry(0.005, 0.006, 0.12), Region.Eyes, s * 0.073, EYE_Y, 0.07)),
  ]);

  // Skirt and cassock flare from under the shirt; lower down they swing along with the thighs. (Closed inside the
  // hem, so you never look into them when someone sits.)
  const flare = (y: number): number => 0.7 + 0.13 * bendBetween(-0.04, -0.2)(y);
  const skirt = merge([
    tag(tube([[0.001, 0.035], [0.166, 0.03], [0.179, -0.04], [0.21, -0.13], [0.238, -0.24], [0.262, -0.35], [0.255, -0.353], [0.18, -0.335], [0.001, -0.325]], { depth: flare, sides: 22, steps: 16 }), Region.Bottom, 0, 0, 0, bendBetween(-0.05, -0.24)),
  ]);
  const flowing = bendBetween(-0.05, -0.32);
  const robe = merge([
    tag(tube([[0.001, 0.035], [0.166, 0.03], [0.179, -0.04], [0.2, -0.15], [0.217, -0.32], [0.238, -0.5], [0.262, -0.68], [0.272, -0.77], [0.265, -0.773], [0.19, -0.74], [0.001, -0.72]], { depth: flare, sides: 22, steps: 20 }), Region.Bottom, 0, 0, 0, flowing),
    ...[0.166, 0.1765, 0.1865, 0.198, 0.211].map((z, k) => tag(sphere(0.007, 6, 5), Region.Hair, 0, -0.18 - k * 0.11, z, flowing)),
  ]);
  // The white band at the front of a priest's collar, on a black collar ring.
  const collar = merge([
    tag(new THREE.TorusGeometry(0.061, 0.018, 8, 18).rotateX(Math.PI / 2), Region.Top, 0, 0.612, 0),
    tag(new RoundedBoxGeometry(0.036, 0.024, 0.014, 2, 0.005), Region.EyeWhite, 0, 0.617, 0.074),
  ]);
  // A habit. The hood lies in folds round the neck and hangs down the back.
  const hood = merge([
    tag(new THREE.TorusGeometry(0.088, 0.034, 10, 22).rotateX(Math.PI / 2 + 0.16).scale(1.08, 1, 0.96), Region.Top, 0, 0.588, -0.006, 1),
    tag(tube([[0.075, 0.602], [0.142, 0.592], [0.198, 0.56], [0.232, 0.505], [0.24, 0.435], [0.232, 0.425]], { depth: 0.7, sides: 22, steps: 10 }), Region.Top, 0, 0, 0, 1),
    tag(sphere(0.105, 16, 12).scale(0.98, 1.15, 0.5), Region.Top, 0, 0.49, -0.15, 1),
  ]);
  // The scapular: a long strip of cloth down the front and the back.
  const strip = (points: Array<readonly [number, number]>, depth: number | ((y: number) => number), wide: number, bend: number | ((y: number) => number), region: number, steps = 12): THREE.BufferGeometry[] =>
    [0, Math.PI].map((mid) => tag(tube(points, { depth, sides: 6, steps, arc: [mid - wide, mid + wide] }), region, 0, 0, 0, bend));
  const scapular = merge(strip([[0.2, 0.55], [0.23, 0.49], [0.234, 0.43], [0.226, 0.36], [0.212, 0.28], [0.2, 0.19], [0.199, 0.1], [0.209, 0.02], [0.216, -0.05]], (y) => 0.64 + 0.12 * bendBetween(0.2, -0.02)(y), 0.52, waist, Region.Top));
  const apron = merge(strip([[0.196, 0.0], [0.206, -0.06], [0.22, -0.16], [0.235, -0.32], [0.255, -0.5], [0.274, -0.66]], (y) => flare(y) + 0.015, 0.46, flowing, Region.Top));
  const cord = merge([
    tag(new THREE.TorusGeometry(0.203, 0.0125, 8, 28).rotateX(Math.PI / 2).scale(1, 1, 0.76), Region.EyeWhite, 0, 0.035, 0, 0),
    ...[0.075, 0.105].flatMap((x, k) => [
      tag(new THREE.CylinderGeometry(0.0095, 0.0095, 0.4 - k * 0.07, 7), Region.EyeWhite, x, -0.16 + k * 0.035, 0.18, flowing),
      ...[0, 1, 2].map((n) => tag(sphere(0.0165, 7, 5), Region.EyeWhite, x, -0.2 - n * 0.07 + k * 0.06, 0.182, flowing)),
    ]),
  ]);
  // A sister's veil: dark cloth over a white band, falling over the shoulders and the back.
  const veil = merge([
    tag(cap(0.1385, 0.54, -0.33), Region.EyeWhite, 0, 0.157, -0.011),
    tag(cap(0.146, 0.52, -0.62), Region.Top, 0, 0.157, -0.014),
    tag(tube([[0.143, 0.2], [0.149, 0.13], [0.158, 0.05], [0.178, -0.04], [0.203, -0.13], [0.21, -0.2], [0.205, -0.203]], { depth: 0.9, sides: 18, steps: 12, arc: [Math.PI * 0.44, Math.PI * 1.56] }), Region.Top, 0, 0, -0.008),
    tag(new THREE.TorusGeometry(0.083, 0.024, 8, 20).rotateX(Math.PI / 2 + 0.12).scale(1.05, 1, 0.95), Region.EyeWhite, 0, -0.012, 0.004),
  ]);
  // The chasuble: a wide, round cloak without sleeves; the hands come out in front.
  const mantle: Array<readonly [number, number]> = [[0.07, 0.606], [0.142, 0.592], [0.205, 0.565], [0.252, 0.51], [0.286, 0.39], [0.308, 0.2], [0.322, 0.0], [0.326, -0.2], [0.318, -0.34], [0.308, -0.345]];
  const wrap = (y: number): number => 0.6 + 0.2 * bendBetween(0.55, -0.1)(y);
  const over = mantle.slice(2, 9).map(([r, y]) => [r + 0.004, y] as const);
  const chasuble = merge([
    tag(tube(mantle, { depth: wrap, sides: 28, steps: 20 }), Region.Top, 0, 0, 0, 1),
    ...strip(over, wrap, 0.12, 1, Region.Bottom, 16),
    ...strip([[0.292, 0.36], [0.298, 0.3]].map(([r, y]) => [r! + 0.006, y!] as const), wrap, 0.52, 1, Region.Bottom, 2),
  ]);
  const phone = merge([tag(new RoundedBoxGeometry(0.07, 0.145, 0.013, 2, 0.006), Region.Top, 0, -0.335, 0.034)]);
  const cup = merge([
    tag(new THREE.CylinderGeometry(0.039, 0.03, 0.105, 14).rotateX(Math.PI / 2), Region.EyeWhite, 0, -0.325, 0.045),
    tag(new THREE.CylinderGeometry(0.041, 0.041, 0.014, 14).rotateX(Math.PI / 2), Region.Top, 0, -0.325, 0.1),
    tag(new THREE.CylinderGeometry(0.0375, 0.034, 0.045, 14).rotateX(Math.PI / 2), Region.Top, 0, -0.325, 0.045),
  ]);
  return { torso, arm, leg, skirt, robe, foot, head, hair, glasses, collar, hood, scapular, apron, cord, veil, chasuble, phone, cup };
}

/** Friendly, varied looks (colorblind-safe contrast between top and bottom). */
export const SKIN = [0xffdbb8, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e];
export const HAIR = [0x2b1d14, 0x5a3825, 0x8a5a36, 0xd8b068, 0x1c1c1c, 0xa0a0a0, 0xb8452a];
export const TOPS = [0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b, 0xf07830, 0x7b4f9d, 0xf4f4f0, 0x2ab0b0, 0xff7eb6, 0x3a4a6a];
export const BOTTOMS = [0x2e3a5a, 0x3a3f45, 0x6b5a40, 0x1f2a44, 0x8a8f96, 0x4a6a8a, 0xc8b89a];
