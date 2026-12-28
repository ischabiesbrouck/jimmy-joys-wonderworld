import * as THREE from 'three';
import { CITY, type LandmarkId } from '../../config/city';
import { Random } from '../../core/Random';
import { type SectorBuilders, facadeBox } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { cornice, facadeWalls, rectPlan, roofGear, stonework } from './FacadeKit';
import { G, IN, type LandmarkOutput, TOP, at, poiRing, solid } from './LandmarkKit';
import { gravelPath, pondRim, secretStone } from './Parks';
import { garage, hospital, policeStation } from './ServiceBuildings';
import { portalTower } from './PortalTower';
import { homeHouse } from './HomeHouse';
import { wasteCenter } from './WasteCenter';
import { townSpecial } from './TownSpecials';
import { harbor } from './Waterfront';
import { buildChurch } from './Churches';

export type { LandmarkOutput, PoolSpec, SignSpec } from './LandmarkKit';
export { lighthouse } from './Waterfront';

function plaza(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  // Fountain: stone basin, water, two tiers and a spire.
  b.detail.geometry(new THREE.CylinderGeometry(7, 7.3, 0.8, 40, 1, true), at(x, TOP + 0.4, z), 0xa89f90);
  b.detail.geometry(new THREE.TorusGeometry(7.1, 0.35, 8, 48).rotateX(Math.PI / 2), at(x, TOP + 0.8, z), 0xbdb3a2);
  b.detail.geometry(new THREE.CylinderGeometry(1.2, 1.6, 2.4, 24), at(x, TOP + 1.2, z), 0xa89f90);
  b.detail.geometry(new THREE.CylinderGeometry(3, 2.4, 0.5, 32), at(x, TOP + 2.5, z), 0xbdb3a2);
  b.detail.geometry(new THREE.CylinderGeometry(0.5, 0.8, 2.2, 16), at(x, TOP + 3.8, z), 0xa89f90);
  b.detail.geometry(new THREE.SphereGeometry(0.7, 20, 12), at(x, TOP + 5.2, z), 0xe8c060);
  out.pools.push({ x, y: TOP + 0.6, z, radius: 6.8 }, { x, y: TOP + 2.7, z, radius: 2.7 });
  poiRing(out, 'fountain', x, TOP, z, 8.6, 10);
  solid(out, x - 7, TOP, z - 7, x + 7, TOP + 0.8, z + 7);
  // Welcome monument near the south edge of the plaza (sign faces the street).
  b.detail.box(x - 7, TOP, z + 26, x + 7, TOP + 1.6, z + 27.2, 0x9f978a);
  solid(out, x - 7, TOP, z + 26, x + 7, TOP + 1.6, z + 27.2);
  out.signs.push({ text: 'signCity', x, y: TOP + 0.85, z: z + 27.25, rotY: 0, width: 12, background: '#2f6fd6', foreground: '#ffffff' });
  // Planters with trees, benches facing the fountain.
  for (const [px, pz] of [[-16, -16], [16, -16], [-16, 16], [16, 16]] as const) {
    b.detail.box(x + px - 2, TOP, z + pz - 2, x + px + 2, TOP + 0.6, z + pz + 2, 0xbfb8aa);
    solid(out, x + px - 2, TOP, z + pz - 2, x + px + 2, TOP + 0.6, z + pz + 2);
    out.props.add('city.tree', x + px, TOP + 0.6, z + pz, px + pz, 1.25);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    out.props.add('city.bench', x + Math.cos(a) * 11, TOP, z + Math.sin(a) * 11, -a - Math.PI / 2);
  }
}

