import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, tiles } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 30;
const D = 22;
const H = 8;

/** A shiny fire engine with a ladder, parked nose toward the doors (+Z). */
function fireTruck(kit: InteriorKit, x: number, z: number): void {
  const red = kit.mat(0xd01e1e, { rough: 0.3, metal: 0.3 });
  const chrome = kit.mat(0xd8dde2, { rough: 0.2, metal: 0.9 });
  const dark = kit.mat(0x1c1d20, { rough: 0.9 });
  const glass = kit.mat(0x1c2a36, { rough: 0.05, metal: 0.6 });
  // Body and cab.
  kit.box(x - 1.3, 0.55, z - 4.2, x + 1.3, 2.6, z + 2.2, red);
  kit.box(x - 1.3, 0.55, z + 2.2, x + 1.3, 2.9, z + 4.3, red);
  kit.box(x - 1.22, 1.8, z + 4.28, x + 1.22, 2.7, z + 4.34, glass, false);
  for (const s of [-1, 1]) kit.box(x + s * 1.31, 1.8, z + 2.6, x + s * 1.35, 2.6, z + 3.9, glass, false);
  // White stripe, chrome bumper, lockers with handles.
  kit.box(x - 1.32, 1.35, z - 4.2, x + 1.32, 1.5, z + 4.3, 0xf4f4f0, false);
  kit.box(x - 1.35, 0.5, z + 4.3, x + 1.35, 0.8, z + 4.5, chrome, false);
  for (let i = 0; i < 3; i++) {
    for (const s of [-1, 1]) kit.box(x + s * 1.31, 0.75, z - 3.8 + i * 1.95, x + s * 1.34, 1.3, z - 2.1 + i * 1.95, chrome, false);
  }
  // Light bar.
  kit.box(x - 0.9, 2.9, z + 3.6, x - 0.05, 3.1, z + 3.9, 0xff2a2a, false, { emissive: 0xff2020, emissiveIntensity: 1.5 });
  kit.box(x + 0.05, 2.9, z + 3.6, x + 0.9, 3.1, z + 3.9, 0x2a6aff, false, { emissive: 0x2050ff, emissiveIntensity: 1.5 });
  // Ladder on the roof.
  for (const s of [-0.45, 0.45]) kit.box(x + s - 0.05, 2.75, z - 4.6, x + s + 0.05, 2.85, z + 2.4, chrome, false);
  for (let r = 0; r < 14; r++) kit.box(x - 0.45, 2.77, z - 4.4 + r * 0.5, x + 0.45, 2.83, z - 4.35 + r * 0.5, chrome, false);
  // Hose reel on the back.
  kit.geo(new THREE.TorusGeometry(0.45, 0.12, 8, 20).rotateY(Math.PI / 2), x, 1.7, z - 4.35, kit.mat(0xf2c230, { rough: 0.7 }));
  // Wheels.
  for (const wz of [z + 3.1, z - 1.8, z - 3.1]) {
    for (const s of [-1, 1]) {
      kit.geo(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 20).rotateZ(Math.PI / 2), x + s * 1.2, 0.55, wz, dark);
      kit.geo(new THREE.CylinderGeometry(0.3, 0.3, 0.42, 12).rotateZ(Math.PI / 2), x + s * 1.2, 0.55, wz, chrome);
    }
  }
  kit.solid(x - 1.4, 0, z - 4.6, x + 1.4, 3.1, z + 4.5);
}

/**
 * The fire station garage: a big red fire engine, the brass pole down from
 * upstairs, helmets and jackets on hooks, lockers, coiled hoses and a table
 * where the crew have a cup of tea.
 */
