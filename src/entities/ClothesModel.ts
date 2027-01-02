import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { AssetRegistry } from '../core/AssetRegistry';
import { Fabric, type FabricKind, characterMaterial } from '../render/CharacterShading';
import { SurfaceBuilder } from '../render/SurfaceBuilder';
import { DEFAULT_LOOK, JIMMY_TORSO, jimmyHead } from './AvatarFactory';
import type { FigureId } from './AvatarFigures';
import { rod } from './BodyShapes';
import { LimbSkinner, TorsoShape, addBackpack, addCollar, addHand, addPlainShoe, addShoe, avatarBones, cuffGeometry, leather, mesh, ownMaterial, profile, seatGeometry, skinCoat, skinnedTube, strapGeometry, sweep, HIP, hipShift } from './AvatarParts';
import { JOY_SKIN, JOY_TORSO, addJacket, joyHead } from './JoyModel';
import { type Dress, type OutfitId, type Print, WARDROBE } from './Wardrobe';

const { smoothstep, lerp, clamp } = THREE.MathUtils;
const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
/** Height of the shirt a print covers (m); round the body the print goes round exactly once. */
const SHIRT = 0.545;

/** What differs between the two bodies. (Looked up when dressing: the head models live next to the figures' own clothes.) */
const bodies = () => ({
  explorer: { torso: JIMMY_TORSO, shoulder: 0.235, skin: DEFAULT_LOOK.skin, arm: 1, leg: 1, hat: 0.243, number: '9' },
  joy: { torso: JOY_TORSO, shoulder: 0.222, skin: JOY_SKIN, arm: 0.95, leg: 0.93, hat: 0.262, number: '10' },
} as const);
type Body = ReturnType<typeof bodies>[FigureId];

// ---- printed cloth ---------------------------------------------------------------------------

const prints = new Map<string, THREE.CanvasTexture>();

/** A drawn cloth. The front of a shirt is in the middle of the picture. */
function printed(kind: Print, color: number, ink: number, number: string): THREE.CanvasTexture {
  const key = `${kind}|${color}|${ink}|${kind === 'football' ? number : ''}`;
  const known = prints.get(key);
  if (known) return known;
  const tile = kind === 'flowers' || kind === 'dots';
  const W = tile ? 512 : 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  c.fillStyle = hex(color);
  c.fillRect(0, 0, W, H);
  c.fillStyle = hex(ink);
  // (y from the hem up, as a share of the shirt's height)
  const band = (y0: number, y1: number): void => c.fillRect(0, H * (1 - y1), W, H * (y1 - y0));
  if (kind === 'stripes') {
    for (let i = 0; i < 12; i++) band(i / 12 + 0.02, i / 12 + 0.052);
  } else if (kind === 'check') {
    c.globalAlpha = 0.5;
    for (let i = 0; i < 16; i++) c.fillRect(i * 64, 0, 26, H);
    for (let i = 0; i < 8; i++) c.fillRect(0, i * 64, W, 26);
    c.globalAlpha = 0.9;
    for (let i = 0; i < 16; i++) c.fillRect(i * 64 + 44, 0, 3, H);
    for (let i = 0; i < 8; i++) c.fillRect(0, i * 64 + 44, W, 3);
  } else if (kind === 'football') {
    // Pinstripes, and the number on the chest and the back.
    c.globalAlpha = 0.16;
    for (let i = 0; i < 32; i++) c.fillRect(i * 32 + 14, 0, 4, H);
    c.globalAlpha = 1;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 178px "Arial Narrow", Arial, sans-serif';
    for (const [x, y, k] of [[512, 0.52, 0.72], [0, 0.6, 1.1], [1024, 0.6, 1.1]] as const) {
      c.save();
      c.translate(x, H * (1 - y));
      c.scale(k * 0.9, k);
      c.fillText(number, 0, 0);
      c.restore();
    }
  } else if (kind === 'nordic') {
    // Knitted bands: little squares, diamonds and stars, built up stitch by stitch.
    const s = 8;
    const stitch = (row: number, on: (x: number) => boolean): void => {
      for (let x = 0; x < W / s; x++) if (on(x)) c.fillRect(x * s, H - (row + 1) * s, s, s);
    };
    for (const base of [6, 26, 46]) {
      stitch(base, (x) => x % 2 === 0);
      stitch(base + 14, (x) => x % 2 === 0);
      for (const d of [2, 12]) stitch(base + d, () => true);
      for (let r = -3; r <= 3; r++) stitch(base + 7 + r, (x) => ((x % 16) - 8 === 0 || Math.abs((x % 16) - 8) === 3 - Math.abs(r) || (r === 0 && Math.abs((x % 16) - 8) < 4) || x % 16 === 0) && !(x % 16 === 0 && Math.abs(r) > 1));
    }
  } else if (kind === 'reflective') {
    // A band round the chest between two strips that catch the light.
    band(0.42, 0.56);
    c.fillStyle = '#dfe5e8';
    band(0.44, 0.475);
    band(0.505, 0.54);
  } else {
    // Loose flowers, or dots, repeating.
    let seed = 11;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const cells = 6;
    for (let i = 0; i < cells * cells; i++) {
      const cx = ((i % cells) + 0.5 + (Math.floor(i / cells) % 2) * 0.5 + (kind === 'dots' ? 0 : (rnd() - 0.5) * 0.3)) * (W / cells);
      const cy = (Math.floor(i / cells) + 0.5) * (H / cells);
      const turn = rnd() * 6;
      const r = kind === 'dots' ? 13 : 15 + rnd() * 7;
      for (const dx of [0, -W]) {
        c.save();
        c.translate(cx + dx, cy);
        c.rotate(turn);
        if (kind === 'dots') {
          c.beginPath();
          c.arc(0, 0, r, 0, 7);
          c.fill();
        } else {
          c.fillStyle = hex(ink);
          for (let k = 0; k < 5; k++) {
            c.beginPath();
            c.ellipse(0, -r * 0.75, r * 0.42, r * 0.62, 0, 0, 7);
            c.fill();
            c.rotate((Math.PI * 2) / 5);
          }
          c.fillStyle = '#d99a2b';
          c.beginPath();
          c.arc(0, 0, r * 0.3, 0, 7);
          c.fill();
        }
        c.restore();
      }
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  prints.set(key, t);
  return t;
}

/** Lay a print on a body of torso (u once round with the front in the middle, v by height). */
function wrapUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = g.getAttribute('uv');
  const p = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + 0.5, p.getY(i) / SHIRT);
  return g;
}

