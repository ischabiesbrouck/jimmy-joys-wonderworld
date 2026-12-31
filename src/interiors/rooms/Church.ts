import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHURCH_ART_BASE, type ArtSpot, type ChurchArt, type ChurchDef, churchBySeed } from '../../config/churches';
import type { I18n } from '../../core/I18n';
import { Random } from '../../core/Random';
import { lancetPoints, roundArchPoints } from '../../world/city/Churches';
import type { InteriorKit } from '../InteriorKit';
import { board } from '../RoomTextures';
import { ChurchLight, LIGHT_K, type Quality, kelvin } from './ChurchLight';
import { apseMosaic, cofferTexture, cosmatiFloor, diamondFloor, domeTexture, flagstoneFloor, gloriaTexture, inscriptionTexture, plaqueTexture, polychromeFloor } from './ChurchTextures';
import type { RoomContent, RoomContext, RoomSpot, Sanctuary } from './RoomTypes';

/**
 * Inside the five real churches. Every church is built from walls with real
 * openings, so the sun really comes in through the windows (and casts
 * window-shaped patches on the floor, under the soft light shafts); the
 * stained glass glows, candles flicker, the polished floor mirrors the
 * vaults, and the real artworks hang in gilt frames under picture lights.
 *
 * - Gothic (St Bavo's, Antwerp, Notre-Dame): clustered piers and pointed
 *   arcades, a triforium, clerestory windows, rib vaults, a transept with
 *   rose windows, a polygonal apse, the organ over the door, pews, pulpit,
 *   font, chandeliers, a Lady altar.
 * - St Peter's: a coffered barrel vault, the crossing with pendentives and
 *   the dome on its drum (with "TU ES PETRUS…" around it), Bernini's
 *   baldachin on twisted columns, the Gloria with the dove, the Pietà chapel,
 *   the bronze St Peter and the Holy Door.
 * - St John Lateran: Borromini's nave with the twelve apostles in their
 *   niches, a gilded coffered ceiling, the Gothic ciborium over the papal
 *   altar, the golden apse mosaic, the Cosmatesque floor and a great organ.
 *
 * Coordinates are room coordinates: floor at y = 0, the door in the middle
 * of the +Z wall, the altar towards −Z.
 */

const V2 = (x: number, y: number): THREE.Vector2 => new THREE.Vector2(x, y);

/** Where the sun comes from: high, from the right-hand (+X) side and the door side. */
const SUN_DIR = new THREE.Vector3(-0.5, -0.72, -0.48).normalize();

interface Materials {
  stone: THREE.Material;
  stoneDark: THREE.Material;
  vault: THREE.Material;
  rib: THREE.Material;
  gold: THREE.Material;
  wood: THREE.Material;
  woodDark: THREE.Material;
  bronze: THREE.Material;
  marble: THREE.Material;
  red: THREE.Material;
  linen: THREE.Material;
  iron: THREE.Material;
  shadow: THREE.Material;
}

interface Build {
  kit: InteriorKit;
  i18n: I18n;
  def: ChurchDef;
  fx: ChurchLight;
  mats: Materials;
  rng: Random;
  spots: RoomSpot[];
  seats: Array<{ x: number; z: number; facing: number }>;
  exhibits: NonNullable<RoomContent['exhibits']>;
  /** Materials and textures made here (not by the kit), freed with the room. */
  owned: Array<THREE.Material | THREE.Texture>;
  /** Called when the room goes. */
  cleanups: Array<() => void>;
  /** Index of the candle stand per exhibit id. */
  candleStands: Map<string, number>;
  windowSeed: number;
  shafts: number;
  sanctuary: Sanctuary | null;
}

/** A row of choir seats facing the middle, for the churches without old stalls. */
function choirBench(b: Build, side: -1 | 1, x: number, zs: readonly number[], ax: number): Sanctuary['choir'] {
  const z0 = Math.min(...zs) - 0.5;
  const z1 = Math.max(...zs) + 0.5;
  const back = side * (x + 0.32);
  b.kit.box(Math.min(side * (x - 0.22), back), 0.4, z0, Math.max(side * (x - 0.22), back), 0.47, z1, b.mats.wood, false);
  b.kit.box(Math.min(back, back + side * 0.07), 0, z0, Math.max(back, back + side * 0.07), 1.15, z1, b.mats.woodDark, false);
  for (const z of [z0, z1 - 0.07]) b.kit.box(Math.min(side * (x - 0.22), back), 0, z, Math.max(side * (x - 0.22), back), 0.72, z + 0.07, b.mats.woodDark, false);
  b.kit.solid(Math.min(side * (x - 0.22), back), 0, z0, Math.max(side * (x - 0.22), back), 1.1, z1);
  return zs.map((z) => ({ x: side * x, z, facing: (-side * Math.PI) / 2, ax: side * ax }));
}

/** A reading desk with an open book. */
function ambo(b: Build, x: number, z: number): void {
  b.kit.cylinder(x, 0, z, 0.1, 1.05, b.mats.marble);
  b.kit.geo(new THREE.BoxGeometry(0.7, 0.07, 0.52).rotateX(-0.4), x, 1.12, z, b.mats.wood);
  b.kit.geo(new THREE.BoxGeometry(0.46, 0.04, 0.32).rotateX(-0.4), x, 1.17, z - 0.01, b.mats.linen);
}

// ---- generic pieces ---------------------------------------------------------------------------

/** A wall as an extruded shape with real openings. `outline`/`holes` in the wall's own (u, v) plane. */
function wallShape(outline: THREE.Vector2[], holes: THREE.Vector2[][]): THREE.Shape {
  const s = new THREE.Shape(outline);
  for (const h of holes) s.holes.push(new THREE.Path(h));
  return s;
}

/** Wall along Z at x = xFace (u = z, v = y); it is `t` thick, growing outward on `side`. */
function wallAlongZ(b: Build, mat: THREE.Material, xFace: number, side: -1 | 1, outline: THREE.Vector2[], holes: THREE.Vector2[][], t = 0.7): void {
  const g = new THREE.ExtrudeGeometry(wallShape(outline, holes), { depth: t, bevelEnabled: false, curveSegments: 10 });
  g.rotateY(-Math.PI / 2);
  g.translate(side > 0 ? xFace + t : xFace, 0, 0);
  b.kit.geo(g, 0, 0, 0, mat);
}

/** Wall along X at z = zFace (u = x, v = y), growing outward on `side`. */
function wallAlongX(b: Build, mat: THREE.Material, zFace: number, side: -1 | 1, outline: THREE.Vector2[], holes: THREE.Vector2[][], t = 0.7): void {
  const g = new THREE.ExtrudeGeometry(wallShape(outline, holes), { depth: t, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, 0, side > 0 ? zFace : zFace - t);
  b.kit.geo(g, 0, 0, 0, mat);
}

/** A rectangle outline from (u0, v0) to (u1, v1), with arched openings cut up from the bottom edge. */
function outlineWithNotches(u0: number, u1: number, v0: number, v1: number, notches: Array<{ u: number; w: number; h: number; round?: boolean }>): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [V2(u0, v0)];
  for (const n of [...notches].sort((a, c) => a.u - c.u)) {
    const arch = (n.round ? roundArchPoints(n.w, n.h, 10) : lancetPoints(n.w, n.h, 8)).slice(2).reverse();
    pts.push(V2(n.u - n.w / 2, v0));
    for (const p of arch) pts.push(V2(n.u + p.x, v0 + p.y));
    pts.push(V2(n.u + n.w / 2, v0));
  }
  pts.push(V2(u1, v0), V2(u1, v1), V2(u0, v1));
  return pts;
}

const lancetHole = (u: number, v: number, w: number, h: number): THREE.Vector2[] => lancetPoints(w, h, 8).map((p) => V2(u + p.x, v + p.y));
const roundHole = (u: number, v: number, w: number, h: number): THREE.Vector2[] => roundArchPoints(w, h, 10).map((p) => V2(u + p.x, v + p.y));
function circleHole(u: number, v: number, r: number, sx = 1, sy = 1): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    pts.push(V2(u + Math.cos(a) * r * sx, v + Math.sin(a) * r * sy));
  }
  return pts;
}

/**
 * A window set into an opening: the glass (glowing, sunlit or dim at night)
 * with a stone surround on the inside face. `ry` faces the glass into the room.
 * `shaft`: this window gets a light beam (only sunny-side windows should).
 */
function glassIn(b: Build, outline: THREE.Vector2[], kind: 'lancet' | 'rose' | 'clear', x: number, y: number, z: number, ry: number, shaft: boolean): void {
  const seed = b.windowSeed++;
  b.fx.window(new THREE.ShapeGeometry(new THREE.Shape(outline)), kind, seed, x, y, z, ry);
  if (!shaft || b.fx.day < 0.15) return;
  const max = b.fx.quality === 'low' ? 0 : b.fx.quality === 'medium' ? 8 : 22;
  if (b.shafts >= max) return;
  b.shafts++;
  const box = new THREE.Box2().setFromPoints(outline);
  const size = box.getSize(new THREE.Vector2());
  const c = box.getCenter(new THREE.Vector2());
  const right = new THREE.Vector3(Math.cos(ry), 0, -Math.sin(ry));
  const from = new THREE.Vector3(x, y + c.y, z).addScaledVector(right, c.x);
  b.fx.shaft(from, size.x, size.y, kind, seed);
}

/** A tube rib along points (vault ribs, arches). */
function rib(b: Build, pts: THREE.Vector3[], r = 0.13, mat = b.mats.rib): void {
  b.kit.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 2), r, 6), 0, 0, 0, mat);
}

/** Pointed vault profile: height above the springing for |u| ∈ [0, 1] (1 = the wall). */
const pointed = (u: number): number => Math.pow(Math.max(0, 1 - Math.abs(u)), 0.55);
const roundP = (u: number): number => Math.sqrt(Math.max(0, 1 - u * u));

/**
 * A barrel vault along +Z from z0 to z1, spanning x0..x1 (or along X when
 * `alongX`), springing at y0 with the given rise and profile. UVs: u across
 * (0..1), v along (one repeat per `tile` metres).
 */
