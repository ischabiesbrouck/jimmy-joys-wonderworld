import * as THREE from 'three';
import { CHURCHES, type ChurchDef, type ChurchId } from '../../config/churches';
import { type SectorBuilders, facadeBox } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { type LandmarkOutput, TOP, solid } from './LandmarkKit';
import type { MeshBuilder } from './MeshBuilder';

/**
 * The five real churches, outside: built from their real proportions
 * (length, width, nave height, towers or dome), scaled down evenly to fit a
 * city block. Three families of architecture:
 *
 * - gothic (Notre-Dame, St Bavo's, Antwerp): a west front with towers and
 *   portals, a high nave with flying buttresses over lower aisles, a
 *   transept with rose windows, a round apse with an ambulatory, slate roofs
 *   and lancet windows everywhere; each church with its own towers;
 * - domeBasilica (St Peter's): Maderno's columned front with statues, the
 *   Greek-cross body, Michelangelo's ribbed dome on its drum with the
 *   lantern, and a small St Peter's Square with the obelisk and colonnades;
 * - earlyBasilica (St John Lateran): Galilei's giant front with fifteen
 *   statues on top, a long low-roofed basilica, the apse and the two old
 *   bell towers.
 *
 * Every church faces the street on +Z; its door is in the middle of the front.
 */

/** Distance from the block center to the front wall (the space before it is the parvis). */
const FRONT: Record<ChurchDef['style'], number> = { gothic: 27, earlyBasilica: 27, domeBasilica: 18 };
const GOLD = 0xd8b04a;
const GLASS = 0x26303e;
const WOOD = 0x4a3626;

/** Where a church's door is, relative to its block center (feet height `y`). */
export function churchDoor(id: ChurchId): { dx: number; dz: number; y: number } {
  const def = CHURCHES.find((c) => c.id === id);
  const style = def?.style ?? 'gothic';
  const steps = style === 'domeBasilica' ? 0.75 : style === 'earlyBasilica' ? 0.5 : 0.25;
  return { dx: 0, dz: FRONT[style], y: TOP + steps };
}

// ---- small helpers ----------------------------------------------------------------------------

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
function m(x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0): THREE.Matrix4 {
  tmpE.set(rx, ry, rz, 'YXZ');
  tmpQ.setFromEuler(tmpE);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tmpQ, new THREE.Vector3(sx, sy, sz));
}

function shade(hex: number, f: number): number {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
  const b = Math.min(255, Math.round((hex & 255) * f));
  return (r << 16) | (g << 8) | b;
}

/** Outline of a pointed (equilateral) arch window, w wide and h tall, base at y = 0, centered on x = 0. */
export function lancetPoints(w: number, h: number, seg = 6): THREE.Vector2[] {
  const r = w; // equilateral arch: each arc's radius is the span
  const spring = Math.max(0, h - r * Math.sin(Math.PI / 3));
  const pts: THREE.Vector2[] = [new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, spring)];
  for (let i = 1; i <= seg; i++) {
    const a = ((i / seg) * Math.PI) / 3; // right side: arc around the left spring point
    pts.push(new THREE.Vector2(-w / 2 + r * Math.cos(a), spring + r * Math.sin(a)));
  }
  for (let i = 1; i <= seg; i++) {
    const a = Math.PI - (Math.PI / 3) * (1 - i / seg); // left side: arc around the right spring point
    pts.push(new THREE.Vector2(w / 2 + r * Math.cos(a), spring + r * Math.sin(a)));
  }
  return pts;
}

/** A round-headed arch outline (Roman / Renaissance windows and doors). */
export function roundArchPoints(w: number, h: number, seg = 8): THREE.Vector2[] {
  const r = w / 2;
  const spring = Math.max(0, h - r);
  const pts: THREE.Vector2[] = [new THREE.Vector2(-r, 0), new THREE.Vector2(r, 0)];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    pts.push(new THREE.Vector2(r * Math.cos(a), spring + r * Math.sin(a)));
  }
  return pts;
}

/**
 * A window on a wall: a stone surround standing out from the wall and dark
 * glass set into it. (x, y, z) is the bottom middle on the wall's face; the
 * window looks along `ry` (0 = +Z).
 */
function windowOn(b: SectorBuilders, x: number, y: number, z: number, ry: number, w: number, h: number, stone: number, round = false): void {
  const outline = round ? roundArchPoints : lancetPoints;
  const frame = new THREE.Shape(outline(w + Math.max(0.3, w * 0.22), h + Math.max(0.2, w * 0.14)).map((p) => p.clone().setY(p.y - 0.12)));
  frame.holes.push(new THREE.Path(outline(w, h).reverse()));
  b.detail.geometry(new THREE.ExtrudeGeometry(frame, { depth: 0.22, bevelEnabled: false, curveSegments: 4 }), m(x, y, z, ry), shade(stone, 1.06));
  b.metal.geometry(new THREE.ShapeGeometry(new THREE.Shape(outline(w, h))), m(x - Math.sin(ry) * 0.0, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.04)), GLASS);
  // Tracery: a mullion and a small round light at the top of wider windows.
  if (!round && w > 1.1) {
    b.detail.geometry(new THREE.BoxGeometry(0.12, h * 0.62, 0.12), m(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(0, h * 0.31, 0.1)), shade(stone, 1.06));
    b.detail.geometry(new THREE.TorusGeometry(w * 0.2, 0.06, 6, 16), m(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(0, h - w * 0.55, 0.1)), shade(stone, 1.06));
  }
}

/** A round rose window: dark glass, a stone ring, spokes and a small inner ring. */
function roseOn(b: SectorBuilders, x: number, y: number, z: number, ry: number, r: number, stone: number): void {
  const at = (dx: number, dy: number, dz: number): THREE.Matrix4 => m(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(dx, dy, dz));
  b.metal.geometry(new THREE.CircleGeometry(r, 32), at(0, 0, 0.05), GLASS);
  b.detail.geometry(new THREE.TorusGeometry(r, Math.max(0.12, r * 0.08), 8, 40), at(0, 0, 0.1), shade(stone, 1.08));
  b.detail.geometry(new THREE.TorusGeometry(r * 0.36, Math.max(0.06, r * 0.04), 6, 24), at(0, 0, 0.12), shade(stone, 1.08));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const g = new THREE.BoxGeometry(Math.max(0.05, r * 0.035), r * 0.64, 0.1);
    g.translate(0, r * 0.68, 0);
    b.detail.geometry(g, at(0, 0, 0.12).multiply(new THREE.Matrix4().makeRotationZ(a)), shade(stone, 1.08));
  }
  // A ring of small petals around the middle (the rose's "flower").
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    b.detail.geometry(new THREE.TorusGeometry(r * 0.12, Math.max(0.03, r * 0.02), 5, 12), at(Math.sin(a) * r * 0.82, Math.cos(a) * r * 0.82, 0.12), shade(stone, 1.08));
  }
}

/** A deep pointed (or round) portal: stepped stone arches around a wooden door. */
function portalOn(b: SectorBuilders, x: number, y: number, z: number, ry: number, w: number, h: number, stone: number, round = false): void {
  const outline = round ? roundArchPoints : lancetPoints;
  for (let i = 3; i >= 1; i--) {
    const grow = i * 0.38;
    const ring = new THREE.Shape(outline(w + grow * 2, h + grow));
    ring.holes.push(new THREE.Path(outline(w + (i - 1) * 0.76, h + (i - 1) * 0.38).reverse()));
    b.detail.geometry(new THREE.ExtrudeGeometry(ring, { depth: 0.16 + (3 - i) * 0.0 + i * 0.14, bevelEnabled: false, curveSegments: 4 }), m(x, y, z, ry), shade(stone, 1.02 + i * 0.015));
  }
  b.detail.geometry(new THREE.ShapeGeometry(new THREE.Shape(outline(w, h))), m(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.03)), WOOD);
  // Iron straps and a middle post.
  b.metal.geometry(new THREE.BoxGeometry(0.1, h * 0.72, 0.06), m(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(0, h * 0.36, 0.07)), 0x2c2c30);
  for (const fy of [0.25, 0.5]) b.metal.geometry(new THREE.BoxGeometry(w * 0.9, 0.08, 0.05), m(x, y, z, ry).multiply(new THREE.Matrix4().makeTranslation(0, h * fy, 0.07)), 0x2c2c30);
}