function museum(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const x0 = x - 22;
  const x1 = x + 22;
  const z0 = z - 18;
  const z1 = z + 8;
  const top = TOP + 9;
  facadeBox(b.facade, x0, z0, x1, z1, TOP, top, FacadeStyle.Ashlar, 0xf6eedc);
  stonework(b, rectPlan(x0, z0, x1, z1), TOP, top, { trim: 0xefe6d4, cornice: 0.8, pilasters: 4.4, skip: (px, pz) => pz > z1 - 1 && Math.abs(px - x) < 16.5 });
  b.roofFlat.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [[0, 0], [11, 0], [11, 6.5], [0, 6.5]], 0xffffff);
  solid(out, x0, TOP, z0, x1, top, z1);
  // Portico: steps, eight columns, entablature and pediment.
  for (let s = 0; s < 4; s++) b.detail.box(x - 16 + s * 0.4, TOP, z1 + 7 - s * 1.2, x + 16 - s * 0.4, TOP + 0.35 * (s + 1), z1, 0xe9e3d6);
  solid(out, x - 16, TOP, z1, x + 16, TOP + 1.4, z1 + 3.4);
  for (let c = 0; c < 8; c++) {
    const cx = x - 14 + c * 4;
    // Fluted shaft (alternating radius), a round base and a square capital.
    const shaft = new THREE.CylinderGeometry(0.62, 0.74, 7, 40);
    const pos = shaft.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i));
      const f = 1 - 0.035 * (1 + Math.cos(a * 20));
      pos.setX(i, pos.getX(i) * f);
      pos.setZ(i, pos.getZ(i) * f);
    }
    b.stone.geometry(shaft, at(cx, TOP + 1.4 + 3.75, z1 + 2.2), 0xf4efe4);
    b.stone.geometry(new THREE.CylinderGeometry(0.82, 0.92, 0.3, 24), at(cx, TOP + 1.5, z1 + 2.2), 0xefe8da);
    b.stone.geometry(new THREE.CylinderGeometry(0.88, 0.64, 0.3, 24), at(cx, TOP + 8.8, z1 + 2.2), 0xefe8da);
    b.stone.box(cx - 0.95, TOP + 8.9, z1 + 1.25, cx + 0.95, TOP + 9.05, z1 + 3.15, 0xefe8da, 1, true);
    solid(out, cx - 0.7, TOP, z1 + 1.5, cx + 0.7, top, z1 + 2.9);
  }
  b.detail.box(x - 16, top - 0.6, z1 + 0.5, x + 16, top + 0.8, z1 + 3.6, 0xefe8da);
  b.detail.tri([x - 16.5, top + 0.8, z1 + 3.6], [x + 16.5, top + 0.8, z1 + 3.6], [x, top + 5, z1 + 3.6], [[0, 0], [1, 0], [0.5, 1]], 0xefe8da);
  b.detail.quad([x + 16.5, top + 0.8, z1 + 3.6], [x + 16.5, top + 0.8, z1 + 0.5], [x, top + 5, z1 + 0.5], [x, top + 5, z1 + 3.6], [[0, 0], [1, 0], [1, 1], [0, 1]], 0x8b9aa0);
  b.detail.quad([x - 16.5, top + 0.8, z1 + 0.5], [x - 16.5, top + 0.8, z1 + 3.6], [x, top + 5, z1 + 3.6], [x, top + 5, z1 + 0.5], [[0, 0], [1, 0], [1, 1], [0, 1]], 0x8b9aa0);
  for (const px of [-8, 0, 8]) out.pois({ kind: 'look', x: x + px, y: TOP, z: z1 + 10, facing: Math.PI });
  out.signs.push({ text: 'signMuseum', x, y: top + 0.1, z: z1 + 3.65, rotY: 0, width: 10, background: '#efe8da', foreground: '#5a4a32' });
  // Copper dome on a drum.
  b.detail.geometry(new THREE.CylinderGeometry(8, 8, 3, 40), at(x, top + 1.5, z - 5), 0xefe8da);
  b.metal.geometry(new THREE.SphereGeometry(8, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), at(x, top + 3, z - 5), 0x6fae9c);
  b.metal.geometry(new THREE.ConeGeometry(0.6, 3, 12), at(x, top + 12, z - 5), 0xd8b04a);
}

