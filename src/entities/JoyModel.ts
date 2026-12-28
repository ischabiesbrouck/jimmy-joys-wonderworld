import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import { Fabric, characterMaterial } from '../render/CharacterShading';
import { SurfaceBuilder } from '../render/SurfaceBuilder';
import { type Bones, LimbSkinner, TorsoShape, addBackpack, addFace, addShoe, avatarBones, leather, mesh, ownMaterial, profile, skinCoat, skinnedTube, strapGeometry, sweep } from './AvatarParts';

export const JOY_SKIN = 0xf0bd94;

/**
 * Joy, the second playable figure: shoulder-length blond hair with darker roots, grey-blue eyes, a big smile and a
 * kimono jacket with plum bands. She has the same joints as the explorer, so every move, seat and gadget works for her.
 */

const COLOR = {
  skin: JOY_SKIN,
  root: 0x63432a,
  blond: 0xcb9c55,
  tip: 0xe6c582,
  plum: 0x5d3247,
  top: 0xf6eee2,
  trousers: 0x434063,
  shoes: 0xa3536f,
  bag: 0xb27887,
};

/** Her top, and the jacket worn over it (it runs on below the hips). */
export const JOY_TORSO = new TorsoShape([
  [0, 0], [0.168, 0], [0.186, 0.04], [0.178, 0.11], [0.156, 0.21], [0.168, 0.3], [0.182, 0.38], [0.18, 0.44], [0.152, 0.495], [0.088, 0.535], [0, 0.545],
], 0.62);
const JACKET = new TorsoShape([
  [0, -0.1], [0.216, -0.1], [0.211, -0.04], [0.206, 0.04], [0.194, 0.12], [0.178, 0.21], [0.186, 0.3], [0.197, 0.38], [0.195, 0.44], [0.17, 0.495], [0.108, 0.535], [0.09, 0.548],
], 0.66);
const HEM = -0.1;
const COLLAR = 0.535;

const { smoothstep, lerp, clamp } = THREE.MathUtils;

/** Half the opening down the front of the jacket: close together at the waist, a V up to the neck. */
const opening = profile([[0, 0.05], [0.42, 0.03], [0.62, 0.034], [0.85, 0.062], [1, 0.084]]);
const edgeX = (y: number): number => opening(clamp((y - HEM) / (COLLAR - HEM), 0, 1));

