import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS } from '../../config/city';
import { type SectorBuilders, facadeBox, gableRoof } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { IN, type LandmarkOutput, TOP, at, solid } from './LandmarkKit';

/** The explorer's house, relative to its block center: footprint and the front door (facing +Z, the street). */
export const HOME_LAYOUT = { hx: 6, hz: 4.5, dz: -6, floors: 2 } as const;

/** Where the front door is (feet on the front step) and where you come back out. */
export function homeDoor(): { x: number; z: number; outZ: number } {
  const [i, j] = LANDMARK_BLOCKS.home;
  const x = i * CITY.pitch;
  const z = j * CITY.pitch + HOME_LAYOUT.dz + HOME_LAYOUT.hz;
  return { x, z: z + 0.9, outZ: z + 3 };
}

/**
 * The explorer's own home: a cosy two-storey house with a red roof, a
 * yellow front door with a little porch, a garden with a lawn, flower beds,
 * a tree and a swing, a white picket fence, a path to the gate and a
 * mailbox with "Home" on it.
 */
export function homeHouse(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const cz = z + HOME_LAYOUT.dz;
  const x0 = x - HOME_LAYOUT.hx;
  const x1 = x + HOME_LAYOUT.hx;
  const z0 = cz - HOME_LAYOUT.hz;
  const z1 = cz + HOME_LAYOUT.hz;
  const top = TOP + HOME_LAYOUT.floors * CITY.floorHeight;
  // Garden: lawn, path, flower beds.
  b.detail.box(x - IN, TOP - 0.05, z - IN, x + IN, TOP + 0.03, z + IN, 0x6fae4a);
  b.concrete.box(x - 0.9, TOP + 0.03, z1, x + 0.9, TOP + 0.06, z + IN - 0.6, 0xd8cbb4);
  for (const side of [-1, 1]) {
    b.detail.box(x + side * 2, TOP + 0.03, z1 + 1, x + side * 5, TOP + 0.25, z1 + 2.2, 0x6b4a34);
    for (let f = 0; f < 6; f++) {
      b.detail.geometry(new THREE.SphereGeometry(0.22, 8, 6), at(x + side * (2.3 + f * 0.5), TOP + 0.4, z1 + 1.6), [0xff5a7a, 0xffd23f, 0xb07bff][f % 3] ?? 0xff5a7a);
    }
  }
  // The house: cream walls, red roof, a chimney.
  b.detail.box(x0 - 0.1, TOP - 0.2, z0 - 0.1, x1 + 0.1, TOP + 0.35, z1 + 0.1, 0x9c968c);
  facadeBox(b.facade, x0, z0, x1, z1, TOP, top, FacadeStyle.Siding, 0xfff0d0);
  gableRoof(b, x0, z0, x1, z1, top, true, 0xc8463c, 0xfff0d0);
  b.detail.box(x1 - 2.5, top, cz - 0.5, x1 - 1.7, top + 3.6, cz + 0.3, 0x9a5a48);
  solid(out, x0, TOP, z0, x1, top, z1);
  // Front door with a porch roof on two posts and a step.
  b.detail.box(x - 0.6, TOP, z1, x + 0.6, TOP + 2.3, z1 + 0.08, 0xffd23f);
  b.detail.geometry(new THREE.SphereGeometry(0.06, 8, 6), at(x + 0.4, TOP + 1.1, z1 + 0.12), 0x9a7a2a);
  b.detail.box(x - 1.5, TOP, z1, x + 1.5, TOP + 0.18, z1 + 1.4, 0xd8cbb4);
  b.metal.box(x - 1.7, TOP + 2.7, z1, x + 1.7, TOP + 2.85, z1 + 1.6, 0xc8463c);
  for (const dx of [-1.5, 1.5]) b.detail.box(x + dx - 0.08, TOP, z1 + 1.4, x + dx + 0.08, TOP + 2.7, z1 + 1.55, 0xf4f4f0);
  // Picket fence along the front with a gate gap, and the mailbox.
  const fz = z + IN - 1;
  for (let px = x - IN + 1; px <= x + IN - 1; px += 0.5) {
    if (Math.abs(px - x) < 1.2) continue;
    b.detail.box(px - 0.05, TOP, fz - 0.05, px + 0.05, TOP + 0.9, fz + 0.05, 0xf8f8f6);
  }
  b.detail.box(x - IN + 1, TOP + 0.55, fz - 0.03, x - 1.2, TOP + 0.65, fz + 0.03, 0xf8f8f6);
  b.detail.box(x + 1.2, TOP + 0.55, fz - 0.03, x + IN - 1, TOP + 0.65, fz + 0.03, 0xf8f8f6);
  b.detail.box(x + 1.8, TOP, fz - 0.6, x + 1.9, TOP + 1.0, fz - 0.5, 0x5a3a1c);
  b.metal.box(x + 1.6, TOP + 1.0, fz - 0.8, x + 2.1, TOP + 1.35, fz - 0.3, 0x3f6fa8);
  out.signs.push({ text: 'signHome', x: x + 1.85, y: TOP + 1.65, z: fz - 0.25, rotY: 0, width: 1.6, background: '#3f6fa8', foreground: '#ffffff' });
  // A tree with a swing.
  out.props.add('city.tree', x - 16, TOP, z + 12, 0, 1.6);
  b.detail.box(x - 15.2, TOP + 3.6, z + 11.9, x - 13.2, TOP + 3.75, z + 12.1, 0x6b4a34);
  for (const dx of [-14.9, -13.5]) b.metal.geometry(new THREE.CylinderGeometry(0.015, 0.015, 2.6, 4), at(x + dx, TOP + 2.3, z + 12), 0x9aa0a8);
  b.detail.box(x - 15.1, TOP + 0.9, z + 11.8, x - 13.3, TOP + 1.0, z + 12.2, 0xff5a4f);
  out.props.add('city.tree', x + 18, TOP, z + 18, 1, 1.3);
  out.props.add('city.bench', x + 8, TOP, z + 8, Math.PI);
}
