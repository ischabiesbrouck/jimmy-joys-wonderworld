import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS } from '../../config/city';
import { type SectorBuilders, facadeBox } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { IN, type LandmarkOutput, TOP, at, solid } from './LandmarkKit';

/** Where garbage trucks unload (relative to the block center; drive in from the +Z street). */
export const WASTE_LAYOUT = { dock: { dx: -8, dz: 6 } } as const;

/** World position of the unloading dock. */
export function wasteDock(): { x: number; z: number } {
  const [i, j] = LANDMARK_BLOCKS.wasteCenter;
  return { x: i * CITY.pitch + WASTE_LAYOUT.dock.dx, z: j * CITY.pitch + WASTE_LAYOUT.dock.dz };
}

/**
 * The recycling centre and landfill: a big sorting hall with an open front
 * (conveyor belt, a sorting machine, bales of paper, plastic and cans), a
 * row of big containers for glass, paper and plastic, a weighbridge with a
 * little office, and behind it all the landfill hill with a bulldozer on top.
 * A fence runs round the yard. The garbage trucks unload at the dock.
 */
export function wasteCenter(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  // Yard: concrete.
  b.concrete.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0xb8b4ac);
  // The sorting hall (open toward +Z).
  const hx0 = x - 26;
  const hx1 = x + 4;
  const hz0 = z - 14;
  const hz1 = z + 2;
  const hh = TOP + 10;
  facadeBox(b.facade, hx0, hz0, hx1, hz0 + 0.4, TOP, hh, FacadeStyle.Modern, 0x6a8f6a);
  facadeBox(b.facade, hx0, hz0, hx0 + 0.4, hz1, TOP, hh, FacadeStyle.Modern, 0x6a8f6a);
  facadeBox(b.facade, hx1 - 0.4, hz0, hx1, hz1, TOP, hh, FacadeStyle.Modern, 0x6a8f6a);
  b.metal.box(hx0 - 0.5, hh, hz0 - 0.5, hx1 + 0.5, hh + 0.6, hz1 + 0.5, 0x4a6a4a);
  solid(out, hx0, TOP, hz0, hx1, hh, hz0 + 0.4);
  solid(out, hx0, TOP, hz0, hx0 + 0.4, hh, hz1);
  solid(out, hx1 - 0.4, TOP, hz0, hx1, hh, hz1);
  solid(out, hx0, hh, hz0, hx1, hh + 0.6, hz1);
  out.signs.push({ text: 'signRecycling', x: (hx0 + hx1) / 2, y: hh - 1.4, z: hz1 + 0.6, rotY: 0, width: 14, background: '#2f8f5b', foreground: '#ffffff' });
  // Conveyor belt up into the sorting machine.
  b.metal.box(hx0 + 4, TOP, hz0 + 4, hx0 + 6, TOP + 1, hz0 + 12, 0x3a3f45);
  b.detail.box(hx0 + 4.1, TOP + 1, hz0 + 4, hx0 + 5.9, TOP + 1.08, hz0 + 12, 0x1c1c1c);
  b.metal.box(hx0 + 2, TOP, hz0 + 1, hx0 + 9, TOP + 5, hz0 + 4, 0x2f6fd6);
  solid(out, hx0 + 2, TOP, hz0 + 1, hx0 + 9, TOP + 5, hz0 + 4);
  solid(out, hx0 + 4, TOP, hz0 + 4, hx0 + 6, TOP + 1.1, hz0 + 12);
  // Bales: paper (blue), plastic (orange), cans (silver).
  const bales: Array<[number, number]> = [[0x3f6fd6, 0], [0xff9f43, 1], [0xc8ced6, 2]];
  for (const [color, row] of bales) {
    for (let s = 0; s < 4; s++) {
      for (let h = 0; h < 2; h++) {
        const bx = hx0 + 12 + s * 1.6;
        const bz = hz0 + 2 + row * 1.8;
        b.detail.box(bx, TOP + h * 1.3, bz, bx + 1.4, TOP + h * 1.3 + 1.2, bz + 1.4, color);
      }
    }
    solid(out, hx0 + 12, TOP, hz0 + 2 + row * 1.8, hx0 + 12 + 6.4, TOP + 2.5, hz0 + 3.4 + row * 1.8);
  }
  // Big containers for glass, paper and plastic along the front of the yard.
  for (const [k2, color] of [[0, 0x2f8f5b], [1, 0x2f6fd6], [2, 0xff9f43], [3, 0x8a8f96]] as const) {
    const cx = x + 8 + k2 * 4.2;
    b.metal.box(cx - 1.7, TOP, z + 10, cx + 1.7, TOP + 2.2, z + 16, color);
    b.metal.box(cx - 1.75, TOP + 2.2, z + 10, cx + 1.75, TOP + 2.3, z + 16, 0x2a2c30);
    solid(out, cx - 1.7, TOP, z + 10, cx + 1.7, TOP + 2.3, z + 16);
  }
  // Weighbridge and office booth by the gate.
  b.metal.box(x - 4, TOP, z + 18, x + 4, TOP + 0.15, z + 26, 0x5a626c);
  b.detail.box(x + 6, TOP, z + 21, x + 10, TOP + 3, z + 25, 0xf4f1ea);
  b.glass.box(x + 6.1, TOP + 1.2, z + 24.95, x + 9.9, TOP + 2.4, z + 25.05, 0xffffff);
  solid(out, x + 6, TOP, z + 21, x + 10, TOP + 3, z + 25);
  // The landfill hill at the back right, with litter and a bulldozer.
  const hill = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(14, 7, 11);
  b.detail.geometry(hill, at(x + 16, TOP - 0.2, z - 16), 0x7a6a50);
  for (let i = 0; i < 40; i++) {
    const a = i * 2.39;
    const r = 3 + (i % 9);
    const hx = x + 16 + Math.cos(a) * r * 1.1;
    const hz = z - 16 + Math.sin(a) * r * 0.9;
    const d = Math.min(1, Math.hypot((hx - x - 16) / 14, (hz - z + 16) / 11));
    const hy = TOP - 0.2 + 7 * Math.sqrt(Math.max(0, 1 - d * d));
    b.detail.geometry(new THREE.SphereGeometry(0.35, 6, 4), at(hx, hy, hz), [0x1c1c1c, 0x3f6fd6, 0xffd23f, 0xd8322a, 0xf4f4f0][i % 5] ?? 0x1c1c1c);
  }
  // Bulldozer on top: tracks, body, cab, blade.
  const bx = x + 14;
  const bz = z - 15;
  const by = TOP + 6.2;
  b.metal.box(bx - 1.4, by, bz - 1.6, bx + 1.4, by + 0.7, bz + 1.6, 0x2a2c30);
  b.metal.box(bx - 1.1, by + 0.7, bz - 1.2, bx + 1.1, by + 1.7, bz + 1.0, 0xf2c230);
  b.glass.box(bx - 0.8, by + 1.7, bz - 0.6, bx + 0.8, by + 2.6, bz + 0.6, 0xffffff);
  b.metal.box(bx - 1.8, by, bz + 1.8, bx + 1.8, by + 1.1, bz + 2.0, 0x8a8f96);
  // Fence round the yard (with the gate at the front).
  for (const [ax, az, cx2, cz2] of [[x - IN, z - IN, x + IN, z - IN], [x - IN, z - IN, x - IN, z + IN], [x + IN, z - IN, x + IN, z + IN]] as const) {
    b.metal.box(Math.min(ax, cx2) - 0.05, TOP, Math.min(az, cz2) - 0.05, Math.max(ax, cx2) + 0.05, TOP + 2, Math.max(az, cz2) + 0.05, 0x9aa0a8);
    solid(out, Math.min(ax, cx2) - 0.05, TOP, Math.min(az, cz2) - 0.05, Math.max(ax, cx2) + 0.05, TOP + 2, Math.max(az, cz2) + 0.05);
  }
  out.pois({ kind: 'look', x: x + 2, y: TOP, z: z + 20, facing: Math.PI });
  out.pois({ kind: 'look', x: x + 12, y: TOP, z: z + 8, facing: Math.PI });
}
