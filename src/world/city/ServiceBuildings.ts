import * as THREE from 'three';
import { CITY } from '../../config/city';
import { type SectorBuilders, facadeBox } from './Buildings';
import type { CityBlock } from './CityLayout';
import { Random } from '../../core/Random';
import { FacadeStyle } from './FacadeAtlas';
import { band, parapet, piers, rectPlan, roofGear } from './FacadeKit';
import { type LandmarkOutput, TOP, at, solid } from './LandmarkKit';

/** Where each service building's door and vehicle bays are, relative to its block center. */
export const HOSPITAL_LAYOUT = {
  /** Main entrance (feet, on the front walk) and the door the explorer goes through. */
  door: { dx: 0, dz: 9.4 },
  /** Ambulance bays under the emergency canopy (vehicle origin, facing +Z toward the street). */
  bays: [{ dx: 18, dz: 16 }, { dx: 23.5, dz: 16 }],
} as const;

export const POLICE_LAYOUT = {
  door: { dx: -4, dz: 9.4 },
  /** Police cars parked in front, facing +Z. */
  bays: [{ dx: 8, dz: 16 }, { dx: 12.5, dz: 16 }],
} as const;

export const GARAGE_LAYOUT = {
  /** Repair bays (drive in and stop here), relative to the block center. */
  bays: [{ dx: -8, dz: -6 }, { dx: 8, dz: -6 }],
  /** Half size of a bay's repair zone (m). */
  bay: { hx: 3.6, hz: 6 },
} as const;

/**
 * A car garage: a workshop with two open bays you can drive into (stop
 * inside to get repaired), a car up on a lift, a tool wall, piles of tyres,
 * an oil drum and a big sign.
 */
export function garage(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const x0 = x - 16;
  const x1 = x + 16;
  const z0 = z - 18;
  const z1 = z + 4;
  const top = TOP + 6.5;
  // Floor of the workshop, walls (back, sides, middle pillar), roof and a front lintel.
  b.concrete.box(x0, TOP - 0.1, z0, x1, TOP + 0.02, z1, 0x9aa0a8, 3);
  facadeBox(b.facade, x0, z0, x1, z0 + 0.4, TOP, top, FacadeStyle.Blank, 0xf0e6d8);
  facadeBox(b.facade, x0, z0, x0 + 0.4, z1, TOP, top, FacadeStyle.Brick, 0xffffff);
  facadeBox(b.facade, x1 - 0.4, z0, x1, z1, TOP, top, FacadeStyle.Brick, 0xffffff);
  b.detail.box(x - 0.6, TOP, z1 - 0.6, x + 0.6, top, z1, 0xd8dde3);
  b.detail.box(x0, top - 1.6, z1 - 0.4, x1, top, z1, 0xf07830);
  b.roofFlat.box(x0 - 0.4, top, z0 - 0.4, x1 + 0.4, top + 0.4, z1 + 0.4, 0x6b6f75);
  solid(out, x0, TOP, z0, x1, top, z0 + 0.4);
  solid(out, x0, TOP, z0, x0 + 0.4, top, z1);
  solid(out, x1 - 0.4, TOP, z0, x1, top, z1);
  solid(out, x - 0.6, TOP, z1 - 0.6, x + 0.6, top, z1);
  solid(out, x0, top, z0, x1, top + 0.4, z1);
  out.signs.push({ text: 'signGarage', x, y: top + 1.3, z: z1 + 0.05, rotY: 0, width: 12, background: '#f07830', foreground: '#ffffff' });
  b.detail.box(x - 6, top + 0.4, z1 - 0.2, x + 6, top + 2.3, z1, 0xf07830);
  // Bays: yellow frames painted on the floor.
  for (const bay of GARAGE_LAYOUT.bays) {
    const bx = x + bay.dx;
    const bz = z + bay.dz;
    for (const s of [-1, 1]) b.markings.box(bx + s * GARAGE_LAYOUT.bay.hx - 0.1, TOP + 0.03, bz - GARAGE_LAYOUT.bay.hz, bx + s * GARAGE_LAYOUT.bay.hx + 0.1, TOP + 0.05, bz + GARAGE_LAYOUT.bay.hz, 0xf2c230);
  }
  // Tool wall, workbench, tyre stacks, an oil drum and a car lift in the back corner.
  b.detail.box(x - 14, TOP + 1.2, z0 + 0.4, x + 14, TOP + 2.8, z0 + 0.5, 0x3a4a6a);
  for (let i = 0; i < 14; i++) b.metal.box(x - 13 + i * 2, TOP + 1.5 + (i % 3) * 0.4, z0 + 0.5, x - 12.7 + i * 2, TOP + 2.0 + (i % 3) * 0.4, z0 + 0.6, 0xd8dde3);
  b.detail.box(x - 14, TOP, z0 + 0.6, x - 4, TOP + 0.95, z0 + 1.5, 0x9a6a3a);
  solid(out, x - 14, TOP, z0 + 0.6, x - 4, TOP + 0.95, z0 + 1.5);
  for (const [tx, n] of [[x1 - 2, 4], [x1 - 3.4, 3]] as const) {
    for (let k2 = 0; k2 < n; k2++) b.detail.geometry(new THREE.TorusGeometry(0.42, 0.18, 8, 16).rotateX(Math.PI / 2), at(tx, TOP + 0.18 + k2 * 0.36, z0 + 2.2), 0x1c1d20);
    solid(out, tx - 0.6, TOP, z0 + 1.6, tx + 0.6, TOP + n * 0.36, z0 + 2.8);
  }
  b.detail.geometry(new THREE.CylinderGeometry(0.35, 0.35, 0.95, 14), at(x0 + 1.2, TOP + 0.48, z1 - 1.5), 0x2f6fd6);
  out.pois({ kind: 'look', x: x - 3, y: TOP, z: z1 + 4, facing: Math.PI });
}

