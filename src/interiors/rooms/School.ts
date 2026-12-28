import * as THREE from 'three';
import { blackboard, board, carpet, painting, woodFloor } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 24;
const D = 18;
const H = 4.2;
const BOOK_COLORS = [0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b, 0xf07830, 0x7b4f9d, 0x2ab0b0];

/**
 * A sunny classroom: a chalk-drawn blackboard, the teacher's desk with a
 * globe, four rows of little desks, bookshelves, a reading rug with bean
 * bags, the alphabet along the wall and children's drawings.
 */
export function buildSchool({ kit, i18n, rng }: RoomContext): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: woodFloor('#c49a64'), floorTile: 3, wall: 0xfff1d0, ceiling: 0xfdfbf5, windows: true, lamps: [3, 3] }, i18n.t('exit'));
  const hw = W / 2;
  const hd = D / 2;
  const spots: RoomSpot[] = [];

  // Blackboard, alphabet strip and the teacher's corner.
  kit.box(-4, 0.9, -hd, 4, 3.5, -hd + 0.08, 0x6b4a34, false);
  kit.panel(blackboard(), 0, 2.2, -hd + 0.1, 7.6, 2.5, 0);
  kit.box(-3.8, 0.88, -hd + 0.1, 3.8, 0.95, -hd + 0.3, 0x6b4a34, false);
  kit.panel(board('A B C D E F G H I J K L M', [], '#fff8e8', '#d9774a', 1024, 96), 0, 3.8, -hd + 0.06, 11, 0.55, 0);
  const desk = kit.mat(0xb07a45, { rough: 0.6 });
  kit.box(-8, 0, -hd + 2.2, -5, 0.78, -hd + 3.2, desk);
  kit.cylinder(-5.8, 0.78, -hd + 2.6, 0.04, 0.3, 0x6b4a34, false);
  kit.sphere(-5.8, 1.28, -hd + 2.6, 0.24, kit.mat(0x3fa7ff, { rough: 0.4 }));
  kit.box(-7.6, 0.78, -hd + 2.4, -7.0, 0.9, -hd + 2.9, 0xd8322a, false);
  spots.push({ x: -4, z: -hd + 2.2, facing: 0, kind: 'stand', who: 'staff' });

  // Four rows of pupil desks with chairs (kids face the board).
  const top = kit.mat(0xf2c230, { rough: 0.5 });
  const legs = kit.mat(0x8e949a, { rough: 0.4, metal: 0.6 });
  const chairColors = [0xd8322a, 0x2f6fd6, 0x2f8f5b, 0xf07830];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x = -7.5 + c * 5;
      const z = -3.6 + r * 2.5;
      kit.box(x - 0.65, 0.68, z - 0.38, x + 0.65, 0.73, z + 0.38, top, false);
      for (const [lx, lz] of [[-0.58, -0.3], [0.58, -0.3], [-0.58, 0.3], [0.58, 0.3]]) kit.box(x + (lx as number) - 0.03, 0, z + (lz as number) - 0.03, x + (lx as number) + 0.03, 0.68, z + (lz as number) + 0.03, legs, false);
      kit.solid(x - 0.65, 0, z - 0.38, x + 0.65, 0.73, z + 0.38);
      // Chair behind the desk.
      const cz = z + 0.72;
      const chair = kit.mat(chairColors[(r + c) % chairColors.length] ?? 0xd8322a, { rough: 0.5 });
      kit.box(x - 0.24, 0.4, cz - 0.22, x + 0.24, 0.45, cz + 0.22, chair, false);
      kit.box(x - 0.24, 0.45, cz + 0.2, x + 0.24, 0.85, cz + 0.24, chair, false);
      for (const [lx, lz] of [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]]) kit.box(x + (lx as number) - 0.02, 0, cz + (lz as number) - 0.02, x + (lx as number) + 0.02, 0.4, cz + (lz as number) + 0.02, legs, false);
      // A book or pencil case on some desks.
      if (rng.chance(0.6)) kit.box(x - 0.2, 0.73, z - 0.15, x + 0.15, 0.78, z + 0.1, rng.pick(BOOK_COLORS), false);
      spots.push({ x, z: cz + 0.05, facing: Math.PI, kind: 'sit', ax: x + 1.5, az: cz, who: 'kid' });
    }
  }

  // Bookshelves on the left wall.
  for (let s = 0; s < 3; s++) {
    const z = -5 + s * 3.4;
    kit.box(-hw, 0, z - 1.4, -hw + 0.5, 2.1, z + 1.4, 0xa87a4a);
    for (let shelf = 0; shelf < 4; shelf++) {
      const y = 0.15 + shelf * 0.5;
      let bz = z - 1.3;
      while (bz < z + 1.25) {
        const t = rng.range(0.05, 0.12);
        kit.box(-hw + 0.52, y, bz, -hw + 0.56 + rng.range(0.18, 0.28), y + rng.range(0.28, 0.4), bz + t, rng.pick(BOOK_COLORS), false);
        bz += t + 0.01;
      }
    }
    spots.push({ x: -hw + 1.3, z, facing: -Math.PI / 2, kind: 'browse', ax: -hw + 2.2, az: z });
  }

  // Reading corner: rug and bean bags (front right).
  const rug = kit.own(carpet('#7fbf6a'));
  kit.geo(new THREE.PlaneGeometry(5, 4).rotateX(-Math.PI / 2), hw - 3.5, 0.015, hd - 4.5, kit.mat(0xffffff, { map: rug, rough: 1 }));
  for (const [bx, bz, color] of [[hw - 4.8, hd - 5.2, 0xff7eb6], [hw - 2.2, hd - 5.5, 0x3fa7ff], [hw - 3.4, hd - 3.3, 0xffd23f]] as const) {
    kit.sphere(bx, 0.3, bz, 0.5, kit.mat(color, { rough: 0.9 }));
    spots.push({ x: bx, z: bz + 0.1, facing: Math.PI / 2, kind: 'sit', who: 'kid' });
  }

  // Children's drawings along the right wall, plants and a clock.
  for (let i = 0; i < 5; i++) {
    const z = -hd + 2 + i * 2.4;
    kit.panel(painting(31 + i), hw - 0.03, 2.9, z, 1.1, 1.35, -Math.PI / 2);
  }
  kit.panel(board('12', [], '#ffffff', '#1d2a44', 256, 256), 4.8, 3.2, -hd + 0.06, 0.8, 0.8, 0);
  for (const [px, pz] of [[hw - 0.8, -hd + 0.8], [-hw + 0.8, hd - 0.8]]) {
    kit.cylinder(px, 0, pz, 0.3, 0.5, 0xd9774a, true, 0.35);
    kit.sphere(px, 0.95, pz, 0.55, kit.mat(0x4f9a4a, { rough: 0.9 }));
  }
  return { spots, visitors: 14, kids: 1, lines: ['✏️', '📚', '🔤', '➕', '🎨', '🙋', '😄', '🌍'], aisleZ: hd - 2.5, uniform: [0x7b4f9d, 0x3a3f45] };
}