export function buildFireStation({ kit, i18n }: RoomContext): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: tiles('#b8bcc2', '#a9aeb5', 6), floorTile: 4, wall: 0xe9c6b0, ceiling: 0xf0ece6, windows: true, lamps: [3, 2] }, i18n.t('exit'));
  const hw = W / 2;
  const hd = D / 2;
  const spots: RoomSpot[] = [];

  fireTruck(kit, -6, -1);
  kit.box(-9, 0.002, -6, -3, 0.012, 4, 0xf2c230, false, { rough: 0.8 });
  spots.push({ x: -3.6, z: 2.5, facing: -Math.PI / 2, kind: 'look' }, { x: -8.5, z: -2, facing: Math.PI / 2, kind: 'look' }, { x: -6, z: 5, facing: Math.PI, kind: 'look' });
  spots.push({ x: -3.8, z: -3.5, facing: -Math.PI / 2, kind: 'work', who: 'staff' });

  // Fire pole through a hole in the ceiling.
  kit.cylinder(4, 0, -hd + 3, 0.08, H, kit.mat(0xd8b04a, { rough: 0.2, metal: 0.95 }));
  kit.geo(new THREE.TorusGeometry(0.6, 0.08, 8, 24).rotateX(Math.PI / 2), 4, H - 0.05, -hd + 3, kit.mat(0x3a3f45));
  kit.geo(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 24), 4, 0.04, -hd + 3, kit.mat(0x2f6fd6, { rough: 0.9 }));
  spots.push({ x: 5.5, z: -hd + 4, facing: -2.2, kind: 'look' });

  // Helmets and jackets on hooks along the back wall, lockers beside them.
  for (let i = 0; i < 6; i++) {
    const x = 7 + i * 1.2;
    kit.box(x - 0.3, 1.1, -hd + 0.05, x + 0.3, 2.1, -hd + 0.3, 0xf2c230, false, { rough: 0.8 });
    kit.sphere(x, 2.35, -hd + 0.3, 0.2, kit.mat(0xf2c230, { rough: 0.3 }));
    kit.box(x - 0.25, 0, -hd + 0.2, x + 0.25, 0.35, -hd + 0.6, 0x1c1d20, false);
  }
  spots.push({ x: 10, z: -hd + 2.2, facing: Math.PI, kind: 'look' });
  for (let i = 0; i < 5; i++) kit.box(hw - 0.6, 0, -hd + 1 + i * 0.95, hw, 2.1, -hd + 1.9 + i * 0.95, 0xc8322a);

  // Coiled hoses and an extinguisher by the side wall.
  for (let i = 0; i < 3; i++) kit.geo(new THREE.TorusGeometry(0.42, 0.13, 8, 20).rotateX(Math.PI / 2), hw - 1.2, 0.13 + i * 0.26, 2, kit.mat(0xf4f1ea, { rough: 0.8 }));
  kit.cylinder(hw - 0.5, 0, 4, 0.14, 0.6, 0xd01e1e);

  // Crew table with mugs.
  kit.box(6, 0, 3, 10, 0.78, 5, 0x8a5a36);
  for (const [mx, mz, c] of [[6.8, 3.6, 0xffffff], [8.5, 4.4, 0x3fa7ff], [9.3, 3.4, 0xf2c230]] as const) kit.cylinder(mx, 0.78, mz, 0.06, 0.12, c, false);
  for (const [cx, cz, f] of [[7, 2.3, 0], [9, 2.3, 0], [7, 5.7, Math.PI], [9, 5.7, Math.PI]] as const) {
    kit.box(cx - 0.25, 0.42, cz - 0.25, cx + 0.25, 0.47, cz + 0.25, 0x3a3f45, false);
    spots.push({ x: cx, z: cz, facing: f, kind: 'sit', who: f === 0 ? 'staff' : 'any' });
  }
  kit.panel(board('🚒 112', [], '#c8322a', '#ffffff', 512, 256), 0, 4.5, -hd + 0.06, 3, 1.5, 0);
  return { spots, visitors: 5, kids: 0.6, lines: ['🚒', '🧯', '💪', '😄', '🔥', '🚨'], aisleZ: hd - 2.5, uniform: [0x1f2a44, 0x1f2a44] };
}