// ---- cut ---------------------------------------------------------------------------------------

/** A shape lying `lift` over the torso and running on to `hem` below the hips, `flare` wider there. */
function over(base: TorsoShape, lift: number, hem: number, flare: number): TorsoShape {
  const pts: Array<[number, number]> = [[0, hem]];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const y = lerp(hem, 0.54, i / n);
    pts.push([Math.max(0.088, base.r(clamp(y, 0.05, 0.535)) + lift + flare * smoothstep(0.12 - y, 0, 0.12 - hem)), y]);
  }
  return new TorsoShape(pts, base.depth + 0.03);
}

/** A sheet of cloth on a shape, from azimuth -half(y) to +half(y) about `mid` (0 = the front). */
function sheet(shape: TorsoShape, top: number, hem: number, half: (y: number) => number, mid: number, folds: number, tile: number | null): THREE.BufferGeometry {
  const b = new SurfaceBuilder();
  const round = half(0) >= Math.PI;
  const yAt = (r: number): number => lerp(top, hem, r);
  const COLS = folds > 0.03 ? 110 : 56;
  b.grid(26, COLS, false, (r, c, out, k) => {
    const y = yAt(r);
    const h = half(y);
    const a = mid + lerp(-h, h, c);
    const loose = smoothstep(-y, -0.1, 0.12);
    const wave = Math.sin(a * 10);
    const R = shape.r(y) * (1 + folds * wave * loose);
    out.set(Math.sin(a) * R, y, Math.cos(a) * R * shape.depth);
    k.setScalar(1 - 1.6 * folds * (1 - wave) * loose);
  }, (r, c) => (tile === null ? [c, yAt(r) / SHIRT] : [(c * 1.08) / tile, yAt(r) / tile]));
  const g = b.build();
  // Closed all round: no seam in the shading where the edges meet.
  if (round) {
    const n = g.getAttribute('normal');
    for (let r = 0; r <= 26; r++) {
      const i = r * (COLS + 1);
      const j = i + COLS;
      const v = new THREE.Vector3(n.getX(i) + n.getX(j), n.getY(i) + n.getY(j), n.getZ(i) + n.getZ(j)).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
      n.setXYZ(j, v.x, v.y, v.z);
    }
  }
  return g;
}

/** A closed band lying round the body (a belt, a bag's strap); `y` may change on the way round, `folds` as in the sheet it lies on. */
function girdle(shape: TorsoShape, y: (az: number) => number, width: number, thick: number, lift: number, folds = 0): THREE.BufferGeometry {
  const path: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  const n = folds > 0 ? 140 : 48;
  for (let i = 0; i <= n; i++) {
    const az = (i / n) * Math.PI * 2;
    const h = y(az);
    const R = shape.r(h) * (1 + folds * Math.sin(az * 10) * smoothstep(-h, -0.1, 0.12)) + lift;
    path.push(new THREE.Vector3(Math.sin(az) * R, h, Math.cos(az) * R * shape.depth));
    normals.push(new THREE.Vector3(Math.sin(az) * shape.depth, h > 0.45 ? 0.6 : 0, Math.cos(az)).normalize());
  }
  const b = new SurfaceBuilder();
  sweep(b, path, normals, () => width, () => thick, 0.5);
  return b.build();
}

// ---- hats and shoes ----------------------------------------------------------------------------

