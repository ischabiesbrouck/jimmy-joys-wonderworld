import * as THREE from 'three';
import type { TownLandmarkId } from '../../config/city';
import { type SectorBuilders, facadeBox, gableRoof } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { IN, type LandmarkOutput, TOP, at, poiRing, solid } from './LandmarkKit';

const BRIGHT = [0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f, 0xb07bff, 0xff9f43, 0xff7eb6];

/** Esdoorndorp: a giant tree with a treehouse, a rope ladder, a rope bridge to a lookout and a swing. */
function treehouse(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  b.detail.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0x6fae4a);
  out.props.add('town.tree.giant', x, TOP, z, 0);
  solid(out, x - 1.6, TOP, z - 1.6, x + 1.6, TOP + 14, z + 1.6);
  // The treehouse on a deck, with a red roof.
  const y = TOP + 8;
  b.detail.box(x - 4, y - 0.3, z - 4, x + 4, y, z + 4, 0x8a5a36);
  solid(out, x - 4, y - 0.3, z - 4, x + 4, y, z + 4);
  b.detail.box(x - 2.5, y, z - 2.5, x + 2.5, y + 2.6, z + 1.5, 0xb5835a);
  solid(out, x - 2.5, y, z - 2.5, x + 2.5, y + 2.6, z - 2.2);
  gableRoof(b, x - 2.5, z - 2.5, x + 2.5, z + 1.5, y + 2.6, true, 0xc8463c, 0xb5835a);
  for (const [px, pz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]] as const) b.detail.box(x + px - 0.1, y, z + pz - 0.1, x + px + 0.1, y + 1, z + pz + 0.1, 0x8a5a36);
  // Rope ladder down to the ground (a climbable wall of rungs) and a slide on the other side.
  for (let r = 0; r < 14; r++) b.detail.box(x + 3.2, TOP + r * 0.6, z + 4.2, x + 4.2, TOP + r * 0.6 + 0.08, z + 4.3, 0xd8b48a);
  for (const dx of [3.2, 4.2]) b.detail.box(x + dx - 0.03, TOP, z + 4.22, x + dx + 0.03, y, z + 4.28, 0xc8a070);
  // Steps up the trunk (a spiral of planks you can climb).
  for (let s = 0; s < 22; s++) {
    const a = s * 0.55;
    const sx = x + Math.cos(a) * 2.6;
    const sz = z + Math.sin(a) * 2.6;
    const sy = TOP + 0.35 + s * 0.35;
    b.detail.box(sx - 0.55, sy - 0.12, sz - 0.55, sx + 0.55, sy, sz + 0.55, 0xa8744a);
    solid(out, sx - 0.55, sy - 0.12, sz - 0.55, sx + 0.55, sy, sz + 0.55);
  }
  // A swing on the big branch.
  for (const dx of [-6.2, -4.8]) b.metal.geometry(new THREE.CylinderGeometry(0.02, 0.02, 5.2, 4), at(x + dx, TOP + 3.4, z + 6.1), 0xc8a070);
  b.detail.box(x - 6.4, TOP + 0.75, z + 5.9, x - 4.6, TOP + 0.85, z + 6.3, 0xff5a4f);
  out.signs.push({ text: 'signTreehouse', x, y: TOP + 3, z: z + 9, rotY: 0, width: 6, background: '#6e4b33', foreground: '#ffffff' });
  b.detail.box(x - 0.08, TOP, z + 8.9, x + 0.08, TOP + 2.4, z + 9, 0x6e4b33);
  poiRing(out, 'look', x, TOP, z, 9, 6);
}