/** A golden cross standing on (x, y, z). */
function cross(b: SectorBuilders, x: number, y: number, z: number, size: number, ry = 0): void {
  b.metal.geometry(new THREE.BoxGeometry(size * 0.12, size, size * 0.12), m(x, y + size / 2, z, ry), GOLD);
  b.metal.geometry(new THREE.BoxGeometry(size * 0.6, size * 0.12, size * 0.12), m(x, y + size * 0.68, z, ry), GOLD);
}

/** A gable roof with its ridge along Z (x0..x1 across, z0..z1 along), slate or tiles. */
function gableZ(roof: MeshBuilder, x0: number, x1: number, z0: number, z1: number, eave: number, ridge: number, tint: number): void {
  const xm = (x0 + x1) / 2;
  const len = (z1 - z0) / 3;
  const slope = Math.hypot(xm - x0, ridge - eave) / 3;
  roof.quad([x0, eave, z1], [x0, eave, z0], [xm, ridge, z0], [xm, ridge, z1], [[0, 0], [len, 0], [len, slope], [0, slope]], tint);
  roof.quad([x1, eave, z0], [x1, eave, z1], [xm, ridge, z1], [xm, ridge, z0], [[0, 0], [len, 0], [len, slope], [0, slope]], tint);
}

/** A gable roof with its ridge along X. */
function gableX(roof: MeshBuilder, x0: number, x1: number, z0: number, z1: number, eave: number, ridge: number, tint: number): void {
  const zm = (z0 + z1) / 2;
  const len = (x1 - x0) / 3;
  const slope = Math.hypot(zm - z0, ridge - eave) / 3;
  roof.quad([x0, eave, z1], [x1, eave, z1], [x1, ridge, zm], [x0, ridge, zm], [[0, 0], [len, 0], [len, slope], [0, slope]], tint);
  roof.quad([x1, eave, z0], [x0, eave, z0], [x0, ridge, zm], [x1, ridge, zm], [[0, 0], [len, 0], [len, slope], [0, slope]], tint);
}

/** The triangle wall closing a gable (in the plane z = zc, facing ±Z). */
function gableWallZ(b: MeshBuilder, x0: number, x1: number, z: number, eave: number, ridge: number, tint: number, facing: 1 | -1): void {
  const xm = (x0 + x1) / 2;
  if (facing > 0) b.tri([x0, eave, z], [x1, eave, z], [xm, ridge, z], [[0, 0], [1, 0], [0.5, 1]], tint);
  else b.tri([x1, eave, z], [x0, eave, z], [xm, ridge, z], [[0, 0], [1, 0], [0.5, 1]], tint);
}

/** Same, in the plane x = xc (gables of a roof with its ridge along X). */
function gableWallX(b: MeshBuilder, x: number, z0: number, z1: number, eave: number, ridge: number, tint: number, facing: 1 | -1): void {
  const zm = (z0 + z1) / 2;
  if (facing > 0) b.tri([x, eave, z1], [x, eave, z0], [x, ridge, zm], [[0, 0], [1, 0], [0.5, 1]], tint);
  else b.tri([x, eave, z0], [x, eave, z1], [x, ridge, zm], [[0, 0], [1, 0], [0.5, 1]], tint);
}

/** A small pinnacle: a slim shaft with a pointed top. */
function pinnacle(b: SectorBuilders, x: number, y: number, z: number, r: number, h: number, stone: number): void {
  b.detail.geometry(new THREE.CylinderGeometry(r, r, h * 0.45, 6), m(x, y + h * 0.225, z), stone);
  b.detail.geometry(new THREE.ConeGeometry(r * 1.15, h * 0.55, 6), m(x, y + h * 0.45 + h * 0.275, z), shade(stone, 1.04));
}

/** A standing stone figure (statues on fronts and balustrades), about `h` tall, facing `ry`. */
export function figure(b: MeshBuilder, x: number, y: number, z: number, h: number, ry: number, tint: number, cross = false): void {
  b.geometry(new THREE.CylinderGeometry(h * 0.09, h * 0.2, h * 0.08, 10), m(x, y + h * 0.04, z, ry), tint);
  b.geometry(new THREE.CylinderGeometry(h * 0.11, h * 0.17, h * 0.62, 10), m(x, y + h * 0.08 + h * 0.31, z, ry), tint);
  b.geometry(new THREE.CylinderGeometry(h * 0.12, h * 0.11, h * 0.14, 10), m(x, y + h * 0.77, z, ry), tint);
  b.geometry(new THREE.SphereGeometry(h * 0.085, 10, 8), m(x, y + h * 0.9, z, ry), tint);
  // One arm raised in blessing (or holding a cross).
  b.geometry(new THREE.CylinderGeometry(h * 0.035, h * 0.04, h * 0.3, 6), m(x + Math.cos(ry) * h * 0.13, y + h * 0.78, z - Math.sin(ry) * h * 0.13, ry, 1, 1, 1, 0, -0.5), tint);
  if (cross) {
    b.geometry(new THREE.BoxGeometry(h * 0.03, h * 0.5, h * 0.03), m(x - Math.cos(ry) * h * 0.16, y + h * 0.65, z + Math.sin(ry) * h * 0.16, ry), tint);
    b.geometry(new THREE.BoxGeometry(h * 0.2, h * 0.03, h * 0.03), m(x - Math.cos(ry) * h * 0.16, y + h * 0.8, z + Math.sin(ry) * h * 0.16, ry), tint);
  }
}

/** The church's name on a low stone plinth at the front corner of the parvis. */
function nameStone(b: SectorBuilders, out: LandmarkOutput, def: ChurchDef, x: number, z: number): void {
  b.detail.box(x - 3.2, TOP, z - 0.35, x + 3.2, TOP + 1.2, z + 0.35, shade(def.stone, 0.9));
  solid(out, x - 3.2, TOP, z - 0.35, x + 3.2, TOP + 1.2, z + 0.35);
  out.signs.push({ text: def.name, x, y: TOP + 0.62, z: z + 0.37, rotY: 0, width: 6, background: '#3b3226', foreground: '#f0d690' });
}

/** People stop on the parvis to look up at the front. */
function lookers(out: LandmarkOutput, x: number, z: number): void {
  for (const dx of [-7, 0, 7]) out.pois({ kind: 'look', x: x + dx, y: TOP, z: z + 2.4, facing: Math.PI });
}

// ---- gothic -------------------------------------------------------------------------------