function school(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, rng: Random): void {
  const { x, z } = k;
  const top = G + 3 * CITY.floorHeight;
  const wings: Array<[number, number, number, number]> = [
    [x - IN + 2, z - IN + 2, x + IN - 8, z - IN + 16],
    [x - IN + 2, z - IN + 16, x - IN + 16, z + 6],
  ];
  for (const [x0, z0, x1, z1] of wings) {
    facadeBox(b.facade, x0, z0, x1, z1, G, top, FacadeStyle.Stucco, 0xffe2a0);
    b.roofFlat.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [[0, 0], [8, 0], [8, 4], [0, 4]], 0xffffff);
    stonework(b, rectPlan(x0, z0, x1, z1), G, top, { trim: 0xf0e2c8, cornice: 0.55, quoins: true, ledges: [G + CITY.floorHeight, G + 2 * CITY.floorHeight] });
    b.detail.box(x0 - 0.02, top - 0.02, z0 - 0.02, x1 + 0.02, top + 0.02, z1 + 0.02, 0xd9774a);
    roofGear(b, x0 + 1, z0 + 1, x1 - 1, z1 - 1, top, new Random(Math.round(x1 - x0)), false);
    solid(out, x0, G, z0, x1, top, z1);
  }
  out.signs.push({ text: 'signSchool', x: x + 4, y: G + 5, z: z - IN + 16.05, rotY: 0, width: 9, background: '#d9774a', foreground: '#ffffff' });
  // Sports field with white lines and two goals.
  const fx = x + 8;
  const fz = z + 12;
  const line = (x0: number, z0: number, x1: number, z1: number): void =>
    b.markings.quad([x0, G + 0.05, z1], [x1, G + 0.05, z1], [x1, G + 0.05, z0], [x0, G + 0.05, z0], [[0, 0], [1, 0], [1, 1], [0, 1]], 0xf4f4f0);
  line(fx - 18, fz - 11, fx + 18, fz - 10.8);
  line(fx - 18, fz + 10.8, fx + 18, fz + 11);
  line(fx - 18, fz - 11, fx - 17.8, fz + 11);
  line(fx + 17.8, fz - 11, fx + 18, fz + 11);
  line(fx - 0.1, fz - 11, fx + 0.1, fz + 11);
  for (const gx of [fx - 18, fx + 18]) {
    b.metal.box(gx - 0.08, G, fz - 3, gx + 0.08, G + 2.2, fz - 2.84, 0xffffff);
    b.metal.box(gx - 0.08, G, fz + 2.84, gx + 0.08, G + 2.2, fz + 3, 0xffffff);
    b.metal.box(gx - 0.08, G + 2.1, fz - 3, gx + 0.08, G + 2.26, fz + 3, 0xffffff);
  }
  // Playground: a slide and a swing frame in bright colors.
  const px = x - 20;
  const pz = z + 20;
  b.detail.box(px - 1, G, pz - 1, px + 1, G + 2.4, pz + 1, 0x3d8fe0);
  b.detail.geometry(new THREE.BoxGeometry(1, 0.12, 4.5).rotateX(-0.5), at(px, G + 1.2, pz + 3), 0xf2c230);
  b.metal.box(px + 5, G, pz - 0.1, px + 5.15, G + 2.6, pz + 0.1, 0xe0463c);
  b.metal.box(px + 9, G, pz - 0.1, px + 9.15, G + 2.6, pz + 0.1, 0xe0463c);
  b.metal.box(px + 5, G + 2.5, pz - 0.1, px + 9.15, G + 2.65, pz + 0.1, 0xe0463c);
  solid(out, px - 1, G, pz - 1, px + 1, G + 2.4, pz + 1);
  for (let i = 0; i < 6; i++) out.props.add('city.tree', x + rng.range(-IN + 4, IN - 4), G, z + IN - 3, rng.range(0, 6), 1.1);
}

function fireStation(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const x0 = x - 16;
  const x1 = x + 12;
  const z0 = z - 12;
  const z1 = z + 10;
  const top = TOP + 2 * CITY.floorHeight + 1;
  facadeBox(b.facade, x0, z0, x1, z1, TOP, top, FacadeStyle.Brick, 0xffffff);
  b.roofFlat.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [[0, 0], [7, 0], [7, 5], [0, 5]], 0xffffff);
  stonework(b, rectPlan(x0, z0, x1, z1), TOP, top, { trim: 0xefe8da, cornice: 0.65, quoins: true, ledges: [TOP + CITY.floorHeight + 2.1], skip: (_px, pz) => pz > z1 - 1 });
  roofGear(b, x0 + 1, z0 + 1, x1 - 1, z1 - 1, top, new Random(12), true);
  solid(out, x0, TOP, z0, x1, top, z1);
  // Three big red garage doors with white frames.
  for (let d = 0; d < 3; d++) {
    const dx = x0 + 2 + d * 8.5;
    b.detail.box(dx - 0.3, TOP, z1, dx + 6.3, TOP + 4.8, z1 + 0.08, 0xf4f0e8);
    b.detail.box(dx, TOP, z1 + 0.05, dx + 6, TOP + 4.5, z1 + 0.14, 0xc8322a);
    for (let r = 1; r < 5; r++) b.detail.box(dx, TOP + r * 0.9, z1 + 0.14, dx + 6, TOP + r * 0.9 + 0.06, z1 + 0.18, 0x9e241e);
  }
  out.signs.push({ text: 'signFire', x: x - 2, y: TOP + 5.9, z: z1 + 0.1, rotY: 0, width: 14, background: '#c8322a', foreground: '#ffffff' });
  // Hose-drying tower.
  facadeBox(b.facade, x1, z0, x1 + 6, z0 + 6, TOP, TOP + 17, FacadeStyle.Brick, 0xffffff);
  cornice(b.stone, rectPlan(x1, z0, x1 + 6, z0 + 6), TOP + 17.1, 0.6, 0xefe8da);
  b.roofTiles.geometry(new THREE.ConeGeometry(4.9, 2.8, 4).rotateY(Math.PI / 4), at(x1 + 3, TOP + 18.45, z0 + 3), 0x8e2a22);
  solid(out, x1, TOP, z0, x1 + 6, TOP + 17, z0 + 6);
}