/** Duindorp: a colorful bazaar of market stalls under striped awnings round a little well. */
function bazaar(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  b.concrete.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0xe8c8a0);
  let n = 0;
  for (const [cx, cz, rot] of [[-12, -12, 0], [0, -14, 0], [12, -12, 0], [-14, 0, 1], [14, 0, 1], [-12, 12, 0], [12, 12, 0]] as const) {
    const w = rot ? 3 : 5;
    const d = rot ? 5 : 3;
    const color = BRIGHT[n++ % BRIGHT.length] ?? 0xff5a4f;
    b.detail.box(x + cx - w / 2, TOP, z + cz - d / 2, x + cx + w / 2, TOP + 1, z + cz + d / 2, 0xb5835a);
    solid(out, x + cx - w / 2, TOP, z + cz - d / 2, x + cx + w / 2, TOP + 1, z + cz + d / 2);
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.detail.box(x + cx + px * (w / 2 - 0.1) - 0.06, TOP, z + cz + pz * (d / 2 - 0.1) - 0.06, x + cx + px * (w / 2 - 0.1) + 0.06, TOP + 2.6, z + cz + pz * (d / 2 - 0.1) + 0.06, 0x6e4b33);
    // Striped awning.
    for (let s = 0; s < 5; s++) {
      const u = -0.5 + s / 5;
      const stripe = s % 2 === 0 ? color : 0xf8f8f6;
      if (rot) b.detail.box(x + cx - w / 2 - 0.2, TOP + 2.6, z + cz + u * d, x + cx + w / 2 + 0.2, TOP + 2.75, z + cz + (u + 0.2) * d, stripe);
      else b.detail.box(x + cx + u * w, TOP + 2.6, z + cz - d / 2 - 0.2, x + cx + (u + 0.2) * w, TOP + 2.75, z + cz + d / 2 + 0.2, stripe);
    }
    // Goods: pots, rugs, fruit.
    for (let g = 0; g < 4; g++) b.detail.geometry(new THREE.SphereGeometry(0.25, 8, 6), at(x + cx + (rot ? 0 : -1.5 + g), TOP + 1.2, z + cz + (rot ? -1.5 + g : 0)), BRIGHT[(n + g) % BRIGHT.length] ?? 0xffd23f);
    out.pois({ kind: 'shop', x: x + cx + (rot ? -Math.sign(cx) * 2.6 : 0), y: TOP, z: z + cz + (rot ? 0 : -Math.sign(cz) * 2.4), facing: rot ? (cx > 0 ? Math.PI / 2 : -Math.PI / 2) : cz > 0 ? 0 : Math.PI });
  }
  // A well in the middle with a little roof.
  b.detail.geometry(new THREE.CylinderGeometry(1.4, 1.5, 1, 16), at(x, TOP + 0.5, z), 0xd8a878);
  solid(out, x - 1.4, TOP, z - 1.4, x + 1.4, TOP + 1, z + 1.4);
  for (const dx of [-1.2, 1.2]) b.detail.box(x + dx - 0.08, TOP + 1, z - 0.08, x + dx + 0.08, TOP + 2.6, z + 0.08, 0x6e4b33);
  gableRoof(b, x - 1.6, z - 1.2, x + 1.6, z + 1.2, TOP + 2.6, true, 0xc8463c, 0xd8a878);
  for (let p = 0; p < 4; p++) out.props.add('city.cactus', x + (p < 2 ? -22 : 22), TOP, z + (p % 2 ? -22 : 22), p, 1.1);
  out.signs.push({ text: 'signBazaar', x, y: TOP + 4.2, z: z + 18, rotY: 0, width: 8, background: '#d8a040', foreground: '#ffffff' });
  for (const dx of [-4.2, 4.2]) b.detail.box(x + dx - 0.12, TOP, z + 17.9, x + dx + 0.12, TOP + 4.6, z + 18.1, 0x6e4b33);
  poiRing(out, 'look', x, TOP, z, 4, 5);
}

