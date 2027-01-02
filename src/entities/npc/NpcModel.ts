import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { ADULT_HEAD, EYE, HAIRLINE, LID, beardGeometry, byAzimuth, curtain, earGeometry, hairShell, handGeometry, headGeometry, lashGeometry, lidGeometry, lock, onHead, rod, shoeGeometry } from '../BodyShapes';

/**
 * What each vertex belongs to; the shader gives every person their own colours per region and paints the rest of the
 * detail on top: a face, an iris, stripes and seams on a shirt. The lower arm is skin with short sleeves and the
 * top's colour with long ones; the upper lids and lashes turn down to blink.
 */
export const Region = {
  Skin: 0, Top: 1, Bottom: 2, Shoes: 3, Hair: 4, Dark: 5, White: 6, Arm: 8, Face: 9, Eye: 10, Lid: 11, Lash: 12, Sleeve: 13, Leg: 14,
  /** Anything in the top's colour without its print; something in the accent colour, woven or knitted. */
  Cloth: 15, Accent: 16, Knit: 17,
} as const;

/** Adult proportions (m). Children are the same model scaled down. */
export const HIP_Y = 0.9;
export const SHOULDER_Y = 1.4;
export const SHOULDER_X = 0.18;
export const LEG_X = 0.095;
/** Neck pivot above the hips, upper arm and thigh lengths (to the elbow and knee). */
export const NECK_Y = 0.6;
export const UPPER_ARM = 0.29;
export const THIGH = 0.44;
/** The head: its middle above the neck, and half its width (m). */
export const HEAD_Y = 0.14;
export const HEAD_R = 0.125;

/** Hair styles: short, long, ponytail, bun, curly, balding, baseball cap, bob with a fringe, swept up, woolly hat, plaits. */
export const HAIR_STYLES = 11;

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
  /** Sleeve, lower arm and hand, left and right: upper arm (pivot at the shoulder) → forearm. */
  armL: THREE.BufferGeometry;
  armR: THREE.BufferGeometry;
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
  /** Worn over or with the clothes (in hip space, following the chest): an open jacket, a hood with its cords and a
   * pocket, a scarf, a rucksack, the collar of a shirt. And a beard (head space). */
  jacket: THREE.BufferGeometry;
  hoodie: THREE.BufferGeometry;
  scarf: THREE.BufferGeometry;
  pack: THREE.BufferGeometry;
  shirtCollar: THREE.BufferGeometry;
  beard: THREE.BufferGeometry;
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
 * `x` shifts it sideways by height (a shoulder running in to the neck).
 */