function gothic(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, def: ChurchDef): void {
  const s = def.scale;
  const x = k.x;
  const zf = k.z + FRONT.gothic;
  const L = def.real.length * s;
  const zb = zf - L;
  const Wt = def.real.width * s;
  const wN = Wt * 0.38;
  const wA = (Wt - wN) / 2;
  const hN = def.real.nave * s * 1.1;
  const hA = hN * 0.5;
  const ridge = hN + wN * 0.62;
  const aisleTop = hA + wA * 0.32;
  const stone = def.stone;
  const roof = def.roof;
  const towers = def.towers ?? 'twin';
  const towerH = towers === 'twin' ? 69 * s : def.real.tower * s;
  const fw = towers === 'single' ? wN * 1.2 : towers === 'north' ? Wt * 0.3 : L * 0.15; // west front depth
  const zW = towers === 'single' ? zf - 1.4 : zf - fw; // where nave & aisles start
  const zA = zb + Wt / 2; // the apse's center
  const zt = zb + L * 0.36; // crossing
  const tw = wN; // transept arm (along Z)
  const tSpan = Wt / 2 + wA * 0.55;
  const T = TOP;

  // Aisles and ambulatory (low), nave and choir (high), transept (high).
  facadeBox(b.facade, x - Wt / 2, zA, x + Wt / 2, zW, T, T + hA, FacadeStyle.Blank, stone);
  facadeBox(b.facade, x - wN / 2, zA, x + wN / 2, zW, T + hA, T + hN, FacadeStyle.Blank, stone);
  facadeBox(b.facade, x - tSpan, zt - tw / 2, x + tSpan, zt + tw / 2, T, T + hN, FacadeStyle.Blank, stone);
  const amb = new THREE.CylinderGeometry(Wt / 2, Wt / 2, hA, 9, 1, false, Math.PI / 2, Math.PI);
  b.detail.geometry(amb, m(x, T + hA / 2, zA), shade(stone, 0.97));
  b.detail.geometry(new THREE.CylinderGeometry(wN / 2, wN / 2, hN - hA, 7, 1, true, Math.PI / 2, Math.PI), m(x, T + hA + (hN - hA) / 2, zA), stone);
  solid(out, x - Wt / 2, T, zA, x + Wt / 2, T + hA, zW);
  solid(out, x - wN / 2, T, zA, x + wN / 2, T + ridge, zW);
  solid(out, x - tSpan, T, zt - tw / 2, x + tSpan, T + ridge, zt + tw / 2);
  solid(out, x - Wt * 0.42, T, zb + 1, x + Wt * 0.42, T + hA, zA);
  solid(out, x - wN * 0.45, T, zA - wN * 0.45, x + wN * 0.45, T + hN, zA);

  // Roofs: nave, apse (half cone), transept, aisle lean-tos and the ambulatory ring.
  gableZ(b.roofTiles, x - wN / 2 - 0.3, x + wN / 2 + 0.3, zA, zW, T + hN, T + ridge, roof);
  b.roofTiles.geometry(new THREE.ConeGeometry(wN / 2 + 0.3, ridge - hN, 7, 1, true, Math.PI / 2, Math.PI), m(x, T + hN + (ridge - hN) / 2, zA), roof);
  gableX(b.roofTiles, x - tSpan - 0.3, x + tSpan + 0.3, zt - tw / 2 - 0.3, zt + tw / 2 + 0.3, T + hN, T + ridge, roof);
  for (const side of [-1, 1] as const) {
    gableWallX(b.detail, x + side * tSpan, zt - tw / 2, zt + tw / 2, T + hN, T + ridge, stone, side);
    const xo = x + side * (Wt / 2 + 0.3);
    const xi = x + side * (wN / 2);
    const quad = side < 0
      ? [[xo, T + hA, zW], [xo, T + hA, zA], [xi, T + aisleTop, zA], [xi, T + aisleTop, zW]]
      : [[xo, T + hA, zA], [xo, T + hA, zW], [xi, T + aisleTop, zW], [xi, T + aisleTop, zA]];
    b.roofTiles.quad(quad[0] as [number, number, number], quad[1] as [number, number, number], quad[2] as [number, number, number], quad[3] as [number, number, number], [[0, 0], [(zW - zA) / 3, 0], [(zW - zA) / 3, 1.6], [0, 1.6]], shade(roof, 1.05));
  }
  b.roofTiles.geometry(new THREE.CylinderGeometry(wN / 2, Wt / 2 + 0.3, aisleTop - hA, 9, 1, true, Math.PI / 2, Math.PI), m(x, T + hA + (aisleTop - hA) / 2, zA), shade(roof, 1.05));

  // Bays: buttresses, flying buttresses with pinnacles, and windows (aisles below, clerestory above).
  const bay = Math.max(3.6, hN * 0.32);
  const nBays = Math.max(3, Math.round((zW - zA) / bay));
  const step = (zW - zA) / nBays;
  for (let i = 0; i <= nBays; i++) {
    const zi = zA + i * step;
    const inTransept = Math.abs(zi - zt) < tw / 2 + 0.6;
    for (const side of [-1, 1] as const) {
      if (!inTransept) {
        const xo = x + side * (Wt / 2);
        b.detail.box(Math.min(xo, xo + side * 1.2), T, zi - 0.45, Math.max(xo, xo + side * 1.2), T + hA + 1.4, zi + 0.45, shade(stone, 0.95));
        pinnacle(b, xo + side * 0.6, T + hA + 1.4, zi, 0.32, 2.6, stone);
        // Flying buttress: from the buttress top to the high wall.
        const x0 = xo + side * 0.4;
        const x1 = x + side * (wN / 2);
        const y0 = T + hA + 1.0;
        const y1 = T + hN * 0.86;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const g = new THREE.BoxGeometry(len, 0.4, 0.42);
        b.detail.geometry(g, m((x0 + x1) / 2, (y0 + y1) / 2, zi, 0, 1, 1, 1, 0, Math.atan2(y1 - y0, x1 - x0)), shade(stone, 0.95));
      }
      if (i < nBays) {
        const zc = zi + step / 2;
        if (Math.abs(zc - zt) < tw / 2 + step * 0.3) continue;
        const ry = side < 0 ? -Math.PI / 2 : Math.PI / 2;
        windowOn(b, x + side * (Wt / 2 + 0.01), T + 1.6, zc, ry, step * 0.4, hA - 2.6, stone);
        windowOn(b, x + side * (wN / 2 + 0.01), T + aisleTop + 0.5, zc, ry, step * 0.46, hN - aisleTop - 1.3, stone);
      }
    }
  }
  // Apse windows (high) on the seven faces, and buttresses between them.
  for (let i = 0; i < 7; i++) {
    const a = Math.PI / 2 + ((i + 0.5) / 7) * Math.PI;
    const r = (wN / 2) * Math.cos(Math.PI / 14);
    windowOn(b, x + Math.sin(a) * (r + 0.02), T + aisleTop + 0.5, zA + Math.cos(a) * (r + 0.02), a, wN * 0.18, hN - aisleTop - 1.4, stone);
    const r2 = (Wt / 2) * Math.cos(Math.PI / 18);
    windowOn(b, x + Math.sin(a) * (r2 + 0.02), T + 1.5, zA + Math.cos(a) * (r2 + 0.02), a, wA * 0.3, hA - 2.5, stone);
  }
  // Transept fronts: a rose window over a portal.
  for (const side of [-1, 1] as const) {
    const ry = side < 0 ? -Math.PI / 2 : Math.PI / 2;
    roseOn(b, x + side * (tSpan + 0.02), T + hN * 0.6, zt, ry, wN * 0.33, stone);
    portalOn(b, x + side * (tSpan + 0.02), T, zt, ry, 2.2, 4.2, stone);
    for (const dz of [-1, 1]) pinnacle(b, x + side * tSpan, T + hN, zt + dz * (tw / 2), 0.4, 4, stone);
  }

  // The west front.
  if (towers === 'twin') twinFront(b, out, def, x, zf, fw, Wt, hN, towerH, ridge);
  else if (towers === 'single') singleTower(b, out, def, x, zf, wN, towerH);
  else northTower(b, out, def, x, zf, fw, Wt, towerH, ridge);

  // Notre-Dame's slender spire over the crossing (rebuilt as before, 96 m).
  if (towers === 'twin') {
    const sb = T + ridge;
    const sh = def.real.tower * s - ridge;
    b.metal.geometry(new THREE.CylinderGeometry(1.1, 1.3, 2.6, 8), m(x, sb + 1.3, zt), 0x7d858c);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.metal.geometry(new THREE.ConeGeometry(0.18, 2.2, 4), m(x + Math.sin(a) * 1.25, sb + 3.6, zt + Math.cos(a) * 1.25), 0x7d858c);
    }
    b.metal.geometry(new THREE.ConeGeometry(1.0, sh - 2.6, 8), m(x, sb + 2.6 + (sh - 2.6) / 2, zt), 0x7d858c);
    cross(b, x, sb + sh - 0.2, zt, 1.4);
  } else {
    // A small ridge turret over the crossing.
    b.metal.geometry(new THREE.ConeGeometry(0.7, 5.5, 8), m(x, T + ridge + 2.75, zt), 0x6a737b);
    cross(b, x, T + ridge + 5.3, zt, 0.9);
  }
  cross(b, x, T + ridge, zA - 0.2, 1.1);

  nameStone(b, out, def, x + Wt / 2 - 1, k.z + 30.2);
  lookers(out, x, zf);
}