/** Zeedorp: a fair by the sea: a big Ferris wheel, a carousel, a candy-floss stand and flags. */
function fair(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  b.concrete.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0xd8d0c0);
  // The Ferris wheel (facing the street, +Z).
  const wx = x - 8;
  const wz = z - 6;
  const hub = TOP + 15;
  for (const s of [-1, 1]) {
    b.metal.geometry(new THREE.CylinderGeometry(0.2, 0.3, 16, 8).rotateZ(s * 0.25), at(wx + s * 2, TOP + 7.6, wz - 1.2), 0xf4f4f0);
    b.metal.geometry(new THREE.CylinderGeometry(0.2, 0.3, 16, 8).rotateZ(s * 0.25), at(wx + s * 2, TOP + 7.6, wz + 1.2), 0xf4f4f0);
  }
  solid(out, wx - 4.5, TOP, wz - 1.6, wx + 4.5, TOP + 1, wz + 1.6);
  b.metal.geometry(new THREE.TorusGeometry(12, 0.25, 8, 48), at(wx, hub, wz), 0xff5a4f);
  b.metal.geometry(new THREE.TorusGeometry(11.6, 0.12, 6, 48), at(wx, hub, wz + 0.8), 0xffd23f);
  for (let s = 0; s < 12; s++) {
    const a = (s / 12) * Math.PI * 2;
    // A cylinder turned by `a` about Z points along (−sin a, cos a): spoke and gondola on the same line.
    b.metal.geometry(new THREE.CylinderGeometry(0.08, 0.08, 12, 5).rotateZ(a), at(wx - Math.sin(a) * 6, hub + Math.cos(a) * 6, wz), 0xf4f4f0);
    const gx = wx - Math.sin(a) * 12;
    const gy = hub + Math.cos(a) * 12 - 1.4;
    b.detail.box(gx - 0.9, gy - 0.6, wz - 0.8, gx + 0.9, gy + 0.8, wz + 0.8, BRIGHT[s % BRIGHT.length] ?? 0x3fa7ff);
  }
  // A carousel.
  const cx = x + 10;
  const cz = z + 6;
  b.detail.geometry(new THREE.CylinderGeometry(6, 6, 0.4, 24), at(cx, TOP + 0.2, cz), 0xf8f0d0);
  solid(out, cx - 4.2, TOP, cz - 4.2, cx + 4.2, TOP + 0.4, cz + 4.2);
  b.detail.geometry(new THREE.ConeGeometry(6.6, 3, 24), at(cx, TOP + 5.2, cz), 0xff7eb6);
  b.metal.geometry(new THREE.CylinderGeometry(0.4, 0.4, 4, 10), at(cx, TOP + 2.2, cz), 0xd8b050);
  for (let h = 0; h < 8; h++) {
    const a = (h / 8) * Math.PI * 2;
    const hx = cx + Math.cos(a) * 4.5;
    const hz = cz + Math.sin(a) * 4.5;
    b.metal.geometry(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 5), at(hx, TOP + 2.1, hz), 0xd8b050);
    b.detail.box(hx - 0.25, TOP + 1.2, hz - 0.6, hx + 0.25, TOP + 1.8, hz + 0.6, BRIGHT[h % BRIGHT.length] ?? 0xffffff);
  }
  // Candy floss stand and bunting.
  b.detail.box(x + 12, TOP, z - 14, x + 16, TOP + 1.1, z - 12, 0xff7eb6);
  solid(out, x + 12, TOP, z - 14, x + 16, TOP + 1.1, z - 12);
  b.detail.geometry(new THREE.SphereGeometry(0.4, 10, 8), at(x + 13, TOP + 1.6, z - 13), 0xffc0e0);
  for (let f = 0; f < 20; f++) b.detail.geometry(new THREE.ConeGeometry(0.3, 0.5, 3).rotateX(Math.PI), at(x - 20 + f * 2, TOP + 5, z + 18), BRIGHT[f % BRIGHT.length] ?? 0xffd23f);
  for (let p = 0; p < 4; p++) out.props.add('city.palm', x + (p < 2 ? -24 : 24), TOP, z + (p % 2 ? -24 : 24), p, 1);
  out.signs.push({ text: 'signFair', x, y: TOP + 4, z: z + 22, rotY: 0, width: 8, background: '#ff5a4f', foreground: '#ffffff' });
  for (const dx of [-4.2, 4.2]) b.metal.box(x + dx - 0.12, TOP, z + 21.9, x + dx + 0.12, TOP + 4.4, z + 22.1, 0xf4f4f0);
  poiRing(out, 'look', cx, TOP, cz, 7.5, 6);
  out.pois({ kind: 'look', x: wx, y: TOP, z: wz + 5, facing: Math.PI });
}