function tube(points: ReadonlyArray<readonly [number, number]>, opts: { depth?: number | ((y: number) => number); sides?: number; steps?: number; z?: (y: number) => number; x?: (y: number) => number; arc?: readonly [number, number] } = {}): THREE.BufferGeometry {
  const { depth: deep = 1, sides = 14, steps = points.length * 2, z, x, arc } = opts;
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
    const aside = x?.(p.y) ?? 0;
    const depth = typeof deep === 'number' ? deep : deep(p.y);
    for (let s = 0; s <= sides; s++) {
      const a = arc ? arc[0] + (s / sides) * (arc[1] - arc[0]) : (s / sides) * Math.PI * 2;
      pos.push(Math.sin(a) * radius + aside, p.y, Math.cos(a) * radius * depth + mid);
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

/** The shirt: [radius, height] from the neck over sloping shoulders and chest to a loose hem. */
const SHIRT: ReadonlyArray<readonly [number, number]> = [[0.05, 0.608], [0.079, 0.599], [0.117, 0.586], [0.154, 0.567], [0.18, 0.54], [0.195, 0.5], [0.2, 0.44], [0.196, 0.37], [0.185, 0.28], [0.176, 0.19], [0.175, 0.1], [0.187, 0.03], [0.202, -0.032], [0.2, -0.045], [0.184, -0.04]];
const waist = bendBetween(-0.02, 0.26);
const shirtDepth = (y: number): number => 0.64 + 0.09 * bendBetween(0.2, -0.02)(y);
/** A chest, a hollow back, shoulders a little behind. */
const shirtZ = (y: number): number => 0.011 * Math.exp(-(((y - 0.4) / 0.13) ** 2)) - 0.008 * bendBetween(0.42, 0.6)(y) + 0.004 * Math.exp(-(((y - 0.05) / 0.1) ** 2));
/** A garment lying `lift` over the shirt. */
const over = (points: ReadonlyArray<readonly [number, number]>, lift: number): Array<readonly [number, number]> => points.map(([r, y]) => [r + lift, y] as const);

/** Something from head units to its place on the neck. */
const onNeck = (g: THREE.BufferGeometry, region: number): THREE.BufferGeometry => tag(g.scale(HEAD_R, HEAD_R, HEAD_R), region, 0, HEAD_Y, 0);

/** One of two levels of detail: 1 seen from close by, 0 from across the street. */
type Detail = 0 | 1;

function buildTorso(detail: Detail): THREE.BufferGeometry {
  const fine = detail === 1;
  return merge([
    tag(tube(SHIRT, { depth: shirtDepth, sides: fine ? 28 : 12, steps: fine ? 24 : 10, z: shirtZ }), Region.Top, 0, 0, 0, waist),
    // The neck, leaning forward a little to the head.
    tag(tube([[0.046, 0.69], [0.0455, 0.64], [0.05, 0.605], [0.066, 0.57]], { sides: fine ? 16 : 8, steps: fine ? 6 : 2, z: (y) => 0.05 * (y - 0.6) - 0.006 }), Region.Skin, 0, 0, 0, 1),
    ...(fine ? [tag(new THREE.TorusGeometry(0.0575, 0.0095, 8, 24).rotateX(Math.PI / 2 + 0.1).scale(1.02, 1.1, 0.95), Region.Cloth, 0, 0.603, -0.004, 1)] : []),
    // The trouser seat, slanting back to the crotch between the legs.
    tag(tube([[0.166, 0.02], [0.178, -0.035], [0.17, -0.06], [0.14, -0.085], [0.08, -0.1], [0.001, -0.104]], { depth: (y) => 0.7 - 0.6 * bendBetween(-0.03, -0.1)(y), sides: fine ? 20 : 10, steps: fine ? 8 : 4 }), Region.Bottom),
  ]);
}

/** Sleeve with a rounded shoulder running in to the neck, lower arm, and a hand with fingers. */
function buildArm(side: number, detail: Detail): THREE.BufferGeometry {
  const fine = detail === 1;
  const elbow = bendBetween(-UPPER_ARM + 0.07, -UPPER_ARM - 0.07);
  const inward = (y: number): number => -side * 0.036 * bendBetween(-0.05, 0.058)(y);
  const size = 0.172;
  return merge([
    tag(tube([[0.001, 0.061], [0.036, 0.053], [0.055, 0.032], [0.062, -0.004], [0.0625, -0.06], [0.0585, -0.13], [0.0575, -0.185], [0.0575, -0.199], [0.047, -0.198]], { sides: fine ? 14 : 6, steps: fine ? 13 : 5, x: inward, depth: 1.04 }), Region.Sleeve),
    tag(tube([[0.046, -0.165], [0.0445, -0.225], [0.044, -0.27], [0.0448, -0.31], [0.0445, -0.36], [0.039, -0.43], [0.031, -0.5], [0.0265, -0.535], [0.021, -0.552]], { sides: fine ? 12 : 6, steps: fine ? 13 : 5, z: (y) => -0.004 * Math.exp(-(((y + UPPER_ARM) / 0.05) ** 2)) }), Region.Arm, 0, 0, 0, elbow),
    tag(handGeometry(side, { detail, mitten: !fine, plump: 0.1 }).scale(size, size, size), Region.Skin, 0, -0.538, 0.002, 1),
  ]);
}

/** Trouser leg: full thigh, slimmer knee, a calf at the back, the hem resting on the shoe. */
function buildLeg(detail: Detail): THREE.BufferGeometry {
  const fine = detail === 1;
  const knee = bendBetween(-THIGH + 0.085, -THIGH - 0.085);
  return merge([
    tag(
      tube([[0.001, 0.046], [0.04, 0.038], [0.064, 0.012], [0.079, -0.03], [0.09, -0.07], [0.0935, -0.105], [0.0855, -0.19], [0.072, -0.31], [0.0675, -0.38], [0.066, -0.44], [0.0655, -0.5], [0.0665, -0.56], [0.0635, -0.65], [0.06, -0.74], [0.0625, -0.797], [0.0635, -0.813], [0.05, -0.811]], {
        sides: fine ? 14 : 7,
        steps: fine ? 22 : 9,
        depth: 1.05,
        z: (y) => 0.008 * Math.exp(-(((y + THIGH) / 0.07) ** 2)) - 0.011 * Math.exp(-(((y + 0.57) / 0.1) ** 2)),
      }),
      Region.Leg, 0, 0, 0, knee,
    ),
    tag(new THREE.CylinderGeometry(0.035, 0.032, 0.09, fine ? 12 : 6, 1, true), Region.White, 0, -0.82, 0, 1),
  ]);
}

function buildFoot(detail: Detail): THREE.BufferGeometry {
  const shoe = shoeGeometry({ heel: SOLE.heel, toe: SOLE.toe, half: 0.053, sole: SOLE.y, top: 0.03, thick: 0.022, detail });
  const parts = [tag(shoe.upper, Region.Shoes), tag(shoe.sole, Region.White)];
  if (detail) parts.push(tag(shoe.laces, Region.White), tag(shoe.collar, Region.Shoes));
  return merge(parts);
}

function buildHead(detail: Detail): THREE.BufferGeometry {
  const fine = detail === 1;
  const eye = (g: THREE.BufferGeometry, s: number): THREE.BufferGeometry => g.scale(EYE.r, EYE.r, EYE.r).translate(s * EYE.x, EYE.y, EYE.z);
  return merge([
    onNeck(headGeometry(ADULT_HEAD, fine ? 44 : 18, fine ? 30 : 13), Region.Face),
    ...[1, -1].flatMap((s) => [
      onNeck(eye(new THREE.SphereGeometry(1, fine ? 14 : 8, fine ? 10 : 6), s), Region.Eye),
      onNeck(earGeometry(s, fine ? 12 : 6, fine ? 9 : 5), Region.Face),
      onNeck(eye(lidGeometry(2, fine ? 10 : 5, fine ? 5 : 2).rotateX(-LID.upper), s), Region.Lid),
      ...(fine ? [onNeck(eye(lidGeometry(-1.3, 10, 4).rotateX(-LID.lower), s), Region.Skin), onNeck(eye(lashGeometry(0.11, 0.09, 10).rotateX(-LID.upper), s), Region.Lash)] : []),
    ]),
  ]);
}

/** Hair, one shape per style, in head units round the head's middle. */
function buildHair(detail: Detail): THREE.BufferGeometry[] {
  const fine = detail === 1;
  const H = ADULT_HEAD;
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const rows = fine ? 11 : 5;
  const cols = fine ? 30 : 12;
  const line = byAzimuth(HAIRLINE);
  /** A lock along directions from the middle of the head, each with its own height off the skin. */
  const strand = (pts: ReadonlyArray<readonly [number, number, number, number]>, width: number, thick: number, steps = 7): THREE.BufferGeometry =>
    lock(pts.map(([x, y, z, lift]) => onHead(H, V(x, y, z), lift)), width, thick, { steps: fine ? steps : 3, sides: fine ? 6 : 4 });
  const wavy = (lift: number, n = 9, depth = 0.018) => (az: number, t: number): number => lift * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 1.2))) + depth * Math.sin(az * n + t * 2) * Math.sin(Math.PI * Math.min(1, t));
  const shell = (lift: (az: number, t: number, d: THREE.Vector3) => number, edge = line, extra: { from?: (az: number) => number; rows?: number; cols?: number } = {}): THREE.BufferGeometry => hairShell(H, { edge, lift, rows, cols, ...extra });
  const hair = (...parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] => parts.map((g) => onNeck(g, Region.Hair));
  // Pulled back tight, with the hairline free all round.
  const tight = byAzimuth([[0, 51], [30, 53], [55, 62], [80, 82], [95, 84], [110, 98], [130, 116], [180, 124]]);
  const band = (at: THREE.Vector3, r: number, turn: number): THREE.BufferGeometry => onNeck(new THREE.TorusGeometry(r, r * 0.32, fine ? 7 : 4, fine ? 14 : 7).rotateX(turn).translate(at.x, at.y, at.z), Region.Accent);

  // A fringe of locks falling from a side parting over the forehead.
  const fringe = (fine ? [0, 1, 2, 3, 4, 5] : [0, 2, 4]).map((k) => {
    const x = -0.52 + k * 0.2;
    return strand([[0.28 - k * 0.02, 0.95, 0.42, 0.06], [x * 0.55 + 0.1, 0.86, 0.66, 0.12], [x * 0.95, 0.68, 0.82, 0.1], [x * 1.15 - 0.03, 0.52 + Math.abs(x) * 0.02, 0.9, 0.03]], 0.27, 0.13);
  });
  const short = hair(shell(wavy(0.085)), ...fringe);

  const long = hair(
    shell(wavy(0.085, 7, 0.012)),
    curtain(H, { from: 60, length: 1.75, rows: fine ? 11 : 4, cols: fine ? 34 : 12, lift: 0.085, wave: 0.022, top: 0.5 }),
    ...[1, -1].flatMap((s) => [
      strand([[s * 0.12, 0.98, 0.3, 0.07], [s * 0.5, 0.78, 0.62, 0.11], [s * 0.86, 0.3, 0.52, 0.1], [s * 0.98, -0.1, 0.34, 0.07]], 0.3, 0.13),
      lock([V(s * 0.93, 0.25, 0.34), V(s * 1.06, -0.2, 0.3), V(s * 1.04, -0.75, 0.24), V(s * 0.93, -1.22, 0.2)], 0.3, 0.16, { steps: fine ? 8 : 3, sides: fine ? 6 : 4, center: V(0, -0.3, 0) }),
    ]),
  );

  const ponytail = [
    ...hair(
      shell((az, t) => 0.05 + 0.012 * Math.sin(az * 16) * t, tight),
      rod([V(0, 0.42, -1.1), V(0, 0.36, -1.36), V(0, -0.1, -1.5), V(0, -0.75, -1.36), V(0.03, -1.2, -1.3)], [0.15, 0.21, 0.23, 0.16, 0.03], fine ? 10 : 5, fine ? 12 : 4, (t, a) => 0.1 * Math.sin(a * 4 + t * 7)),
    ),
    band(V(0, 0.42, -1.14), 0.155, 0.25),
  ];

  const knot = new THREE.SphereGeometry(0.4, fine ? 18 : 8, fine ? 13 : 6);
  const kp = knot.getAttribute('position');
  for (let i = 0; i < kp.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(kp, i);
    const k = 1 + 0.09 * Math.sin(Math.atan2(v.z, v.x) * 2 + v.y * 15);
    kp.setXYZ(i, v.x * k, v.y * 0.84, v.z * k);
  }
  knot.computeVertexNormals();
  const bun = [...hair(shell((az, t) => 0.055 + 0.014 * Math.sin(az * 15) * t, tight), knot.rotateX(-0.35).translate(0, 1.16, -0.42)), band(V(0, 0.99, -0.34), 0.25, Math.PI / 2 - 0.35)];

  // Curls: round springs of hair, packed all over.
  const curls = Array.from({ length: 150 }, (_, i) => {
    const y = 1 - (i / 149) * 1.62;
    const a = i * 2.39996;
    const h = Math.sqrt(Math.max(0, 1 - y * y));
    return V(Math.sin(a) * h, y, Math.cos(a) * h);
  });
  const balls = curls.filter((d, i) => (fine || i % 4 === 0) && Math.acos(d.y) < (byAzimuth([[0, 54], [30, 57], [55, 66], [75, 90], [95, 92], [125, 108], [180, 116]])(Math.atan2(d.x, d.z)) * Math.PI) / 180);
  const curly = hair(
    shell(() => 0.12),
    ...balls.map((d, i) => {
      const r = (fine ? 0.215 : 0.4) * (0.85 + 0.3 * ((i * 0.618) % 1));
      const at = onHead(H, d, fine ? 0.075 : 0.02);
      return sphere(r, fine ? 7 : 5, fine ? 5 : 3).scale(1, 0.85, 1).rotateX(i).rotateY(i * 2.1).translate(at.x, at.y, at.z);
    }),
  );

  const balding = hair(shell((az, t) => THREE.MathUtils.lerp(-0.06, 0.055 + 0.015 * Math.sin(az * 12) * t, bendBetween(0.45, 0.05)(Math.cos(az))), line, { from: byAzimuth([[0, 52], [60, 59], [75, 74], [100, 66], [180, 72]]), rows: fine ? 7 : 3 }));

  // A baseball cap over short hair: six panels, a button, a curved peak.
  const crown = hairShell(H, { edge: byAzimuth([[0, 60], [90, 72], [180, 84]]), rows: fine ? 9 : 4, cols: fine ? 30 : 12, edgeLift: 0.13, lift: (az, t) => 0.17 + 0.05 * (1 - t) - (fine ? 0.008 * Math.exp(-((Math.sin(az * 3) / 0.16) ** 2)) : 0) });
  const peak = tube([[0.97, 0.05], [1.5, 0.0], [1.53, -0.02], [1.5, -0.035], [0.97, 0.0]], { sides: fine ? 14 : 6, steps: fine ? 8 : 4, arc: [-0.92, 0.92] });
  const pp = peak.getAttribute('position');
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i);
    pp.setXYZ(i, x * 0.84, pp.getY(i) + 0.56 - 0.17 * x * x - 0.3 * Math.max(0, pp.getZ(i) - 0.95), pp.getZ(i) * (1 - 0.2 * Math.abs(x)));
  }
  peak.computeVertexNormals();
  const baseball = [
    ...hair(shell(() => 0.06, line, { from: byAzimuth([[0, 50], [180, 60]]), rows: fine ? 6 : 3 })),
    onNeck(crown, Region.Accent),
    onNeck(peak, Region.Accent),
    onNeck(new THREE.SphereGeometry(0.06, 7, 5).scale(1, 0.6, 1).translate(0, 1.28, 0), Region.Accent),
  ];

  const bob = hair(
    shell(wavy(0.095, 8, 0.01)),
    curtain(H, { from: 55, length: 1.14, rows: fine ? 9 : 4, cols: fine ? 34 : 12, lift: 0.105, wave: 0.014, tuck: 0.16, top: 0.5 }),
    ...(fine ? [-3, -2, -1, 0, 1, 2, 3] : [-2, 0, 2]).map((k) => strand([[k * 0.05, 0.98, 0.2, 0.08], [k * 0.13, 0.84, 0.56, 0.13], [k * 0.18, 0.62, 0.8, 0.09], [k * 0.195, 0.43, 0.9, 0.04]], fine ? 0.25 : 0.42, 0.11)),
  );

  // Swept up and back from the forehead, short at the sides.
  const swept = hair(
    shell((az, t) => 0.05 + 0.07 * (1 - t) + 0.01 * Math.sin(az * 14) * t),
    ...(fine ? [-3, -2, -1, 0, 1, 2, 3] : [-2, 0, 2]).map((k) => strand([[k * 0.17, 0.62 - Math.abs(k) * 0.01, 0.8, 0.0], [k * 0.165 + 0.03, 0.82, 0.68, 0.25 - Math.abs(k) * 0.02], [k * 0.15 + 0.07, 0.98, 0.25, 0.24 - Math.abs(k) * 0.02], [k * 0.14 + 0.08, 0.9, -0.35, 0.09]], fine ? 0.28 : 0.44, 0.17, 9)),
  );

  const woolly = [
    ...hair(shell(() => 0.06, line, { from: byAzimuth([[0, 48], [180, 60]]), rows: fine ? 6 : 3 })),
    onNeck(hairShell(H, { edge: byAzimuth([[0, 56], [70, 74], [180, 92]]), rows: fine ? 10 : 4, cols: fine ? 36 : 12, edgeLift: 0.12, lift: (az, t) => 0.15 + 0.16 * (1 - t) ** 2 + (fine ? 0.014 * Math.sin(az * 18) : 0) }), Region.Knit),
    onNeck(hairShell(H, { edge: byAzimuth([[0, 62], [70, 80], [180, 99]]), from: byAzimuth([[0, 47], [70, 64], [180, 82]]), rows: 5, cols: fine ? 36 : 12, edgeLift: 0.06, lift: (az) => 0.2 + (fine ? 0.016 * Math.sin(az * 18) : 0) }), Region.Knit),
    onNeck(new THREE.IcosahedronGeometry(0.24, fine ? 2 : 1).translate(0, 1.42, -0.04), Region.White),
  ];

  const plaits = [
    ...hair(
      shell((az, t) => 0.055 + 0.012 * Math.sin(az * 14) * t, line),
      ...[1, -1].map((s) => rod([V(s * 0.86, 0.02, -0.3), V(s * 1.06, -0.25, -0.18), V(s * 1.04, -0.7, 0.08), V(s * 0.92, -1.15, 0.3), V(s * 0.88, -1.42, 0.36)], [0.13, 0.16, 0.155, 0.13, 0.05], fine ? 8 : 5, fine ? 18 : 4, (t, a) => (fine ? 0.2 * Math.abs(Math.sin(t * 20 + (Math.cos(a) > 0 ? 0 : 1.57))) - 0.06 : 0))),
    ),
    ...[1, -1].map((s) => band(V(s * 0.905, -1.24, 0.325), 0.115, Math.PI / 2 + 0.3)),
  ];

  return [short, long, ponytail, bun, curly, balding, baseball, bob, swept, woolly, plaits].map(merge);
}