function addHat(head: THREE.Object3D, r: number, hat: NonNullable<Dress['hat']>): void {
  const g = new THREE.Group();
  g.name = 'hat';
  g.position.set(0, 0.028, -0.012);
  g.rotation.x = -0.24;
  head.add(g);
  const cloth = (color: number, fabric: FabricKind = Fabric.Cotton, roughness = 0.85): THREE.Material => characterMaterial(color, fabric, { roughness });
  const ring = (R: number, tube: number, y: number, m: THREE.Material, h = 1): THREE.Mesh => mesh(new THREE.TorusGeometry(R, tube, 12, 48).rotateX(Math.PI / 2).scale(1, h, 1), m, 0, y, 0);
  const turned = (pts: ReadonlyArray<readonly [number, number]>, m: THREE.Material): THREE.Mesh => mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 48), m);
  switch (hat.kind) {
    case 'beanie': {
      // Knitted in ribs that run together at the top, with a thick turned-up edge.
      const ribs = 26;
      const knit = new SurfaceBuilder();
      knit.grid(18, ribs * 6, true, (t, c, out) => {
        const a = c * Math.PI * 2;
        const pol = 0.001 + t * Math.PI * 0.47;
        const R = r * (1 + 0.016 * Math.abs(Math.sin((a * ribs) / 2)) * smoothstep(t, 0.08, 0.3));
        out.set(Math.sin(pol) * Math.sin(a) * R, Math.cos(pol) * R * 1.1, Math.sin(pol) * Math.cos(a) * R);
      });
      g.add(mesh(knit.build(), cloth(hat.color, Fabric.Knit)));
      const edge = new SurfaceBuilder();
      edge.grid(14, ribs * 6, true, (t, c, out) => {
        const a = c * Math.PI * 2;
        const q = t * Math.PI * 2;
        const R = r * 0.985 + 0.02 * Math.sin(q) * (1 + 0.28 * Math.abs(Math.sin((a * ribs) / 2)));
        out.set(Math.sin(a) * R, 0.045 + 0.037 * Math.cos(q), Math.cos(a) * R);
      });
      g.add(mesh(edge.build(), cloth(hat.trim, Fabric.Knit)));
      // The pompom: a ball of wool ends.
      const wool = cloth(hat.trim, Fabric.Knit, 0.95);
      const pom = new THREE.SphereGeometry(0.058, 18, 14);
      const p = pom.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const k = 1 + 0.11 * Math.sin(p.getX(i) * 260) * Math.sin(p.getY(i) * 240 + 1) * Math.sin(p.getZ(i) * 250 + 2);
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
      }
      pom.computeVertexNormals();
      g.add(mesh(pom, wool, 0, r * 1.1 + 0.035, 0));
      break;
    }
    case 'cap': {
      const m = cloth(hat.color);
      g.add(mesh(new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.45).scale(1, 0.98, 1), m));
      g.add(ring(r * 0.985, 0.008, 0.04, cloth(hat.trim), 1.6));
      // The peak: a curved tongue at the front.
      const b = new SurfaceBuilder();
      b.grid(20, 32, false, (row, c, out) => {
        // Out along the top and back along the underside.
        const t = row < 0.5 ? row * 2 : 2 - row * 2;
        const q = lerp(-1, 1, c);
        const a = q * 0.98;
        const long = 0.15 * Math.sqrt(Math.max(0, 1 - q ** 4));
        const reach = r * 0.985 + t * long;
        out.set(Math.sin(a) * reach, 0.046 - 0.3 * t * long - 0.05 * t * q * q - (row > 0.5 ? 0.006 : 0), Math.cos(a) * reach);
      });
      g.rotation.x = -0.2;
      const peak = b.build();
      const both = characterMaterial(hat.trim, Fabric.Cotton, { roughness: 0.8 }).clone();
      both.side = THREE.DoubleSide;
      g.add(mesh(peak, both));
      g.add(mesh(new THREE.SphereGeometry(0.015, 12, 8), cloth(hat.trim), 0, r * 0.985, 0));
      for (let k = 0; k < 6; k++) {
        const seam = mesh(new THREE.TorusGeometry(r * 1.001, 0.0022, 5, 20, Math.PI * 0.43).rotateZ(Math.PI * 0.07), cloth(hat.trim));
        seam.rotation.y = (k / 6) * Math.PI * 2;
        g.add(seam);
      }
      break;
    }
    case 'straw': {
      const straw = characterMaterial(hat.color, Fabric.Knit, { roughness: 0.85 }).clone();
      straw.side = THREE.DoubleSide;
      const R = r * 1.01;
      g.add(turned([[0.0005, r * 1.0], [R * 0.6, r * 0.985], [R * 0.86, r * 0.84], [R * 0.98, r * 0.45], [R, 0.06], [R * 1.18, 0.038], [R * 1.45, 0.03], [R * 1.6, 0.042], [R * 1.61, 0.046]], straw));
      g.add(turned([[R * 1.008, 0.055], [R * 1.012, 0.06], [R * 1.004, 0.115], [R * 0.99, 0.118]], cloth(hat.trim)));
      break;
    }
    case 'rain': {
      const m = characterMaterial(hat.color, Fabric.Plain, { roughness: 0.32 }).clone();
      m.side = THREE.DoubleSide;
      // A sou'wester: a round crown and a brim that is long at the back.
      const b = new SurfaceBuilder();
      const pts: Array<[number, number]> = [[0.0005, r * 1.03], [r * 0.45, r * 0.95], [r * 0.8, r * 0.7], [r * 0.98, r * 0.32], [r * 1.01, 0.05], [r * 1.12, 0.03], [r * 1.32, 0]];
      const outline = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      b.grid(30, 64, true, (t, c, out) => {
        const { x: R, y } = outline.getPoint(t);
        const a = c * Math.PI * 2;
        const back = Math.max(0, -Math.cos(a));
        const brim = smoothstep(t, 0.68, 1);
        const reach = R + brim * back * 0.05;
        out.set(Math.sin(a) * reach, y - brim * back * 0.07, Math.cos(a) * reach);
      });
      g.add(mesh(b.build(), m));
      g.add(ring(r * 1.012, 0.006, 0.055, characterMaterial(hat.trim, Fabric.Plain, { roughness: 0.4 }), 1.3));
      break;
    }
    case 'baker': {
      const m = cloth(hat.color);
      r *= 1.05;
      g.add(turned([[r * 0.95, 0.03], [r * 0.985, 0.032], [r * 0.98, 0.15], [r * 0.93, 0.155]], cloth(hat.trim)));
      // The puffy top, gathered into the band.
      const b = new SurfaceBuilder();
      b.grid(16, 64, true, (t, c, out) => {
        const a = c * Math.PI * 2;
        const pol = t * Math.PI * 0.86;
        const pleat = 1 + 0.035 * Math.sin(a * 14) * smoothstep(t, 0.35, 0.95);
        const R = Math.sin(pol) * r * 1.2 * pleat + (t > 0.9 ? (t - 0.9) * r * 3.2 : 0);
        out.set(Math.sin(a) * R, 0.24 + Math.cos(pol) * 0.1, Math.cos(a) * R);
      });
      g.add(mesh(b.build(), m));
      g.rotation.x = -0.18;
      break;
    }
  }
}