/** Dennendorp: a small stone castle with four towers, battlements, a gate and flags. */
function castle(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  b.detail.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0x6fae4a);
  const s = 13;
  const h = 8;
  const stone = 0x9a968c;
  // Walls with a gate gap on the front (+Z).
  facadeBox(b.facade, x - s, z - s, x + s, z - s + 1.2, TOP, TOP + h, FacadeStyle.Brick, stone);
  facadeBox(b.facade, x - s, z - s, x - s + 1.2, z + s, TOP, TOP + h, FacadeStyle.Brick, stone);
  facadeBox(b.facade, x + s - 1.2, z - s, x + s, z + s, TOP, TOP + h, FacadeStyle.Brick, stone);
  facadeBox(b.facade, x - s, z + s - 1.2, x - 2.5, z + s, TOP, TOP + h, FacadeStyle.Brick, stone);
  facadeBox(b.facade, x + 2.5, z + s - 1.2, x + s, z + s, TOP, TOP + h, FacadeStyle.Brick, stone);
  b.detail.box(x - 2.5, TOP + 4, z + s - 1.2, x + 2.5, TOP + h, z + s, stone);
  solid(out, x - s, TOP, z - s, x + s, TOP + h, z - s + 1.2);
  solid(out, x - s, TOP, z - s, x - s + 1.2, TOP + h, z + s);
  solid(out, x + s - 1.2, TOP, z - s, x + s, TOP + h, z + s);
  solid(out, x - s, TOP, z + s - 1.2, x - 2.5, TOP + h, z + s);
  solid(out, x + 2.5, TOP, z + s - 1.2, x + s, TOP + h, z + s);
  // Battlements along the top.
  for (let u = -s; u < s; u += 1.6) {
    b.detail.box(x + u, TOP + h, z - s, x + u + 0.8, TOP + h + 0.8, z - s + 1.2, stone);
    b.detail.box(x - s, TOP + h, z + u, x - s + 1.2, TOP + h + 0.8, z + u + 0.8, stone);
    b.detail.box(x + s - 1.2, TOP + h, z + u, x + s, TOP + h + 0.8, z + u + 0.8, stone);
  }
  // Four round towers with pointy blue roofs and flags.
  for (const [tx, tz] of [[-s, -s], [s, -s], [-s, s], [s, s]] as const) {
    b.detail.geometry(new THREE.CylinderGeometry(2.6, 2.8, h + 4, 16), at(x + tx, TOP + (h + 4) / 2, z + tz), stone);
    solid(out, x + tx - 2.6, TOP, z + tz - 2.6, x + tx + 2.6, TOP + h + 4, z + tz + 2.6);
    b.roofTiles.geometry(new THREE.ConeGeometry(3.2, 4.5, 16), at(x + tx, TOP + h + 6.25, z + tz), 0x2f4a8f);
    b.metal.geometry(new THREE.CylinderGeometry(0.05, 0.05, 2.5, 5), at(x + tx, TOP + h + 9.5, z + tz), 0x5a626c);
    b.detail.box(x + tx, TOP + h + 9.8, z + tz - 0.02, x + tx + 1.4, TOP + h + 10.6, z + tz + 0.02, tx < 0 ? 0xd8322a : 0xffd23f);
  }
  // The keep in the middle.
  facadeBox(b.facade, x - 5, z - 6, x + 5, z + 2, TOP, TOP + 12, FacadeStyle.Brick, 0x8a867c);
  gableRoof(b, x - 5, z - 6, x + 5, z + 2, TOP + 12, true, 0x2f4a8f, 0x8a867c);
  solid(out, x - 5, TOP, z - 6, x + 5, TOP + 12, z + 2);
  b.detail.box(x - 1, TOP, z + 2, x + 1, TOP + 2.6, z + 2.1, 0x6e4b33);
  out.signs.push({ text: 'signCastle', x, y: TOP + 6, z: z + s + 0.08, rotY: 0, width: 6, background: '#2f4a8f', foreground: '#ffd23f' });
  poiRing(out, 'look', x, TOP, z + 6, 5, 5);
  out.pois({ kind: 'look', x, y: TOP, z: z + s + 5, facing: Math.PI });
}