/** Repeatable random numbers, so the print is the same every time. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

let print: THREE.CanvasTexture | null = null;

/** The jacket's cloth: watercolour washes in purple, pink and brown with loose leaves and blossom, tiling. */
function watercolour(): THREE.CanvasTexture {
  if (print) return print;
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const rnd = random(77);
  ctx.fillStyle = '#caa5a6';
  ctx.fillRect(0, 0, S, S);
  /** Draw around (x, y), again on the other side where it runs over the edge. */
  const tiled = (x: number, y: number, r: number, draw: () => void): void => {
    for (const dx of [-S, 0, S]) {
      for (const dy of [-S, 0, S]) {
        if (x + dx < -r || x + dx > S + r || y + dy < -r || y + dy > S + r) continue;
        ctx.save();
        ctx.translate(x + dx, y + dy);
        draw();
        ctx.restore();
      }
    }
  };
  // Washes: a few see-through layers of the same uneven blot, darkest where they overlap, with a dried edge.
  const washes = ['#8d6aa3', '#c4708f', '#8a6654', '#b795bd', '#e2a3ae', '#75557f', '#a98472', '#d98aa0'];
  for (let i = 0; i < 34; i++) {
    const r = 34 + rnd() * 62;
    const bumps = Array.from({ length: 12 }, () => 0.72 + rnd() * 0.5);
    const color = washes[i % washes.length]!;
    tiled(rnd() * S, rnd() * S, r * 1.4, () => {
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        for (let j = 0; j <= 12; j++) {
          const at = (n: number): [number, number] => {
            const a = (n / 12) * Math.PI * 2;
            const q = r * bumps[n % 12]! * (1 - k * 0.14);
            return [Math.cos(a) * q, Math.sin(a) * q];
          };
          const [x0, y0] = at(j);
          const [x1, y1] = at(j + 1);
          if (j === 0) ctx.moveTo((x0 + x1) / 2, (y0 + y1) / 2);
          else ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
        }
        ctx.closePath();
        ctx.globalAlpha = 0.21;
        ctx.fillStyle = color;
        ctx.fill();
        if (k === 0) {
          ctx.globalAlpha = 0.28;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    });
  }
  // Leaves and five-petalled blossom, painted loosely over the washes.
  const petal = (len: number, w: number): void => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w, len * 0.5, 0, len);
    ctx.quadraticCurveTo(-w, len * 0.5, 0, 0);
    ctx.fill();
  };
  for (let i = 0; i < 13; i++) {
    const turn = rnd() * 7;
    const len = 24 + rnd() * 20;
    const color = ['#6b4038', '#5b3a66', '#7d4a63'][i % 3]!;
    tiled(rnd() * S, rnd() * S, 70, () => {
      ctx.globalAlpha = 0.62;
      ctx.fillStyle = color;
      ctx.rotate(turn);
      for (const a of [-0.7, 0, 0.7]) {
        ctx.save();
        ctx.rotate(a);
        petal(len, len * 0.3);
        ctx.restore();
      }
    });
  }
  for (let i = 0; i < 9; i++) {
    const turn = rnd() * 7;
    const len = 20 + rnd() * 12;
    const color = i % 2 ? '#f3d3d6' : '#efe0ea';
    tiled(rnd() * S, rnd() * S, 40, () => {
      ctx.rotate(turn);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.85;
      for (let k = 0; k < 5; k++) {
        petal(len, len * 0.62);
        ctx.rotate((Math.PI * 2) / 5);
      }
      ctx.fillStyle = '#8a4a5e';
      ctx.beginPath();
      ctx.arc(0, 0, len * 0.16, 0, 7);
      ctx.fill();
    });
  }
  print = new THREE.CanvasTexture(canvas);
  print.colorSpace = THREE.SRGBColorSpace;
  print.wrapS = print.wrapT = THREE.RepeatWrapping;
  print.anisotropy = 8;
  return print;
}
/** One tile of the print covers this many metres. */
const TILE = 0.46;

/** How a jacket that hangs open is cut. */
export interface JacketCut {
  shape: TorsoShape;
  hem: number;
  /** Half the opening at the front, at height y. */
  edge: (y: number) => number;
  /** Width of the band (or lapel) along the edge: 0 at the hem ??? 1 at the neck. */
  band: (t: number) => number;
  /** A band round the hem as well. */
  hemBand: boolean;
}
const KIMONO: JacketCut = { shape: JACKET, hem: HEM, edge: edgeX, band: () => 0.05, hemBand: true };