/** Shoes that aren't sneakers. */
function addFootwear(ankle: THREE.Object3D, kind: 'boot' | 'sandal' | 'smart', color: number, skin: THREE.Material): void {
  const dark = characterMaterial(0x2b2622, Fabric.Leather, { roughness: 0.8 });
  if (kind === 'sandal') {
    // A bare foot, smaller than the sole it stands on.
    const foot = new THREE.Group();
    foot.scale.set(0.84, 0.94, 0.92);
    foot.position.set(0, -0.002, 0.003);
    addPlainShoe(foot, skin, leather(color, 0.7));
    ankle.add(foot);
    addPlainShoe(ankle, null, leather(color, 0.7));
    for (const [z, y, r] of [[0.098, -0.008, 0.013], [0.072, 0.0, 0.013], [0.022, 0.024, 0.011]] as const) ankle.add(mesh(rod([new THREE.Vector3(-0.06, -0.052, z - 0.006), new THREE.Vector3(-0.047, -0.02 + y * 0.4, z), new THREE.Vector3(0, y + 0.004, z), new THREE.Vector3(0.047, -0.02 + y * 0.4, z), new THREE.Vector3(0.06, -0.052, z - 0.006)], [r, r, r, r, r], 10, 18), leather(color, 0.6)));
    ankle.add(mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 22).rotateX(Math.PI / 2), leather(color, 0.6), 0, 0.022, -0.002));
    return;
  }
  const upper = leather(color, kind === 'smart' ? 0.28 : 0.42);
  addPlainShoe(ankle, upper, dark, dark);
}

// ---- the whole figure --------------------------------------------------------------------------