function barrel(span0: number, span1: number, z0: number, z1: number, y0: number, rise: number, profile: (u: number) => number, alongX = false, tile = 4, segs = 28): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const half = (span1 - span0) / 2;
  const mid = (span0 + span1) / 2;
  for (let i = 0; i <= segs; i++) {
    const u = -1 + (2 * i) / segs;
    const a = mid + u * half;
    const y = y0 + rise * profile(u);
    for (const [k, zz] of [[0, z0], [1, z1]] as const) {
      if (alongX) pos.push(zz, y, a);
      else pos.push(a, y, zz);
      uv.push(i / segs, (k === 0 ? 0 : Math.abs(z1 - z0)) / tile);
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A half dome over an apse centred at (0, zc), from angle π/2 to 3π/2 (the −Z half). */
function apseDome(R: number, zc: number, y0: number, rise: number, profile: (u: number) => number, segA = 14, segU = 12): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= segU; j++) {
    const u = 1 - j / segU;
    for (let i = 0; i <= segA; i++) {
      const a = Math.PI / 2 + (i / segA) * Math.PI;
      pos.push(Math.sin(a) * R * u, y0 + rise * profile(u), zc + Math.cos(a) * R * u);
      uv.push(i / segA, j / segU);
    }
  }
  for (let j = 0; j < segU; j++) {
    for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i;
      const c = a + segA + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A material that shows both faces (vaults seen from below, shells). */
function twoSided(b: Build, m: THREE.Material): THREE.Material {
  const c = m.clone();
  c.side = THREE.DoubleSide;
  b.owned.push(c);
  return c;
}

function texturedMat(b: Build, t: THREE.Texture, o: { rough?: number; metal?: number; repeat?: [number, number]; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  if (o.repeat) t.repeat.set(o.repeat[0], o.repeat[1]);
  b.owned.push(t);
  const base = b.kit.mat(0xffffff, { rough: o.rough ?? 0.6, metal: o.metal ?? 0 });
  const m = base.clone();
  m.map = t;
  m.side = o.side ?? THREE.FrontSide;
  b.owned.push(m);
  return m;
}

/** A limb (or staff) as a rounded cylinder from point a to point b. */
function limb(a: THREE.Vector3, c: THREE.Vector3, r0: number, r1: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(c, a);
  const g = new THREE.CylinderGeometry(r1, r0, dir.length(), 10);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  const m = a.clone().add(c).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}

/** Carved folds: pushes a turned shape in and out around its axis (deeper near the hem). */
function folds(g: THREE.BufferGeometry, h: number, n: number, depth: number, flat = 0.74): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const th = Math.atan2(z, x);
    const k = 1 + depth * Math.sin(n * th + y / h * 2.4) * (1.1 - y / h);
    p.setXYZ(i, x * k, y, z * k * flat);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A carved standing figure (the apostles, the saints, Our Lady): a robe with
 * real folds, a mantle over the shoulders, a bearded head (or a veil), one
 * hand raised in blessing and a book held to the chest, and the saint's
 * sign: a cross-staff, St Peter's keys, a crown.
 */
function statue(b: Build, mat: THREE.Material, x: number, z: number, y0: number, h: number, ry: number, o: { cross?: boolean; keys?: boolean; crown?: boolean; veil?: THREE.Material } = {}): void {
  const k = b.kit;
  const V = (px: number, py: number, pz: number): THREE.Vector3 => new THREE.Vector3(px * h, py * h, pz * h);
  const parts: THREE.BufferGeometry[] = [];
  // Robe: waist, chest and sloping shoulders, flaring to the hem, with folds.
  const robe = [[0.2, 0], [0.205, 0.03], [0.17, 0.3], [0.145, 0.5], [0.155, 0.6], [0.17, 0.69], [0.15, 0.755], [0.07, 0.785], [0, 0.79]].map(([r, y]) => new THREE.Vector2((r as number) * h, (y as number) * h));
  parts.push(folds(new THREE.LatheGeometry(robe, 28), h, 11, 0.07));
  // Mantle over the back and one shoulder, falling to the knees.
  const mantle = [[0.215, 0.28], [0.19, 0.5], [0.185, 0.66], [0.165, 0.75], [0.1, 0.78]].map(([r, y]) => new THREE.Vector2((r as number) * h, (y as number) * h));
  const m = folds(new THREE.LatheGeometry(mantle, 22, Math.PI * 0.62, Math.PI * 1.25), h, 7, 0.09);
  m.rotateZ(0.08);
  parts.push(m);
  // Neck, head (a little long, as carved), hair; a beard unless veiled.
  parts.push(new THREE.CylinderGeometry(h * 0.04, h * 0.05, h * 0.07, 10).translate(0, h * 0.81, 0));
  parts.push(new THREE.SphereGeometry(h * 0.072, 16, 12).scale(0.92, 1.1, 0.96).translate(0, h * 0.875, h * 0.005));
  parts.push(new THREE.SphereGeometry(h * 0.077, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(-0.45).translate(0, h * 0.885, -h * 0.008));
  if (!o.veil && !o.crown) parts.push(new THREE.SphereGeometry(h * 0.055, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55).scale(1, 1.3, 0.8).translate(0, h * 0.85, h * 0.03));
  // Right arm raised in blessing; left arm holding a book to the chest.
  parts.push(limb(V(0.15, 0.73, 0), V(0.17, 0.6, 0.06), h * 0.045, h * 0.04));
  parts.push(limb(V(0.17, 0.6, 0.06), V(0.12, 0.72, 0.16), h * 0.04, h * 0.032));
  parts.push(new THREE.SphereGeometry(h * 0.03, 8, 6).scale(0.8, 1.2, 0.7).translate(0.115 * h, 0.75 * h, 0.17 * h));
  parts.push(limb(V(-0.15, 0.73, 0), V(-0.16, 0.58, 0.05), h * 0.045, h * 0.04));
  parts.push(limb(V(-0.16, 0.58, 0.05), V(-0.06, 0.6, 0.15), h * 0.04, h * 0.032));
  if (!o.keys) parts.push(new THREE.BoxGeometry(h * 0.1, h * 0.13, h * 0.03).rotateZ(0.2).rotateX(-0.3).translate(-0.05 * h, 0.62 * h, 0.17 * h));
  if (o.cross) {
    parts.push(limb(V(-0.21, 0.02, 0.1), V(-0.21, 1.02, 0.1), h * 0.014, h * 0.014));
    parts.push(limb(V(-0.29, 0.9, 0.1), V(-0.13, 0.9, 0.1), h * 0.014, h * 0.014));
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)).map((p) => {
    for (const name of Object.keys(p.attributes)) if (name !== 'position' && name !== 'normal') p.deleteAttribute(name);
    return p;
  }));
  parts.forEach((p) => p.dispose());
  if (g) k.geo(g, x, y0, z, mat, ry);
  const fx = Math.sin(ry);
  const fz = Math.cos(ry);
  const sx = Math.cos(ry);
  const sz = -Math.sin(ry);
  const at = (px: number, py: number, pz: number): [number, number, number] => [x + (sx * px + fx * pz) * h, y0 + py * h, z + (sz * px + fz * pz) * h];
  if (o.veil) k.geo(new THREE.SphereGeometry(h * 0.088, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(1, 1.15, 1), ...at(0, 0.875, -0.01), o.veil, ry);
  if (o.keys) {
    // St Peter's keys, one gold and one silver, held in the left hand.
    for (const [d, c] of [[-0.02, b.mats.gold], [0.025, b.kit.mat(0xd8dade, { metal: 1, rough: 0.3 })]] as const) {
      k.geo(new THREE.BoxGeometry(h * 0.018, h * 0.2, h * 0.018).rotateZ(0.35 + d * 6), ...at(-0.07 + d, 0.6, 0.17), c, ry);
      k.geo(new THREE.TorusGeometry(h * 0.025, h * 0.007, 6, 12), ...at(-0.03 + d, 0.69, 0.17), c, ry);
    }
  }
  if (o.crown) {
    k.geo(new THREE.CylinderGeometry(h * 0.07, h * 0.06, h * 0.055, 12, 1, true), ...at(0, 0.965, 0), b.mats.gold, ry);
    k.geo(new THREE.TorusGeometry(h * 0.15, h * 0.01, 6, 28), ...at(0, 0.89, -0.03), b.mats.gold, ry);
  }
}

/** Rows of pews on both sides of a middle aisle, facing the altar (−Z). */
function pews(b: Build, zFront: number, zBack: number, xIn: number, xOut: number, spacing = 1.1): void {
  const k = b.kit;
  const { wood, woodDark } = b.mats;
  for (let z = zFront; z <= zBack; z += spacing) {
    for (const side of [-1, 1] as const) {
      const x0 = side * xIn;
      const x1 = side * xOut;
      const lo = Math.min(x0, x1);
      const hi = Math.max(x0, x1);
      k.box(lo, 0.42, z - 0.22, hi, 0.48, z + 0.2, wood, false);
      k.box(lo, 0.48, z + 0.18, hi, 1.0, z + 0.24, wood, false);
      k.box(lo, 0.12, z - 0.62, hi, 0.2, z - 0.48, woodDark, false);
      for (const ex of [lo, hi - 0.07]) k.box(ex, 0, z - 0.3, ex + 0.07, 1.05, z + 0.26, woodDark, false);
      k.solid(lo, 0, z - 0.3, hi, 1.0, z + 0.26);
      // Seats for the explorer and the people inside.
      const n = Math.floor((hi - lo) / 1.1);
      for (let i = 0; i < n; i++) {
        const sx = side > 0 ? lo + 0.6 + i * 1.1 : hi - 0.6 - i * 1.1;
        if (i % 2 === 0) b.seats.push({ x: sx, z: z - 0.05, facing: Math.PI });
        if (b.rng.next() < 0.3) b.spots.push({ x: sx, z: z - 0.05, facing: Math.PI, kind: 'sit', ax: 0, az: z - 0.55 });
      }
    }
  }
}

/** An organ case with towers of pipes, standing on a gallery (front faces +Z unless `ry`). */
function organ(b: Build, x: number, y: number, z: number, w: number, h: number, ry: number): void {
  const k = b.kit;
  const pipe = b.kit.mat(0xc9ccd2, { metal: 0.95, rough: 0.22 });
  const fx = Math.sin(ry);
  const fz = Math.cos(ry);
  const sx = Math.cos(ry);
  const sz = -Math.sin(ry);
  k.geo(new THREE.BoxGeometry(w, h, 1.4), x - fx * 0.7, y + h / 2, z - fz * 0.7, b.mats.woodDark, ry);
  const towers = 5;
  for (let t = 0; t < towers; t++) {
    const u = -w / 2 + (t + 0.5) * (w / towers);
    const tall = t === 2 ? 1 : t % 2 === 0 ? 0.82 : 0.66;
    const n = 7;
    for (let p = 0; p < n; p++) {
      const pu = u + (p - (n - 1) / 2) * (w / towers / n);
      const ph = h * tall * (0.75 + 0.25 * Math.cos(((p - (n - 1) / 2) / n) * Math.PI));
      k.geo(new THREE.CylinderGeometry(0.07, 0.07, ph, 8), x + sx * pu + fx * 0.05, y + 0.8 + ph / 2, z + sz * pu + fz * 0.05, pipe, ry);
      k.geo(new THREE.ConeGeometry(0.07, 0.18, 8), x + sx * pu + fx * 0.05, y + 0.71, z + sz * pu + fz * 0.05, pipe, ry);
    }
    k.geo(new THREE.BoxGeometry(w / towers, 0.3, 0.3), x + sx * u + fx * 0.15, y + 0.8 + h * tall + 0.15, z + sz * u + fz * 0.15, b.mats.gold, ry);
  }
  k.geo(new THREE.BoxGeometry(w + 0.4, 0.5, 1.6), x - fx * 0.6, y + 0.25, z - fz * 0.6, b.mats.gold, ry);
}

/** A ring chandelier hanging from `top` with candle flames and one warm light. */
function chandelier(b: Build, x: number, y: number, z: number, top: number, r = 1.2): void {
  const k = b.kit;
  k.geo(new THREE.TorusGeometry(r, 0.05, 8, 32).rotateX(Math.PI / 2), x, y, z, b.mats.gold);
  k.geo(new THREE.CylinderGeometry(0.02, 0.02, top - y, 4), x, (top + y) / 2, z, b.mats.iron);
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cx = x + Math.cos(a) * r;
    const cz = z + Math.sin(a) * r;
    k.cylinder(cx, y + 0.04, cz, 0.025, 0.16, b.mats.linen, false);
    b.fx.flame(cx, y + 0.25, cz, 1.3);
    k.geo(new THREE.CylinderGeometry(0.01, 0.01, top - y, 3), cx, (top + y) / 2, cz, b.mats.iron);
  }
  const l = new THREE.PointLight(kelvin(LIGHT_K.lamp), 22 + b.fx.night * 30, 20, 2);
  l.position.set(x, y - 0.3, z);
  b.kit.group.add(l);
}

/** An altar: a stone table with a white cloth, a golden front, candles and a crucifix. */
function altar(b: Build, x: number, y: number, z: number, w: number, ry = 0): void {
  const k = b.kit;
  k.geo(new THREE.BoxGeometry(w, 1.0, 1.1), x, y + 0.5, z, b.mats.marble, ry);
  k.geo(new THREE.BoxGeometry(w + 0.1, 0.04, 1.2), x, y + 1.02, z, b.mats.linen, ry);
  k.geo(new THREE.BoxGeometry(w * 0.8, 0.7, 0.04), x + Math.sin(ry) * 0.56, y + 0.5, z + Math.cos(ry) * 0.56, b.mats.gold, ry);
  for (let i = 0; i < 6; i++) {
    const u = -w * 0.42 + i * ((w * 0.84) / 5);
    const cx = x + Math.cos(ry) * u - Math.sin(ry) * 0.3;
    const cz = z - Math.sin(ry) * u - Math.cos(ry) * 0.3;
    const hgt = 0.35 + (i === 2 || i === 3 ? 0 : 0.1);
    k.cylinder(cx, y + 1.04, cz, 0.05, 0.12, b.mats.gold, false, 0.03);
    k.cylinder(cx, y + 1.16, cz, 0.03, hgt, b.mats.linen, false);
    b.fx.flame(cx, y + 1.16 + hgt + 0.06, cz, 1.6);
  }
  // Crucifix in the middle.
  const cx = x - Math.sin(ry) * 0.3;
  const cz = z - Math.cos(ry) * 0.3;
  k.geo(new THREE.BoxGeometry(0.05, 0.9, 0.05), cx, y + 1.5, cz, b.mats.gold, ry);
  k.geo(new THREE.BoxGeometry(0.45, 0.05, 0.05), cx, y + 1.72, cz, b.mats.gold, ry);
  k.solid(x - w / 2, y, z - 0.6, x + w / 2, y + 1.05, z + 0.6);
}

/** Steps up to a platform: (x0..x1) × (z0..z1) at height h, steps on the +Z side. */
function platform(b: Build, x0: number, x1: number, z0: number, z1: number, h: number, steps: number): void {
  const k = b.kit;
  const sh = h / steps;
  for (let i = 0; i < steps; i++) {
    k.box(x0, 0, z0, x1, sh * (i + 1), z1 + (steps - 1 - i) * 0.35, b.mats.marble, false);
  }
  k.solid(x0, 0, z0, x1, h, z1);
  k.ramp(x0, x1, z1 + steps * 0.35, 0, z1, h);
}

/** A baptismal font: an octagonal stone basin with water. */
function font(b: Build, x: number, z: number): void {
  const k = b.kit;
  k.geo(new THREE.CylinderGeometry(0.35, 0.5, 0.6, 8), x, 0.3, z, b.mats.stoneDark);
  k.geo(new THREE.CylinderGeometry(0.8, 0.55, 0.45, 8), x, 0.82, z, b.mats.marble);
  k.geo(new THREE.CylinderGeometry(0.68, 0.68, 0.02, 24), x, 1.0, z, b.kit.mat(0x7fa8c4, { rough: 0.05, metal: 0.1 }));
  k.solid(x - 0.8, 0, z - 0.8, x + 0.8, 1.05, z + 0.8);
  b.spots.push({ x: x + 1.3, z, facing: -Math.PI / 2, kind: 'look' });
}

/** A pulpit on a pier: an octagonal tub on a column, a stair and a sounding board. */
function pulpit(b: Build, x: number, z: number, side: -1 | 1): void {
  const k = b.kit;
  k.cylinder(x, 0, z, 0.18, 2.4, b.mats.woodDark);
  k.geo(new THREE.CylinderGeometry(0.75, 0.55, 1.1, 8), x, 2.95, z, b.mats.wood);
  k.geo(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 8), x, 5.4, z, b.mats.woodDark);
  k.geo(new THREE.ConeGeometry(0.9, 1.2, 8), x, 6.06, z, b.mats.gold);
  for (let i = 0; i < 8; i++) k.box(x - side * (0.9 + i * 0.12), i * 0.3, z - 0.3 + 0.0, x - side * (0.9 + i * 0.12) + 0.4 * -side, i * 0.3 + 0.08, z + 0.3, b.mats.woodDark, false);
}

/** The info stand by the door: a lectern with the church's name (E: the guide panel). */
function infoStand(b: Build, x: number, z: number): void {
  const k = b.kit;
  const t = b.i18n.t.bind(b.i18n);
  k.cylinder(x, 0, z, 0.06, 1.0, b.mats.bronze);
  k.geo(new THREE.BoxGeometry(1.4, 0.06, 0.9).rotateX(-0.45), x, 1.15, z, b.mats.woodDark);
  k.panel(board(`${b.def.emoji} ${t(b.def.name)}`, [t(b.def.place), `📖 ${t('churchReadAbout')} (E)`], '#2b241c', '#f0dca0', 1024, 512), x, 1.2, z + 0.02, 1.25, 0.62, 0);
  // (The board lies on the lectern's slope: tilt it.)
  const last = k.group.children[k.group.children.length - 1];
  if (last) last.rotation.x = -0.45;
  k.solid(x - 0.7, 0, z - 0.45, x + 0.7, 1.3, z + 0.45);
  b.exhibits.push({ id: 'info', x, z: z + 1.1, radius: 2.2, prompt: `📖 ${t('churchReadAbout')}` });
  // The priest welcomes visitors by the door (talk to him: the church's story).
  b.spots.push({ x: x + 1.3, z: z + 0.3, facing: -Math.PI / 2, kind: 'work', who: 'staff', priest: true });
}

/** A votive stand you can light a candle at. */
function votive(b: Build, x: number, z: number, ry: number, id: string): void {
  const t = b.i18n.t.bind(b.i18n);
  const i = b.fx.candles(x, z, ry, 15, 6 + Math.floor(b.rng.next() * 4), b.windowSeed + 7);
  b.candleStands.set(id, i);
  b.kit.solid(x - 0.6, 0, z - 0.3, x + 0.6, 1.3, z + 0.3);
  b.exhibits.push({ id, x: x + Math.sin(ry) * 1.1, z: z + Math.cos(ry) * 1.1, radius: 1.6, prompt: `🕯️ ${t('churchLightCandle')}` });
  b.spots.push({ x: x + Math.sin(ry) * 1.2, z: z + Math.cos(ry) * 1.2, facing: ry + Math.PI, kind: 'stand' });
}

// ---- the artworks ---------------------------------------------------------------------------

/**
 * Hang a real artwork: a gilt frame, the picture (loaded from public/art when
 * the room opens; its shape follows the image), a plaque under it, and a
 * warm picture light. `size`: the longest side (m). Faces `ry`.
 */
function hangArt(b: Build, art: ChurchArt, index: number, x: number, yCenter: number, z: number, ry: number, size: number, plaque = true): void {
  const t = b.i18n.t.bind(b.i18n);
  const group = new THREE.Group();
  group.position.set(x, yCenter, z);
  group.rotation.y = ry;
  b.kit.group.add(group);
  const frameMat = b.mats.gold;
  const picMat = new THREE.MeshStandardMaterial({ color: 0xd8cfbd, roughness: 0.55, metalness: 0 });
  b.owned.push(picMat);
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), picMat);
  picture.position.z = 0.06;
  // The picture light, not stray sun shadows, decides how the painting reads.
  picture.receiveShadow = false;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.12), frameMat);
  const inner = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.02), b.mats.shadow);
  inner.position.z = 0.05;
  group.add(frame, inner, picture);
  const setSize = (aspect: number): void => {
    const w = aspect >= 1 ? size : size * aspect;
    const h = aspect >= 1 ? size / aspect : size;
    const border = Math.max(0.12, size * 0.045);
    picture.scale.set(w, h, 1);
    inner.scale.set(w + 0.03, h + 0.03, 1);
    frame.scale.set(w + border * 2, h + border * 2, 1);
  };
  setSize(1.33);
  new THREE.TextureLoader().load(`${CHURCH_ART_BASE}${art.file}`, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    b.owned.push(tex);
    const img = tex.image as { width: number; height: number };
    setSize(img.width / Math.max(1, img.height));
    picMat.map = tex;
    picMat.color.set(0xffffff);
    picMat.needsUpdate = true;
  });
  if (plaque) {
    const lines = [`${art.artist} · ${art.year}`, art.credit ? `${art.license} · ${art.credit}` : art.license];
    const pt = plaqueTexture(t(art.title), lines);
    b.owned.push(pt);
    const pm = new THREE.MeshStandardMaterial({ map: pt, roughness: 0.5 });
    b.owned.push(pm);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.41), pm);
    p.position.set(0, -yCenter + 1.25, 0.9);
    p.rotation.x = -0.5;
    group.add(p);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 1.15, 8), b.mats.bronze);
    stand.position.set(0, -yCenter + 0.6, 0.95);
    group.add(stand);
  }
  // A warm picture light from the front, above.
  const fx = Math.sin(ry);
  const fz = Math.cos(ry);
  const spot = new THREE.SpotLight(kelvin(LIGHT_K.picture), 40 + b.fx.night * 25, size * 3 + 6, 0.55, 0.65, 2);
  spot.position.set(x + fx * (size * 0.9 + 1.5), yCenter + size * 0.75 + 1, z + fz * (size * 0.9 + 1.5));
  spot.target.position.set(x, yCenter, z);
  b.kit.group.add(spot, spot.target);
  b.exhibits.push({ id: `art:${index}`, x: x + fx * 2.4, z: z + fz * 2.4, radius: 2.4, prompt: `🖼️ ${t('churchLookArt')}: ${t(art.title)}` });
  b.spots.push({ x: x + fx * 3, z: z + fz * 3, facing: ry + Math.PI, kind: 'look' });
}