function trainStation(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  // Station hall with a barrel-vault glass roof on steel ribs.
  const x0 = x - 8;
  const x1 = x + 26;
  const z0 = z - 14;
  const z1 = z + 14;
  const wallTop = TOP + 6;
  facadeBox(b.facade, x0, z0, x1, z1, TOP, wallTop, FacadeStyle.Stucco, 0xf0d4b4);
  solid(out, x0, TOP, z0, x1, wallTop, z1);
  const vault = new THREE.CylinderGeometry(14, 14, x1 - x0, 32, 1, true, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2);
  b.glass.geometry(vault, at((x0 + x1) / 2, wallTop, z), 0xffffff);
  for (let r = x0; r <= x1; r += 4) {
    b.metal.geometry(new THREE.TorusGeometry(14, 0.18, 6, 32, Math.PI).rotateY(Math.PI / 2), at(r, wallTop, z), 0x4a5058);
  }
  out.signs.push({ text: 'signStation', x: x1 + 0.05, y: wallTop - 2, z, rotY: Math.PI / 2, width: 12, background: '#1f4f8f', foreground: '#ffffff' });
  // Two platforms, and tracks that cross the street to a buffer stop (the train arrives in Phase 8).
  const west = x - IN;
  for (const pz of [z - 6, z + 6]) {
    b.concrete.box(west, TOP, pz - 2.5, x0, TOP + 0.9, pz + 2.5, 0xdedad2, 3);
    solid(out, west, TOP, pz - 2.5, x0, TOP + 0.9, pz + 2.5);
    b.markings.quad([west, TOP + 0.92, pz + 2.35], [x0, TOP + 0.92, pz + 2.35], [x0, TOP + 0.92, pz + 2.1], [west, TOP + 0.92, pz + 2.1], [[0, 0], [1, 0], [1, 1], [0, 1]], 0xf2c230);
  }
  const trackEnd = x - CITY.pitch / 2 - CITY.roadWidth / 2 - 8;
  for (const tz of [z - 0.9, z + 0.9]) {
    for (let tx = trackEnd; tx < x1; tx += 0.9) b.detail.box(tx, G + 0.04, tz - 1.3, tx + 0.25, TOP + 0.08, tz + 1.3, 0x6b4a34);
    for (const r of [-0.72, 0.72]) b.metal.box(trackEnd, TOP + 0.08, tz + r - 0.04, x1, TOP + 0.24, tz + r + 0.04, 0x8e949a);
    b.detail.box(trackEnd - 0.8, G, tz - 1.2, trackEnd, G + 1.2, tz + 1.2, 0xc8322a);
    solid(out, trackEnd - 0.8, G, tz - 1.2, trackEnd, G + 1.2, tz + 1.2);
  }
}