/** A jacket over torso and hips (hers is the kimono). Its skirt follows the legs a little, so it falls right when sitting. */
export function addJacket(limbs: LimbSkinner, torsoY: number, cloth: THREE.Material, plum: THREE.Material, cut: JacketCut = KIMONO): void {
  const { shape: JACKET, hem: HEM, edge: edgeX } = cut;
  const skin = (g: THREE.BufferGeometry): THREE.BufferGeometry => skinCoat(g, limbs, torsoY, HEM, 0.62);

  const shell = new SurfaceBuilder();
  const yAt = (r: number): number => lerp(COLLAR + 0.008, HEM, r);
  shell.grid(30, 48, false, (r, c, out, k) => {
    const y = yAt(r);
    const R = JACKET.r(y);
    const a0 = Math.asin(clamp(edgeX(y) / R, -1, 1));
    const a = lerp(a0, Math.PI * 2 - a0, c);
    // Soft folds below the waist.
    const fold = 1 + 0.018 * Math.sin(a * 9) * smoothstep(-y, -0.14, 0.08);
    out.set(Math.sin(a) * R * fold, y, Math.cos(a) * R * fold * JACKET.depth);
    k.setScalar(1 - 0.1 * (1 - fold) * 40 * 0.1);
  }, (r, c) => [(c * 1.08) / TILE, yAt(r) / TILE]);
  limbs.add(skin(shell.build()), cloth);

  // The plum band: up one front edge, round the neck, and down the other.
  const path: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  const front: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (let i = 0; i <= 26; i++) {
    const y = lerp(HEM - 0.004, 0.5, i / 26);
    const x = edgeX(y) + 0.008;
    const n = JACKET.normal(x, y);
    n.y = smoothstep(y, 0.4, 0.52) * 0.8;
    n.normalize();
    front.push([new THREE.Vector3(x, y, JACKET.z(x, y)).addScaledVector(n, 0.006), n]);
  }
  for (const [p, n] of front) {
    path.push(p);
    normals.push(n);
  }
  for (let i = 1; i < 14; i++) {
    const a = lerp(Math.PI * 0.32, Math.PI * 1.68, i / 14);
    const up = Math.sin((i / 14) * Math.PI);
    path.push(new THREE.Vector3(Math.sin(a) * 0.096, 0.508 + 0.026 * up ** 0.6, Math.cos(a) * 0.082 - 0.004));
    normals.push(new THREE.Vector3(Math.sin(a), 0.75 - 0.35 * up, Math.cos(a)).normalize());
  }
  for (const [p, n] of [...front].reverse()) {
    path.push(p.clone().setX(-p.x));
    normals.push(n.clone().setX(-n.x));
  }
  const band = new SurfaceBuilder();
  // (The path runs up one side and down the other.)
  sweep(band, path, normals, (t) => cut.band(Math.min(1, Math.min(t, 1 - t) / 0.4)), () => 0.013, 0.45);
  limbs.add(skin(band.build()), plum);

  // The same band round the hem.
  if (!cut.hemBand) return;
  const hem: THREE.Vector3[] = [];
  const hemN: THREE.Vector3[] = [];
  const R = JACKET.r(HEM + 0.01) + 0.002;
  const a0 = Math.asin(edgeX(HEM) / R);
  for (let i = 0; i <= 48; i++) {
    const a = lerp(a0, Math.PI * 2 - a0, i / 48);
    const fold = 1 + 0.018 * Math.sin(a * 9);
    hem.push(new THREE.Vector3(Math.sin(a) * R * fold, HEM + 0.006, Math.cos(a) * R * fold * JACKET.depth));
    hemN.push(new THREE.Vector3(Math.sin(a) * JACKET.depth, 0, Math.cos(a)).normalize());
  }
  const hemBand = new SurfaceBuilder();
  sweep(hemBand, hem, hemN, () => 0.026, () => 0.01, 0.5);
  limbs.add(skin(hemBand.build()), plum);
}