/** The art of this church, hung at the place its layout gives for each spot. */
function hangAll(b: Build, place: (spot: ArtSpot, i: number) => { x: number; y: number; z: number; ry: number; max: number } | null): void {
  b.def.art.forEach((art, i) => {
    const p = place(art.spot, i);
    if (p) hangArt(b, art, i, p.x, p.y, p.z, p.ry, Math.min(art.size, p.max));
  });
}

// ---- the light rig ---------------------------------------------------------------------------

/** Sun through the openings (with shadows), skylight, and night fill. */
function lightRig(b: Build, W: number, D: number, H: number): void {
  const day = b.fx.day;
  // Dim ambient on purpose: a Gothic nave is dusky, and the sun patches, shafts and glass carry the light.
  const hemi = new THREE.HemisphereLight(kelvin(LIGHT_K.sky), 0x4a3c30, 0.1 + day * 0.2);
  const sun = new THREE.DirectionalLight(kelvin(LIGHT_K.sun), 4.2 * day);
  sun.position.copy(SUN_DIR).multiplyScalar(-120);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = day > 0.05;
  const cam = sun.shadow.camera;
  const r = Math.hypot(W, D) / 2 + 4;
  cam.left = cam.bottom = -r;
  cam.right = cam.top = r;
  cam.near = 20;
  cam.far = 260;
  cam.updateProjectionMatrix();
  const big = b.fx.quality === 'ultra' ? 4096 : 2048;
  sun.shadow.mapSize.set(big, big);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  b.kit.group.add(hemi, sun, sun.target);
  // Soft light bouncing off the sunlit floor, up into the vaults (cheap "global illumination").
  if (day > 0.1) {
    for (const z of [-D * 0.25, D * 0.2]) {
      const bounce = new THREE.PointLight(kelvin(4200), 12 * day, H * 2.2, 2);
      bounce.position.set(-W * 0.12, 1.2, z);
      b.kit.group.add(bounce);
    }
  }
}

// ---- gothic ---------------------------------------------------------------------------------