/** Notre-Dame: a wide front with three portals, the gallery of kings, the rose and two flat-topped towers. */
function twinFront(b: SectorBuilders, out: LandmarkOutput, def: ChurchDef, x: number, zf: number, fw: number, Wt: number, hN: number, towerH: number, ridge: number): void {
  const T = TOP;
  const stone = def.stone;
  const hF = towerH * 0.63;
  const tW = Wt * 0.34;
  const z0 = zf - fw;
  facadeBox(b.facade, x - Wt / 2, z0, x + Wt / 2, zf, T, T + hF, FacadeStyle.Blank, stone);
  solid(out, x - Wt / 2, T, z0, x + Wt / 2, T + hF, zf);
  for (const side of [-1, 1] as const) {
    const xa = x + side * (Wt / 2 - tW);
    const xb = x + side * (Wt / 2);
    facadeBox(b.facade, Math.min(xa, xb), z0, Math.max(xa, xb), zf, T + hF, T + towerH, FacadeStyle.Blank, stone);
    solid(out, Math.min(xa, xb), T + hF, z0, Math.max(xa, xb), T + towerH, zf);
    const xc = (xa + xb) / 2;
    // Tall paired belfry openings on every side, a parapet and corner pinnacles.
    const bh = (towerH - hF) * 0.62;
    for (const dx of [-0.24, 0.24]) {
      windowOn(b, xc + dx * tW, T + hF + 1.2, zf + 0.02, 0, tW * 0.26, bh, stone);
      windowOn(b, xc + dx * tW, T + hF + 1.2, z0 - 0.02, Math.PI, tW * 0.26, bh, stone);
    }
    const xs = x + side * (Wt / 2 + 0.02);
    windowOn(b, xs, T + hF + 1.2, zf - fw / 2, side * Math.PI / 2, fw * 0.24, bh, stone);
    b.detail.box(Math.min(xa, xb) - 0.2, T + towerH, z0 - 0.2, Math.max(xa, xb) + 0.2, T + towerH + 0.9, zf + 0.2, shade(stone, 1.04));
    for (const cx of [xa, xb]) for (const cz of [z0, zf]) pinnacle(b, cx, T + towerH + 0.9, cz, 0.3, 2.2, stone);
  }
  // Between the towers: the open gallery's parapet.
  b.detail.box(x - Wt / 2 + tW, T + hF, zf - 1.2, x + Wt / 2 - tW, T + hF + 2.4, zf + 0.15, shade(stone, 1.02));
  for (let i = 0; i < 9; i++) b.detail.geometry(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 6), m(x - Wt / 2 + tW + 0.6 + i * ((Wt - 2 * tW - 1.2) / 8), T + hF + 1.1, zf + 0.25), shade(stone, 1.05));
  // The rose window with its two side windows.
  roseOn(b, x, T + hF * 0.66, zf + 0.02, 0, Wt * 0.16, stone);
  for (const dx of [-1, 1]) windowOn(b, x + dx * (Wt / 2 - tW / 2), T + hF * 0.5, zf + 0.02, 0, tW * 0.22, hF * 0.3, stone);
  // The gallery of kings: a row of small niches with figures over the portals.
  const gy = T + hF * 0.36;
  b.detail.box(x - Wt / 2, gy - 0.25, zf, x + Wt / 2, gy, zf + 0.5, shade(stone, 1.04));
  for (let i = 0; i < 28; i++) {
    const nx = x - Wt / 2 + 0.5 + (i + 0.5) * ((Wt - 1) / 28);
    b.detail.geometry(new THREE.ShapeGeometry(new THREE.Shape(lancetPoints(0.5, 1.7))), m(nx, gy, zf + 0.02), shade(stone, 0.62));
    figure(b.detail, nx, gy, zf + 0.12, 1.45, 0, shade(stone, 0.96));
  }
  // Three portals (the middle one is the Last Judgement portal, the biggest).
  portalOn(b, x, T, zf + 0.02, 0, 3.2, 6.2, stone);
  for (const dx of [-1, 1]) portalOn(b, x + dx * (Wt / 2 - tW / 2), T, zf + 0.02, 0, 2.5, 5.2, stone);
  // A step up to the doors.
  b.detail.box(x - Wt / 2, T, zf, x + Wt / 2, T + 0.25, zf + 1.6, shade(stone, 0.92));
  void hN;
  void ridge;
}

/** St Bavo's: one great west tower with corner turrets over the main portal. */
function singleTower(b: SectorBuilders, out: LandmarkOutput, def: ChurchDef, x: number, zf: number, wN: number, towerH: number): void {
  const T = TOP;
  const stone = def.stone;
  const tS = wN * 1.2;
  const z0 = zf - tS;
  const shaft = towerH * 0.86;
  facadeBox(b.facade, x - tS / 2, z0, x + tS / 2, zf, T, T + shaft, FacadeStyle.Blank, stone);
  solid(out, x - tS / 2, T, z0, x + tS / 2, T + shaft, zf);
  // Bands marking the storeys.
  for (const f of [0.28, 0.5, 0.7]) b.detail.box(x - tS / 2 - 0.15, T + shaft * f, z0 - 0.15, x + tS / 2 + 0.15, T + shaft * f + 0.35, zf + 0.15, shade(stone, 1.04));
  // Corner buttresses all the way up.
  for (const cx of [-1, 1]) for (const cz of [z0, zf]) b.detail.box(x + cx * tS / 2 - 0.6, T, cz - 0.6, x + cx * tS / 2 + 0.6, T + shaft, cz + 0.6, shade(stone, 0.96));
  // Portal, a great window over it, and tall belfry openings on all four sides.
  portalOn(b, x, T, zf + 0.02, 0, 2.8, 5.6, stone);
  windowOn(b, x, T + shaft * 0.32, zf + 0.02, 0, tS * 0.32, shaft * 0.34, stone);
  for (const [px, pz, ry] of [[x, zf + 0.02, 0], [x, z0 - 0.02, Math.PI], [x - tS / 2 - 0.02, (zf + z0) / 2, -Math.PI / 2], [x + tS / 2 + 0.02, (zf + z0) / 2, Math.PI / 2]] as const) {
    for (const d of [-0.2, 0.2]) {
      const off = d * tS;
      const wx = Math.abs(ry) === Math.PI / 2 ? px : px + off;
      const wz = Math.abs(ry) === Math.PI / 2 ? pz + off : pz;
      windowOn(b, wx, T + shaft * 0.73, wz, ry, tS * 0.17, shaft * 0.22, stone);
    }
  }
  // The top: a parapet with four octagonal corner turrets and small spires.
  b.detail.box(x - tS / 2 - 0.3, T + shaft, z0 - 0.3, x + tS / 2 + 0.3, T + shaft + 1.0, zf + 0.3, shade(stone, 1.03));
  for (const cx of [-1, 1]) {
    for (const cz of [z0, zf]) {
      const tx = x + cx * (tS / 2 - 0.2);
      b.detail.geometry(new THREE.CylinderGeometry(0.9, 0.9, towerH - shaft, 8), m(tx, T + shaft + (towerH - shaft) / 2, cz), shade(stone, 1.02));
      b.metal.geometry(new THREE.ConeGeometry(1.0, 3.2, 8), m(tx, T + towerH + 1.6, cz), 0x5b646c);
    }
  }
  cross(b, x, T + shaft + 1.0, (zf + z0) / 2, 1.6);
  b.detail.box(x - tS / 2, T, zf, x + tS / 2, T + 0.25, zf + 1.6, shade(stone, 0.92));
}

