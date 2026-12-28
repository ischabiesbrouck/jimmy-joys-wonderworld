import * as THREE from 'three';
import type { Random } from '../../core/Random';
import type { InteriorKit } from '../InteriorKit';
import { board, carpet, painting, woodFloor } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 30;
const D = 24;
const H = 6.5;
const SPINES = [0xd8322a, 0x3fa7ff, 0xffd23f, 0x6ccf5f, 0xb07bff, 0xff9f43, 0x2f4f8a, 0x8a5a36, 0xf4f1ea, 0x2e8a7a];
const WOOD = 0x7a5230;

/**
 * One shelf full of books standing between a0 and a1 along `along`, at
 * height y, centered on `c` across (books of different widths, heights and
 * colors; now and then one leaning or lying flat).
 */
function bookRow(kit: InteriorKit, rng: Random, along: 'x' | 'z', a0: number, a1: number, y: number, c: number): void {
  let a = a0 + 0.04;
  while (a < a1 - 0.2) {
    const w = rng.range(0.05, 0.12);
    const h = rng.range(0.24, 0.36);
    const color = rng.pick(SPINES);
    if (rng.chance(0.04)) {
      // A little pile lying flat.
      for (let k = 0; k < 3; k++) {
        const lh = 0.05;
        if (along === 'x') kit.box(a, y + k * lh, c - 0.11, a + 0.3, y + (k + 1) * lh, c + 0.11, rng.pick(SPINES), false);
        else kit.box(c - 0.11, y + k * lh, a, c + 0.11, y + (k + 1) * lh, a + 0.3, rng.pick(SPINES), false);
      }
      a += 0.36;
      continue;
    }
    if (rng.chance(0.06)) {
      a += rng.range(0.1, 0.3); // a gap where a book is borrowed
      continue;
    }
    if (along === 'x') kit.box(a, y, c - 0.1, a + w, y + h, c + 0.1, color, false);
    else kit.box(c - 0.1, y, a, c + 0.1, y + h, a + w, color, false);
    a += w + 0.006;
  }
}

/** A tall bookcase against a wall (or a freestanding one, books on both faces). */
function bookcase(kit: InteriorKit, rng: Random, along: 'x' | 'z', a0: number, a1: number, c: number, depth: number, height: number, shelves: number, twoSided = false, faceDir = 1): void {
  const hd = depth / 2;
  if (along === 'x') kit.box(a0, 0, c - hd, a1, height, c + hd, WOOD);
  else kit.box(c - hd, 0, a0, c + hd, height, a1, WOOD);
  const step = (height - 0.25) / shelves;
  for (let s = 0; s < shelves; s++) {
    const y = 0.12 + s * step;
    // Books stand in front of the carcass face(s).
    for (const side of twoSided ? [-1, 1] : [faceDir]) {
      const face = c + side * (hd + 0.1);
      bookRow(kit, rng, along, a0, a1, y, face);
      // The shelf board under the books.
      if (along === 'x') kit.box(a0, y - 0.04, face - 0.13, a1, y, face + 0.13, WOOD, false);
      else kit.box(face - 0.13, y - 0.04, a0, face + 0.13, y, a1, WOOD, false);
    }
  }
}

/**
 * The library: wall-to-wall bookcases, rows of shelves to browse, reading
 * tables with green lamps, computers, a story corner with a big chair, a rug
 * and bean bags for the little ones, a globe, paper birds hanging from the
 * ceiling, and the librarian's desk by the door. Quiet please!
 */