function gothic(b: Build): void {
  const { kit, def, mats } = b;
  const { width: W, depth: D, height: H } = def.room;
  const hd = D / 2;
  const nW = W * 0.36;
  const xn = nW / 2;
  const xo = W / 2 - 3;
  const aH = H * 0.42;
  const spring = H * 0.78;
  const rise = H - spring;
  const zN = hd - 4; // under the organ gallery
  const zt = -hd + D * 0.36;
  const tw = nW;
  const zA = -hd + xn;
  const t = 0.8;
  const isND = def.towers === 'twin';
  const doubleAisle = def.towers === 'north';

  // Floor (polished, mirrored on high settings).
  const floorTex = def.id === 'stBavo' ? flagstoneFloor() : isND ? diamondFloor('#e4ddce', '#77716a', 9) : diamondFloor('#ece7dc', '#232225', 4);
  const floor = texturedMat(b, floorTex, { rough: def.id === 'stBavo' ? 0.55 : 0.16, repeat: [W / 4.8, D / 4.8] });
  kit.box(-W / 2, -0.5, -hd, W / 2, 0, hd, floor);
  kit.size = { width: W, depth: D, height: H };
  b.fx.reflectiveFloor(nW + 2, D, 0, 0, def.id === 'stBavo' ? 0.1 : 0.22);

  // Bays along the nave (door … transept) and the choir (transept … apse).
  const naveBays = Math.max(3, Math.round((zN - (zt + tw / 2)) / 5.2));
  const choirBays = Math.max(1, Math.round((zt - tw / 2 - zA) / 5));
  const piers: number[] = [];
  for (let i = 0; i <= naveBays; i++) piers.push(zt + tw / 2 + (i * (zN - zt - tw / 2)) / naveBays);
  const choir: number[] = [];
  for (let i = 0; i <= choirBays; i++) choir.push(zA + (i * (zt - tw / 2 - zA)) / choirBays);
  const bays: Array<[number, number]> = [];
  for (let i = 0; i < piers.length - 1; i++) bays.push([piers[i] as number, piers[i + 1] as number]);
  for (let i = 0; i < choir.length - 1; i++) bays.push([choir[i] as number, choir[i + 1] as number]);

  // The nave walls: arcades cut from below, clerestory windows above (real openings).
  for (const side of [-1, 1] as const) {
    const notches = bays.map(([z0, z1]) => ({ u: (z0 + z1) / 2, w: z1 - z0 - 1.3, h: aH }));
    notches.push({ u: zt, w: tw - 1.4, h: spring + rise * 0.6 });
    notches.push({ u: (zN + hd) / 2, w: hd - zN - 1.2, h: aH });
    const holes = bays.map(([z0, z1]) => lancetHole((z0 + z1) / 2, aH + 2.6, (z1 - z0) * 0.48, spring - 0.25 - (aH + 2.6)));
    const outline = outlineWithNotches(zA, hd, 0, H + 0.3, notches);
    wallAlongZ(b, mats.stone, side * xn, side, outline, holes, t);
    kit.solid(side > 0 ? xn : -xn - t, aH + 0.4, zA, side > 0 ? xn + t : -xn, H, hd);
    for (const [z0, z1] of bays) {
      const zc = (z0 + z1) / 2;
      const w = (z1 - z0) * 0.48;
      const hgt = spring - 0.25 - (aH + 2.6);
      const ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      glassIn(b, lancetPoints(w, hgt, 8), 'lancet', side * (xn + t * 0.5), aH + 2.6, zc, ry, side > 0);
      // Triforium: a dark band of little arches under the windows.
      for (let k2 = 0; k2 < 4; k2++) {
        const u = z0 + 0.65 + (k2 + 0.5) * ((z1 - z0 - 1.3) / 4);
        kit.geo(new THREE.ShapeGeometry(new THREE.Shape(lancetPoints((z1 - z0 - 1.3) / 4 - 0.25, 1.6, 4))), side * (xn - 0.02), aH + 0.6, u, mats.shadow, ry);
      }
      kit.box(side > 0 ? xn - 0.12 : -xn, aH + 0.45, z0, side > 0 ? xn : -xn + 0.12, aH + 0.6, z1, mats.stone, false);
    }
  }
  // Piers (clustered: a core and four shafts), with shafts running up to the vault.
  const pierAt = (x: number, z: number, h: number, r = 0.55): void => {
    kit.cylinder(x, 0, z, r, h, mats.stone, false);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      kit.cylinder(x + Math.cos(a) * r * 0.95, 0, z + Math.sin(a) * r * 0.95, r * 0.3, h, mats.stone, false);
    }
    kit.geo(new THREE.CylinderGeometry(r * 1.45, r * 1.15, 0.45, 12), x, h - 0.22, z, mats.stone);
    kit.geo(new THREE.CylinderGeometry(r * 1.3, r * 1.45, 0.4, 12), x, 0.2, z, mats.stoneDark);
    kit.solid(x - r, 0, z - r, x + r, h, z + r);
  };
  for (const side of [-1, 1] as const) {
    for (const z of [...piers, ...choir, zN, hd - 0.35]) {
      const x = side * (xn + t / 2);
      pierAt(x, z, aH, 0.62);
      kit.cylinder(side * (xn - 0.08), aH, z, 0.16, spring - aH, mats.stone, false);
    }
    if (doubleAisle) {
      const xm = side * (xn + t + (xo - xn - t) / 2);
      for (const z of [...piers, ...choir]) if (Math.abs(z - zt) > tw / 2 + 0.5) pierAt(xm, z, aH, 0.48);
    }
  }

  // Aisle outer walls with windows (sunny on +X), the transept arms, the aisle back walls.
  for (const side of [-1, 1] as const) {
    const segs: Array<[number, number]> = [[zA, zt - tw / 2], [zt + tw / 2, hd]];
    for (const [z0, z1] of segs) {
      const holes: THREE.Vector2[][] = [];
      const ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (const [b0, b1] of bays) {
        if (b0 < z0 - 0.1 || b1 > z1 + 0.1) continue;
        const zc = (b0 + b1) / 2;
        const w = (b1 - b0) * 0.42;
        holes.push(lancetHole(zc, 1.8, w, aH - 3));
        glassIn(b, lancetPoints(w, aH - 3, 8), 'lancet', side * (xo + 0.35), 1.8, zc, ry, side > 0 && b.fx.quality !== 'medium');
      }
      wallAlongZ(b, mats.stone, side * xo, side, [V2(z0, 0), V2(z1, 0), V2(z1, aH + 0.3), V2(z0, aH + 0.3)], holes, t);
      kit.solid(side > 0 ? xo : -xo - t, 0, z0, side > 0 ? xo + t : -xo, aH + 0.3, z1);
      // Aisle ceiling (a low rib vault over each bay).
      const x0 = side > 0 ? xn + t : -xo;
      const x1 = side > 0 ? xo : -xn - t;
      kit.geo(barrel(x0, x1, z0, z1, aH - 1.4, 1.6, pointed, false, 4, 16), 0, 0, 0, twoSided(b, mats.vault));
      kit.box(x0, aH + 0.2, z0, x1, aH + 0.5, z1, mats.stoneDark, false);
      for (const [b0, b1] of bays) {
        if (b0 < z0 - 0.1 || b1 > z1 + 0.1) continue;
        for (const zz of [b0, b1]) {
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i <= 10; i++) {
            const u = -1 + i / 5;
            pts.push(new THREE.Vector3((x0 + x1) / 2 + (u * (x1 - x0)) / 2, aH - 1.4 + 1.6 * pointed(u) - 0.05, zz));
          }
          rib(b, pts, 0.1);
        }
      }
    }
    // Transept arm: side walls, end wall with a rose window high up and lancets (or the art) below.
    const xe = side * (W / 2);
    const xs = side * xo;
    for (const zz of [zt - tw / 2, zt + tw / 2]) {
      const sgn = zz > zt ? 1 : -1;
      wallAlongX(b, mats.stone, zz, sgn as 1 | -1, [V2(Math.min(xs, xe), 0), V2(Math.max(xs, xe), 0), V2(Math.max(xs, xe), H + 0.3), V2(Math.min(xs, xe), H + 0.3)], [], t);
      kit.solid(Math.min(xs, xe), 0, sgn > 0 ? zz : zz - t, Math.max(xs, xe), H, sgn > 0 ? zz + t : zz);
      // Over the aisle, where it opens into the transept: the wall carries on above the aisle vault.
      const xa = side * (xn + t);
      wallAlongX(b, mats.stone, zz, sgn as 1 | -1, [V2(Math.min(xa, xs), aH + 0.2), V2(Math.max(xa, xs), aH + 0.2), V2(Math.max(xa, xs), H + 0.3), V2(Math.min(xa, xs), H + 0.3)], [], t);
    }
    const roseR = Math.min(tw * 0.36, (H - aH) * 0.36);
    const roseY = spring - roseR * 0.2;
    const hasArt = def.art.some((a) => a.spot === (side < 0 ? 'transeptN' : 'transeptS'));
    const endHoles: THREE.Vector2[][] = [circleHole(zt, roseY, roseR)];
    if (!hasArt) for (const dz of [-tw * 0.22, 0, tw * 0.22]) endHoles.push(lancetHole(zt + dz, 2.2, tw * 0.15, aH - 2));
    wallAlongZ(b, mats.stone, xe, side, [V2(zt - tw / 2 - t, 0), V2(zt + tw / 2 + t, 0), V2(zt + tw / 2 + t, H + 0.3), V2(zt - tw / 2 - t, H + 0.3)], endHoles, t);
    kit.solid(side > 0 ? xe : xe - t, 0, zt - tw / 2, side > 0 ? xe + t : xe, H, zt + tw / 2);
    const ryIn = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const rose = new THREE.CircleGeometry(roseR, 48);
    b.fx.window(rose, 'rose', 900 + side, xe + side * t * 0.5, roseY, zt, ryIn);
    if (side > 0 && b.fx.day > 0.15 && b.fx.quality !== 'low') b.fx.shaft(new THREE.Vector3(xe, roseY, zt), roseR * 1.8, roseR * 1.8, 'rose', 900 + side);
    kit.geo(new THREE.TorusGeometry(roseR + 0.15, 0.22, 8, 48), xe - side * 0.05, roseY, zt, mats.stone, ryIn);
    if (!hasArt) for (const dz of [-tw * 0.22, 0, tw * 0.22]) glassIn(b, lancetPoints(tw * 0.15, aH - 2, 8), 'lancet', xe + side * t * 0.5, 2.2, zt + dz, ryIn, false);
    // Aisle back walls (beside the apse).
    wallAlongX(b, mats.stone, zA, -1, [V2(side > 0 ? xn + t : -xo, 0), V2(side > 0 ? xo : -xn - t, 0), V2(side > 0 ? xo : -xn - t, aH + 0.3), V2(side > 0 ? xn + t : -xo, aH + 0.3)], [], t);
    kit.solid(side > 0 ? xn + t : -xo, 0, zA - t, side > 0 ? xo : -xn - t, aH + 0.3, zA);
  }

  // The apse: seven tall faces with windows, and a half vault over it.
  const R = xn + t * 0.5;
  for (let i = 0; i < 7; i++) {
    const a0 = Math.PI / 2 + (i / 7) * Math.PI;
    const a1 = Math.PI / 2 + ((i + 1) / 7) * Math.PI;
    const am = (a0 + a1) / 2;
    const fw = 2 * R * Math.sin(Math.PI / 14);
    const rr = R * Math.cos(Math.PI / 14);
    const winW = fw * 0.5;
    const winH = spring - 1.2 - aH * 0.5;
    const g = new THREE.ExtrudeGeometry(wallShape([V2(-fw / 2 - 0.05, 0), V2(fw / 2 + 0.05, 0), V2(fw / 2 + 0.05, H + 0.3), V2(-fw / 2 - 0.05, H + 0.3)], [lancetHole(0, aH * 0.5, winW, winH)]), { depth: t, bevelEnabled: false, curveSegments: 8 });
    g.translate(0, 0, rr);
    g.rotateY(am);
    kit.geo(g, 0, 0, zA, mats.stone);
    b.fx.window(new THREE.ShapeGeometry(new THREE.Shape(lancetPoints(winW, winH, 8))), 'lancet', b.windowSeed++, Math.sin(am) * (rr + t * 0.5), aH * 0.5, zA + Math.cos(am) * (rr + t * 0.5), am + Math.PI);
    kit.solid(Math.sin(am) * rr - 0.8, 0, zA + Math.cos(am) * rr - 0.8, Math.sin(am) * rr + 0.8, H, zA + Math.cos(am) * rr + 0.8);
  }
  kit.geo(apseDome(xn, zA, spring, rise, pointed), 0, 0, 0, twoSided(b, mats.vault));
  for (let i = 0; i <= 7; i++) {
    const a = Math.PI / 2 + (i / 7) * Math.PI;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 10; j++) {
      const u = 1 - j / 10;
      pts.push(new THREE.Vector3(Math.sin(a) * xn * u * 0.98, spring + rise * pointed(u) - 0.08, zA + Math.cos(a) * xn * u * 0.98));
    }
    rib(b, pts);
  }

  // The west wall: the door, the organ gallery and a rose (Notre-Dame) or a great window.
  const westHoles: THREE.Vector2[][] = [];
  const westY = isND ? H * 0.66 : aH + 3.6;
  const westR = nW * 0.33;
  const westW = nW * 0.42;
  const westH = H - 1.6 - westY;
  if (isND) westHoles.push(circleHole(0, westY, westR));
  else westHoles.push(lancetHole(0, westY, westW, westH));
  wallAlongX(b, mats.stone, hd, 1, outlineWithNotches(-xo - t, xo + t, 0, H + 0.3, [{ u: 0, w: 3.2, h: 4.8 }]), westHoles, t);
  kit.solid(-xo - t, 0, hd, -1.6, H, hd + t);
  kit.solid(1.6, 0, hd, xo + t, H, hd + t);
  kit.solid(-1.6, 4.4, hd, 1.6, H, hd + t);
  if (isND) {
    b.fx.window(new THREE.CircleGeometry(westR, 48), 'rose', 950, 0, westY, hd + t * 0.5, Math.PI);
    kit.geo(new THREE.TorusGeometry(westR + 0.15, 0.22, 8, 48), 0, westY, hd - 0.05, mats.stone);
    if (b.fx.day > 0.15 && b.fx.quality !== 'low') b.fx.shaft(new THREE.Vector3(0, westY, hd), westR * 1.8, westR * 1.8, 'rose', 950);
  } else glassIn(b, lancetPoints(westW, westH, 8), 'lancet', 0, westY, hd + t * 0.5, Math.PI, true);
  // The door (closed behind you) and the exit sign.
  kit.geo(new THREE.ShapeGeometry(new THREE.Shape(lancetPoints(3.2, 4.8, 8))), 0, 0, hd + t * 0.6, mats.woodDark, Math.PI);
  kit.panel(board(b.i18n.t('exit'), [], '#1f8f4a', '#ffffff', 512, 160), 0, 5.4, hd - 0.03, 1.4, 0.44, Math.PI, 1.2);
  // Organ gallery over the door.
  const gy = 6.4;
  kit.box(-xn + 0.1, gy - 0.4, zN + 0.4, xn - 0.1, gy, hd, mats.stone);
  kit.box(-xn + 0.1, gy, zN + 0.4, xn - 0.1, gy + 1.0, zN + 0.55, mats.stone, false);
  organ(b, 0, gy, hd - 1.6, nW * 0.72, Math.min(7, H - gy - 2.5), Math.PI);

  // Vaults: nave and choir (pointed, with ribs and gilded bosses), transept (across).
  const vMat = twoSided(b, mats.vault);
  kit.geo(barrel(-xn, xn, zA, hd, spring, rise, pointed, false, 4), 0, 0, 0, vMat);
  kit.geo(barrel(zt - tw / 2, zt + tw / 2, -W / 2, W / 2, spring, rise, pointed, true, 4), 0, 0, 0, vMat);
  const ribLine = (fn: (s: number) => THREE.Vector3, n = 14): THREE.Vector3[] => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  for (const [z0, z1] of [...bays, [zt - tw / 2, zt + tw / 2] as [number, number], [zN, hd] as [number, number]]) {
    const zm = (z0 + z1) / 2;
    rib(b, ribLine((s) => { const u = -1 + 2 * s; return new THREE.Vector3(u * xn * 0.99, spring + rise * pointed(u) - 0.08, z0); }));
    rib(b, ribLine((s) => { const u = -1 + 2 * s; return new THREE.Vector3(u * xn * 0.99, spring + rise * pointed(u) - 0.1, z0 + (z1 - z0) * s); }));
    rib(b, ribLine((s) => { const u = -1 + 2 * s; return new THREE.Vector3(u * xn * 0.99, spring + rise * pointed(u) - 0.1, z1 - (z1 - z0) * s); }));
    kit.sphere(0, H - 0.25, zm, 0.32, mats.gold);
  }
  rib(b, [new THREE.Vector3(0, H - 0.1, zA), new THREE.Vector3(0, H - 0.1, hd)], 0.12);
  // Above it all: closed over the nave, the transept and the apse (the aisles' own roofs are lower, so the sun gets in).
  kit.box(-xn - t, H + 0.3, -hd - 1, xn + t, H + 0.9, hd + t, mats.stoneDark, false);
  kit.box(-W / 2 - t, H + 0.3, zt - tw / 2 - t, W / 2 + t, H + 0.9, zt + tw / 2 + t, mats.stoneDark, false);

  // The crossing: a platform with the altar and an ambo; the choir with stalls; the high altar.
  platform(b, -xn + 0.4, xn - 0.4, zt - tw / 2 + 0.2, zt + tw / 2 - 1.2, 0.48, 3);
  altar(b, 0, 0.48, zt - 0.6, 2.8);
  kit.cylinder(-xn + 1.8, 0.48, zt + 1.6, 0.12, 1.1, mats.bronze);
  kit.geo(new THREE.BoxGeometry(0.7, 0.08, 0.5).rotateX(-0.4), -xn + 1.8, 1.65, zt + 1.6, mats.bronze);
  for (const side of [-1, 1] as const) {
    for (let z = zt - tw / 2 - 0.8; z > zA + 1.2; z -= 0.9) {
      kit.box(side * (xn - 1.6), 0, z - 0.4, side * (xn - 0.5), 0.5, z + 0.4, mats.woodDark, false);
      kit.box(side * (xn - 0.6), 0, z - 0.45, side * (xn - 0.45), 3.2, z + 0.45, mats.woodDark, false);
    }
    kit.solid(Math.min(side * (xn - 1.6), side * (xn - 0.45)), 0, zA + 1, Math.max(side * (xn - 1.6), side * (xn - 0.45)), 3.2, zt - tw / 2 - 0.4);
  }
  const stalls: number[] = [];
  for (let z = zt - tw / 2 - 1.7; z > zA + 1.2 && stalls.length < 4; z -= 0.9) stalls.push(z);
  b.sanctuary = {
    altar: { x: 0, y: 0.48, z: zt - 0.6, w: 2.8 },
    floor: { x0: -xn + 0.4, x1: xn - 0.4, z0: zt - tw / 2 + 0.2, z1: zt + tw / 2 - 1.2 },
    ambo: { x: -xn + 1.8, z: zt + 0.95 },
    choir: ([-1, 1] as const).flatMap((side) => stalls.map((z) => ({ x: side * (xn - 1.3), z, facing: (-side * Math.PI) / 2, ax: side * (xn - 2.3) }))),
    front: zt + tw / 2 + 0.5,
    door: { x: 0, z: hd - 1 },
  };
  const hasApseArt = def.art.some((a) => a.spot === 'apse');
  altar(b, 0, 0, zA - 1.4, 2.4);
  if (!hasApseArt) {
    // A golden retable with a tabernacle, and the red sanctuary lamp burning by it.
    kit.box(-2, 1.05, zA - 2.2, 2, 4.2, zA - 1.9, mats.gold, false);
    kit.box(-0.45, 1.05, zA - 1.9, 0.45, 1.75, zA - 1.4, mats.gold, false);
    const lamp = kit.mat(0xd02020, { emissive: 0xff3020, emissiveIntensity: 2.5, opacity: 0.85 });
    kit.cylinder(1.6, 2.2, zA - 0.6, 0.09, 0.18, lamp, false);
    kit.geo(new THREE.CylinderGeometry(0.006, 0.006, spring - 2.4, 3), 1.6, 2.4 + (spring - 2.4) / 2, zA - 0.6, mats.iron);
    const red = new THREE.PointLight(0xff4a30, 1.6, 4, 2);
    red.position.set(1.6, 2.3, zA - 0.6);
    kit.group.add(red);
  }
  b.spots.push({ x: 0, z: zA + 0.2, facing: Math.PI, kind: 'look' });

  // Pews, the pulpit, the font, chandeliers, the Lady altar and the candles, the info stand.
  pews(b, zt + tw / 2 + 1.4, zN - 1.2, 1.3, xn - 0.4);
  pulpit(b, -xn + 0.4, piers[Math.min(piers.length - 1, 2)] as number, -1);
  font(b, xn + t + (xo - xn - t) / 2, hd - 4.2);
  for (const z of [zt + tw / 2 + 4, (zt + zN) / 2 + 3, zN - 3]) chandelier(b, 0, H * 0.5, z, H - 0.5, 1.3);
  // Our Lady by the south-east crossing pier, with a candle stand.
  const ladyX = xn + t + 1.6;
  const ladyZ = zt + tw / 2 + 1.2;
  kit.box(ladyX - 0.5, 0, ladyZ - 0.5, ladyX + 0.5, 1.3, ladyZ + 0.5, mats.marble);
  statue(b, kit.mat(0xf2ede4, { rough: 0.45 }), ladyX, ladyZ, 1.3, 2.0, Math.PI / 2 * -1 + Math.PI, { crown: true, veil: kit.mat(0x3a5aa8, { rough: 0.6 }) });
  votive(b, ladyX + 1.6, ladyZ + 0.2, -Math.PI / 2 + Math.PI, 'candle:lady');
  infoStand(b, -3.4, hd - 3.2);

  // The art: the chapel (St Bavo's: the Ghent Altarpiece) in the north aisle near the door, the transepts, the south aisle.
  hangAll(b, (spot) => {
    if (spot === 'chapel') return { x: -xo + 0.08, y: 3.4, z: hd - 13, ry: Math.PI / 2, max: aH - 1.6 };
    if (spot === 'transeptN') return { x: -W / 2 + 0.08, y: aH * 0.55 + 0.6, z: zt, ry: Math.PI / 2, max: Math.min(tw - 1.2, (roseLow(H, aH, spring, tw) - 1.2)) };
    if (spot === 'transeptS') return { x: W / 2 - 0.08, y: aH * 0.55 + 0.6, z: zt, ry: -Math.PI / 2, max: Math.min(tw - 1.2, (roseLow(H, aH, spring, tw) - 1.2)) };
    if (spot === 'aisle') return { x: xo - 0.08, y: 3.6, z: (zt + zN) / 2 + 2, ry: -Math.PI / 2, max: aH - 2 };
    if (spot === 'apse') return { x: 0, y: 4.2, z: zA - 2, ry: 0, max: 4 };
    return { x: 6, y: 3.2, z: hd - 0.1, ry: Math.PI, max: 3 };
  });
  // A glass screen and a candle stand in front of the chapel's altarpiece.
  if (def.art.some((a) => a.spot === 'chapel')) {
    kit.box(-xo + 3.2, 0, hd - 16.4, -xo + 3.3, 5.6, hd - 9.6, kit.mat(0xcfe8ff, { rough: 0.05, metal: 0.1, opacity: 0.16 }));
    votive(b, -xo + 4.4, hd - 9, Math.PI / 2, 'candle:chapel');
  }
  lightRig(b, W, D, H);
}