/** Cactusdorp: a wild-west saloon with swing doors, a porch, a water tower, a windmill and hitching posts. */
function saloon(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  b.concrete.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0xd8b890);
  const wood = 0xa87a50;
  // The saloon: two storeys, a tall false front, a balcony and a porch.
  facadeBox(b.facade, x - 9, z - 6, x + 9, z + 6, TOP, TOP + 7.5, FacadeStyle.Siding, wood);
  b.roofFlat.box(x - 9.2, TOP + 7.5, z - 6.2, x + 9.2, TOP + 7.8, z + 6.2, 0x6a4a34);
  b.detail.box(x - 9.4, TOP + 7.5, z + 6, x + 9.4, TOP + 10.5, z + 6.25, wood);
  solid(out, x - 9, TOP, z - 6, x + 9, TOP + 7.8, z + 6);
  b.detail.box(x - 9, TOP + 3.4, z + 6, x + 9, TOP + 3.6, z + 9, 0x8a5a3a);
  for (let px = -8.5; px <= 8.5; px += 3.4) b.detail.box(x + px - 0.12, TOP, z + 8.8, x + px + 0.12, TOP + 3.4, z + 9, 0x6e4b33);
  b.detail.box(x - 9, TOP + 3.6, z + 8.9, x + 9, TOP + 4.6, z + 9, 0x6e4b33);
  // Swing doors.
  for (const dx of [-0.7, 0.7]) b.detail.box(x + dx - 0.6, TOP + 0.6, z + 6.05, x + dx + 0.6, TOP + 1.8, z + 6.12, 0xc8a070);
  out.signs.push({ text: 'signSaloon', x, y: TOP + 9, z: z + 6.3, rotY: 0, width: 10, background: '#6a2a1a', foreground: '#ffd23f' });
  // Hitching posts and a water trough.
  for (const dx of [-6, 6]) {
    b.detail.box(x + dx - 1.5, TOP + 0.9, z + 11, x + dx + 1.5, TOP + 1.0, z + 11.15, 0x6e4b33);
    for (const e of [-1.5, 1.5]) b.detail.box(x + dx + e - 0.08, TOP, z + 11, x + dx + e + 0.08, TOP + 1, z + 11.15, 0x6e4b33);
  }
  b.detail.box(x - 2, TOP, z + 12, x + 2, TOP + 0.6, z + 12.8, 0x8a5a3a);
  // Water tower on stilts.
  const tx = x - 16;
  const tz = z - 14;
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) b.detail.box(tx + dx - 0.15, TOP, tz + dz - 0.15, tx + dx + 0.15, TOP + 9, tz + dz + 0.15, 0x6e4b33);
  b.detail.geometry(new THREE.CylinderGeometry(3, 3, 4, 16), at(tx, TOP + 11, tz), 0x8a6a44);
  b.roofTiles.geometry(new THREE.ConeGeometry(3.4, 1.6, 16), at(tx, TOP + 13.8, tz), 0x5a3a24);
  solid(out, tx - 2.2, TOP, tz - 2.2, tx + 2.2, TOP + 13, tz + 2.2);
  // A windmill pump.
  const mx = x + 16;
  const mz = z - 12;
  b.metal.geometry(new THREE.CylinderGeometry(0.3, 1.4, 11, 4), at(mx, TOP + 5.5, mz), 0x8a8f96);
  for (let v = 0; v < 12; v++) {
    const a = (v / 12) * Math.PI * 2;
    b.metal.box(mx + Math.cos(a) * 1.4 - 0.12, TOP + 11 + Math.sin(a) * 1.4 - 0.12, mz + 0.4, mx + Math.cos(a) * 1.4 + 0.12, TOP + 11 + Math.sin(a) * 1.4 + 0.12, mz + 0.45, 0xd8dde3);
  }
  for (let p = 0; p < 5; p++) out.props.add('city.cactus', x - 24 + p * 12, TOP, z + 22, p, 1.2);
  out.pois({ kind: 'look', x, y: TOP, z: z + 14, facing: Math.PI });
  out.pois({ kind: 'look', x: x - 5, y: TOP, z: z + 13, facing: Math.PI });
  out.pois({ kind: 'shop', x: x + 3, y: TOP, z: z + 7.4, facing: Math.PI });
}