/** Jimmy or Joy in something from the wardrobe (same joints, so every move and gadget works in it). */
export function buildDressed(a: AssetRegistry, figure: FigureId, outfit: Exclude<OutfitId, 'own'>): THREE.Group {
  const d = WARDROBE[outfit][figure];
  const B: Body = bodies()[figure];
  const root = new THREE.Group();
  root.name = 'avatar';
  const bones = avatarBones(root, B.shoulder);
  const { body, torso, head } = bones;
  const skin = characterMaterial(B.skin, Fabric.Skin, { roughness: 0.55 });
  const steel = a.material(0xc9ced4, { roughness: 0.3, metalness: 0.8 });
  const cloth = (color: number, fabric: FabricKind = Fabric.Cotton, roughness = 0.85): THREE.MeshStandardMaterial => characterMaterial(color, fabric, { roughness });

  // Cloth: plain, knitted or printed.
  const s = d.shirt;
  const shirtFabric = s.knit ? Fabric.Knit : Fabric.Cotton;
  const shirt = s.print
    ? ownMaterial(0xffffff, shirtFabric, 0.86, { map: printed(s.print, s.color, s.ink ?? 0xffffff, B.number) })
    : cloth(s.color, shirtFabric);
  const top = d.blazer ? d.blazer.color : d.coat ? d.coat.color : s.color;
  const coatFabric = d.coat?.shiny ? Fabric.Plain : Fabric.Cotton;
  const coatRough = d.coat?.shiny ? 0.33 : 0.82;
  const coatTile = d.coat?.print === 'flowers' || d.coat?.print === 'dots' ? 0.36 : null;
  const coat = d.coat
    ? ownMaterial(d.coat.print ? 0xffffff : d.coat.color, coatFabric, coatRough, { vertexColors: true, side: THREE.DoubleSide, ...(d.coat.print ? { map: printed(d.coat.print, d.coat.color, d.coat.ink ?? 0xffffff, '') } : {}) })
    : null;
  const legFabric = d.legs.denim ? Fabric.Denim : Fabric.Cotton;
  const long = d.legs.cut === 'long';

  // Torso. (Its first part tells the cockpit view what the sleeves are made of.)
  if (d.blazer) torso.add(mesh(new THREE.SphereGeometry(0.05, 12, 8).scale(1.4, 0.4, 0.6), cloth(top), 0, 0.46, -0.06));
  const under = d.coat ? cloth(d.coat.color, coatFabric, coatRough) : shirt;
  torso.add(mesh(wrapUv(B.torso.geometry(40)), under));
  body.add(mesh(seatGeometry(B.torso.r(0.05) / 0.19), d.legs.cut === 'bare' ? cloth(top) : cloth(d.legs.color, legFabric)));
  if (long && !d.coat) torso.add(mesh(new THREE.CylinderGeometry(B.torso.r(0.05) + 0.006, B.torso.r(0.05) + 0.006, 0.065, 48).scale(1, 1, 0.645), cloth(d.legs.color, legFabric), 0, 0.03, 0));
  if (s.collar !== undefined) addCollar(torso, B.torso, cloth(s.collar));
  else if (!d.scarf) torso.add(mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 28).rotateX(Math.PI / 2), under === shirt ? cloth(s.color, shirtFabric) : under, 0, 0.525, 0));

  // Hands, or gloves.
  const hand = d.gloves === undefined ? skin : cloth(d.gloves, Fabric.Knit);
  const g = d.gloves === undefined ? 1 : 1.13;
  for (const side of [1, -1] as const) {
    const elbow = side > 0 ? bones.elbowL : bones.elbowR;
    addHand(elbow, side, hand, B.arm * g);
    if (s.sleeves === 'long') elbow.add(mesh(new THREE.TorusGeometry(0.047 * B.arm + (d.coat ? 0.006 : 0), 0.0105, 10, 24).rotateX(Math.PI / 2).scale(1, 1.5, 1), d.gloves === undefined ? cloth(d.blazer ? s.color : top, d.coat ? coatFabric : shirtFabric, d.coat ? coatRough : 0.85) : hand, 0, -0.19, 0));
    else if (s.sleeves === 'short') elbow.add(mesh(new THREE.TorusGeometry(0.063 * B.arm, 0.009, 10, 24).rotateX(Math.PI / 2), cloth(s.collar ?? s.color), 0, 0.0, 0));
  }
  // Feet.
  for (const n of ['L', 'R'] as const) {
    const ankle = bones[`ankle${n}`];
    if (d.shoes.kind === 'sneaker') addShoe(ankle, d.shoes.color);
    else addFootwear(ankle, d.shoes.kind, d.shoes.color, skin);
    if (long && d.shoes.kind !== 'boot') bones[`knee${n}`].add(mesh(cuffGeometry(0.071 * B.leg, 0.032), cloth(d.legs.color, legFabric), 0, -0.196, 0));
  }

  const limbs = new LimbSkinner(root, bones);
  addArmsAndLegs(limbs, d, B, skin.color.getHex(), { shirt, top, coatFabric, coatRough });
  const torsoY = torso.getWorldPosition(new THREE.Vector3()).y;
  const hang = (geometry: THREE.BufferGeometry, m: THREE.Material, hem: number, legs: number): void => limbs.add(skinCoat(geometry, limbs, torsoY, hem, legs), m);

  // Over the shirt.
  let outer: TorsoShape = B.torso;
  if (d.coat && coat) {
    const c = d.coat;
    const dress = c.belt !== undefined;
    outer = over(B.torso, dress ? 0.006 : c.shiny ? 0.02 : 0.013, c.hem, c.flare);
    hang(sheet(outer, 0.54, c.hem, () => Math.PI, Math.PI * 2, dress ? 0.05 : c.shiny ? 0.02 : 0.006, coatTile), coat, c.hem, c.hem < -0.15 ? 0.78 : 0.6);
    // A hem you can see the thickness of.
    const edge = c.hem + 0.004;
    hang(girdle(outer, () => edge, dress ? 0.012 : 0.02, 0.009, dress ? 0.003 : 0.001, dress ? 0.05 : c.shiny ? 0.02 : 0.006), dress ? cloth(c.belt!) : cloth(c.color, coatFabric, coatRough), c.hem, c.hem < -0.15 ? 0.78 : 0.6);
    if (c.belt !== undefined) torso.add(mesh(girdle(outer, () => 0.165, 0.03, 0.01, 0.002), cloth(c.belt)));
    if (c.buttons !== undefined) {
      const placket = new THREE.BoxGeometry(0.05, 0.48, 0.004, 1, 24, 1);
      const p = placket.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), p.getY(i) + 0.25, outer.z(p.getX(i), p.getY(i) + 0.25) + 0.004 + p.getZ(i));
      placket.computeVertexNormals();
      torso.add(mesh(placket, cloth(c.color, coatFabric, coatRough)));
      for (let k = 0; k < 4; k++) outer.place(torso, mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.006, 16).rotateX(Math.PI / 2), a.material(c.buttons, { roughness: 0.35 })), 0, 0.09 + k * 0.115, 0.009);
    }
    if (c.shiny) {
      // Pockets with a flap.
      for (const x of [-0.105, 0.105]) outer.place(torso, mesh(new RoundedBoxGeometry(0.082, 0.026, 0.012, 2, 0.005), cloth(c.color, coatFabric, coatRough)), x, 0.1, 0.004);
    }
    if (c.hood) {
      // The hood, down: a soft fold lying round the neck and on the back.
      const m = cloth(c.color, coatFabric, coatRough);
      torso.add(mesh(new THREE.TorusGeometry(0.098, 0.03, 12, 32).rotateX(Math.PI / 2 - 0.16).scale(1, 0.85, 0.95), m, 0, 0.515, -0.012));
      torso.add(mesh(new THREE.SphereGeometry(0.15, 28, 18).scale(1, 0.72, 0.36), m, 0, 0.452, -0.105));
    }
  }
  if (d.blazer) {
    outer = over(B.torso, 0.013, -0.085, 0.012);
    const front = profile([[-0.085, 0.062], [0.08, 0.02], [0.2, 0.016], [0.4, 0.052], [0.54, 0.086]]);
    const cut = { shape: outer, hem: -0.085, edge: front, band: profile([[0, 0.014], [0.36, 0.016], [0.62, 0.058], [0.86, 0.05], [1, 0.034]]), hemBand: false };
    addJacket(limbs, torsoY, ownMaterial(d.blazer.color, Fabric.Cotton, 0.8, { side: THREE.DoubleSide }), cloth(d.blazer.lapel, Fabric.Cotton, 0.75), cut);
    outer.place(torso, mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 16).rotateX(Math.PI / 2), a.material(0xc79a4a, { roughness: 0.3, metalness: 0.7 })), 0.036, 0.13, 0.004);
    for (const x of [-0.115, 0.115]) outer.place(torso, mesh(new RoundedBoxGeometry(0.07, 0.02, 0.009, 2, 0.004), cloth(d.blazer.lapel)), x, 0.07, 0.002);
    // A handkerchief in the breast pocket.
    outer.place(torso, mesh(new THREE.ConeGeometry(0.02, 0.03, 3).rotateZ(0.2), cloth(d.bow ?? 0xffffff)), 0.1, 0.36, 0.0);
  }
  if (d.bow !== undefined) {
    const bow = new THREE.Group();
    for (const side of [1, -1]) bow.add(mesh(new THREE.ConeGeometry(0.026, 0.05, 4).rotateZ((side * Math.PI) / 2).scale(1, 1, 0.45), cloth(d.bow, Fabric.Cotton, 0.55), side * 0.028, 0, 0));
    bow.add(mesh(new RoundedBoxGeometry(0.018, 0.022, 0.016, 2, 0.005), cloth(d.bow, Fabric.Cotton, 0.55)));
    bow.position.set(0, 0.476, 0.122);
    bow.scale.setScalar(1.15);
    torso.add(bow);
  }
  if (d.apron !== undefined) {
    const shape = over(B.torso, 0.011, -0.25, 0.03);
    const m = ownMaterial(d.apron, Fabric.Cotton, 0.88, { vertexColors: true, side: THREE.DoubleSide });
    const half = (y: number): number => (y > 0.2 ? 0.62 : lerp(1.35, 0.62, smoothstep(y, 0.1, 0.2)));
    hang(sheet(shape, 0.395, -0.25, half, 0, 0.012, 0.5), m, -0.25, 0.78);
    torso.add(mesh(girdle(shape, () => 0.115, 0.022, 0.007, 0.001), cloth(d.apron)));
    for (const x of [-0.09, 0.09]) torso.add(mesh(strapGeometry(shape, x, 0.022, 0.385), cloth(d.apron)));
    // The pocket, with a wooden spoon in it.
    shape.place(torso, mesh(new RoundedBoxGeometry(0.15, 0.09, 0.01, 2, 0.004), cloth(d.apron)), 0, 0.02, 0.006);
    const spoon = new THREE.Group();
    spoon.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.13, 8), a.material(0xb98a55)), mesh(new THREE.SphereGeometry(0.02, 12, 8).scale(1, 1.35, 0.45), a.material(0xb98a55), 0, 0.075, 0));
    spoon.rotation.z = -0.16;
    shape.place(torso, spoon, 0.045, 0.06, 0.006).rotation.z = -0.16;
    outer = shape;
  }
  if (d.dungarees) {
    const shape = over(B.torso, 0.008, 0.0, 0.006);
    const m = ownMaterial(d.legs.color, legFabric, 0.9, { vertexColors: true, side: THREE.DoubleSide });
    torso.add(mesh(sheet(shape, 0.36, 0, (y) => lerp(1.6, 0.66, smoothstep(y, 0.1, 0.24)), 0, 0, 0.5), m));
    torso.add(mesh(sheet(shape, 0.4, 0, (y) => lerp(1.6, 0.6, smoothstep(y, 0.1, 0.3)), Math.PI, 0, 0.5), m));
    const denim = cloth(d.legs.color, legFabric, 0.9);
    for (const x of [-0.092, 0.092]) {
      torso.add(mesh(strapGeometry(shape, x, 0.034, 0.32), denim));
      shape.place(torso, mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16).rotateX(Math.PI / 2), a.material(0xc79a4a, { roughness: 0.3, metalness: 0.7 })), x, 0.335, 0.012);
    }
    shape.place(torso, mesh(new RoundedBoxGeometry(0.115, 0.085, 0.01, 2, 0.005), denim), 0, 0.24, 0.003);
    outer = shape;
  }
  if (d.scarf) {
    const wool = cloth(d.scarf.color, Fabric.Knit, 0.92);
    for (const [r, y, t] of [[0.098, 0.51, 0], [0.093, 0.545, 0.12]] as const) torso.add(mesh(new THREE.TorusGeometry(r, 0.034, 12, 32).rotateX(Math.PI / 2 + t).scale(1, 0.8, 0.96), wool, 0, y, 0.004));
    const end = new THREE.Group();
    end.add(mesh(new RoundedBoxGeometry(0.075, 0.2, 0.026, 3, 0.012), wool, 0, -0.09, 0));
    for (const y of [-0.135, -0.165]) end.add(mesh(new RoundedBoxGeometry(0.077, 0.014, 0.028, 2, 0.005), cloth(d.scarf.end, Fabric.Knit), 0, y, 0));
    for (let k = 0; k < 6; k++) end.add(mesh(new THREE.CapsuleGeometry(0.005, 0.022, 3, 6), wool, -0.031 + k * 0.0125, -0.2, 0));
    B.torso.place(torso, end, 0.055, 0.455, 0.022).rotation.x = -0.06;
  }
  if (d.bag?.kind === 'pack') {
    addBackpack(a, torso, { bag: d.bag.color, flap: d.bag.flap, ties: 0x3f2a1c });
    for (const side of [1, -1] as const) {
      torso.add(mesh(strapGeometry(outer, side * 0.118, 0.04), leather(d.bag.flap)));
      outer.place(torso, mesh(new RoundedBoxGeometry(0.046, 0.02, 0.008, 2, 0.004), steel), side * 0.118, 0.3, 0.012);
    }
  } else if (d.bag) {
    // The post bag on the hip, its strap over the other shoulder.
    torso.add(mesh(girdle(outer, (az) => 0.27 + 0.235 * Math.sin(az), 0.036, 0.008, 0.004), leather(0x3c4048, 0.7)));
    const bag = new THREE.Group();
    bag.add(mesh(new RoundedBoxGeometry(0.09, 0.19, 0.26, 3, 0.022), cloth(d.bag.color)));
    bag.add(mesh(new RoundedBoxGeometry(0.1, 0.1, 0.272, 3, 0.02), cloth(d.bag.flap), 0, 0.055, 0));
    bag.add(mesh(new RoundedBoxGeometry(0.012, 0.026, 0.044, 2, 0.004), steel, -0.052, 0.015, 0));
    // Newspapers sticking out.
    for (const z of [-0.06, 0.0, 0.06]) bag.add(mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 14), a.material(z === 0 ? 0xe9e5da : 0xf4f1e8, { roughness: 0.9 }), 0.004, 0.09, z));
    bag.position.set(-outer.r(0.03) - 0.05, 0.0, 0);
    bag.rotation.z = -0.08;
    torso.add(bag);
  }

  if (figure === 'explorer') jimmyHead(head, d.hat !== undefined);
  else joyHead(a, head, d.hat !== undefined);
  if (d.hat) addHat(head, B.hat, d.hat);
  limbs.bind();
  return root;
}