/** Lowest point of a transept's rose window (art below it must fit). */
function roseLow(H: number, aH: number, spring: number, tw: number): number {
  const r = Math.min(tw * 0.36, (H - aH) * 0.36);
  return spring - r * 0.2 - r;
}

// ---- St Peter's ---------------------------------------------------------------------------

/** Bernini's twisted (Solomonic) bronze column: a spiralling shaft with fluting. */
function solomonic(r: number, h: number, turns = 3): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, 24, 72);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (y + h / 2) / h;
    const ang = t * turns * Math.PI * 2;
    const theta = Math.atan2(z, x);
    const rr = Math.hypot(x, z) * (1 + 0.07 * Math.sin(6 * theta - ang * 2));
    const off = r * 0.28 * Math.sin(Math.min(1, t * 6) * Math.PI / 2) * Math.sin(Math.min(1, (1 - t) * 6) * Math.PI / 2);
    pos.setXYZ(i, Math.cos(ang) * off + Math.cos(theta) * rr, y, Math.sin(ang) * off + Math.sin(theta) * rr);
  }
  g.computeVertexNormals();
  return g;
}

function stPeter(b: Build): void {
  const { kit, def, mats } = b;
  const { width: W, depth: D, height: H } = def.room;
  const hd = D / 2;
  const xn = 8;
  const xo = W / 2 - 1;
  const arcH = 10.5;
  const aisleC = 11.2;
  const spring = H - xn; // round vault: radius = half the nave
  const zc = -hd + 24;
  const cw = 8;
  const zAp = -hd + 8;
  const t = 1.0;

  const floor = texturedMat(b, polychromeFloor(), { rough: 0.14, repeat: [W / 8, D / 8] });
  kit.box(-W / 2, -0.5, -hd, W / 2, 0, hd, floor);
  kit.size = { width: W, depth: D, height: H };
  b.fx.reflectiveFloor(2 * xn, D, 0, 0, 0.24);

  const piersZ: number[] = [];
  const nb = 4;
  for (let i = 0; i <= nb; i++) piersZ.push(zc + cw + (i * (hd - 2 - zc - cw)) / nb);
  const bays: Array<[number, number]> = [];
  for (let i = 0; i < nb; i++) bays.push([piersZ[i] as number, piersZ[i + 1] as number]);

  // Nave walls: round arcades on massive piers, round-headed clerestory windows.
  for (const side of [-1, 1] as const) {
    const notches = bays.map(([z0, z1]) => ({ u: (z0 + z1) / 2, w: z1 - z0 - 3.4, h: arcH, round: true }));
    const holes = bays.map(([z0, z1]) => roundHole((z0 + z1) / 2, aisleC + 1.0, (z1 - z0) * 0.3, spring - aisleC - 1.3));
    wallAlongZ(b, mats.stone, side * xn, side, outlineWithNotches(zc + cw, hd, 0, H + 0.3, notches), holes, t);
    kit.solid(side > 0 ? xn : -xn - t, arcH, zc + cw, side > 0 ? xn + t : -xn, H, hd);
    for (const [z0, z1] of bays) {
      const ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      glassIn(b, roundArchPoints((z1 - z0) * 0.3, spring - aisleC - 1.3, 10), 'clear', side * (xn + t * 0.5), aisleC + 1.0, (z0 + z1) / 2, ry, side > 0);
    }
    // Piers: giant pilasters with gilded capitals, niches with statues facing the nave.
    for (const z of piersZ) {
      const x = side * (xn + t / 2);
      kit.box(x - 1.4, 0, z - 1.7, x + 1.4, arcH + 0.2, z + 1.7, mats.stone);
      for (const dz of [-1.25, 1.25]) {
        kit.box(side * (xn - 0.25), 0, z + dz - 0.4, side * xn, spring - 0.6, z + dz + 0.4, mats.marble, false);
        kit.box(side * (xn - 0.35), spring - 1.6, z + dz - 0.5, side * xn, spring - 0.6, z + dz + 0.5, mats.gold, false);
      }
      kit.box(side * (xn - 0.4), spring - 0.6, z - 2, side * xn, spring, z + 2, mats.stone, false);
      kit.geo(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(1.4, 4.6, 10))), side * (xn - 0.03), 2.2, z, mats.shadow, side > 0 ? -Math.PI / 2 : Math.PI / 2);
      statue(b, kit.mat(0xf3eee5, { rough: 0.4 }), side * (xn - 0.6), z, 2.2, 3.6, side > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  }
  // Aisles: outer walls with windows, flat coffered ceilings.
  const coffers = texturedMat(b, cofferTexture('#f2ece0', '#d8cdb6', '#c99a2e'), { rough: 0.55, repeat: [4, 10] });
  for (const side of [-1, 1] as const) {
    const ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const holes = bays.map(([z0, z1]) => roundHole((z0 + z1) / 2, 2.4, 2.4, aisleC - 4.4));
    wallAlongZ(b, mats.stone, side * xo, side, [V2(zc + cw, 0), V2(hd, 0), V2(hd, aisleC + 0.3), V2(zc + cw, aisleC + 0.3)], holes, t);
    kit.solid(side > 0 ? xo : -xo - t, 0, zc + cw, side > 0 ? xo + t : -xo, aisleC, hd);
    bays.forEach(([z0, z1]) => glassIn(b, roundArchPoints(2.4, aisleC - 4.4, 10), 'clear', side * (xo + t * 0.5), 2.4, (z0 + z1) / 2, ry, side > 0 && b.fx.quality === 'ultra'));
    const x0 = side > 0 ? xn + t : -xo;
    const x1 = side > 0 ? xo : -xn - t;
    kit.box(x0, aisleC, zc + cw, x1, aisleC + 0.3, hd, coffers, false);
  }
  // Coffered barrel vault over the nave.
  const vaultCoffers = texturedMat(b, cofferTexture('#f4efe4', '#e2d6bc', '#c99a2e'), { rough: 0.5, repeat: [8, 1], side: THREE.DoubleSide });
  kit.geo(barrel(-xn, xn, zc + cw, hd, spring, xn, roundP, false, 3.2, 32), 0, 0, 0, vaultCoffers);
  for (const z of piersZ) rib(b, Array.from({ length: 17 }, (_, i) => { const u = -1 + i / 8; return new THREE.Vector3(u * xn * 0.995, spring + xn * roundP(u) - 0.12, z); }), 0.32, mats.gold);

  // Transept arms and the apse arm (barrel vaults too), with apses at their ends.
  const coffersArm = texturedMat(b, cofferTexture('#f4efe4', '#e2d6bc', '#c99a2e'), { rough: 0.5, repeat: [8, 1], side: THREE.DoubleSide });
  kit.geo(barrel(zc - cw, zc + cw, -W / 2, W / 2, spring, cw, roundP, true, 3.2, 32), 0, 0, 0, coffersArm);
  kit.geo(barrel(-cw, cw, zAp, zc - cw, spring, cw, roundP, false, 3.2, 32), 0, 0, 0, coffersArm);
  for (const side of [-1, 1] as const) {
    // Arm side walls (between the aisles and the transept).
    wallAlongX(b, mats.stone, zc + cw, 1, [V2(side > 0 ? xn + t : -xo - t, 0), V2(side > 0 ? xo + t : -xn - t, 0), V2(side > 0 ? xo + t : -xn - t, H + 0.3), V2(side > 0 ? xn + t : -xo - t, H + 0.3)], [], t);
    kit.solid(side > 0 ? xn + t : -xo - t, 0, zc + cw, side > 0 ? xo + t : -xn - t, H, zc + cw + t);
    wallAlongX(b, mats.stone, zc - cw, -1, [V2(side > 0 ? cw : -W / 2, 0), V2(side > 0 ? W / 2 : -cw, 0), V2(side > 0 ? W / 2 : -cw, H + 0.3), V2(side > 0 ? cw : -W / 2, H + 0.3)], [], t);
    kit.solid(side > 0 ? cw : -W / 2, 0, zc - cw - t, side > 0 ? W / 2 : -cw, H, zc - cw);
    // End walls of the transept, with a great window high up.
    const xe = side * (W / 2);
    wallAlongZ(b, mats.stone, xe, side, [V2(zc - cw - t, 0), V2(zc + cw + t, 0), V2(zc + cw + t, H + 0.3), V2(zc - cw - t, H + 0.3)], [roundHole(zc, spring - 3.5, 4, 5.5)], t);
    kit.solid(side > 0 ? xe : xe - t, 0, zc - cw, side > 0 ? xe + t : xe, H, zc + cw);
    glassIn(b, roundArchPoints(4, 5.5, 10), 'clear', xe + side * t * 0.5, spring - 3.5, zc, side > 0 ? -Math.PI / 2 : Math.PI / 2, side > 0);
    // The apse arm's side walls.
    wallAlongZ(b, mats.stone, side * cw, side, [V2(-hd, 0), V2(zc - cw, 0), V2(zc - cw, H + 0.3), V2(-hd, H + 0.3)], [], t);
    kit.solid(side > 0 ? cw : -cw - t, 0, -hd, side > 0 ? cw + t : -cw, H, zc - cw);
  }
  // Apse: a half cylinder, coffered half dome above.
  kit.geo(new THREE.CylinderGeometry(cw, cw, spring, 28, 1, true, Math.PI / 2, Math.PI), 0, spring / 2, zAp, twoSided(b, mats.stone));
  kit.geo(apseDome(cw, zAp, spring, cw, roundP, 20, 14), 0, 0, 0, twoSided(b, coffersArm));
  kit.solid(-cw, 0, -hd - 1, cw, H, -hd + 0.4);

  // The crossing: pendentives from the square up to the circle, the drum with windows, the dome and lantern.
  const pend = new THREE.BufferGeometry();
  {
    const pos: number[] = [];
    const idx: number[] = [];
    const n = 64;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const sq = cw / Math.max(Math.abs(c), Math.abs(s));
      pos.push(c * sq, spring, zc + s * sq, c * cw, H, zc + s * cw);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    pend.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    pend.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(((n + 1) * 2) * 2), 2));
    pend.setIndex(idx);
    pend.computeVertexNormals();
  }
  kit.geo(pend, 0, 0, 0, twoSided(b, mats.stone));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const pr = cw * 1.15;
    kit.geo(new THREE.CircleGeometry(1.5, 32), Math.cos(a) * pr * 0.84, spring + 3.4, zc + Math.sin(a) * pr * 0.84, mats.gold, -a - Math.PI / 2);
    kit.geo(new THREE.CircleGeometry(1.25, 32), Math.cos(a) * pr * 0.835, spring + 3.4, zc + Math.sin(a) * pr * 0.835, kit.mat(0x2b4f8a, { rough: 0.5 }), -a - Math.PI / 2);
  }
  // The crossing piers (diagonal faces with niches).
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const x = px * (cw + 1.2);
    const z = zc + pz * (cw + 1.2);
    kit.box(x - 2.2, 0, z - 2.2, x + 2.2, spring, z + 2.2, mats.stone);
    const ry = Math.atan2(-px, -pz);
    kit.geo(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(2, 5, 10))), x - px * 1.6, 1.2, z - pz * 1.6, mats.shadow, ry);
    statue(b, kit.mat(0xf3eee5, { rough: 0.4 }), x - px * 1.4, z - pz * 1.4, 1.2, 4.8, ry, { cross: px < 0 });
  }
  // Drum: sixteen windows between paired pilasters, with "TU ES PETRUS…" around its foot.
  const drumH = 5.5;
  const winH = 3.6;
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2;
    const a1 = ((i + 1) / 16) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const fw = 2 * cw * Math.sin(Math.PI / 16) + 0.08;
    const g = new THREE.ExtrudeGeometry(wallShape([V2(-fw / 2, 0), V2(fw / 2, 0), V2(fw / 2, drumH), V2(-fw / 2, drumH)], [roundHole(0, 1.2, fw * 0.48, winH)]), { depth: t, bevelEnabled: false, curveSegments: 8 });
    g.translate(0, 0, cw * Math.cos(Math.PI / 16));
    g.rotateY(am);
    kit.geo(g, 0, H, zc, mats.stone);
    const wx = Math.sin(am) * (cw * Math.cos(Math.PI / 16) + t * 0.5);
    const wz = zc + Math.cos(am) * (cw * Math.cos(Math.PI / 16) + t * 0.5);
    glassIn(b, roundArchPoints(fw * 0.48, winH, 10), 'clear', wx, H + 1.2, wz, am + Math.PI, Math.sin(am) > 0.2 && Math.cos(am) > -0.2);
    kit.geo(new THREE.BoxGeometry(0.32, drumH, 0.3), Math.sin(a0) * (cw - 0.1), H + drumH / 2, zc + Math.cos(a0) * (cw - 0.1), mats.marble, a0);
  }
  const words = inscriptionTexture('TU ES PETRUS ET SUPER HANC PETRAM AEDIFICABO ECCLESIAM MEAM ET TIBI DABO CLAVES REGNI CAELORUM');
  b.owned.push(words);
  const band = new THREE.MeshStandardMaterial({ map: words, roughness: 0.4, metalness: 0.2, side: THREE.BackSide });
  b.owned.push(band);
  kit.geo(new THREE.CylinderGeometry(cw - 0.12, cw - 0.12, 1.3, 64, 1, true), 0, H - 0.7, zc, band);
  // The dome: a ribbed, mosaic hemisphere (a little raised), the oculus and the lantern with its light.
  const domeTex = domeTexture();
  b.owned.push(domeTex);
  const domeMat = new THREE.MeshStandardMaterial({ map: domeTex, roughness: 0.45, metalness: 0.15, side: THREE.BackSide });
  b.owned.push(domeMat);
  const dome0 = H + drumH;
  const domeG = new THREE.SphereGeometry(cw, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2 - 0.16);
  domeG.scale(1, 1.15, 1);
  kit.geo(domeG, 0, dome0, zc, domeMat);
  const oculusY = dome0 + cw * 1.15 * Math.cos(Math.PI / 2 - 0.16);
  const oculusR = cw * Math.sin(0.16) * 1.02;
  kit.geo(new THREE.CylinderGeometry(oculusR, oculusR, 3.2, 24, 1, true), 0, oculusY + 1.6, zc, twoSided(b, mats.stone));
  const lanternGlass = b.fx.glassMaterial('clear', 3);
  kit.geo(new THREE.CircleGeometry(oculusR, 24).rotateX(Math.PI / 2), 0, oculusY + 3.2, zc, lanternGlass);
  kit.geo(new THREE.TorusGeometry(oculusR + 0.1, 0.2, 8, 32).rotateX(Math.PI / 2), 0, oculusY, zc, mats.gold);
  if (b.fx.day > 0.15 && b.fx.quality !== 'low') {
    b.fx.shaft(new THREE.Vector3(0, oculusY + 2.5, zc), oculusR * 1.6, oculusR * 1.6, 'clear', 3);
  }
  const lanternLight = new THREE.PointLight(kelvin(LIGHT_K.sun), 60 * b.fx.day + 4, 50, 2);
  lanternLight.position.set(0, oculusY + 1.5, zc);
  kit.group.add(lanternLight);

  // Bernini's baldachin over the papal altar: four twisted bronze columns, the canopy and the cross.
  const bronze = mats.bronze;
  const colH = 9;
  const cr = 0.42;
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const x = px * 3;
    const z = zc + pz * 3;
    kit.box(x - 0.8, 0, z - 0.8, x + 0.8, 1.8, z + 0.8, mats.marble);
    kit.geo(solomonic(cr, colH), x, 1.8 + colH / 2, z, bronze);
    kit.geo(new THREE.CylinderGeometry(cr * 1.6, cr * 1.2, 0.6, 12), x, 1.8 + colH + 0.3, z, mats.gold);
    kit.solid(x - 0.8, 0, z - 0.8, x + 0.8, 1.8 + colH, z + 0.8);
  }
  const cy = 1.8 + colH + 0.6;
  kit.box(-3.6, cy, zc - 3.6, 3.6, cy + 1.1, zc + 3.6, bronze, false);
  for (const s of [-1, 1]) {
    kit.box(-3.7, cy - 0.5, zc + s * 3.6 - 0.05, 3.7, cy, zc + s * 3.6 + 0.05, mats.gold, false);
    kit.box(s * 3.6 - 0.05, cy - 0.5, zc - 3.7, s * 3.6 + 0.05, cy, zc + 3.7, mats.gold, false);
  }
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const v = new THREE.TorusGeometry(1.6, 0.18, 8, 16, Math.PI * 0.7);
    v.rotateY(Math.atan2(px, pz) + Math.PI / 2);
    kit.geo(v, px * 2.4, cy + 1.1, zc + pz * 2.4, bronze);
    statue(b, mats.gold, px * 3.4, zc + pz * 3.4, cy + 1.1, 1.4, Math.atan2(px, pz));
  }
  kit.geo(new THREE.SphereGeometry(0.5, 16, 10), 0, cy + 3.1, zc, mats.gold);
  kit.box(-0.07, cy + 3.5, zc - 0.07, 0.07, cy + 4.6, zc + 0.07, mats.gold, false);
  kit.box(-0.4, cy + 4.15, zc - 0.07, 0.4, cy + 4.28, zc + 0.07, mats.gold, false);
  // The papal altar on its steps, and the confessio with its ring of little oil lamps.
  platform(b, -2.6, 2.6, zc - 2.6, zc + 2.6, 0.75, 3);
  altar(b, 0, 0.75, zc, 3.4);
  for (let i = 0; i < 24; i++) {
    const a = Math.PI + (i / 23) * Math.PI;
    const x = Math.cos(a) * 3.6;
    const z = zc + 5.2 - Math.sin(a) * 1.8;
    kit.cylinder(x, 0, z, 0.03, 0.9, bronze, false);
    kit.cylinder(x, 0.9, z, 0.08, 0.1, mats.gold, false);
    b.fx.flame(x, 1.08, z, 1.4);
  }
  kit.geo(new THREE.TorusGeometry(3.6, 0.05, 6, 48, Math.PI).rotateX(-Math.PI / 2), 0, 0.95, zc + 5.2, bronze);
  kit.solid(-3.7, 0, zc + 4.8, 3.7, 1, zc + 7.1);

  // The Gloria in the apse: the alabaster window with the dove, golden rays, clouds and angels, St Peter's chair.
  const gTex = gloriaTexture();
  b.owned.push(gTex);
  const gMat = new THREE.MeshBasicMaterial({ map: gTex, color: new THREE.Color(1, 1, 1).multiplyScalar(1.4 + b.fx.day * 1.6) });
  b.owned.push(gMat);
  const gy = 11.5;
  const gz = -hd + 0.9;
  kit.geo(new THREE.CircleGeometry(1.8, 48).scale(1, 1.15, 1), 0, gy, gz, gMat);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const len = 3.2 + (i % 2) * 1.6;
    const ray = new THREE.BoxGeometry(0.12, len, 0.06);
    ray.translate(0, 2.1 + len / 2, 0);
    ray.rotateZ(a);
    kit.geo(ray, 0, gy, gz + 0.05, mats.gold);
  }
  const cloud = kit.mat(0xf2ede0, { rough: 0.7 });
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    kit.sphere(Math.cos(a) * 2.6, gy + Math.sin(a) * 2.9, gz + 0.4, 0.55 + (i % 3) * 0.15, cloud);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    statue(b, mats.gold, Math.cos(a) * 3.4, gz + 0.6, gy + Math.sin(a) * 3.6 - 0.6, 1.2, 0);
  }
  const gl = new THREE.PointLight(kelvin(3200), 36, 24, 2);
  gl.position.set(0, gy, gz + 2.5);
  kit.group.add(gl);
  // The bronze chair, held by four great teachers of the Church.
  kit.box(-1.4, 5.2, gz + 0.2, 1.4, 6.4, gz + 1.6, bronze, false);
  kit.box(-1.4, 6.4, gz + 0.2, 1.4, 9.4, gz + 0.5, bronze, false);
  for (const x of [-3.2, -1.6, 1.6, 3.2]) statue(b, bronze, x, gz + 1.8, 0.9, 5.2, 0);
  kit.box(-4.5, 0, gz, 4.5, 0.9, gz + 2.6, mats.marble);
  b.spots.push({ x: 0, z: zAp + 6, facing: Math.PI, kind: 'look' });

  // Near the crossing: the bronze St Peter on his throne (pilgrims touch his foot).
  const spx = xn - 1.4;
  const spz = zc + cw + 4;
  kit.box(spx - 0.8, 0, spz - 0.8, spx + 0.8, 1.6, spz + 0.8, mats.marble);
  kit.box(spx - 0.75, 1.6, spz - 0.7, spx + 0.75, 2.3, spz + 0.6, bronze, false);
  kit.box(spx - 0.75, 2.3, spz - 0.75, spx + 0.75, 4.0, spz - 0.55, bronze, false);
  statue(b, bronze, spx, spz - 0.1, 1.9, 2.4, -Math.PI / 2, { keys: true });
  b.spots.push({ x: spx - 1.8, z: spz, facing: Math.PI / 2, kind: 'look' });

  // The Pietà in its chapel (first on the right), behind glass, and the photo plaque beside it.
  const px = xo - 3;
  const pz = hd - 9;
  kit.box(px - 1.6, 0, pz - 1.4, px + 1.6, 1.4, pz + 1.4, mats.marble);
  const white = kit.mat(0xf6f3ec, { rough: 0.32 });
  // Mary seated, her wide mantle falling over the plinth, her Son lying across her lap.
  kit.geo(new THREE.ConeGeometry(1.25, 1.9, 24), px + 0.25, 1.4 + 0.95, pz, white);
  kit.sphere(px + 0.25, 3.55, pz, 0.22, white);
  kit.geo(new THREE.SphereGeometry(0.27, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), px + 0.25, 3.57, pz, white);
  const body = new THREE.CylinderGeometry(0.16, 0.13, 1.9, 12);
  body.rotateZ(Math.PI / 2 - 0.2);
  body.rotateY(Math.PI / 2);
  kit.geo(body, px - 0.55, 2.35, pz, white);
  kit.sphere(px - 0.6, 2.5, pz + 1.0, 0.16, white);
  kit.box(px - 1.9, 0, pz - 1.7, px - 1.85, 4.4, pz + 1.7, kit.mat(0xcfe8ff, { rough: 0.05, metal: 0.1, opacity: 0.14 }));
  kit.box(px + 1.7, 0, pz - 1.9, px + 1.9, 6, pz + 1.9, mats.stoneDark, false);
  kit.geo(new THREE.BoxGeometry(0.1, 3.2, 0.1), px + 1.65, 4.6, pz, mats.gold);
  kit.geo(new THREE.BoxGeometry(0.1, 0.1, 1.6), px + 1.65, 5.4, pz, mats.gold);
  const pietaLight = new THREE.SpotLight(kelvin(LIGHT_K.picture), 60, 12, 0.5, 0.6, 2);
  pietaLight.position.set(px - 3, 6, pz + 1);
  pietaLight.target.position.set(px, 2.4, pz);
  kit.group.add(pietaLight, pietaLight.target);
  kit.solid(px - 1.9, 0, pz - 1.7, px + 1.9, 4.4, pz + 1.7);
  votive(b, px - 3, pz + 3.2, -Math.PI / 2 + Math.PI, 'candle:pieta');

  // The Holy Door: the right-hand door in the front wall, bronze, closed (it opens only in a Holy Year).
  hangAll(b, (spot) => {
    if (spot === 'chapel') return { x: px - 3.6, y: 1.9, z: pz - 2.2, ry: Math.PI / 2 * -1 + Math.PI, max: 1.5 };
    if (spot === 'aisle') return { x: -xo + 0.08, y: 4.6, z: (zc + cw + hd) / 2 + 3, ry: Math.PI / 2, max: aisleC - 4 };
    return { x: -6, y: 3.4, z: hd - 0.1, ry: Math.PI, max: 3 };
  });

  // The front wall with five doors (the middle one is ours).
  wallAlongX(b, mats.stone, hd, 1, outlineWithNotches(-xo - t, xo + t, 0, H + 0.3, [{ u: 0, w: 3.4, h: 6, round: true }]), [roundHole(0, aisleC + 1.4, 4.2, spring - aisleC - 0.8)], t);
  glassIn(b, roundArchPoints(4.2, spring - aisleC - 0.8, 10), 'clear', 0, aisleC + 1.4, hd + t * 0.5, Math.PI, true);
  kit.solid(-xo - t, 0, hd, -1.7, H, hd + t);
  kit.solid(1.7, 0, hd, xo + t, H, hd + t);
  kit.solid(-1.7, 5.6, hd, 1.7, H, hd + t);
  kit.geo(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(3.4, 6, 10))), 0, 0, hd + t * 0.6, mats.woodDark, Math.PI);
  for (const dx of [-12, -6, 6, 12]) {
    const holy = dx === 12;
    kit.geo(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(2.6, 5.2, 10))), dx, 0, hd - 0.02, holy ? bronze : mats.woodDark, Math.PI);
    if (holy) {
      for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) kit.box(dx - 1.1 + c * 1.15, 0.4 + r * 1.05, hd - 0.08, dx - 0.15 + c * 1.15, 1.3 + r * 1.05, hd - 0.03, mats.gold, false);
      kit.geo(new THREE.BoxGeometry(0.12, 1.2, 0.05), dx, 4.6, hd - 0.1, mats.gold, Math.PI);
      kit.geo(new THREE.BoxGeometry(0.6, 0.12, 0.05), dx, 4.8, hd - 0.1, mats.gold, Math.PI);
    }
  }
  kit.panel(board(b.i18n.t('exit'), [], '#1f8f4a', '#ffffff', 512, 160), 0, 6.8, hd - 0.03, 1.4, 0.44, Math.PI, 1.2);
  kit.box(-W / 2 - t, H + 0.3, zc - cw - 1, W / 2 + t, H + 0.9, zc - cw, mats.stoneDark, false);

  // Chairs for Mass before the confessio, the info stand, candles, the font.
  pews(b, zc + cw + 6, hd - 8, 1.4, xn - 1.2, 1.2);
  ambo(b, -4.6, zc + 5.2);
  b.sanctuary = {
    altar: { x: 0, y: 0.75, z: zc, w: 3.4 },
    floor: { x0: -2.6, x1: 2.6, z0: zc - 2.6, z1: zc + 2.6 },
    ambo: { x: -4.6, z: zc + 4.5 },
    choir: [...choirBench(b, -1, 6.1, [zc + 6.6, zc + 7.5, zc + 8.4, zc + 9.3], 5.1), ...choirBench(b, 1, 6.1, [zc + 6.6, zc + 7.5, zc + 8.4, zc + 9.3], 5.1)],
    front: zc + cw + 4.6,
    door: { x: 0, z: hd - 1 },
  };
  infoStand(b, -3.6, hd - 3.4);
  font(b, -xo + 3, hd - 5);
  votive(b, -xn - 2.5, zc + cw + 2.5, Math.PI / 2, 'candle:peter');
  lightRig(b, W, D, H);
}