/** Antwerp: the lacy 123 m north tower, the unfinished south tower and a great window between. */
function northTower(b: SectorBuilders, out: LandmarkOutput, def: ChurchDef, x: number, zf: number, fw: number, Wt: number, towerH: number, ridge: number): void {
  const T = TOP;
  const stone = def.stone;
  const z0 = zf - fw;
  const hF = towerH * 0.27;
  const tS = Wt * 0.3;
  facadeBox(b.facade, x - Wt / 2, z0, x + Wt / 2, zf, T, T + hF, FacadeStyle.Blank, stone);
  solid(out, x - Wt / 2, T, z0, x + Wt / 2, T + hF, zf);
  // Middle: gable with a great pointed window over the main portal.
  const xl = x - Wt / 2 + tS;
  const xr = x + Wt / 2 - tS;
  facadeBox(b.facade, xl, z0, xr, zf, T + hF, T + ridge * 0.92, FacadeStyle.Blank, stone);
  gableWallZ(b.detail, xl, xr, zf, T + ridge * 0.92, T + ridge * 1.18, stone, 1);
  windowOn(b, x, T + hF * 0.5, zf + 0.02, 0, (xr - xl) * 0.55, ridge * 0.75, stone);
  portalOn(b, x, T, zf + 0.02, 0, 3, 6, stone);
  for (const dx of [-1, 1]) portalOn(b, x + dx * (Wt / 2 - tS / 2), T, zf + 0.02, 0, 2.2, 4.6, stone);
  // North tower (−X): square, then octagonal lace storeys and the spire.
  const nx = x - Wt / 2 + tS / 2;
  const zc = (zf + z0) / 2;
  const sq = towerH * 0.43;
  facadeBox(b.facade, nx - tS / 2, z0, nx + tS / 2, zf, T + hF, T + sq, FacadeStyle.Blank, stone);
  solid(out, nx - tS / 2, T, z0, nx + tS / 2, T + sq, zf);
  for (const d of [-0.22, 0.22]) {
    windowOn(b, nx + d * tS, T + hF + 1, zf + 0.02, 0, tS * 0.2, (sq - hF) * 0.8, stone);
    windowOn(b, nx - tS / 2 - 0.02, T + hF + 1, zc + d * tS, -Math.PI / 2, tS * 0.2, (sq - hF) * 0.8, stone);
  }
  for (const cx of [-1, 1]) for (const cz of [-1, 1]) pinnacle(b, nx + cx * tS / 2, T + sq, zc + cz * tS / 2, 0.35, 3.5, stone);
  const tiers: Array<[number, number]> = [[0.43, 0.58], [0.58, 0.7], [0.7, 0.79]];
  tiers.forEach(([a, c], i) => {
    const r = tS * (0.5 - i * 0.09);
    const y0 = T + towerH * a;
    const hh = towerH * (c - a);
    b.detail.geometry(new THREE.CylinderGeometry(r * 0.94, r, hh, 8, 1, true), m(nx, y0 + hh / 2, zc), stone);
    b.detail.geometry(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.3, 8), m(nx, y0 + hh, zc), shade(stone, 1.04));
    for (let f = 0; f < 8; f++) {
      const ang = (f / 8) * Math.PI * 2 + Math.PI / 8;
      const fr = r * Math.cos(Math.PI / 8);
      windowOn(b, nx + Math.sin(ang) * (fr + 0.02), y0 + 0.5, zc + Math.cos(ang) * (fr + 0.02), ang, r * 0.42, hh - 1.4, stone);
      pinnacle(b, nx + Math.sin(ang - Math.PI / 8) * r, y0 + hh, zc + Math.cos(ang - Math.PI / 8) * r, 0.18, 2.2, stone);
    }
  });
  const spireBase = T + towerH * 0.79;
  const spireH = towerH * 0.97 - towerH * 0.79;
  b.detail.geometry(new THREE.ConeGeometry(tS * 0.2, spireH, 8), m(nx, spireBase + spireH / 2, zc), shade(stone, 1.03));
  b.metal.geometry(new THREE.SphereGeometry(0.4, 10, 8), m(nx, T + towerH * 0.97, zc), GOLD);
  cross(b, nx, T + towerH * 0.97 + 0.3, zc, towerH * 0.025);
  // South tower (+X): left unfinished, with a small cap.
  const sx = x + Wt / 2 - tS / 2;
  const sh = towerH * 0.53;
  facadeBox(b.facade, sx - tS / 2, z0, sx + tS / 2, zf, T + hF, T + sh, FacadeStyle.Blank, stone);
  solid(out, sx - tS / 2, T, z0, sx + tS / 2, T + sh, zf);
  for (const d of [-0.22, 0.22]) windowOn(b, sx + d * tS, T + hF + 1, zf + 0.02, 0, tS * 0.2, (sh - hF) * 0.75, stone);
  b.roofTiles.geometry(new THREE.ConeGeometry(tS * 0.72, 3.2, 4, 1, false, Math.PI / 4), m(sx, T + sh + 1.6, zc), def.roof);
  b.detail.box(x - Wt / 2, T, zf, x + Wt / 2, T + 0.25, zf + 1.6, shade(stone, 0.92));
}

// ---- St Peter's ---------------------------------------------------------------------------