function zoo(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, rng: Random): void {
  const { x, z } = k;
  // Perimeter fence with a gate on the south side.
  const f = IN - 0.5;
  const fence = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let t = 0; t <= len; t += 0.5) {
      const px = x0 + ((x1 - x0) * t) / len;
      const pz = z0 + ((z1 - z0) * t) / len;
      b.metal.box(px - 0.04, G, pz - 0.04, px + 0.04, G + 2, pz + 0.04, 0x2f4a3a);
    }
    b.metal.box(Math.min(x0, x1) - 0.05, G + 1.9, Math.min(z0, z1) - 0.05, Math.max(x0, x1) + 0.05, G + 2.02, Math.max(z0, z1) + 0.05, 0x2f4a3a);
    solid(out, Math.min(x0, x1) - 0.1, G, Math.min(z0, z1) - 0.1, Math.max(x0, x1) + 0.1, G + 2, Math.max(z0, z1) + 0.1);
  };
  fence(x - f, z - f, x + f, z - f);
  fence(x - f, z - f, x - f, z + f);
  fence(x + f, z - f, x + f, z + f);
  fence(x - f, z + f, x - 4, z + f);
  fence(x + 4, z + f, x + f, z + f);
  // Gate arch.
  for (const gx of [x - 4.6, x + 4.6]) {
    b.detail.box(gx - 0.6, G, z + f - 0.6, gx + 0.6, G + 6, z + f + 0.6, 0x8a6446);
    solid(out, gx - 0.6, G, z + f - 0.6, gx + 0.6, G + 6, z + f + 0.6);
  }
  b.detail.box(x - 5.4, G + 5.2, z + f - 0.4, x + 5.4, G + 6.8, z + f + 0.4, 0x6b4a34);
  out.signs.push({ text: 'signZoo', x, y: G + 6, z: z + f + 0.45, rotY: 0, width: 9, background: '#3b7d3c', foreground: '#ffe9a8' });
  // Three pens with low fences, rocks, a pond and trees.
  const pens: Array<[number, number]> = [[-15, -12], [15, -12], [0, 8]];
  pens.forEach(([px, pz], i) => {
    const r = 9;
    for (let a = 0; a < 40; a++) {
      const ang = (a / 40) * Math.PI * 2;
      if (i === 2 && Math.abs(ang - Math.PI / 2) < 0.25) continue;
      b.detail.box(x + px + Math.cos(ang) * r - 0.06, G, z + pz + Math.sin(ang) * r - 0.06, x + px + Math.cos(ang) * r + 0.06, G + 1.1, z + pz + Math.sin(ang) * r + 0.06, 0x8a6446);
    }
    for (let j = 0; j < 3; j++) out.props.add('prop.rock', x + px + rng.range(-5, 5), G, z + pz + rng.range(-5, 5), rng.range(0, 6), rng.range(1, 1.8));
    out.props.add('city.tree', x + px + rng.range(-4, 4), G, z + pz + rng.range(-4, 4), rng.range(0, 6), 1.3);
  });
  out.pools.push({ x: x + 15, y: G + 0.05, z: z - 12, radius: 4 });
  for (const [px, pz] of pens) poiRing(out, 'look', x + px, G, z + pz, 10.5, 4);
}

function park(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, rng: Random): void {
  const { x, z } = k;
  // Cross paths.
  out.bare.push({ x0: x - IN, z0: z - 1.5, x1: x + IN, z1: z + 1.5 }, { x0: x - 1.5, z0: z - IN, x1: x + 1.5, z1: z + IN });
  gravelPath(b, x - IN, z - 1.5, x + IN, z + 1.5);
  gravelPath(b, x - 1.5, z - IN, x + 1.5, z - 1.5);
  gravelPath(b, x - 1.5, z + 1.5, x + 1.5, z + IN);
  // Pond with a stone rim.
  pondRim(b, x + 14, z + 14, 8.1);
  for (let i = 0; i < 12; i++) out.props.add('park.reeds', x + 14 + Math.cos(Math.floor(i / 3) * 1.6 + (i % 3) * 0.13 + 0.6) * 7.3, G + 0.08, z + 14 + Math.sin(Math.floor(i / 3) * 1.6 + (i % 3) * 0.13 + 0.6) * 7.3, i * 1.7);
  for (let i = 0; i < 6; i++) out.props.add('park.lilies', x + 14 + Math.cos(i * 1.9) * 4.6, G + 0.1, z + 14 + Math.sin(i * 1.9) * 4.6, i * 2);
  out.pools.push({ x: x + 14, y: G + 0.1, z: z + 14, radius: 8 });
  poiRing(out, 'park', x + 14, G, z + 14, 10, 6);
  poiRing(out, 'park', x - 14, G, z - 14, 5.5, 4);
  // Gazebo.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.detail.geometry(new THREE.CylinderGeometry(0.15, 0.15, 3, 8), at(x - 14 + Math.cos(a) * 3.5, G + 1.5, z - 14 + Math.sin(a) * 3.5), 0xf4f0e8);
  }
  b.detail.geometry(new THREE.CylinderGeometry(3.8, 3.8, 0.3, 8), at(x - 14, G + 0.15, z - 14), 0xd8d0c0);
  b.roofTiles.geometry(new THREE.ConeGeometry(4.6, 2.4, 8), at(x - 14, G + 4.2, z - 14), 0x55636f);
  secretStone(b, out, x - 25, z + 25);
  webShrine(b, out, x + WEB_SHRINE.dx, z + WEB_SHRINE.dz);
  for (let i = 0; i < 22; i++) {
    const tx = x + rng.range(-IN + 3, IN - 3);
    const tz = z + rng.range(-IN + 3, IN - 3);
    if (Math.abs(tx - x) < 3 || Math.abs(tz - z) < 3 || Math.hypot(tx - x - 14, tz - z - 14) < 10) continue;
    if (Math.hypot(tx - x + 25, tz - z - 25) < 3.5) continue;
    if (Math.hypot(tx - x - WEB_SHRINE.dx, tz - z - WEB_SHRINE.dz) < 6) continue;
    out.props.add('city.tree', tx, G, tz, rng.range(0, 6), rng.range(1, 1.6));
  }
  for (const [bx, bz, r] of [[6, 3, 0], [-6, -3, Math.PI], [3, -6, -Math.PI / 2], [-3, 6, Math.PI / 2]] as const) {
    out.props.add('city.bench', x + bx, G, z + bz, r);
  }
}