/** Trousers, loose kimono sleeves with plum cuffs, and forearms. */
function addLimbs(limbs: LimbSkinner, cloth: THREE.Material, plum: THREE.Material): void {
  const B = limbs.index;
  const trousers = ownMaterial(COLOR.trousers, Fabric.Denim, 0.9, { vertexColors: true });
  const skin = ownMaterial(COLOR.skin, Fabric.Skin, 0.55, { vertexColors: true });
  const lining = ownMaterial(COLOR.plum, Fabric.Cotton, 0.9, { side: THREE.BackSide });
  for (const s of ['L', 'R'] as const) {
    const hip = limbs.at(`leg${s}`, 0.03);
    const ankle = limbs.at(`ankle${s}`, 0.045);
    const kneeU = (hip.y - limbs.at(`knee${s}`).y) / (hip.y - ankle.y);
    limbs.add(
      skinnedTube({
        a: hip, b: ankle, joint: kneeU, blend: 0.07, upper: B[`leg${s}`]!, lower: B[`knee${s}`]!,
        top: { bone: B.body!, until: 0.14, weight: 0.45 }, crease: -1,
        radius: profile([[0, 0.088], [0.22, 0.081], [kneeU - 0.06, 0.068], [kneeU, 0.065], [kneeU + 0.17, 0.067], [1, 0.055]]),
      }),
      trousers,
    );
    const shoulder = limbs.at(`arm${s}`, 0.062);
    const elbow = limbs.at(`elbow${s}`);
    const end = elbow.clone().add(new THREE.Vector3(0, -0.105, 0));
    const len = shoulder.y - end.y;
    const elbowU = (shoulder.y - elbow.y) / len;
    const wide = (u: number): number => 0.95 + 0.42 * smoothstep(u, 0.3, 1);
    const radius = profile([[0, 0], [0.025, 0.034], [0.07, 0.054], [0.16, 0.064], [0.45, 0.062], [1, 0.071]]);
    const sleeve = skinnedTube({
      a: shoulder, b: end, joint: elbowU, blend: 0.12, upper: B[`arm${s}`]!, lower: B[`elbow${s}`]!,
      top: { bone: B.torso!, until: 0.13, weight: 0.15 }, crease: 1, rings: 22, sides: 24, depth: wide, radius,
    });
    const uv = sleeve.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + (s === 'L' ? 0.3 : 0.75), (uv.getY(i) * len) / TILE + 0.2);
    limbs.add(sleeve, cloth);
    // The cuff folds over the edge of the sleeve; inside it you see the lining.
    const cuffTop = elbow.clone().add(new THREE.Vector3(0, -0.068, 0));
    const cuffEnd = end.clone().add(new THREE.Vector3(0, -0.005, 0));
    limbs.add(
      skinnedTube({
        a: cuffTop, b: cuffEnd, joint: -2, blend: 0.1, upper: B[`arm${s}`]!, lower: B[`elbow${s}`]!, crease: 1, rings: 10, sides: 24,
        depth: 1.36, radius: profile([[0, 0.068], [0.12, 0.0735], [0.88, 0.0755], [1, 0.069]]),
      }),
      plum,
    );
    limbs.add(
      skinnedTube({
        a: elbow, b: cuffEnd, joint: -2, blend: 0.1, upper: B[`arm${s}`]!, lower: B[`elbow${s}`]!, crease: 1, rings: 6, sides: 24,
        depth: 1.36, radius: profile([[0, 0.045], [1, 0.069]]),
      }),
      lining,
    );
    const fa = elbow.clone().add(new THREE.Vector3(0, 0.04, 0));
    const fb = elbow.clone().add(new THREE.Vector3(0, -0.215, 0));
    limbs.add(
      skinnedTube({
        a: fa, b: fb, joint: 0.04 / 0.255, blend: 0.1, upper: B[`arm${s}`]!, lower: B[`elbow${s}`]!, crease: 1, rings: 14,
        radius: profile([[0, 0.046], [0.16, 0.047], [0.45, 0.044], [1, 0.037]]),
      }),
      skin,
    );
  }
}

const rootColor = new THREE.Color(COLOR.root);
const blondColor = new THREE.Color(COLOR.blond);
const tipColor = new THREE.Color(COLOR.tip);
/** Hair colour from the roots (0) by way of blond to the sun-bleached tips (1), a little different per lock. */
function hairColor(k: THREE.Color, t: number, shade: number): void {
  if (t < 0.4) k.lerpColors(rootColor, blondColor, smoothstep(t, 0, 0.4));
  else k.lerpColors(blondColor, tipColor, (t - 0.4) / 0.6);
  k.multiplyScalar(shade);
}

/** Head centre to hair surface in direction `dir`, over a skull that is a little higher than wide. */
const scalp = (dir: THREE.Vector3, lift: number, out: THREE.Vector3): THREE.Vector3 =>
  out.set(dir.x * (0.204 + lift), dir.y * (0.219 + lift), dir.z * (0.206 + lift));