/** Weidebeek: a farm with a big red barn, a silo, fenced fields, cows, sheep, a tractor and haybales. */
function farm(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  b.detail.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0x7fbf4a);
  // The barn.
  facadeBox(b.facade, x - 18, z - 18, x - 4, z - 6, TOP, TOP + 6, FacadeStyle.Siding, 0xb8322a);
  gableRoof(b, x - 18, z - 18, x - 4, z - 6, TOP + 6, true, 0x3a3f45, 0xb8322a);
  solid(out, x - 18, TOP, z - 18, x - 4, TOP + 6, z - 6);
  b.detail.box(x - 13, TOP, z - 5.95, x - 9, TOP + 4, z - 5.9, 0xf4f4f0);
  b.detail.box(x - 12.8, TOP + 0.2, z - 5.9, x - 9.2, TOP + 3.8, z - 5.85, 0xb8322a);
  // The silo.
  b.detail.geometry(new THREE.CylinderGeometry(2.6, 2.6, 13, 16), at(x - 1, TOP + 6.5, z - 14), 0xd8dde3);
  b.roofTiles.geometry(new THREE.SphereGeometry(2.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), at(x - 1, TOP + 13, z - 14), 0x8a8f96);
  solid(out, x - 3.6, TOP, z - 16.6, x + 1.6, TOP + 13, z - 11.4);
  // Fenced pasture.
  const fx0 = x + 2;
  const fx1 = x + IN - 2;
  const fz0 = z - 4;
  const fz1 = z + IN - 4;
  for (let fx = fx0; fx <= fx1; fx += 2) {
    for (const fz of [fz0, fz1]) b.detail.box(fx - 0.06, TOP, fz - 0.06, fx + 0.06, TOP + 1.1, fz + 0.06, 0xf4f4f0);
  }
  for (let fz = fz0; fz <= fz1; fz += 2) {
    for (const fx of [fx0, fx1]) b.detail.box(fx - 0.06, TOP, fz - 0.06, fx + 0.06, TOP + 1.1, fz + 0.06, 0xf4f4f0);
  }
  for (const y of [0.5, 0.95]) {
    for (const fz of [fz0, fz1]) b.detail.box(fx0, TOP + y, fz - 0.03, fx1, TOP + y + 0.08, fz + 0.03, 0xf4f4f0);
    for (const fx of [fx0, fx1]) b.detail.box(fx - 0.03, TOP + y, fz0, fx + 0.03, TOP + y + 0.08, fz1, 0xf4f4f0);
  }
  for (const [ax, az, bx2, bz2] of [[fx0, fz0, fx1, fz0], [fx0, fz1, fx1, fz1], [fx0, fz0, fx0, fz1], [fx1, fz0, fx1, fz1]] as const) solid(out, Math.min(ax, bx2) - 0.05, TOP, Math.min(az, bz2) - 0.05, Math.max(ax, bx2) + 0.05, TOP + 1.1, Math.max(az, bz2) + 0.05);
  // Cows (black and white) and sheep (fluffy white) grazing.
  for (let c = 0; c < 5; c++) {
    const cx = fx0 + 4 + (c % 3) * 7;
    const cz = fz0 + 5 + Math.floor(c / 3) * 9;
    b.detail.box(cx - 0.5, TOP + 0.6, cz - 1, cx + 0.5, TOP + 1.4, cz + 1, 0xf4f4f0);
    b.detail.box(cx - 0.52, TOP + 0.9, cz - 0.4, cx + 0.52, TOP + 1.3, cz + 0.2, 0x1c1c1c);
    b.detail.box(cx - 0.3, TOP + 1.1, cz + 1, cx + 0.3, TOP + 1.6, cz + 1.6, 0xf4f4f0);
    for (const [lx, lz] of [[-0.35, -0.8], [0.35, -0.8], [-0.35, 0.8], [0.35, 0.8]] as const) b.detail.box(cx + lx - 0.08, TOP, cz + lz - 0.08, cx + lx + 0.08, TOP + 0.6, cz + lz + 0.08, 0x1c1c1c);
  }
  for (let sh = 0; sh < 6; sh++) {
    const sx = fx0 + 3 + sh * 3.5;
    const sz = fz1 - 4 - (sh % 2) * 2;
    b.detail.geometry(new THREE.SphereGeometry(0.6, 10, 8).scale(1, 0.8, 1.3), at(sx, TOP + 0.75, sz), 0xf8f8f6);
    b.detail.geometry(new THREE.SphereGeometry(0.25, 8, 6), at(sx, TOP + 0.9, sz + 0.8), 0x2a2c30);
  }
  // A red tractor and haybales.
  b.metal.box(x - 14, TOP + 0.5, z + 4, x - 11, TOP + 1.6, z + 7, 0xd8322a);
  b.glass.box(x - 13.8, TOP + 1.6, z + 4.2, x - 11.2, TOP + 2.8, z + 5.6, 0xffffff);
  for (const [wx, wz, r] of [[-14.2, 4.6, 0.9], [-10.8, 4.6, 0.9], [-14.2, 6.6, 0.55], [-10.8, 6.6, 0.55]] as const) b.detail.geometry(new THREE.CylinderGeometry(r, r, 0.4, 14).rotateZ(Math.PI / 2), at(x + wx, TOP + r, z + wz), 0x1c1c1c);
  solid(out, x - 14.4, TOP, z + 3.8, x - 10.6, TOP + 2.8, z + 7.2);
  for (let h = 0; h < 6; h++) {
    b.detail.geometry(new THREE.CylinderGeometry(0.8, 0.8, 1.2, 14).rotateZ(Math.PI / 2), at(x - 18 + (h % 3) * 1.4, TOP + 0.8 + Math.floor(h / 3) * 1.5, z + 12), 0xe8c070);
  }
  solid(out, x - 19, TOP, z + 11.2, x - 14.4, TOP + 2.4, z + 12.8);
  out.signs.push({ text: 'signFarm', x: x - 11, y: TOP + 7.5, z: z - 5.85, rotY: 0, width: 6, background: '#f4f4f0', foreground: '#b8322a' });
  out.pois({ kind: 'look', x: fx0 - 1.5, y: TOP, z: (fz0 + fz1) / 2, facing: Math.PI / 2 });
  out.pois({ kind: 'look', x: (fx0 + fx1) / 2, y: TOP, z: fz0 - 1.5, facing: 0 });
  out.pois({ kind: 'look', x: x - 11, y: TOP, z: z - 2, facing: Math.PI });
}

const BUILDERS: Record<TownLandmarkId, (b: SectorBuilders, k: CityBlock, out: LandmarkOutput) => void> = { treehouse, bazaar, fair, castle, saloon, farm };

/** Build a town's special place. */
export function townSpecial(id: TownLandmarkId, b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  BUILDERS[id](b, k, out);
}