function addArmsAndLegs(limbs: LimbSkinner, d: Dress, B: Body, skinColor: number, o: { shirt: THREE.Material; top: number; coatFabric: FabricKind; coatRough: number }): void {
  const I = limbs.index;
  const s = d.shirt;
  const shirtFabric = s.knit ? Fabric.Knit : Fabric.Cotton;
  const over = d.coat ?? d.blazer;
  const skin = ownMaterial(skinColor, Fabric.Skin, 0.55, { vertexColors: true });
  const sleeve = s.print && !s.plainSleeves && !over
    ? ownMaterial(0xffffff, shirtFabric, 0.86, { vertexColors: true, map: (o.shirt as THREE.MeshStandardMaterial).map })
    : d.coat?.print && (d.coat.print === 'flowers' || d.coat.print === 'dots')
      ? ownMaterial(0xffffff, o.coatFabric, o.coatRough, { vertexColors: true, map: printed(d.coat.print, d.coat.color, d.coat.ink ?? 0xffffff, '') })
      : ownMaterial(o.top, d.coat ? o.coatFabric : shirtFabric, d.coat ? o.coatRough : 0.85, { vertexColors: true });
  const tiled = d.coat?.print === 'flowers' || d.coat?.print === 'dots';
  const trousers = ownMaterial(d.legs.color, d.legs.denim ? Fabric.Denim : Fabric.Cotton, 0.88, { vertexColors: true });
  const wide = over ? 1.1 : s.knit ? 1.06 : 1;
  for (const n of ['L', 'R'] as const) {
    // ---- legs
    const hip = limbs.at(`leg${n}`, 0.03);
    const knee = limbs.at(`knee${n}`);
    const foot = limbs.at(`ankle${n}`, d.shoes.kind === 'boot' ? 0.09 : 0.045);
    const leg = (from: THREE.Vector3, to: THREE.Vector3, points: ReadonlyArray<readonly [number, number]>, m: THREE.Material, hold = 0.45): void => {
      const joint = (from.y - knee.y) / (from.y - to.y);
      limbs.add(skinnedTube({ a: from, b: to, joint, blend: 0.07 * (0.525 / (from.y - to.y)), upper: I[`leg${n}`]!, lower: I[`knee${n}`]!, top: { bone: I.body!, until: 0.14, weight: hold }, crease: -1, rings: 30, folds: m === trousers ? 0.9 : 0, ...(m === trousers ? { shift: hipShift(n === 'L') } : {}), radius: profile(points) }), m);
    };
    const k = B.leg;
    if (d.legs.cut === 'long') {
      const u = (hip.y - knee.y) / (hip.y - foot.y);
      leg(hip, foot, [[0, 0.086], [0.06, HIP], [0.12, HIP], [0.34, 0.083 * k], [u - 0.06, 0.073 * k], [u, 0.071 * k], [u + 0.16, 0.073 * k], [1, 0.067 * k]], trousers);
    } else {
      const u = (hip.y - knee.y) / (hip.y - foot.y);
      leg(hip, foot, [[0, 0.08 * k], [0.25, 0.073 * k], [u - 0.06, 0.06 * k], [u, 0.058 * k], [u + 0.18, 0.06 * k], [1, 0.043 * k]], skin);
      if (d.legs.cut === 'short') leg(hip, knee.clone().add(new THREE.Vector3(0, 0.045, 0)), [[0, 0.086], [0.13, HIP], [0.26, HIP], [0.7, 0.092 * k], [1, 0.094 * k]], trousers);
    }
    if (d.socks !== undefined) {
      const m = ownMaterial(d.socks, Fabric.Knit, 0.9, { vertexColors: true });
      const from = knee.clone().add(new THREE.Vector3(0, -0.075, 0));
      limbs.add(skinnedTube({ a: from, b: foot.clone().add(new THREE.Vector3(0, -0.02, 0)), joint: -2, blend: 0.1, upper: I[`leg${n}`]!, lower: I[`knee${n}`]!, crease: -1, rings: 10, radius: profile([[0, 0.055 * k], [0.06, 0.067 * k], [0.2, 0.064 * k], [1, 0.05 * k]]) }), m);
    }
    if (d.shoes.kind === 'boot') {
      const m = ownMaterial(d.shoes.color, Fabric.Leather, 0.42, { vertexColors: true });
      const from = knee.clone().add(new THREE.Vector3(0, -0.085, 0));
      const to = limbs.at(`ankle${n}`, 0.0);
      limbs.add(skinnedTube({ a: from, b: to, joint: -2, blend: 0.1, upper: I[`leg${n}`]!, lower: I[`knee${n}`]!, crease: -1, rings: 12, depth: 1, radius: profile([[0, 0.066], [0.04, 0.083], [0.12, 0.081], [0.55, 0.071], [0.85, 0.061], [1, 0.057]]) }), m);
    }

    // ---- arms
    const shoulder = limbs.at(`arm${n}`, 0.065);
    const elbow = limbs.at(`elbow${n}`);
    const q = B.arm;
    const arm = (from: THREE.Vector3, to: THREE.Vector3, points: ReadonlyArray<readonly [number, number]>, m: THREE.Material, blend: number): THREE.BufferGeometry => {
      const joint = (from.y - elbow.y) / (from.y - to.y);
      const g = skinnedTube({ a: from, b: to, joint, blend, upper: I[`arm${n}`]!, lower: I[`elbow${n}`]!, top: { bone: I.torso!, until: 0.13, weight: 0.15 }, crease: 1, rings: 28, folds: m === sleeve ? 0.9 : 0, shift: (u) => (n === 'L' ? -1 : 1) * 0.028 * (1 - smoothstep(u * (from.y - to.y), 0, 0.1)), radius: profile(points) });
      limbs.add(g, m);
      return g;
    };
    const wrist = elbow.clone().add(new THREE.Vector3(0, -0.205, 0));
    const w = wide * q;
    const cap: Array<[number, number]> = [[0, 0], [0.025, 0.036 * w], [0.07, 0.056 * w], [0.15, 0.066 * w]];
    let g: THREE.BufferGeometry | null = null;
    let len = 0;
    if (s.sleeves === 'long') {
      g = arm(shoulder, wrist, [...cap, [0.42, 0.064 * w], [0.6, 0.059 * w], [0.8, 0.054 * w], [1, 0.049 * w]], sleeve, 0.12);
      len = shoulder.y - wrist.y;
    } else {
      const u = (shoulder.y - elbow.y) / (shoulder.y - wrist.y);
      arm(shoulder, wrist, [[0, 0], [0.025, 0.03 * q], [0.07, 0.046 * q], [0.15, 0.053 * q], [u, 0.048 * q], [0.72, 0.046 * q], [0.88, 0.034 * q], [0.95, 0.0285 * q], [1, 0.018 * q]], skin, 0.12);
      if (s.sleeves === 'short') {
        const end = elbow.clone().add(new THREE.Vector3(0, 0.004, 0));
        g = arm(shoulder, end, [[0, 0], [0.035, 0.037 * w], [0.1, 0.057 * w], [0.22, 0.068 * w], [1, 0.064 * w]], sleeve, 0.04);
        len = shoulder.y - end.y;
      }
    }
    if (g) {
      // Prints run on over the sleeves at the same height.
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) {
        const along = (1 - uv.getY(i)) * len;
        if (tiled) uv.setXY(i, uv.getX(i) + (n === 'L' ? 0.2 : 0.6), -along / 0.36);
        else uv.setXY(i, uv.getX(i) * 0.375, 0.92 - along / SHIRT);
      }
    }
  }
}