/** Shoulder-length hair: a cap, the front swept back with some volume and pinned, and a fall of locks that swings. */
function addHair(a: AssetRegistry, head: THREE.Object3D, underHat: boolean): void {
  const material = ownMaterial(0xffffff, Fabric.Hair, 0.48, { vertexColors: true, side: THREE.DoubleSide });
  const rnd = random(4021);
  const tmp = new THREE.Vector3();

  const top = new SurfaceBuilder();
  // The cap, tipped back: high on the forehead, down to the nape.
  const tilt = new THREE.Euler(-0.62, 0, 0);
  top.grid(18, 56, true, (r, c, out, k) => {
    const az = c * Math.PI * 2;
    const pol = 0.001 + r * (Math.PI * 0.55 - 0.25 * Math.max(0, Math.cos(az)));
    tmp.set(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az)).applyEuler(tilt);
    const strands = 0.0028 * Math.sin(az * 19 + Math.sin(r * 5) * 1.5) * Math.sin(Math.PI * Math.min(1, r * 1.15));
    scalp(tmp, 0.014 + 0.012 * Math.sin(Math.PI * Math.min(1, r * 1.05)) + strands, out);
    const front = smoothstep(tmp.z, 0.1, 0.8);
    // Darker roots along the hairline and the parting.
    const parting = (1 - smoothstep(Math.abs(tmp.x - 0.21), 0.02, 0.3)) * smoothstep(tmp.z, -0.55, -0.1);
    hairColor(k, lerp(0.42, 0.04, Math.max(front * smoothstep(r, 0.55, 1), parting)), 0.95 + strands * 30);
  });
  // From a parting left of the middle the front sweeps up, sideways over the temples and back to where it's pinned.
  const curve = new THREE.CatmullRomCurve3([], false, 'centripetal');
  for (const side of underHat ? [] : [1, -1]) {
    for (let i = 0; i < 7; i++) {
      const b = i / 6;
      // b: 0 the lock along the hairline … 1 the one furthest back.
      const dirs = [
        new THREE.Vector3(0.26 + side * 0.04, 0.98, 0.62 - b * 0.85),
        new THREE.Vector3(0.12 + side * 0.44, 0.84 + b * 0.1, 0.74 - b * 0.85),
        new THREE.Vector3(side * 0.9, 0.5 + b * 0.14, 0.52 - b * 0.7),
        new THREE.Vector3(side * 1.0, 0.1 + b * 0.02, 0.24 - b * 0.62),
      ];
      const lifts = [0.006, 0.04 - b * 0.012, 0.03, 0.014];
      curve.points = dirs.map((d, j) => scalp(d.normalize(), lifts[j]! + (i % 2) * 0.003, new THREE.Vector3()));
      const path = curve.getPoints(22);
      const normals = path.map((p) => p.clone().normalize());
      const shade = 0.93 + rnd() * 0.14;
      sweep(top, path, normals, (t) => 0.004 + 0.078 * Math.sin(Math.PI * (0.14 + 0.8 * t)) ** 0.7, (t) => 0.002 + 0.026 * Math.sin(Math.PI * (0.08 + 0.88 * t)) ** 0.8, 1, (t, k) => hairColor(k, 0.03 + 0.62 * t, shade));
    }
  }
  head.add(mesh(top.build(), material));

  // The fall hangs from a pivot under the cap and swings (the animator looks for 'hair').
  const swing = new THREE.Group();
  swing.name = 'hair';
  swing.position.set(0, 0.08, -0.02);
  head.add(swing);
  const fall = new SurfaceBuilder();
  /** On the fall: azimuth from the front, how far down (0 at the cap … 1 at the tips), how far out. */
  const hang = (az: number, t: number, lift: number, length: number, out: THREE.Vector3): THREE.Vector3 => {
    const y = 0.17 - length * t;
    // Never wider than the cap above it: it comes out from under it.
    lift -= 0.014 * (1 - smoothstep(t, 0, 0.3));
    const cap = 0.232 * Math.sqrt(Math.max(0.05, 1 - (Math.max(0, y) / 0.238) ** 2));
    // Follows the head, hangs straight past the jaw, then turns in to the neck.
    const w = 0.213 + 0.018 * Math.sin(Math.PI * Math.min(1, t * 1.1)) - 0.034 * smoothstep(t, 0.7, 1);
    const back = 0.212 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 1.1)) - 0.045 * smoothstep(t, 0.6, 1);
    const c = Math.cos(az);
    return out.set(Math.sin(az) * (Math.min(w, cap) + lift), y, c * (Math.min(c > 0 ? 0.19 : back, cap) + lift) - 0.012);
  };
  const A0 = 1.12;
  const lengthAt = (az: number): number => 0.385 - 0.025 * Math.cos(az) + 0.012 * Math.sin(az * 11);
  fall.grid(18, 72, false, (r, c, out, k) => {
    const az = lerp(A0, Math.PI * 2 - A0, c);
    const wave = Math.sin(az * 13 + r * 1.4);
    hang(az, r, 0.007 * r * wave - 0.006, lengthAt(az), out);
    hairColor(k, 0.32 + 0.5 * r, 0.86 + 0.1 * wave * r);
  });
  // Locks over it, each with its own sway; the first on either side frame the face.
  const locks: Array<[number, number]> = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < 9; i++) locks.push([side * (1.02 + i * 0.245), i]);
  }
  for (const [az, i] of locks) {
    const long = lengthAt(az) + (i === 0 ? 0.018 : (rnd() - 0.4) * 0.035);
    const bend = (rnd() - 0.5) * 0.12;
    const flick = i < 2 ? 0.012 : 0.01 + rnd() * 0.014;
    const path: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    for (let j = 0; j <= 16; j++) {
      const t = j / 16;
      const at = az + bend * Math.sin(t * 4.2) + (i === 0 ? -Math.sign(az) * 0.1 * Math.sin(Math.PI * t) : 0);
      path.push(hang(at, t, 0.005 + 0.007 * Math.sin(t * 5 + i) + flick * smoothstep(t, 0.75, 1), long, new THREE.Vector3()));
      normals.push(new THREE.Vector3(Math.sin(at), 0, Math.cos(at)));
    }
    const shade = 0.93 + rnd() * 0.14;
    sweep(fall, path, normals, (t) => 0.002 + 0.066 * Math.sin(Math.PI * (0.2 + 0.79 * t)) ** 0.75, (t) => 0.002 + 0.026 * Math.sin(Math.PI * (0.12 + 0.87 * t)) ** 0.8, 1, (t, k) => hairColor(k, 0.22 + 0.78 * t, shade));
  }
  swing.add(mesh(fall.build().translate(-swing.position.x, -swing.position.y, -swing.position.z), material));

  // A small plum clip where the swept-back hair is pinned.
  if (underHat) return;
  const clip = mesh(new THREE.CapsuleGeometry(0.011, 0.058, 4, 12), a.material(COLOR.plum, { roughness: 0.35 }));
  const d = new THREE.Vector3(0.86, 0.5, 0.02).normalize();
  scalp(d, 0.04, clip.position);
  clip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.45, -1).normalize());
  head.add(clip);
}