export function buildLibrary({ kit, i18n, rng }: RoomContext): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: woodFloor('#b08458'), floorTile: 3, wall: 0xf3e6cc, ceiling: 0xfbf6ea, windows: true, lamps: [4, 3], lampColor: 0xfff0d0 }, i18n.t('exit'));
  const hw = W / 2;
  const hd = D / 2;
  const spots: RoomSpot[] = [];
  const seats: NonNullable<RoomContent['seats']> = [];

  // Bookcases along the back wall, and the back half of both side walls.
  bookcase(kit, rng, 'x', -hw + 0.3, hw - 0.3, -hd + 0.35, 0.5, 4.4, 6);
  bookcase(kit, rng, 'z', -hd + 0.8, -1, -hw + 0.35, 0.5, 4.4, 6);
  bookcase(kit, rng, 'z', -hd + 0.8, -1, hw - 0.35, 0.5, 4.4, 6, false, -1);
  for (let x = -hw + 2; x < hw - 2; x += 3.5) spots.push({ x, z: -hd + 1.6, facing: Math.PI, kind: 'browse' });
  for (const s of [-1, 1]) for (let z = -hd + 2.5; z < -1; z += 3) spots.push({ x: s * (hw - 1.6), z, facing: s * Math.PI / 2, kind: 'browse' });
  // A rolling ladder on the back wall.
  kit.geo(new THREE.BoxGeometry(0.08, 4.6, 0.08).rotateX(0.18), -6, 2.3, -hd + 1.05, kit.mat(0x5a3a22));
  kit.geo(new THREE.BoxGeometry(0.08, 4.6, 0.08).rotateX(0.18), -5.3, 2.3, -hd + 1.05, kit.mat(0x5a3a22));
  for (let r = 0; r < 9; r++) kit.box(-6, 0.3 + r * 0.5, -hd + 1.4 - r * 0.09, -5.3, 0.34 + r * 0.5, -hd + 1.48 - r * 0.09, 0x5a3a22, false);

  // Freestanding double-sided shelves on the left, with aisles between.
  for (const z of [-7, -3.5]) {
    bookcase(kit, rng, 'x', -12.5, -4, z, 0.6, 2.2, 4, true);
    spots.push({ x: -10, z: z - 1.1, facing: 0, kind: 'browse' }, { x: -6.5, z: z + 1.1, facing: Math.PI, kind: 'browse' });
  }

  // Reading tables with green lamps (and chairs the explorer can sit on).
  const tables: Array<[number, number]> = [[2, -6], [8, -6], [2, -1.5], [8, -1.5]];
  for (const [tx, tz] of tables) {
    kit.box(tx - 1.6, 0.74, tz - 0.7, tx + 1.6, 0.8, tz + 0.7, 0x9a6a3a);
    for (const [lx, lz] of [[-1.5, -0.6], [1.5, -0.6], [-1.5, 0.6], [1.5, 0.6]] as const) kit.box(tx + lx - 0.05, 0, tz + lz - 0.05, tx + lx + 0.05, 0.74, tz + lz + 0.05, 0x5a3a22, false);
    kit.solid(tx - 1.6, 0, tz - 0.7, tx + 1.6, 0.8, tz + 0.7);
    // Banker's lamp: brass stem, green shade, warm glow.
    kit.cylinder(tx, 0.8, tz, 0.03, 0.35, kit.mat(0xd8b04a, { metal: 0.8, rough: 0.3 }), false);
    kit.geo(new THREE.CylinderGeometry(0.06, 0.22, 0.16, 12, 1, true), tx, 1.2, tz, kit.mat(0x1f7a4a, { rough: 0.3, emissive: 0x2a6a3a, emissiveIntensity: 0.4 }));
    kit.light(tx, 1.1, tz, 0xffe6b0, 1.6, 4);
    // Open books on the table.
    for (const s of [-1, 1]) {
      kit.geo(new THREE.BoxGeometry(0.5, 0.03, 0.34), tx + s * 0.8, 0.82, tz + s * 0.15, kit.mat(0xfaf4e4), 0.1 * s);
    }
    for (const s of [-1, 1]) {
      for (const cx of [-0.8, 0.8]) {
        const cz = tz + s * 1.1;
        kit.box(tx + cx - 0.24, 0.44, cz - 0.22, tx + cx + 0.24, 0.5, cz + 0.22, 0x8a5a36, false);
        kit.box(tx + cx - 0.24, 0.5, cz + s * 0.2 - 0.03, tx + cx + 0.24, 1.0, cz + s * 0.2 + 0.03, 0x8a5a36, false);
        const facing = s > 0 ? Math.PI : 0;
        seats.push({ x: tx + cx, z: cz, facing });
        spots.push({ x: tx + cx, z: cz, facing, kind: 'sit' });
      }
    }
  }

  // Computers along the right wall's front half.
  for (const z of [1.5, 4, 6.5]) {
    const x = hw - 0.9;
    kit.box(x - 0.5, 0.72, z - 0.9, x + 0.5, 0.78, z + 0.9, 0xf4f1ea);
    kit.box(x - 0.45, 0, z - 0.85, x + 0.45, 0.72, z - 0.8, 0xd8d2c6, false);
    kit.box(x - 0.45, 0, z + 0.8, x + 0.45, 0.72, z + 0.85, 0xd8d2c6, false);
    kit.solid(x - 0.5, 0, z - 0.9, x + 0.5, 0.78, z + 0.9);
    kit.box(x + 0.1, 0.78, z - 0.05, x + 0.16, 1.0, z + 0.05, 0x3a3f45, false);
    kit.box(x - 0.02, 0.95, z - 0.4, x + 0.06, 1.35, z + 0.4, 0x2a2c30, false);
    kit.box(x - 0.04, 0.98, z - 0.36, x - 0.02, 1.32, z + 0.36, kit.mat(0x8fd0ff, { emissive: 0x6fb8ff, emissiveIntensity: 0.9 }), false);
    kit.box(x - 0.4, 0.78, z - 0.25, x - 0.2, 0.8, z + 0.25, 0xe8e8e8, false);
    kit.box(x - 1.1, 0.44, z - 0.22, x - 0.7, 0.5, z + 0.22, 0x3fa7ff, false);
    seats.push({ x: x - 0.9, z, facing: Math.PI / 2 });
    spots.push({ x: x - 0.9, z, facing: Math.PI / 2, kind: 'sit' });
  }

  // The story corner (front left): a round rug, bean bags, a big storyteller's chair and a picture-book sign.
  const sx = -9;
  const sz = 5.5;
  kit.geo(new THREE.CylinderGeometry(3.6, 3.6, 0.02, 40), sx, 0.01, sz, kit.mat(0xffffff, { map: carpet('#e8a040'), rough: 0.95 }));
  kit.geo(new THREE.TorusGeometry(3.4, 0.06, 6, 48).rotateX(Math.PI / 2), sx, 0.03, sz, kit.mat(0xd8322a));
  kit.box(sx - 0.7, 0, sz - 3.2, sx + 0.7, 0.5, sz - 2.4, 0x6a3a8a);
  kit.box(sx - 0.7, 0.5, sz - 3.3, sx + 0.7, 1.7, sz - 3.0, 0x6a3a8a);
  kit.box(sx - 0.8, 0.5, sz - 3.2, sx - 0.65, 0.9, sz - 2.4, 0x6a3a8a, false);
  kit.box(sx + 0.65, 0.5, sz - 3.2, sx + 0.8, 0.9, sz - 2.4, 0x6a3a8a, false);
  spots.push({ x: sx, z: sz - 2.75, facing: 0, kind: 'sit', who: 'staff', uniform: [0x6a3a8a, 0x2e3a5a] });
  const bags = [0xff5a4f, 0x3fa7ff, 0xffd23f, 0x6ccf5f, 0xff7eb6, 0xb07bff];
  bags.forEach((color, i) => {
    const a = -0.9 + i * 0.36;
    const bx = sx + Math.sin(a) * 2.1;
    const bz = sz - 1 + Math.cos(a) * 1.6;
    kit.geo(new THREE.SphereGeometry(0.45, 14, 10).scale(1, 0.55, 1), bx, 0.22, bz, kit.mat(color, { rough: 0.9 }));
    spots.push({ x: bx, z: bz, facing: Math.atan2(sx - bx, sz - 2.75 - bz), kind: 'sit', who: 'kid' });
  });
  // The sign hangs on two strings above the storyteller's chair.
  kit.panel(board(`📖 ${i18n.t('libraryStoryCorner')}`, [], '#ff9f43', '#ffffff', 1280, 200), sx, 3.0, sz - 3.45, 4.4, 0.69, 0);
  for (const s of [-1, 1]) kit.geo(new THREE.CylinderGeometry(0.008, 0.008, H - 3.35, 3), sx + s * 2, (H + 3.35) / 2, sz - 3.46, kit.mat(0x9aa0a8));
  // Low picture-book boxes round the rug.
  for (const bx of [sx - 3.2, sx + 3.2]) {
    kit.box(bx - 0.6, 0, sz - 0.4, bx + 0.6, 0.5, sz + 0.4, 0xffd23f);
    for (let k = 0; k < 6; k++) kit.box(bx - 0.5 + k * 0.17, 0.5, sz - 0.25, bx - 0.38 + k * 0.17, 0.85, sz + 0.25, rng.pick(SPINES), false);
  }

  // The librarian's desk by the door (front right), with a returns trolley and a stamp.
  kit.box(4, 0, hd - 4.4, 9, 1.05, hd - 3.6, 0x8a5a36);
  kit.box(3.9, 1.05, hd - 4.5, 9.1, 1.12, hd - 3.5, 0xd8c8a8);
  kit.box(6.2, 1.12, hd - 4.2, 6.4, 1.3, hd - 4.0, 0xd8322a, false);
  kit.box(7.2, 1.12, hd - 4.3, 8.0, 1.5, hd - 3.9, 0x2a2c30, false);
  kit.box(7.25, 1.17, hd - 4.31, 7.95, 1.45, hd - 4.29, kit.mat(0x8fd0ff, { emissive: 0x6fb8ff, emissiveIntensity: 0.8 }), false);
  spots.push({ x: 6.5, z: hd - 5, facing: 0, kind: 'work', who: 'staff' });
  kit.box(10, 0.15, hd - 4.6, 11.4, 1.0, hd - 4.0, 0x9aa0a8);
  for (let k = 0; k < 8; k++) kit.box(10.05 + k * 0.17, 1.0, hd - 4.5, 10.18 + k * 0.17, 1.3, hd - 4.1, rng.pick(SPINES), false);
  kit.panel(board(`🤫 ${i18n.t('libraryQuiet')}`, [], '#2f4f8a', '#ffe9a8', 768, 160), 6.5, 2.6, hd - 0.04, 3.4, 0.7, Math.PI);

  // A globe on a stand, plants, and paper birds flying under the ceiling.
  kit.cylinder(-1.5, 0, 6, 0.25, 0.08, 0x5a3a22, false);
  kit.cylinder(-1.5, 0.08, 6, 0.04, 0.85, kit.mat(0xd8b04a, { metal: 0.8, rough: 0.3 }), false);
  kit.sphere(-1.5, 1.2, 6, 0.38, kit.mat(0x3f8ad8, { rough: 0.5 }));
  kit.geo(new THREE.TorusGeometry(0.42, 0.015, 4, 24), -1.5, 1.2, 6, kit.mat(0xd8b04a, { metal: 0.8, rough: 0.3 }));
  kit.solid(-1.8, 0, 5.7, -1.2, 1.6, 6.3);
  spots.push({ x: -1.5, z: 7, facing: Math.PI, kind: 'look' });
  for (const [px, pz] of [[-hw + 0.8, -0.2], [hw - 0.8, -0.2], [-2.5, hd - 1.2], [2.5, hd - 1.2]] as const) {
    kit.cylinder(px, 0, pz, 0.3, 0.5, 0xc8643a, true, 0.35);
    kit.sphere(px, 0.95, pz, 0.55, kit.mat(0x3f8a3a, { rough: 0.8 }));
  }
  const paper = kit.mat(0xffffff, { rough: 0.9 });
  const string = kit.mat(0x9aa0a8, { metal: 0.5, rough: 0.4 });
  for (let k = 0; k < 9; k++) {
    const bx = rng.range(-hw + 4, hw - 4);
    const bz = rng.range(-hd + 4, hd - 5);
    const by = rng.range(4.2, 5.4);
    const yaw = rng.range(0, Math.PI * 2);
    kit.geo(new THREE.ConeGeometry(0.22, 0.6, 3).rotateX(Math.PI / 2).scale(1, 0.25, 1), bx, by, bz, paper, yaw);
    for (const s of [-1, 1]) kit.geo(new THREE.BoxGeometry(0.42, 0.01, 0.24).rotateZ(s * 0.35), bx + Math.cos(yaw) * s * 0.22, by + 0.05, bz - Math.sin(yaw) * s * 0.22, kit.mat(rng.pick([0xffd23f, 0x7fd8ff, 0xff9fc0])), yaw);
    kit.geo(new THREE.CylinderGeometry(0.005, 0.005, H - by, 3), bx, (H + by) / 2, bz, string);
  }
  // Two paintings over the side cases.
  kit.panel(painting(401), -hw + 0.06, 5.2, 4, 1.6, 1.1, Math.PI / 2);
  kit.panel(painting(402), hw - 0.06, 5.2, -4, 1.6, 1.1, -Math.PI / 2);

  return {
    spots,
    seats,
    visitors: 14,
    kids: 0.55,
    lines: ['📚', '📖', '🤓', '🐉', '🚀', '🦄', '🤫', '💭'],
    aisleZ: hd - 2.5,
    uniform: [0x2f4f8a, 0x3a3f45],
  };
}