function domeBasilica(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, def: ChurchDef): void {
  const s = def.scale;
  const x = k.x;
  const z = k.z;
  const T = TOP;
  const stone = def.stone;
  const zf = z + FRONT.domeBasilica;
  const zb = zf - def.real.length * s;
  const fW = 114.7 * s; // front width
  const fH = 45.5 * s; // front height (to the top of the attic)
  const bodyH = fH * 0.9;
  const zc = zb + 15; // the crossing under the dome
  const arm = 6; // half width of the cross arms
  const span = (def.real.width * s) / 2 - arm; // where the side arms' apses begin

  // The body: nave from the front to the crossing, the Greek cross with three apses, corner chapels.
  facadeBox(b.facade, x - 7, zc + arm, x + 7, zf - 2, T, T + bodyH, FacadeStyle.Blank, stone);
  facadeBox(b.facade, x - span, zc - arm, x + span, zc + arm, T, T + bodyH, FacadeStyle.Blank, stone);
  facadeBox(b.facade, x - arm, zb + arm, x + arm, zc + arm, T, T + bodyH, FacadeStyle.Blank, stone);
  for (const sx of [-1, 1]) facadeBox(b.facade, x + sx * arm, zc + arm, x + sx * (arm + 7), zc + arm + 7, T, T + bodyH * 0.92, FacadeStyle.Blank, stone);
  for (const [ax, az, rot] of [[x - span, zc, -Math.PI / 2], [x + span, zc, Math.PI / 2], [x, zb + arm, Math.PI]] as const) {
    b.detail.geometry(new THREE.CylinderGeometry(arm, arm, bodyH, 18, 1, false, rot - Math.PI / 2, Math.PI), m(ax, T + bodyH / 2, az), stone);
    b.roofFlat.geometry(new THREE.CircleGeometry(arm, 18, rot - Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), m(ax, T + bodyH + 0.01, az), 0xffffff);
    // Giant pilasters around the apse.
    for (let i = 0; i <= 6; i++) {
      const a = rot - Math.PI / 2 + (i / 6) * Math.PI;
      b.detail.geometry(new THREE.BoxGeometry(0.7, bodyH, 0.35), m(ax + Math.sin(a) * (arm + 0.12), T + bodyH / 2, az + Math.cos(a) * (arm + 0.12), a), shade(stone, 1.05));
      if (i < 6) {
        const wa = a + Math.PI / 12;
        windowOn(b, ax + Math.sin(wa) * (arm + 0.02), T + bodyH * 0.55, az + Math.cos(wa) * (arm + 0.02), wa, 0.9, bodyH * 0.25, stone, true);
      }
    }
  }
  for (const [x0, z0, x1, z1] of [[x - 7, zc + arm, x + 7, zf - 2], [x - span, zc - arm, x + span, zc + arm], [x - arm, zb + arm, x + arm, zc - arm], [x - arm - 7, zc + arm, x + arm + 7, zc + arm + 7]] as const) {
    b.roofFlat.quad([x0, T + bodyH, z1], [x1, T + bodyH, z1], [x1, T + bodyH, z0], [x0, T + bodyH, z0], [[0, 0], [(x1 - x0) / 4, 0], [(x1 - x0) / 4, (z1 - z0) / 4], [0, (z1 - z0) / 4]], 0xffffff);
    b.detail.box(x0 - 0.3, T + bodyH - 0.6, z0 - 0.3, x1 + 0.3, T + bodyH, z1 + 0.3, shade(stone, 1.05));
    solid(out, x0, T, z0, x1, T + bodyH, z1);
  }
  solid(out, x - span - arm, T, zc - arm * 0.7, x + span + arm, T + bodyH, zc + arm * 0.7);
  solid(out, x - arm * 0.7, T, zb, x + arm * 0.7, T + bodyH, zb + arm);
  // Nave roof: a low gable behind the front.
  gableZ(b.roofTiles, x - 7.2, x + 7.2, zc + arm, zf - 2, T + bodyH, T + bodyH + 2.4, def.roof);
  gableWallZ(b.detail, x - 7.2, x + 7.2, zc + arm, T + bodyH, T + bodyH + 2.4, stone, -1);

  // The front: steps, giant columns and pilasters, doors and loggia windows, pediment, attic, statues, clocks.
  const fz = zf;
  b.facade.box(x - fW / 2, T, fz - 2.2, x + fW / 2, T + fH, fz, 0xffffff);
  facadeBox(b.facade, x - fW / 2, fz - 2.2, x + fW / 2, fz, T, T + fH, FacadeStyle.Blank, stone);
  solid(out, x - fW / 2, T, fz - 2.2, x + fW / 2, T + fH, fz);
  for (let st = 0; st < 3; st++) b.detail.box(x - 10 - st * 0.5, T, fz, x + 10 + st * 0.5, T + 0.25 * (3 - st), fz + 0.8 * (st + 1), shade(stone, 0.95));
  const colH = fH * 0.76;
  for (let c = -4; c <= 4; c++) {
    if (c === 0) continue;
    const cx = x + c * 2.3 - Math.sign(c) * 1.15;
    b.detail.geometry(new THREE.CylinderGeometry(0.4, 0.44, colH, 16), m(cx, T + 0.75 + colH / 2, fz + 0.45), shade(stone, 1.06));
    b.detail.box(cx - 0.55, T + 0.75 + colH, fz, cx + 0.55, T + 0.75 + colH + 0.45, fz + 1, shade(stone, 1.06));
  }
  for (const c of [-1, 1]) for (const px of [8.2, 11.2]) b.detail.box(x + c * px - 0.45, T, fz, x + c * px + 0.45, T + 0.75 + colH, fz + 0.4, shade(stone, 1.04));
  b.detail.box(x - fW / 2, T + 0.75 + colH + 0.45, fz, x + fW / 2, T + 0.75 + colH + 1.2, fz + 1.05, shade(stone, 1.07));
  // Five doors below, five loggia windows above (the middle one is the Benediction Loggia).
  for (let d = -2; d <= 2; d++) {
    const dx = x + d * 2.3 * 1.0 * (d === 0 ? 1 : 1.0);
    b.detail.geometry(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(1.3, 3.2))), m(dx, T + 0.75, fz + 0.02), WOOD);
    windowOn(b, dx, T + 0.75 + colH * 0.56, fz + 0.02, 0, 1.2, 2.2, stone, true);
  }
  // Pediment over the middle four columns, with a little cross.
  const py = T + 0.75 + colH + 1.2;
  b.detail.tri([x - 4.8, py, fz + 1.05], [x + 4.8, py, fz + 1.05], [x, py + 2.2, fz + 1.05], [[0, 0], [1, 0], [0.5, 1]], shade(stone, 1.07));
  b.detail.box(x - 4.8, py, fz, x + 4.8, py + 0.2, fz + 1.05, shade(stone, 1.07));
  // Attic and balustrade with the thirteen statues (Christ, John the Baptist and eleven apostles).
  b.detail.box(x - fW / 2, T + fH - 0.4, fz - 0.2, x + fW / 2, T + fH + 0.5, fz + 0.4, shade(stone, 1.04));
  for (let i = 0; i < 13; i++) {
    const sx = x + (i - 6) * 1.5;
    figure(b.detail, sx, T + fH + 0.5, fz + 0.1, 1.6, 0, 0xf2ecdf, i === 6);
  }
  // The two clocks at the ends.
  for (const c of [-1, 1]) {
    const cx = x + c * (fW / 2 - 1.2);
    b.detail.box(cx - 1.1, T + fH, fz - 1, cx + 1.1, T + fH + 2, fz + 0.3, shade(stone, 1.03));
    b.detail.geometry(new THREE.CircleGeometry(0.7, 24), m(cx, T + fH + 1.0, fz + 0.32), 0xf4f0e6);
    b.metal.geometry(new THREE.BoxGeometry(0.06, 0.5, 0.04), m(cx, T + fH + 1.2, fz + 0.35), 0x222222);
    b.metal.geometry(new THREE.SphereGeometry(1.0, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m(cx, T + fH + 2, fz - 0.35), 0x8a9298);
  }

  // The great dome: drum with paired columns and windows, ribbed shell, lantern and cross.
  const dR = 6.2;
  const drum0 = T + bodyH;
  const drumH = 4.4;
  b.detail.geometry(new THREE.CylinderGeometry(dR + 0.6, dR + 0.6, 1.2, 32), m(x, drum0 + 0.6, zc), shade(stone, 1.03));
  b.detail.geometry(new THREE.CylinderGeometry(dR, dR, drumH, 32), m(x, drum0 + 1.2 + drumH / 2, zc), stone);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    for (const off of [-0.09, 0.09]) b.detail.geometry(new THREE.CylinderGeometry(0.17, 0.19, drumH - 0.3, 8), m(x + Math.sin(a + off) * (dR + 0.45), drum0 + 1.2 + drumH / 2, zc + Math.cos(a + off) * (dR + 0.45)), shade(stone, 1.07));
    const wa = a + Math.PI / 16;
    windowOn(b, x + Math.sin(wa) * (dR + 0.02), drum0 + 2, zc + Math.cos(wa) * (dR + 0.02), wa, 0.95, drumH - 1.8, stone, true);
  }
  b.detail.geometry(new THREE.CylinderGeometry(dR + 0.5, dR + 0.5, 0.7, 32), m(x, drum0 + 1.2 + drumH + 0.35, zc), shade(stone, 1.05));
  const shell0 = drum0 + 1.2 + drumH + 0.7;
  const rise = 1.55;
  b.metal.geometry(new THREE.SphereGeometry(dR, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), m(x, shell0, zc, 0, 1, rise, 1), def.roof);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 12; j++) {
      const phi = (j / 12) * (Math.PI / 2) * 0.93;
      pts.push(new THREE.Vector3(Math.sin(a) * Math.cos(phi) * (dR + 0.08), Math.sin(phi) * dR * rise, Math.cos(a) * Math.cos(phi) * (dR + 0.08)));
    }
    b.detail.geometry(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.16, 5), m(x, shell0, zc), shade(stone, 1.08));
    // Three rows of little dormer windows between the ribs.
    for (const [phi, size] of [[0.25, 0.55], [0.55, 0.42], [0.85, 0.3]] as const) {
      const wa = a + Math.PI / 16;
      const p = phi * (Math.PI / 2) * 0.93;
      b.detail.geometry(new THREE.BoxGeometry(size, size * 0.9, 0.3), m(x + Math.sin(wa) * Math.cos(p) * (dR + 0.05), shell0 + Math.sin(p) * dR * rise, zc + Math.cos(wa) * Math.cos(p) * (dR + 0.05), wa, 1, 1, 1, -p * 0.6), shade(stone, 1.02));
    }
  }
  const lantern0 = shell0 + dR * rise * 0.99;
  b.detail.geometry(new THREE.CylinderGeometry(1.15, 1.25, 2.2, 16), m(x, lantern0 + 1.1, zc), stone);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.detail.geometry(new THREE.CylinderGeometry(0.08, 0.08, 1.9, 6), m(x + Math.sin(a) * 1.32, lantern0 + 1.1, zc + Math.cos(a) * 1.32), shade(stone, 1.08));
  }
  b.metal.geometry(new THREE.ConeGeometry(1.2, 1.8, 16), m(x, lantern0 + 2.2 + 0.9, zc), def.roof);
  b.metal.geometry(new THREE.SphereGeometry(0.42, 14, 10), m(x, lantern0 + 4.1, zc), GOLD);
  cross(b, x, lantern0 + 4.45, zc, 1.3);
  solid(out, x - dR, drum0, zc - dR, x + dR, shell0 + dR * rise * 0.8, zc + dR);
  // The two small domes (over the side chapels by the crossing).
  for (const c of [-1, 1]) {
    const cx = x + c * (arm + 3.5);
    const cz = zc + arm + 3.5;
    b.detail.geometry(new THREE.CylinderGeometry(2, 2, 1.4, 16), m(cx, T + bodyH * 0.92 + 0.7, cz), stone);
    b.metal.geometry(new THREE.SphereGeometry(2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), m(cx, T + bodyH * 0.92 + 1.4, cz, 0, 1, 1.35, 1), def.roof);
    b.detail.geometry(new THREE.CylinderGeometry(0.4, 0.45, 0.8, 8), m(cx, T + bodyH * 0.92 + 1.4 + 2.7 + 0.4, cz), stone);
    cross(b, cx, T + bodyH * 0.92 + 1.4 + 3.5, cz, 0.6);
  }

  // St Peter's Square: the obelisk, two fountains and the two curved colonnades.
  const pz = z + 24.5;
  b.detail.box(x - 1, T, pz - 1, x + 1, T + 1.4, pz + 1, shade(stone, 0.9));
  b.detail.geometry(new THREE.CylinderGeometry(0.42, 0.62, 6.5, 4, 1, false, Math.PI / 4), m(x, T + 1.4 + 3.25, pz), 0xd4c6a8);
  b.detail.geometry(new THREE.ConeGeometry(0.44, 0.7, 4, 1, false, Math.PI / 4), m(x, T + 1.4 + 6.5 + 0.35, pz), 0xd4c6a8);
  cross(b, x, T + 8.6, pz, 0.8);
  solid(out, x - 1, T, pz - 1, x + 1, T + 8.6, pz + 1);
  for (const c of [-1, 1]) {
    const fx = x + c * 6;
    b.detail.geometry(new THREE.CylinderGeometry(1.7, 1.8, 0.55, 24), m(fx, T + 0.28, pz), shade(stone, 0.95));
    b.detail.geometry(new THREE.CylinderGeometry(0.25, 0.35, 1.4, 10), m(fx, T + 0.7, pz), shade(stone, 0.95));
    b.detail.geometry(new THREE.SphereGeometry(0.8, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m(fx, T + 1.55, pz), shade(stone, 0.98));
    out.pools.push({ x: fx, y: T + 0.5, z: pz, radius: 1.55 });
    solid(out, fx - 1.8, T, pz - 1.8, fx + 1.8, T + 0.55, pz + 1.8);
    // Colonnade: two rows of columns along an arc, a roof band and statues on top.
    const R = 10.5;
    const a0 = 0.33 * Math.PI;
    const a1 = 0.67 * Math.PI;
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (a1 - a0);
      for (const rr of [R - 0.6, R + 0.6]) {
        const cx = x + c * rr * Math.sin(a);
        const cz = pz - rr * Math.cos(a);
        b.detail.geometry(new THREE.CylinderGeometry(0.22, 0.25, 3.6, 10), m(cx, T + 1.8, cz), shade(stone, 1.06));
      }
      if (i < n) {
        const am = a0 + ((i + 0.5) / n) * (a1 - a0);
        const seg = R * ((a1 - a0) / n) + 0.06;
        const cx = x + c * R * Math.sin(am);
        const cz = pz - R * Math.cos(am);
        const ry = c * (Math.PI / 2 - am) + (c < 0 ? 0 : 0);
        b.detail.geometry(new THREE.BoxGeometry(seg, 0.7, 2.0), m(cx, T + 3.95, cz, Math.atan2(-(c * R * Math.cos(am)), -(R * Math.sin(am))) + Math.PI / 2), shade(stone, 1.05));
        b.roofTiles.geometry(new THREE.BoxGeometry(seg, 0.18, 2.1), m(cx, T + 4.38, cz, Math.atan2(-(c * R * Math.cos(am)), -(R * Math.sin(am))) + Math.PI / 2), def.roof);
        if (i % 2 === 0) figure(b.detail, cx, T + 4.47, cz, 1.1, Math.PI + c * (am - Math.PI / 2), 0xf2ecdf);
        void ry;
      }
    }
    // Physics: the colonnade as a few boxes along the arc.
    for (let i = 0; i < 3; i++) {
      const am = a0 + ((i + 0.5) / 3) * (a1 - a0);
      const cx = x + c * R * Math.sin(am);
      const cz = pz - R * Math.cos(am);
      solid(out, cx - 1, T, cz - 1, cx + 1, T + 4.5, cz + 1);
    }
  }
  nameStone(b, out, def, x + 13, z + 30.2);
  lookers(out, x, zf + 3);
}