/** A big red cross on a white square (signs on the hospital), facing +Z before rotation. */
function redCross(b: SectorBuilders, x: number, y: number, z: number, size: number, rotY = 0): void {
  const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z);
  const add = (w: number, h: number, d: number, dz: number, tint: number): void => {
    b.detail.geometry(new THREE.BoxGeometry(w, h, d).translate(0, 0, dz), m, tint);
  };
  add(size, size, 0.2, 0, 0xffffff);
  add(size * 0.22, size * 0.7, 0.08, 0.12, 0xd8322a);
  add(size * 0.7, size * 0.22, 0.08, 0.12, 0xd8322a);
}

/**
 * The hospital: a big white building with a glass entrance hall, a red
 * cross on the roof and over the door, a covered emergency entrance with
 * two ambulance bays, a helipad on the roof, a drop-off loop and a little
 * garden with benches.
 */
export function hospital(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const x0 = x - 24;
  const x1 = x + 24;
  const z0 = z - 26;
  const z1 = z + 8;
  const top = TOP + 4 * CITY.floorHeight + 1;
  facadeBox(b.facade, x0, z0, x1, z1, TOP, top, FacadeStyle.Office, 0xf4f6f8);
  b.roofFlat.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [[0, 0], [10, 0], [10, 7], [0, 7]], 0xffffff);
  const plan = rectPlan(x0, z0, x1, z1);
  band(b.detail, plan, 0.3, top - 0.4, top + 0.3, 0xd8dde3);
  parapet(b.detail, plan, top + 0.3, 0.6, 0xe6eaee);
  solid(out, x0, TOP, z0, x1, top, z1);
  // White sun fins down the windows (not over the doors), a stone foot, and the plant on the roof.
  const doors = (px: number, pz: number): boolean => pz > z1 - 1 && (Math.abs(px - x) < 8.5 || px > x + 13);
  piers(b.fine, plan, TOP, top - 0.4, CITY.bayWidth, 0.14, 0.4, 0xf4f6f8, 0.5, doors);
  band(b.stone, plan, 0.12, TOP, TOP + 0.5, 0xd8d4ca, false);
  roofGear(b, x + 1, z - 4, x1 - 1, z1 - 1, top, new Random(41), false);
  // A red band between the floors, the entrance hall of glass and its canopy.
  b.detail.box(x0 - 0.05, TOP + CITY.floorHeight + 0.6, z1, x1 + 0.05, TOP + CITY.floorHeight + 1.0, z1 + 0.1, 0xd8322a);
  b.glass.box(x - 7, TOP, z1, x + 7, TOP + 4.2, z1 + 0.15, 0xffffff);
  b.metal.box(x - 8, TOP + 4.2, z1, x + 8, TOP + 4.6, z1 + 5, 0xf4f4f0);
  for (const px of [-7.6, 7.6]) b.metal.box(x + px - 0.15, TOP, z1 + 4.6, x + px + 0.15, TOP + 4.2, z1 + 4.9, 0xd8dde3);
  redCross(b, x, top - 2.2, z1 + 0.35, 3.2);
  out.signs.push({ text: 'signHospital', x, y: TOP + 5.4, z: z1 + 5.05, rotY: 0, width: 13, background: '#ffffff', foreground: '#d8322a' });
  // Roof: helipad and a red cross that can be seen from the air.
  b.markings.geometry(new THREE.CircleGeometry(7, 32).rotateX(-Math.PI / 2), at(x - 10, top + 0.32, z - 10), 0x3a4a5a);
  b.markings.geometry(new THREE.RingGeometry(6, 6.5, 32).rotateX(-Math.PI / 2), at(x - 10, top + 0.34, z - 10), 0xf2c230);
  b.markings.box(x - 12, top + 0.33, z - 13, x - 11, top + 0.36, z - 7, 0xffffff);
  b.markings.box(x - 9, top + 0.33, z - 13, x - 8, top + 0.36, z - 7, 0xffffff);
  b.markings.box(x - 12, top + 0.33, z - 10.5, x - 8, top + 0.36, z - 9.5, 0xffffff);
  redCross(b, x + 12, top + 0.4, z - 10, 6, 0);
  // Emergency entrance at the east end: a canopy over two ambulance bays.
  const ex = x + 20.75;
  b.metal.box(ex - 6.5, TOP + 4.4, z1, ex + 6.5, TOP + 4.8, z1 + 12, 0xd8322a);
  for (const [px, pz] of [[-6.2, 11.6], [6.2, 11.6]]) b.metal.box(ex + (px ?? 0) - 0.2, TOP, z1 + (pz ?? 0) - 0.2, ex + (px ?? 0) + 0.2, TOP + 4.4, z1 + (pz ?? 0) + 0.2, 0xd8dde3);
  b.glass.box(ex - 3, TOP, z1, ex + 3, TOP + 3.4, z1 + 0.12, 0xffffff);
  out.signs.push({ text: 'signEmergency', x: ex, y: TOP + 5.3, z: z1 + 12.05, rotY: 0, width: 11, background: '#d8322a', foreground: '#ffffff' });
  for (const bay of HOSPITAL_LAYOUT.bays) {
    b.markings.box(x + bay.dx - 1.6, TOP + 0.02, z + bay.dz - 3.4, x + bay.dx - 1.45, TOP + 0.04, z + bay.dz + 3.4, 0xf2c230);
    b.markings.box(x + bay.dx + 1.45, TOP + 0.02, z + bay.dz - 3.4, x + bay.dx + 1.6, TOP + 0.04, z + bay.dz + 3.4, 0xf2c230);
  }
  // Garden with benches and trees on the west side of the front.
  for (let i = 0; i < 3; i++) out.props.add('city.bench', x - 20 + i * 4, TOP, z1 + 12, Math.PI);
  for (const [tx, tz] of [[-22, 20], [-14, 22], [-6, 21]] as const) out.props.add('city.tree', x + tx, TOP, z + tz, tx, 1.2);
  out.pois({ kind: 'lobby', x, y: TOP, z: z1 + 3, facing: Math.PI });
  out.pois({ kind: 'look', x: x - 10, y: TOP, z: z1 + 8, facing: Math.PI });
}