/** Where the web shrine stands in the city park (from the block center). */
export const WEB_SHRINE = { dx: 20, dz: -19 } as const;

/**
 * The web shrine: a giant shimmering spider web strung between two old
 * posts, and a friendly round spider statue on a stone in front of it.
 * Touch it to get your web powers (the web-hero system does the rest).
 */
function webShrine(b: SectorBuilders, out: LandmarkOutput, x: number, z: number): void {
  const thread = 0xf4f6ff;
  const cy = G + 2.3;
  for (const s of [-1, 1]) {
    b.detail.geometry(new THREE.CylinderGeometry(0.18, 0.26, 4.4, 8), at(x + s * 2.4, G + 2.2, z), 0x6e4b33);
    b.detail.geometry(new THREE.SphereGeometry(0.3, 8, 6), at(x + s * 2.4, G + 4.45, z), 0x5a3d28);
    solid(out, x + s * 2.4 - 0.25, G, z - 0.25, x + s * 2.4 + 0.25, G + 4.4, z + 0.25);
  }
  // Spokes from the middle, then rings of thread round them.
  const spokes = 12;
  const len = (a: number): number => Math.min(2.25 / Math.max(0.01, Math.abs(Math.cos(a))), 2.0 / Math.max(0.01, Math.abs(Math.sin(a))), 2.4);
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const r = len(a);
    b.detail.geometry(new THREE.BoxGeometry(0.035, r, 0.035).translate(0, r / 2, 0).rotateZ(a - Math.PI / 2), at(x, cy, z), thread);
  }
  for (let ring = 1; ring <= 5; ring++) {
    const rr = ring * 0.4;
    for (let i = 0; i < spokes; i++) {
      const a0 = (i / spokes) * Math.PI * 2;
      const a1 = ((i + 1) / spokes) * Math.PI * 2;
      const r0 = Math.min(rr, len(a0));
      const r1 = Math.min(rr, len(a1));
      const p0 = new THREE.Vector3(Math.cos(a0) * r0, Math.sin(a0) * r0, 0);
      const p1 = new THREE.Vector3(Math.cos(a1) * r1, Math.sin(a1) * r1, 0);
      const d = p0.distanceTo(p1);
      const seg = new THREE.BoxGeometry(d, 0.03, 0.03).rotateZ(Math.atan2(p1.y - p0.y, p1.x - p0.x));
      b.detail.geometry(seg, at(x + (p0.x + p1.x) / 2, cy + (p0.y + p1.y) / 2, z), thread);
    }
  }
  // The friendly spider on its stone: round body, big eyes, a smile, and eight bendy legs.
  const sx = x;
  const sz = z + 2.6;
  b.detail.geometry(new THREE.CylinderGeometry(0.8, 0.95, 0.5, 10), at(sx, G + 0.25, sz), 0x8a8f86);
  solid(out, sx - 0.8, G, sz - 0.8, sx + 0.8, G + 0.5, sz + 0.8);
  b.detail.geometry(new THREE.SphereGeometry(0.45, 14, 10).scale(1, 0.8, 1.1), at(sx, G + 0.9, sz - 0.1), 0x5a4a9a);
  b.detail.geometry(new THREE.SphereGeometry(0.3, 12, 10), at(sx, G + 0.95, sz + 0.4), 0x6a5ab0);
  for (const s of [-1, 1]) {
    b.detail.geometry(new THREE.SphereGeometry(0.1, 10, 8), at(sx + s * 0.12, G + 1.05, sz + 0.65), 0xffffff);
    b.detail.geometry(new THREE.SphereGeometry(0.05, 8, 6), at(sx + s * 0.12, G + 1.06, sz + 0.74), 0x1c1c1c);
    for (let k = 0; k < 4; k++) {
      const a = -0.6 + k * 0.45;
      const leg = new THREE.CylinderGeometry(0.035, 0.03, 0.75, 5).translate(0, 0.37, 0).rotateZ(-s * 1.1);
      leg.rotateY(a * s);
      b.detail.geometry(leg, at(sx + s * 0.3, G + 0.75, sz + (k - 1.5) * 0.18), 0x4a3a8a);
    }
  }
  b.detail.geometry(new THREE.TorusGeometry(0.08, 0.02, 4, 10, Math.PI).rotateZ(Math.PI), at(sx, G + 0.86, sz + 0.68), 0xffd23f);
  out.pois({ kind: 'look', x, y: G, z: z + 4.5, facing: Math.PI });
}