/** Her neck, face and hair; under a hat the hair lies flat. */
export function joyHead(a: AssetRegistry, head: THREE.Object3D, underHat = false): void {
  const skin = characterMaterial(COLOR.skin, Fabric.Skin, { roughness: 0.55 });
  head.add(mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.11, 16), skin, 0, -0.145, 0));
  head.add(mesh(new THREE.SphereGeometry(0.21, 32, 24).scale(0.97, 1.05, 0.97), skin));
  addHair(a, head, underHat);
  addFace(a, head, skin, { iris: 0x7397b0, brow: 0x84603a, browSize: 0.0075, browArch: true, cheek: 0xeeac8d, lips: 0xb05560, lipSize: 0.006, lashes: 0x3b2820, teeth: true });
}

export function buildJoy(a: AssetRegistry): THREE.Group {
  const root = new THREE.Group();
  root.name = 'avatar';
  const bones: Bones = avatarBones(root, 0.222);
  const { body, torso, head } = bones;
  const skin = characterMaterial(COLOR.skin, Fabric.Skin, { roughness: 0.55 });
  const cotton = (color: number): THREE.Material => characterMaterial(color, Fabric.Cotton, { roughness: 0.85 });
  const denim = characterMaterial(COLOR.trousers, Fabric.Denim, { roughness: 0.9 });
  const cloth = ownMaterial(0xffffff, Fabric.Cotton, 0.8, { map: watercolour(), side: THREE.DoubleSide });
  const plum = cotton(COLOR.plum);
  const gold = a.material(0xd9a94e, { roughness: 0.3, metalness: 0.7 });

  body.add(mesh(new THREE.SphereGeometry(0.168, 24, 12).scale(1, 0.34, 0.62), denim, 0, 0.005, 0));
  for (const s of ['L', 'R'] as const) {
    bones[`knee${s}`].add(mesh(new THREE.CylinderGeometry(0.0605, 0.0615, 0.03, 18), denim, 0, -0.187, 0));
    const shoe = new THREE.Group();
    shoe.scale.set(0.94, 1, 0.96);
    addShoe(shoe, COLOR.shoes);
    bones[`ankle${s}`].add(shoe);
  }

  // The yoke at the back of the jacket comes first: the cockpit view takes her sleeves' cloth from it.
  torso.add(mesh(new THREE.SphereGeometry(0.05, 12, 8).scale(1.4, 0.4, 0.6), cloth, 0, 0.47, -0.06));
  torso.add(mesh(JOY_TORSO.geometry(), cotton(COLOR.top)));
  torso.add(mesh(new THREE.TorusGeometry(0.069, 0.011, 8, 24).rotateX(Math.PI / 2), cotton(COLOR.top), 0, 0.528, 0));

  for (const [side, elbow] of [[1, bones.elbowL], [-1, bones.elbowR]] as const) {
    elbow.add(mesh(new THREE.SphereGeometry(1, 20, 14).scale(0.036, 0.054, 0.026), skin, 0, -0.245, 0.004));
    const thumb = mesh(new THREE.CapsuleGeometry(0.0125, 0.034, 4, 10), skin, -side * 0.027, -0.227, 0.02);
    thumb.rotation.set(0.45, 0, side * 0.55);
    elbow.add(thumb);
  }
  // Her bracelet: a string of beads with a gold one now and then.
  for (let i = 0; i < 14; i++) {
    const w = (i / 14) * Math.PI * 2;
    bones.elbowL.add(mesh(new THREE.SphereGeometry(0.0078, 8, 6), i % 4 === 0 ? gold : a.material(0x9b6a86, { roughness: 0.35 }), Math.sin(w) * 0.042, -0.192, Math.cos(w) * 0.04));
  }

  addBackpack(a, torso, { bag: COLOR.bag, flap: 0x7c5140, ties: 0x5a3a2c });
  for (const side of [1, -1] as const) {
    torso.add(mesh(strapGeometry(JACKET, side * 0.127, 0.036, 0.25), leather(0x7c5140)));
    const path: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const y = 0.262 - 0.1 * smoothstep(t, 0, 1);
      const r = JACKET.r(y) + 0.005;
      const az = lerp(Math.asin(0.127 / r), 2.5, t);
      path.push(new THREE.Vector3(side * Math.sin(az) * r, y, Math.cos(az) * r * JACKET.depth));
      normals.push(new THREE.Vector3(side * Math.sin(az) * JACKET.depth, 0, Math.cos(az)).normalize());
    }
    const webbing = new SurfaceBuilder();
    sweep(webbing, path, normals, () => 0.018, () => 0.007, 0.5);
    torso.add(mesh(webbing.build(), leather(0x5a3a2c)));
    JACKET.place(torso, mesh(new THREE.BoxGeometry(0.044, 0.02, 0.01), gold), side * 0.127, 0.262, 0.009).rotation.y = 0;
  }

  joyHead(a, head);

  const limbs = new LimbSkinner(root, bones);
  addJacket(limbs, bones.torso.getWorldPosition(new THREE.Vector3()).y, cloth, plum);
  addLimbs(limbs, cloth, plum);
  limbs.bind();
  return root;
}