// ---- St John Lateran -----------------------------------------------------------------------

function earlyBasilica(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, def: ChurchDef): void {
  const s = def.scale;
  const x = k.x;
  const T = TOP;
  const stone = def.stone;
  const zf = k.z + FRONT.earlyBasilica;
  const zb = zf - def.real.length * s;
  const Wt = def.real.width * s;
  const fH = def.real.nave * s;
  const nW = 10;
  const naveH = fH * 0.98;
  const aisleH = naveH * 0.62;
  const zt = zb + 10;
  const tH = 4;
  const z0 = zf - 3.2; // the front is a deep screen with the portico behind its openings

  // Body: nave, double aisles, transept and apse.
  facadeBox(b.facade, x - Wt / 2, zt + tH, x + Wt / 2, z0, T, T + aisleH, FacadeStyle.Blank, stone);
  facadeBox(b.facade, x - nW / 2, zt + tH, x + nW / 2, z0, T + aisleH, T + naveH, FacadeStyle.Blank, stone);
  facadeBox(b.facade, x - Wt / 2 - 1.6, zt - tH, x + Wt / 2 + 1.6, zt + tH, T, T + naveH, FacadeStyle.Blank, stone);
  b.detail.geometry(new THREE.CylinderGeometry(5, 5, naveH * 0.9, 16, 1, false, Math.PI / 2, Math.PI), m(x, T + naveH * 0.45, zt - tH), stone);
  b.roofTiles.geometry(new THREE.ConeGeometry(5.3, 2, 16, 1, true, Math.PI / 2, Math.PI), m(x, T + naveH * 0.9 + 1, zt - tH), def.roof);
  solid(out, x - Wt / 2, T, zt + tH, x + Wt / 2, T + aisleH, z0);
  solid(out, x - nW / 2, T, zt + tH, x + nW / 2, T + naveH + 2.2, z0);
  solid(out, x - Wt / 2 - 1.6, T, zt - tH, x + Wt / 2 + 1.6, T + naveH + 2.2, zt + tH);
  solid(out, x - 4, T, zb + 1, x + 4, T + naveH * 0.9, zt - tH);
  gableZ(b.roofTiles, x - nW / 2 - 0.4, x + nW / 2 + 0.4, zt + tH, z0, T + naveH, T + naveH + 2.2, def.roof);
  gableX(b.roofTiles, x - Wt / 2 - 2, x + Wt / 2 + 2, zt - tH - 0.4, zt + tH + 0.4, T + naveH, T + naveH + 2.2, def.roof);
  for (const side of [-1, 1] as const) {
    gableWallX(b.detail, x + side * (Wt / 2 + 1.6), zt - tH, zt + tH, T + naveH, T + naveH + 2.2, stone, side);
    const xo = x + side * (Wt / 2 + 0.3);
    const xi = x + side * (nW / 2);
    // (Counter-clockwise from above, or the roof is only visible from inside.)
    const q = side > 0
      ? [[xo, T + aisleH, z0], [xo, T + aisleH, zt + tH], [xi, T + aisleH + 1.6, zt + tH], [xi, T + aisleH + 1.6, z0]]
      : [[xo, T + aisleH, zt + tH], [xo, T + aisleH, z0], [xi, T + aisleH + 1.6, z0], [xi, T + aisleH + 1.6, zt + tH]];
    b.roofTiles.quad(q[0] as [number, number, number], q[1] as [number, number, number], q[2] as [number, number, number], q[3] as [number, number, number], [[0, 0], [8, 0], [8, 1.2], [0, 1.2]], def.roof);
    // Borromini's oval clerestory windows and round-headed aisle windows.
    const n = 7;
    for (let i = 0; i < n; i++) {
      const zc = zt + tH + ((i + 0.5) / n) * (z0 - zt - tH);
      const ry = side < 0 ? -Math.PI / 2 : Math.PI / 2;
      b.metal.geometry(new THREE.CircleGeometry(0.9, 20).scale(1, 0.7, 1), m(x + side * (nW / 2 + 0.03), T + aisleH + 1.6 + (naveH - aisleH - 1.6) / 2, zc, ry), GLASS);
      b.detail.geometry(new THREE.TorusGeometry(0.95, 0.1, 6, 22).scale(1, 0.72, 1), m(x + side * (nW / 2 + 0.06), T + aisleH + 1.6 + (naveH - aisleH - 1.6) / 2, zc, ry), shade(stone, 1.05));
      windowOn(b, x + side * (Wt / 2 + 0.01), T + 2, zc, ry, 1.1, aisleH - 3.4, stone, true);
    }
  }
  cross(b, x, T + naveH + 2.2, zt - tH * 0.2, 1);

  // The two old bell towers beside the north transept (−X).
  for (const dz of [-3.2, 3.2]) {
    const bx = x - Wt / 2 - 3.4;
    const bz = zt + dz;
    facadeBox(b.facade, bx - 1.2, bz - 1.2, bx + 1.2, bz + 1.2, T, T + naveH + 5, FacadeStyle.Blank, shade(stone, 0.92));
    solid(out, bx - 1.2, T, bz - 1.2, bx + 1.2, T + naveH + 5, bz + 1.2);
    for (const f of [0.55, 0.72, 0.88]) {
      for (const [wx, wz, ry] of [[bx, bz + 1.21, 0], [bx, bz - 1.21, Math.PI], [bx - 1.21, bz, -Math.PI / 2], [bx + 1.21, bz, Math.PI / 2]] as const) {
        windowOn(b, wx, T + (naveH + 5) * f, wz, ry, 0.6, 1.3, shade(stone, 0.92), true);
      }
    }
    b.roofTiles.geometry(new THREE.ConeGeometry(1.75, 2.6, 4, 1, false, Math.PI / 4), m(bx, T + naveH + 5 + 1.3, bz), def.roof);
    cross(b, bx, T + naveH + 7.6, bz, 0.6);
  }

  // Galilei's front: a giant order of columns and pilasters, two storeys of openings, the pediment and fifteen statues.
  const fw = Wt + 0.8;
  facadeBox(b.facade, x - fw / 2, z0, x + fw / 2, zf, T, T + fH, FacadeStyle.Blank, stone);
  solid(out, x - fw / 2, T, z0, x + fw / 2, T + fH, zf - 0.2);
  for (let st = 0; st < 2; st++) b.detail.box(x - fw / 2, T, zf, x + fw / 2, T + 0.25 * (2 - st), zf + 0.9 * (st + 1), shade(stone, 0.95));
  const bays = [-2, -1, 0, 1, 2];
  const bw = fw / 5;
  for (const i of bays) {
    const bx = x + i * bw;
    // Lower openings (the portico) and upper ones (the Benediction Loggia): dark, round-headed.
    b.detail.geometry(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(bw * 0.55, fH * 0.36))), m(bx, T + 0.5, zf + 0.02), 0x2a2622);
    b.detail.geometry(new THREE.ShapeGeometry(new THREE.Shape(roundArchPoints(bw * 0.5, fH * 0.28))), m(bx, T + fH * 0.5, zf + 0.02), 0x2a2622);
    b.detail.box(bx - bw * 0.3, T + fH * 0.5 - 0.1, zf, bx + bw * 0.3, T + fH * 0.5 + 0.55, zf + 0.6, shade(stone, 1.04));
  }
  for (let c = 0; c <= 5; c++) {
    const cx = x - fw / 2 + c * bw;
    const inner = c > 0 && c < 5;
    if (inner) b.detail.geometry(new THREE.CylinderGeometry(0.5, 0.55, fH * 0.86, 16), m(cx, T + 0.5 + fH * 0.43, zf + 0.6), shade(stone, 1.06));
    else b.detail.box(cx - 0.55, T, zf, cx + 0.55, T + fH * 0.9, zf + 0.5, shade(stone, 1.05));
  }
  b.detail.box(x - fw / 2 - 0.2, T + fH * 0.9, zf - 0.2, x + fw / 2 + 0.2, T + fH, zf + 1.2, shade(stone, 1.07));
  // Balustrade on top.
  const by = T + fH;
  b.detail.box(x - fw / 2, by, zf - 0.6, x + fw / 2, by + 0.25, zf + 0.6, shade(stone, 1.05));
  for (let i = 0; i < 46; i++) b.detail.geometry(new THREE.CylinderGeometry(0.08, 0.1, 0.65, 6), m(x - fw / 2 + 0.3 + i * ((fw - 0.6) / 45), by + 0.55, zf + 0.3), shade(stone, 1.05));
  b.detail.box(x - fw / 2, by + 0.85, zf - 0.6, x + fw / 2, by + 1.0, zf + 0.6, shade(stone, 1.05));
  // The pediment over the middle bay, with Christ on top.
  b.detail.tri([x - bw * 0.8, by + 1, zf + 1.2], [x + bw * 0.8, by + 1, zf + 1.2], [x, by + 3.2, zf + 1.2], [[0, 0], [1, 0], [0.5, 1]], shade(stone, 1.07));
  b.detail.box(x - bw * 0.8, by, zf + 0.6, x + bw * 0.8, by + 1, zf + 1.2, shade(stone, 1.07));
  const statue = 3.1;
  figure(b.detail, x, by + 3.2, zf + 0.6, statue, 0, 0xf4eee2, true);
  // Fourteen more: the two Johns and twelve Doctors of the Church, along the balustrade.
  for (let i = 0; i < 14; i++) {
    const side = i < 7 ? -1 : 1;
    const j = i % 7;
    const sx = x + side * (bw * 0.95 + j * ((fw / 2 - bw * 0.95 - 0.6) / 6));
    figure(b.detail, sx, by + 1, zf + 0.1, statue * 0.92, 0, 0xf4eee2, j === 0);
  }
  // The Lateran obelisk (the tallest in Rome) at the front corner.
  const ox = x - 21;
  const oz = k.z + 23;
  b.detail.box(ox - 1.1, T, oz - 1.1, ox + 1.1, T + 1.8, oz + 1.1, shade(stone, 0.9));
  b.detail.geometry(new THREE.CylinderGeometry(0.45, 0.7, 11, 4, 1, false, Math.PI / 4), m(ox, T + 1.8 + 5.5, oz), 0xc9a27a);
  b.detail.geometry(new THREE.ConeGeometry(0.5, 0.8, 4, 1, false, Math.PI / 4), m(ox, T + 1.8 + 11.4, oz), 0xc9a27a);
  cross(b, ox, T + 13.6, oz, 0.9);
  solid(out, ox - 1.1, T, oz - 1.1, ox + 1.1, T + 13.6, oz + 1.1);
  nameStone(b, out, def, x + fw / 2 - 2, k.z + 30.4);
  lookers(out, x, zf + 1);
}

/** Build the church standing on this landmark block. */
export function buildChurch(id: ChurchId, b: SectorBuilders, block: CityBlock, out: LandmarkOutput): void {
  const def = CHURCHES.find((c) => c.id === id);
  if (!def) return;
  if (def.style === 'gothic') gothic(b, block, out, def);
  else if (def.style === 'domeBasilica') domeBasilica(b, block, out, def);
  else earlyBasilica(b, block, out, def);
}