// ---- St John Lateran ----------------------------------------------------------------------

function lateran(b: Build): void {
  const { kit, def, mats } = b;
  const { width: W, depth: D, height: H } = def.room;
  const hd = D / 2;
  const xn = 7.5;
  const xo = W / 2 - 1;
  const arcH = 8.5;
  const aisleC = 9.2;
  const zt = -hd + 13;
  const tw = 10;
  const zAp = -hd + 7.5;
  const apR = 7.5;
  const t = 1.0;

  const floor = texturedMat(b, cosmatiFloor(), { rough: 0.2, repeat: [W / 6, D / 6] });
  kit.box(-W / 2, -0.5, -hd, W / 2, 0, hd, floor);
  kit.size = { width: W, depth: D, height: H };
  b.fx.reflectiveFloor(2 * xn, D - 14, 0, 7, 0.18);

  const nb = 6;
  const piersZ: number[] = [];
  for (let i = 0; i <= nb; i++) piersZ.push(zt + tw / 2 + (i * (hd - 1.5 - zt - tw / 2)) / nb);
  const bays: Array<[number, number]> = [];
  for (let i = 0; i < nb; i++) bays.push([piersZ[i] as number, piersZ[i + 1] as number]);
  const green = kit.mat(0x2f5a45, { rough: 0.25 });
  const white = kit.mat(0xf3eee5, { rough: 0.35 });

  for (const side of [-1, 1] as const) {
    const ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    // Nave walls: round arches, oval windows (Borromini) over each arch.
    const notches = bays.map(([z0, z1]) => ({ u: (z0 + z1) / 2, w: z1 - z0 - 3.6, h: arcH, round: true }));
    const holes = bays.map(([z0, z1]) => circleHole((z0 + z1) / 2, aisleC + 3.6, 1.6, 1, 1.3));
    wallAlongZ(b, mats.stone, side * xn, side, outlineWithNotches(zt + tw / 2, hd, 0, H + 0.3, notches), holes, t);
    kit.solid(side > 0 ? xn : -xn - t, arcH, zt + tw / 2, side > 0 ? xn + t : -xn, H, hd);
    bays.forEach(([z0, z1]) => {
      const zc = (z0 + z1) / 2;
      const g = new THREE.CircleGeometry(1.6, 32);
      g.scale(1, 1.3, 1);
      b.fx.window(g, 'clear', b.windowSeed++, side * (xn + t * 0.5), aisleC + 3.6, zc, ry);
      if (side > 0 && b.fx.day > 0.15 && b.fx.quality !== 'low') b.fx.shaft(new THREE.Vector3(side * xn, aisleC + 3.6, zc), 3.2, 4.2, 'clear', 1);
      kit.geo(new THREE.TorusGeometry(1.7, 0.16, 8, 32).scale(1, 1.3, 1), side * (xn - 0.06), aisleC + 3.6, zc, mats.gold, ry);
    });
    // The great piers with the apostles: green columns, a niche, a statue, a pediment.
    piersZ.forEach((z, i) => {
      if (i === 0 || i === piersZ.length - 1) return;
      const x = side * (xn + t / 2);
      kit.box(x - 1.1, 0, z - 1.8, x + 1.1, H, z + 1.8, mats.stone);
      for (const dz of [-1.35, 1.35]) kit.cylinder(side * (xn - 0.45), 0, z + dz, 0.32, 7.2, green, true);
      kit.geo(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(2.0, 6.0, 10))), side * (xn - 0.03), 0.9, z, mats.shadow, ry);
      kit.box(side * (xn - 1.2), 0, z - 1.1, side * xn, 0.9, z + 1.1, mats.marble);
      statue(b, white, side * (xn - 0.7), z, 0.9, 4.25, ry, { cross: i % 3 === 0, keys: i === 1 && side < 0 });
      // A flat pediment over the niche, set against the pier.
      const ped = new THREE.ExtrudeGeometry(new THREE.Shape([V2(-1.5, 0), V2(1.5, 0), V2(0, 0.75)]), { depth: 0.22, bevelEnabled: false });
      kit.geo(ped, side * (xn - 0.02), 7.55, z, mats.marble, ry);
      kit.geo(new THREE.BoxGeometry(3.2, 0.22, 0.3), side * (xn - 0.12), 7.45, z, mats.marble, ry);
      kit.geo(new THREE.CircleGeometry(1.0, 24).scale(1.3, 1, 1), side * (xn - 0.03), 10.3, z, kit.mat(0xe8dfcc, { rough: 0.5 }), ry);
    });
    // Aisles: an inner row of columns, outer walls with windows, flat ceilings.
    const xm = side * (xn + t + (xo - xn - t) / 2);
    for (const z of piersZ) kit.cylinder(xm, 0, z, 0.45, aisleC, mats.marble, true);
    const aholes = bays.map(([z0, z1]) => roundHole((z0 + z1) / 2, 2.4, 2.2, aisleC - 4));
    wallAlongZ(b, mats.stone, side * xo, side, [V2(zt + tw / 2, 0), V2(hd, 0), V2(hd, aisleC + 0.3), V2(zt + tw / 2, aisleC + 0.3)], aholes, t);
    kit.solid(side > 0 ? xo : -xo - t, 0, zt + tw / 2, side > 0 ? xo + t : -xo, aisleC, hd);
    bays.forEach(([z0, z1]) => glassIn(b, roundArchPoints(2.2, aisleC - 4, 10), 'clear', side * (xo + t * 0.5), 2.4, (z0 + z1) / 2, ry, side > 0 && b.fx.quality === 'ultra'));
    kit.box(side > 0 ? xn + t : -xo, aisleC, zt + tw / 2, side > 0 ? xo : -xn - t, aisleC + 0.3, hd, texturedMat(b, cofferTexture('#f2ece0', '#d8cdb6', '#c99a2e'), { rough: 0.55, repeat: [3, 12] }), false);
    // Transept: side walls, end walls with a great window.
    wallAlongX(b, mats.stone, zt + tw / 2, 1, [V2(side > 0 ? xn + t : -xo - t, 0), V2(side > 0 ? xo + t : -xn - t, 0), V2(side > 0 ? xo + t : -xn - t, H + 0.3), V2(side > 0 ? xn + t : -xo - t, H + 0.3)], [], t);
    kit.solid(side > 0 ? xn + t : -xo - t, 0, zt + tw / 2, side > 0 ? xo + t : -xn - t, H, zt + tw / 2 + t);
    const xe = side * (W / 2);
    wallAlongZ(b, mats.stone, xe, side, [V2(zt - tw / 2 - t, 0), V2(zt + tw / 2 + t, 0), V2(zt + tw / 2 + t, H + 0.3), V2(zt - tw / 2 - t, H + 0.3)], [roundHole(zt, 9.5, 3.6, 6)], t);
    kit.solid(side > 0 ? xe : xe - t, 0, zt - tw / 2, side > 0 ? xe + t : xe, H, zt + tw / 2);
    glassIn(b, roundArchPoints(3.6, 6, 10), 'clear', xe + side * t * 0.5, 9.5, zt, ry, side > 0);
  }
  // The back wall of the transept with the great arch into the apse.
  wallAlongX(b, mats.stone, zt - tw / 2, -1, outlineWithNotches(-W / 2 - t, W / 2 + t, 0, H + 0.3, [{ u: 0, w: apR * 2, h: H - 0.01, round: true }]), [], t);
  kit.solid(-W / 2 - t, 0, zt - tw / 2 - t, -apR, H, zt - tw / 2);
  kit.solid(apR, 0, zt - tw / 2 - t, W / 2 + t, H, zt - tw / 2);
  // The apse with its golden mosaic, the conch above, the pope's chair.
  const mosaic = apseMosaic();
  b.owned.push(mosaic);
  const mosaicMat = new THREE.MeshStandardMaterial({ map: mosaic, roughness: 0.32, metalness: 0.55, side: THREE.BackSide, emissive: 0xffffff, emissiveMap: mosaic, emissiveIntensity: 0.12 + b.fx.night * 0.08 });
  b.owned.push(mosaicMat);
  const apseH = H - apR;
  kit.geo(new THREE.CylinderGeometry(apR, apR, apseH, 40, 1, true, Math.PI / 2, Math.PI), 0, apseH / 2, zAp, mosaicMat);
  kit.geo(apseDome(apR, zAp, apseH, apR, roundP, 24, 16), 0, 0, 0, twoSided(b, mosaicMat));
  kit.solid(-apR, 0, -hd - 1, apR, H, -hd + 0.3);
  kit.box(-1, 0, -hd + 0.8, 1, 0.9, -hd + 2.4, mats.marble);
  kit.box(-0.7, 0.9, -hd + 1, 0.7, 2.8, -hd + 1.3, mats.marble, false);
  kit.box(-0.7, 0.9, -hd + 1, 0.7, 1.4, -hd + 2.2, mats.marble, false);

  // The flat, gilded coffered ceiling over nave and transept.
  const ceil = texturedMat(b, cofferTexture('#f4efe4', '#24366a', '#d4a838'), { rough: 0.45, metal: 0.2, repeat: [5, 24] });
  kit.box(-xn - t, H, zt + tw / 2, xn + t, H + 0.6, hd + t, ceil, false);
  const ceilT = texturedMat(b, cofferTexture('#f4efe4', '#24366a', '#d4a838'), { rough: 0.45, metal: 0.2, repeat: [12, 3.5] });
  kit.box(-W / 2 - t, H, zt - tw / 2 - t, W / 2 + t, H + 0.6, zt + tw / 2 + t, ceilT, false);
  kit.box(-W / 2 - t, H + 0.6, -hd - 1, W / 2 + t, H + 1.2, zt - tw / 2, mats.stoneDark, false);

  // The Gothic ciborium over the papal altar: four slim columns, a gabled canopy with pinnacles, the spire.
  const zc = zt;
  platform(b, -2.8, 2.8, zc - 2.8, zc + 2.8, 0.6, 3);
  altar(b, 0, 0.6, zc, 3);
  const pink = kit.mat(0xc9a08a, { rough: 0.3 });
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    kit.cylinder(px * 2.3, 0.6, zc + pz * 2.3, 0.22, 5.2, pink);
    kit.geo(new THREE.CylinderGeometry(0.34, 0.26, 0.4, 10), px * 2.3, 6.0, zc + pz * 2.3, mats.gold);
  }
  const cy = 6.2;
  kit.box(-2.6, cy, zc - 2.6, 2.6, cy + 2.2, zc + 2.6, kit.mat(0x2b4f8a, { rough: 0.5 }), false);
  for (let i = 0; i < 4; i++) {
    const ry = (i * Math.PI) / 2;
    const fx = Math.sin(ry) * 2.62;
    const fz = Math.cos(ry) * 2.62;
    kit.geo(new THREE.ShapeGeometry(new THREE.Shape(lancetPoints(3.4, 2.0, 6))), fx, cy + 0.1, zc + fz, mats.gold, ry);
    const gable = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-2.6, 0, 0), new THREE.Vector3(2.6, 0, 0), new THREE.Vector3(0, 2.4, 0)]);
    gable.setIndex([0, 1, 2]);
    gable.computeVertexNormals();
    kit.geo(gable, fx, cy + 2.2, zc + fz, twoSided(b, mats.marble), ry);
  }
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    kit.geo(new THREE.CylinderGeometry(0.16, 0.16, 1.2, 6), px * 2.6, cy + 2.8, zc + pz * 2.6, mats.marble);
    kit.geo(new THREE.ConeGeometry(0.22, 1.4, 6), px * 2.6, cy + 4.1, zc + pz * 2.6, mats.gold);
  }
  kit.geo(new THREE.ConeGeometry(2.4, 4.2, 4, 1, false, Math.PI / 4), 0, cy + 2.2 + 2.1, zc, kit.mat(0xe9e1cf, { rough: 0.5 }));
  kit.sphere(0, cy + 6.5, zc, 0.25, mats.gold);
  kit.box(-0.06, cy + 6.7, zc - 0.06, 0.06, cy + 7.5, zc + 0.06, mats.gold, false);
  kit.box(-0.3, cy + 7.15, zc - 0.06, 0.3, cy + 7.27, zc + 0.06, mats.gold, false);
  // The confessio before the altar.
  kit.geo(new THREE.TorusGeometry(2.4, 0.05, 6, 40, Math.PI).rotateX(-Math.PI / 2), 0, 0.95, zc + 3.6, mats.bronze);
  kit.solid(-2.5, 0, zc + 3.4, 2.5, 1, zc + 4.8);
  b.spots.push({ x: 0, z: zc + 5.6, facing: Math.PI, kind: 'look' });
  // A great gilded organ in the right transept; the altar of the Blessed Sacrament in the left one.
  organ(b, W / 2 - 1.8, 4.2, zt, tw * 0.7, 8, -Math.PI / 2);
  kit.box(W / 2 - 3.4, 0, zt - tw * 0.4, W / 2 - 0.5, 4.2, zt + tw * 0.4, mats.marble);
  kit.box(-W / 2 + 0.5, 0, zt - 3, -W / 2 + 1.4, 7.5, zt + 3, mats.gold, false);
  for (const dz of [-2.2, 2.2]) kit.cylinder(-W / 2 + 2, 0, zt + dz, 0.35, 6.5, mats.bronze);
  altar(b, -W / 2 + 2.4, 0, zt, 2.4, Math.PI / 2);

  // The front wall with the doors, the art beside the door, chairs, the info stand, candles.
  wallAlongX(b, mats.stone, hd, 1, outlineWithNotches(-xo - t, xo + t, 0, H + 0.3, [{ u: 0, w: 3.4, h: 6, round: true }]), [roundHole(0, 9.5, 3.4, 5)], t);
  glassIn(b, roundArchPoints(3.4, 5, 10), 'clear', 0, 9.5, hd + t * 0.5, Math.PI, true);
  kit.solid(-xo - t, 0, hd, -1.7, H, hd + t);
  kit.solid(1.7, 0, hd, xo + t, H, hd + t);
  kit.solid(-1.7, 5.6, hd, 1.7, H, hd + t);
  kit.geo(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(3.4, 6, 10))), 0, 0, hd + t * 0.6, mats.woodDark, Math.PI);
  kit.panel(board(b.i18n.t('exit'), [], '#1f8f4a', '#ffffff', 512, 160), 0, 6.8, hd - 0.03, 1.4, 0.44, Math.PI, 1.2);
  hangAll(b, () => ({ x: 6.2, y: 3.2, z: hd - 0.1, ry: Math.PI, max: 3.2 }));
  pews(b, zt + tw / 2 + 6, hd - 6, 1.3, xn - 1.2, 1.15);
  ambo(b, -4.2, zc + 5.4);
  b.sanctuary = {
    altar: { x: 0, y: 0.6, z: zc, w: 3 },
    floor: { x0: -2.8, x1: 2.8, z0: zc - 2.8, z1: zc + 2.8 },
    ambo: { x: -4.2, z: zc + 4.7 },
    choir: [...choirBench(b, -1, 5.9, [zc + 6.9, zc + 7.8, zc + 8.7, zc + 9.6], 4.9), ...choirBench(b, 1, 5.9, [zc + 6.9, zc + 7.8, zc + 8.7, zc + 9.6], 4.9)],
    front: zt + tw / 2 + 4.8,
    door: { x: 0, z: hd - 1 },
  };
  infoStand(b, -3.6, hd - 3.2);
  font(b, -xo + 3.2, hd - 4.2);
  votive(b, -W / 2 + 4.6, zt + 2.5, Math.PI / 2, 'candle:lateran');
  for (const z of [zt + tw / 2 + 8, (zt + hd) / 2 + 4, hd - 9]) chandelier(b, 0, H * 0.52, z, H - 0.2, 1.4);
  lightRig(b, W, D, H);
}