/**
 * The police station: a two-storey building with a blue band, a glass
 * front door under a blue "POLICE" lantern, a flagpole, and parking for
 * two police cars.
 */
export function policeStation(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const { x, z } = k;
  const x0 = x - 18;
  const x1 = x + 16;
  const z0 = z - 16;
  const z1 = z + 8;
  const top = TOP + 2 * CITY.floorHeight + 1;
  facadeBox(b.facade, x0, z0, x1, z1, TOP, top, FacadeStyle.Office, 0xdfe6ee);
  b.roofFlat.quad([x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0], [[0, 0], [7, 0], [7, 5], [0, 5]], 0xffffff);
  const plan = rectPlan(x0, z0, x1, z1);
  band(b.detail, plan, 0.3, top - 0.4, top + 0.3, 0x1f3f8f);
  parapet(b.detail, plan, top + 0.3, 0.5, 0xdfe6ee);
  piers(b.stone, plan, TOP, top - 0.4, CITY.bayWidth * 2, 0.5, 0.3, 0xdedbd2, 0.8, (px, pz) => pz > z1 - 1 && Math.abs(px - x - POLICE_LAYOUT.door.dx) < 6);
  band(b.stone, plan, 0.12, TOP, TOP + 0.5, 0xcfcabd, false);
  roofGear(b, x0 + 1, z0 + 1, x1 - 1, z1 - 1, top, new Random(23), true);
  b.detail.box(x0 - 0.05, TOP + CITY.floorHeight + 0.5, z1, x1 + 0.05, TOP + CITY.floorHeight + 1.0, z1 + 0.1, 0x2f5fd6);
  solid(out, x0, TOP, z0, x1, top, z1);
  const dx = x + POLICE_LAYOUT.door.dx;
  b.glass.box(dx - 2.5, TOP, z1, dx + 2.5, TOP + 3.2, z1 + 0.15, 0xffffff);
  b.metal.box(dx - 3.2, TOP + 3.2, z1, dx + 3.2, TOP + 3.5, z1 + 2.5, 0x1f3f8f);
  out.signs.push({ text: 'signPolice', x: dx, y: TOP + 4.5, z: z1 + 0.12, rotY: 0, width: 11, background: '#1f3f8f', foreground: '#ffffff' });
  // The blue lantern beside the door.
  b.metal.box(dx + 3.5, TOP, z1 + 1.2, dx + 3.65, TOP + 2.6, z1 + 1.35, 0x3a3f45);
  out.props.add('airport.light', dx + 3.57, TOP + 2.6, z1 + 1.27, 0, 1.6);
  b.detail.box(dx + 3.3, TOP + 2.75, z1 + 1.05, dx + 3.85, TOP + 3.25, z1 + 1.55, 0x2f6fd6);
  // Flagpole with a blue flag.
  b.metal.geometry(new THREE.CylinderGeometry(0.06, 0.08, 9, 8), at(x - 14, TOP + 4.5, z1 + 6), 0xd8dde3);
  b.detail.box(x - 13.95, TOP + 7.4, z1 + 6, x - 11.6, TOP + 8.9, z1 + 6.05, 0x2f6fd6);
  // Parking bays for the patrol cars.
  for (const bay of POLICE_LAYOUT.bays) {
    b.markings.box(x + bay.dx - 1.6, TOP + 0.02, z + bay.dz - 3, x + bay.dx - 1.45, TOP + 0.04, z + bay.dz + 3, 0xffffff);
    b.markings.box(x + bay.dx + 1.45, TOP + 0.02, z + bay.dz - 3, x + bay.dx + 1.6, TOP + 0.04, z + bay.dz + 3, 0xffffff);
  }
  for (const [tx, tz] of [[-8, 20], [-16, 22], [20, 22]] as const) out.props.add('city.tree', x + tx, TOP, z + tz, tx, 1.1);
  out.props.add('city.bench', x - 10, TOP, z1 + 8, Math.PI);
  out.pois({ kind: 'lobby', x: dx, y: TOP, z: z1 + 3, facing: Math.PI });
}