/** Where the library's front door is (the entrance and the building agree on it). */
export const LIBRARY_DOOR = { dx: 0, dz: 6 } as const;

/**
 * The library: a red-brick hall with a tall glass front and a pitched roof,
 * a giant stack of books by the steps, a book-return box, and a reading
 * garden with benches under the trees.
 */
function library(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const x0 = x - 18;
  const x1 = x + 18;
  const z0 = z - 16;
  const z1 = z + LIBRARY_DOOR.dz;
  const top = TOP + 8.5;
  facadeBox(b.facade, x0, z0, x1, z1, TOP, top, FacadeStyle.Brick, 0xc8644a);
  solid(out, x0, TOP, z0, x1, top, z1);
  // A pitched roof: two slopes and the gable ends.
  const ridge = top + 5;
  const zm = (z0 + z1) / 2;
  // Slate, over a stone cornice; stone buttresses between the windows.
  b.roofTiles.quad([x0 - 0.8, top, z1 + 0.8], [x1 + 0.8, top, z1 + 0.8], [x1 + 0.8, ridge, zm], [x0 - 0.8, ridge, zm], [[0, 0], [18, 0], [18, 6], [0, 6]], 0x6a5f78);
  b.roofTiles.quad([x1 + 0.8, top, z0 - 0.8], [x0 - 0.8, top, z0 - 0.8], [x0 - 0.8, ridge, zm], [x1 + 0.8, ridge, zm], [[0, 0], [18, 0], [18, 6], [0, 6]], 0x6a5f78);
  cornice(b.stone, rectPlan(x0, z0, x1, z1), top, 0.75, 0xe6dcc6);
  b.detail.tri([x0, top, z0], [x0, top, z1], [x0, ridge, zm], [[0, 0], [1, 0], [0.5, 1]], 0xb85a40);
  b.detail.tri([x1, top, z1], [x1, top, z0], [x1, ridge, zm], [[0, 0], [1, 0], [0.5, 1]], 0xb85a40);
  // The glass front: tall panes between white mullions, and a round window up in the gable line.
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    const px = x + i * 4.2;
    const pane = rectPlan(px - 1.7, z1 - 0.5, px + 1.7, z1 + 0.08);
    facadeWalls(b, pane, pane, TOP + 1, TOP + 7, FacadeStyle.Lobby, 0xffffff, 6 / CITY.floorHeight);
    b.stone.box(px - 1.95, TOP + 0.7, z1, px + 1.95, TOP + 1, z1 + 0.35, 0xe6dcc6);
    b.stone.box(px - 1.95, TOP + 7, z1, px + 1.95, TOP + 7.35, z1 + 0.25, 0xe6dcc6, 1, true);
    b.detail.box(px - 0.08, TOP + 1, z1 + 0.05, px + 0.08, TOP + 7, z1 + 0.14, 0xffffff);
    b.detail.box(px - 1.7, TOP + 3.9, z1 + 0.05, px + 1.7, TOP + 4.05, z1 + 0.14, 0xffffff);
  }
  // The door: a white frame with a little canopy.
  b.detail.box(x - 1.8, TOP, z1, x + 1.8, TOP + 3.2, z1 + 0.1, 0x3a5a7a);
  b.detail.box(x - 2.1, TOP + 3.2, z1, x + 2.1, TOP + 3.5, z1 + 1.8, 0xffffff);
  out.signs.push({ text: 'signLibrary', x, y: TOP + 5.6, z: z1 + 0.15, rotY: 0, width: 9, background: '#2f4f8a', foreground: '#ffe9a8' });
  // Giant books stacked by the steps (a favourite photo spot).
  const books: Array<[number, number, number, number]> = [[3.2, 0.9, 2.2, 0xd8322a], [2.8, 0.8, 2.0, 0x3fa7ff], [3.0, 0.9, 2.1, 0xffd23f], [2.4, 0.7, 1.8, 0x6ccf5f]];
  let by = TOP;
  books.forEach(([w, h, d, color], i) => {
    const bx = x + 9 + (i % 2) * 0.3;
    const bz = z1 + 7;
    b.detail.box(bx - w / 2, by, bz - d / 2, bx + w / 2, by + h, bz + d / 2, color);
    b.detail.box(bx - w / 2 + 0.1, by + 0.08, bz - d / 2 - 0.02, bx + w / 2 - 0.1, by + h - 0.08, bz + d / 2 + 0.02, 0xfaf4e4);
    by += h;
  });
  solid(out, x + 7.4, TOP, z1 + 5.9, x + 10.6, by, z1 + 8.1);
  out.pois({ kind: 'look', x: x + 9, y: TOP, z: z1 + 10, facing: Math.PI });
  // Book-return box.
  b.detail.box(x - 6, TOP, z1 + 2, x - 4.8, TOP + 1.3, z1 + 3, 0x2f4f8a);
  b.detail.box(x - 5.9, TOP + 1.05, z1 + 3, x - 4.9, TOP + 1.12, z1 + 3.02, 0x111111);
  solid(out, x - 6, TOP, z1 + 2, x - 4.8, TOP + 1.3, z1 + 3);
  // Reading garden in front: trees, benches facing each other.
  for (const tx of [-14, -8, 14]) out.props.add('city.tree', x + tx, TOP, z1 + 12, tx, 1.2);
  for (const [bx, bz, r] of [[-11, 9, Math.PI], [-11, 15, 0], [12, 9, Math.PI], [5, 15, 0]] as const) out.props.add('city.bench', x + bx, TOP, z1 + bz, r);
}