// ---- the room -------------------------------------------------------------------------------

/** Builds the church whose door seed this is. */
export function buildChurch(ctx: RoomContext): RoomContent {
  const def = churchBySeed(ctx.seed);
  const { kit } = ctx;
  const quality: Quality = ctx.quality ?? 'high';
  const fx = new ChurchLight(kit, quality, ctx.camera, ctx.viewportHeight ?? 900, SUN_DIR);
  const tint = (c: number, o: Parameters<InteriorKit['mat']>[1] = {}): THREE.MeshStandardMaterial => kit.mat(c, o);
  const stoneColor = def.id === 'stBavo' ? 0xcfc4ae : def.id === 'antwerp' ? 0xeae5d8 : def.id === 'notreDame' ? 0xd9d0bd : 0xebe3d2;
  const mats: Materials = {
    stone: tint(stoneColor, { rough: 0.85 }),
    stoneDark: tint(0x8a8274, { rough: 0.9 }),
    vault: tint(def.id === 'antwerp' ? 0xf3efe6 : 0xe6dfcf, { rough: 0.9 }),
    rib: tint(def.id === 'stBavo' ? 0xbfb39a : 0xd6ccb6, { rough: 0.8 }),
    gold: tint(0xd4a838, { metal: 1, rough: 0.3 }),
    wood: tint(0x7a5232, { rough: 0.6 }),
    woodDark: tint(0x4a3020, { rough: 0.6 }),
    bronze: tint(0x5e4126, { metal: 0.85, rough: 0.4 }),
    marble: tint(0xe9e4da, { rough: 0.15 }),
    red: tint(0x8a1e24, { rough: 0.8 }),
    linen: tint(0xf6f2e8, { rough: 0.7 }),
    iron: tint(0x2c2c30, { metal: 0.7, rough: 0.5 }),
    shadow: tint(0x1d1814, { rough: 1 }),
  };
  const b: Build = {
    kit, i18n: ctx.i18n, def, fx, mats, rng: new Random(def.seed * 31), spots: [], seats: [], exhibits: [], owned: [], cleanups: [],
    candleStands: new Map(), windowSeed: def.seed * 100, shafts: 0, sanctuary: null,
  };
  if (def.style === 'gothic') gothic(b);
  else if (def.style === 'domeBasilica') stPeter(b);
  else lateran(b);
  fx.dustInShafts();
  // Little studio reflection: let the real light sources shape the room (gold keeps its gleam).
  kit.setEnvIntensity(0.16, 0.55);
  return {
    spots: b.spots,
    visitors: 16,
    extra: 20,
    sanctuary: b.sanctuary ?? undefined,
    kids: 0.4,
    lines: ['🙏', '🕯️', '😮', '✨', '🤫', '⛪', '💛', '🎶'],
    aisleZ: def.room.depth / 2 - 3,
    uniform: [0x2b2f3a, 0x2b2f3a],
    seats: b.seats,
    exhibits: b.exhibits,
    onExhibit: (id) => {
      const stand = b.candleStands.get(id);
      if (stand !== undefined) fx.lightCandle(stand);
    },
    animate: (dt) => fx.update(dt),
    dispose: () => {
      fx.dispose();
      for (const o of b.owned) o.dispose();
      for (const c of b.cleanups) c();
    },
  };
}