/** The parts seen from a distance, with about a sixth of the triangles. */
export type FarParts = Pick<NpcParts, 'torso' | 'armL' | 'armR' | 'leg' | 'foot' | 'head' | 'hair'>;

const bodyParts = (detail: Detail): FarParts => ({
  torso: buildTorso(detail), armL: buildArm(1, detail), armR: buildArm(-1, detail), leg: buildLeg(detail), foot: buildFoot(detail), head: buildHead(detail), hair: buildHair(detail),
});

let made: { near: NpcParts; far: FarParts } | null = null;

/** All shapes, near and far (made once; everybody who draws people takes copies). */
export function npcParts(): { near: NpcParts; far: FarParts } {
  return (made ??= { near: buildNpcParts(), far: bodyParts(0) });
}

/** The shapes for close by (about 11,000 triangles per person). */
function buildNpcParts(): NpcParts {
  const eyeY = HEAD_Y + EYE.y * HEAD_R;
  const eyeX = EYE.x * HEAD_R;
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const glasses = merge([
    ...[1, -1].map((s) => tag(new THREE.TorusGeometry(0.0315, 0.0032, 7, 26).scale(1.04, 0.95, 1).rotateY(s * 0.2), Region.Dark, s * (eyeX + 0.002), eyeY - 0.002, 0.1195)),
    tag(rod([V(-0.015, 0, 0), V(0, 0.004, 0.003), V(0.015, 0, 0)], [0.003, 0.003, 0.003], 6, 5), Region.Dark, 0, eyeY + 0.004, 0.124),
    ...[1, -1].map((s) => tag(rod([V(s * 0.078, 0.004, 0.11), V(s * 0.118, 0.004, 0.05), V(s * 0.128, 0, -0.01), V(s * 0.127, -0.018, -0.028)], [0.003, 0.0028, 0.0028, 0.0024], 5, 7), Region.Dark, 0, eyeY, 0)),
  ]);

  // Skirt and cassock flare from under the shirt; lower down they swing along with the thighs. (Closed inside the
  // hem, so you never look into them when someone sits.)
  const flare = (y: number): number => 0.67 + 0.16 * bendBetween(-0.04, -0.2)(y);
  const skirt = merge([
    tag(tube([[0.001, 0.025], [0.15, 0.02], [0.168, -0.04], [0.206, -0.13], [0.238, -0.24], [0.262, -0.35], [0.255, -0.353], [0.18, -0.335], [0.001, -0.325]], { depth: flare, sides: 22, steps: 16 }), Region.Bottom, 0, 0, 0, bendBetween(-0.05, -0.24)),
  ]);
  const flowing = bendBetween(-0.05, -0.32);
  const robe = merge([
    tag(tube([[0.001, 0.035], [0.166, 0.03], [0.179, -0.04], [0.2, -0.15], [0.217, -0.32], [0.238, -0.5], [0.262, -0.68], [0.272, -0.77], [0.265, -0.773], [0.19, -0.74], [0.001, -0.72]], { depth: flare, sides: 22, steps: 20 }), Region.Bottom, 0, 0, 0, flowing),
    ...[0.166, 0.1765, 0.1865, 0.198, 0.211].map((z, k) => tag(sphere(0.007, 6, 5), Region.Hair, 0, -0.18 - k * 0.11, z, flowing)),
  ]);
  // The white band at the front of a priest's collar, on a black collar ring.
  const collar = merge([
    tag(new THREE.TorusGeometry(0.059, 0.018, 10, 26).rotateX(Math.PI / 2), Region.Cloth, 0, 0.612, 0),
    tag(new RoundedBoxGeometry(0.036, 0.024, 0.014, 2, 0.005), Region.White, 0, 0.617, 0.072),
  ]);
  // A habit. The hood lies in folds round the neck and hangs down the back.
  const hood = merge([
    tag(new THREE.TorusGeometry(0.088, 0.034, 10, 22).rotateX(Math.PI / 2 + 0.16).scale(1.08, 1, 0.96), Region.Cloth, 0, 0.588, -0.006, 1),
    tag(tube([[0.075, 0.602], [0.142, 0.592], [0.198, 0.56], [0.232, 0.505], [0.24, 0.435], [0.232, 0.425]], { depth: 0.7, sides: 22, steps: 10 }), Region.Cloth, 0, 0, 0, 1),
    tag(sphere(0.105, 16, 12).scale(0.98, 1.15, 0.5), Region.Cloth, 0, 0.49, -0.15, 1),
  ]);
  // The scapular: a long strip of cloth down the front and the back.
  const strip = (points: Array<readonly [number, number]>, depth: number | ((y: number) => number), wide: number, bend: number | ((y: number) => number), region: number, steps = 12): THREE.BufferGeometry[] =>
    [0, Math.PI].map((mid) => tag(tube(points, { depth, sides: 6, steps, arc: [mid - wide, mid + wide] }), region, 0, 0, 0, bend));
  const scapular = merge(strip([[0.2, 0.55], [0.23, 0.49], [0.234, 0.43], [0.226, 0.36], [0.212, 0.28], [0.2, 0.19], [0.199, 0.1], [0.209, 0.02], [0.216, -0.05]], (y) => 0.64 + 0.12 * bendBetween(0.2, -0.02)(y), 0.52, waist, Region.Cloth));
  const apron = merge(strip([[0.196, 0.0], [0.206, -0.06], [0.22, -0.16], [0.235, -0.32], [0.255, -0.5], [0.274, -0.66]], (y) => flare(y) + 0.015, 0.46, flowing, Region.Cloth));
  const cord = merge([
    tag(new THREE.TorusGeometry(0.203, 0.0125, 8, 28).rotateX(Math.PI / 2).scale(1, 1, 0.76), Region.White, 0, 0.035, 0, 0),
    ...[0.075, 0.105].flatMap((x, k) => [
      tag(new THREE.CylinderGeometry(0.0095, 0.0095, 0.4 - k * 0.07, 7), Region.White, x, -0.16 + k * 0.035, 0.18, flowing),
      ...[0, 1, 2].map((n) => tag(sphere(0.0165, 7, 5), Region.White, x, -0.2 - n * 0.07 + k * 0.06, 0.182, flowing)),
    ]),
  ]);
  // A sister's veil: dark cloth over a white band, falling over the shoulders and the back.
  const veil = merge([
    tag(cap(0.1385, 0.54, -0.33), Region.White, 0, 0.157, -0.011),
    tag(cap(0.146, 0.52, -0.62), Region.Cloth, 0, 0.157, -0.014),
    tag(tube([[0.143, 0.2], [0.149, 0.13], [0.158, 0.05], [0.178, -0.04], [0.203, -0.13], [0.21, -0.2], [0.205, -0.203]], { depth: 0.9, sides: 18, steps: 12, arc: [Math.PI * 0.44, Math.PI * 1.56] }), Region.Cloth, 0, 0, -0.008),
    tag(new THREE.TorusGeometry(0.083, 0.024, 8, 20).rotateX(Math.PI / 2 + 0.12).scale(1.05, 1, 0.95), Region.White, 0, -0.012, 0.004),
  ]);
  // The chasuble: a wide, round cloak without sleeves; the hands come out in front.
  const mantle: Array<readonly [number, number]> = [[0.07, 0.606], [0.142, 0.592], [0.205, 0.565], [0.252, 0.51], [0.286, 0.39], [0.308, 0.2], [0.322, 0.0], [0.326, -0.2], [0.318, -0.34], [0.308, -0.345]];
  const wrap = (y: number): number => 0.6 + 0.2 * bendBetween(0.55, -0.1)(y);
  const chasuble = merge([
    tag(tube(mantle, { depth: wrap, sides: 28, steps: 20 }), Region.Cloth, 0, 0, 0, 1),
    ...strip(over(mantle.slice(2, 9), 0.004), wrap, 0.12, 1, Region.Bottom, 16),
    ...strip(over([[0.292, 0.36], [0.298, 0.3]], 0.006), wrap, 0.52, 1, Region.Bottom, 2),
  ]);
  const phone = merge([tag(new RoundedBoxGeometry(0.07, 0.145, 0.013, 2, 0.006), Region.Cloth, 0, -0.335, 0.034)]);
  const cup = merge([
    tag(new THREE.CylinderGeometry(0.039, 0.03, 0.105, 14).rotateX(Math.PI / 2), Region.White, 0, -0.325, 0.045),
    tag(new THREE.CylinderGeometry(0.041, 0.041, 0.014, 14).rotateX(Math.PI / 2), Region.Cloth, 0, -0.325, 0.1),
    tag(new THREE.CylinderGeometry(0.0375, 0.034, 0.045, 14).rotateX(Math.PI / 2), Region.Cloth, 0, -0.325, 0.045),
  ]);

  // A jacket, worn open: the cloth round the back, a turned-over edge down both fronts, and a collar lying down.
  const coat: Array<readonly [number, number]> = [[0.094, 0.606], ...over(SHIRT.slice(2, 12), 0.013), [0.217, -0.045], [0.222, -0.076], [0.218, -0.083], [0.2, -0.079]];
  const open = 0.36;
  // (Below the shirt it stands out more, so a striding leg stays under it.)
  const loose = bendBetween(0.02, -0.07);
  const front = { depth: (y: number) => shirtDepth(y) + 0.02 + 0.15 * loose(y), z: shirtZ };
  const jacket = merge([
    tag(tube(coat, { ...front, sides: 26, steps: 22, arc: [open, Math.PI * 2 - open] }), Region.Cloth, 0, 0, 0, waist),
    ...[1, -1].map((s) => tag(tube(over(coat.slice(1, -2), 0.006), { ...front, sides: 4, steps: 20, arc: s > 0 ? [open - 0.03, open + 0.17] : [-open - 0.17, -open + 0.03] }), Region.Cloth, 0, 0, 0, waist)),
    tag(tube([[0.068, 0.614], [0.077, 0.625], [0.093, 0.617], [0.118, 0.594], [0.13, 0.577]], { sides: 20, steps: 8, depth: 0.94, arc: [0.5, Math.PI * 2 - 0.5] }), Region.Cloth, 0, 0, -0.006, 1),
    // Pockets with a flap.
    ...[1, -1].map((s) => tag(new RoundedBoxGeometry(0.085, 0.022, 0.012, 2, 0.005).rotateY(s * 0.62), Region.Cloth, s * 0.118, 0.03, 0.132, 0)),
  ]);
  const hoodie = merge([
    tag(new THREE.TorusGeometry(0.082, 0.026, 10, 26).rotateX(Math.PI / 2 + 0.2).scale(1.05, 1, 0.95), Region.Cloth, 0, 0.594, -0.012, 1),
    tag(sphere(0.1, 20, 12).scale(1.3, 1.0, 0.42), Region.Cloth, 0, 0.528, -0.118, 1),
    tag(tube(over([[0.184, 0.19], [0.181, 0.1], [0.189, 0.03]], 0.008), { ...front, sides: 12, steps: 6, arc: [-0.72, 0.72] }), Region.Cloth, 0, 0, 0, waist),
    ...[1, -1].map((s) => tag(rod([V(s * 0.034, 0.575, 0.088), V(s * 0.038, 0.53, 0.118), V(s * 0.04, 0.45 - s * 0.012, 0.142)], [0.0035, 0.0035, 0.005], 5, 6), Region.White, 0, 0, 0, 1)),
  ]);
  const scarf = merge([
    tag(new THREE.TorusGeometry(0.073, 0.028, 10, 26).rotateX(Math.PI / 2 - 0.08).scale(1.04, 1.05, 1), Region.Knit, 0, 0.602, 0, 1),
    tag(new THREE.TorusGeometry(0.068, 0.025, 10, 26).rotateX(Math.PI / 2 + 0.12).scale(1.04, 1, 1), Region.Knit, 0, 0.632, 0.004, 1),
    ...[0.03, -0.022].map((x, k) => tag(tube([[0.034, 0.58], [0.038, 0.5], [0.041, 0.38 + k * 0.05], [0.04, 0.33 + k * 0.05], [0.001, 0.328 + k * 0.05]], { sides: 10, steps: 9, depth: 0.34, z: (y) => 0.096 + 0.066 * bendBetween(0.59, 0.46)(y) + k * 0.01 }), Region.Knit, x, 0, 0, 1)),
  ]);
  const pack = merge([
    tag(new RoundedBoxGeometry(0.27, 0.35, 0.135, 4, 0.055), Region.Accent, 0, 0.34, -0.215, 1),
    tag(new RoundedBoxGeometry(0.2, 0.15, 0.06, 3, 0.026), Region.Accent, 0, 0.255, -0.29, 1),
    tag(new RoundedBoxGeometry(0.28, 0.1, 0.15, 3, 0.045), Region.Accent, 0, 0.475, -0.214, 1),
    tag(rod([V(-0.03, 0.52, -0.16), V(0, 0.555, -0.165), V(0.03, 0.52, -0.16)], [0.007, 0.007, 0.007], 6, 8), Region.Dark, 0, 0, 0, 1),
    ...[1, -1].flatMap((s) => [
      tag(tube(over(SHIRT.slice(2, 10), 0.021), { ...front, sides: 3, steps: 14, arc: s > 0 ? [0.58, 0.84] : [-0.84, -0.58] }), Region.Dark, 0, 0, 0, waist),
      tag(rod([V(s * 0.128, 0.562, 0.05), V(s * 0.13, 0.584, -0.02), V(s * 0.115, 0.52, -0.15)], [0.013, 0.015, 0.013], 6, 7), Region.Dark, 0, 0, 0, 1),
      tag(rod([V(s * 0.14, 0.198, 0.082), V(s * 0.192, 0.192, 0.0), V(s * 0.12, 0.21, -0.17)], [0.007, 0.007, 0.007], 5, 8), Region.Dark, 0, 0, 0, 1),
    ]),
  ]);
  const shirtCollar = merge([
    tag(tube([[0.055, 0.618], [0.063, 0.629], [0.076, 0.621], [0.094, 0.6], [0.103, 0.588]], { sides: 22, steps: 8, depth: 0.95, arc: [0.16, Math.PI * 2 - 0.16] }), Region.Cloth, 0, 0, 0, 1),
  ]);
  const beard = merge([onNeck(beardGeometry(ADULT_HEAD, true), Region.Hair)]);
  return { ...bodyParts(1), skirt, robe, glasses, collar, hood, scapular, apron, cord, veil, chasuble, phone, cup, jacket, hoodie, scarf, pack, shirtCollar, beard };
}

/** Friendly, varied looks (colorblind-safe contrast between top and bottom). */
export const SKIN = [0xffdbb8, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e];
export const HAIR = [0x2b1d14, 0x5a3825, 0x8a5a36, 0xd8b068, 0x1c1c1c, 0xa0a0a0, 0xb8452a];
export const TOPS = [0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b, 0xf07830, 0x7b4f9d, 0xf4f4f0, 0x2ab0b0, 0xff7eb6, 0x3a4a6a];
/** Second colours (prints, hats, scarves, bags), and jackets: denim, leather brown, olive, navy, charcoal, brick, sand. */
export const ACCENTS = [0xf0ebdf, 0x24324f, 0xc8402f, 0xe3a72f, 0x2c6e63, 0x86402f, 0x8fb4d0, 0x33363b];
export const JACKETS = [0x4a6585, 0x5e3f2a, 0x5b6142, 0x242f45, 0x3b3e43, 0x9a4630, 0xb59a70];
export const BOTTOMS = [0x2e3a5a, 0x3a3f45, 0x6b5a40, 0x1f2a44, 0x8a8f96, 0x4a6a8a, 0xc8b89a];