/** Build a landmark block. Returns false if the id has no builder. */
export function buildLandmark(id: LandmarkId, b: SectorBuilders, block: CityBlock, out: LandmarkOutput, rng: Random): boolean {
  switch (id) {
    case 'plaza': plaza(b, block, out); return true;
    case 'museum': museum(b, block, out); return true;
    case 'library': library(b, block, out); return true;
    case 'school': school(b, block, out, rng); return true;
    case 'fireStation': fireStation(b, block, out); return true;
    case 'trainStation': trainStation(b, block, out); return true;
    case 'zoo': zoo(b, block, out, rng); return true;
    case 'park': park(b, block, out, rng); return true;
    case 'harbor': harbor(b, block, out, rng); return true;
    case 'hospital': hospital(b, block, out); return true;
    case 'policeStation': policeStation(b, block, out); return true;
    case 'garage': garage(b, block, out); return true;
    case 'portalTower': portalTower(b, block, out); return true;
    case 'home': homeHouse(b, block, out); return true;
    case 'wasteCenter': wasteCenter(b, block, out); return true;
    case 'stPeter':
    case 'lateran':
    case 'notreDame':
    case 'stBavo':
    case 'antwerp':
      buildChurch(id, b, block, out);
      return true;
    case 'treehouse':
    case 'bazaar':
    case 'fair':
    case 'castle':
    case 'saloon':
    case 'farm':
      townSpecial(id, b, block, out);
      return true;
    default: return false;
  }
}

