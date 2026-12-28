import * as THREE from 'three';
import type { StringKey } from '../../core/I18n';
import type { InteriorKit } from '../InteriorKit';
import { board, carpet, tiles, woodFloor } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot, ShopKind } from './RoomTypes';

const W = 22;
const D = 18;
const H = 4.4;
export const BRIGHT = [0xff5a4f, 0x3fa7ff, 0xffd23f, 0x6ccf5f, 0xb07bff, 0xff9f43, 0x2ec4b6, 0xff7eb6];

/** What each shop puts on its shelves (a small prop at shelf position x, y, z). */
export const GOODS: Record<ShopKind, (kit: InteriorKit, x: number, y: number, z: number, i: number) => void> = {
  toyshop: (kit, x, y, z, i) => {
    const color = BRIGHT[i % BRIGHT.length] ?? 0xff5a4f;
    if (i % 3 === 0) kit.sphere(x, y + 0.14, z, 0.14, kit.mat(color, { rough: 0.4 }));
    else if (i % 3 === 1) kit.box(x - 0.13, y, z - 0.13, x + 0.13, y + 0.26, z + 0.13, color, false, { rough: 0.5 });
    else {
      // Teddy bear.
      const fur = kit.mat(0xb07a45, { rough: 1 });
      kit.sphere(x, y + 0.14, z, 0.15, fur);
      kit.sphere(x, y + 0.36, z, 0.11, fur);
      kit.sphere(x - 0.08, y + 0.45, z, 0.04, fur);
      kit.sphere(x + 0.08, y + 0.45, z, 0.04, fur);
    }
  },
  bakery: (kit, x, y, z, i) => {
    if (i % 2 === 0) kit.geo(new THREE.CapsuleGeometry(0.1, 0.25, 4, 10).rotateZ(Math.PI / 2), x, y + 0.1, z, kit.mat(0xc98a44, { rough: 0.8 }));
    else {
      kit.cylinder(x, y, z, 0.16, 0.16, kit.mat(i % 4 === 1 ? 0xffc0d8 : 0xfff4e0, { rough: 0.6 }), false);
      kit.sphere(x, y + 0.2, z, 0.04, kit.mat(0xd01e3a, { rough: 0.3 }));
    }
  },
  icecream: (kit, x, y, z, i) => {
    kit.cylinder(x, y, z, 0.17, 0.14, kit.mat(0xf4f4f0, { metal: 0.6, rough: 0.3 }), false);
    kit.sphere(x, y + 0.14, z, 0.15, kit.mat([0xffd6e8, 0xfff4c0, 0xc8f0d0, 0x8a5a36, 0xffb3a0, 0xd8c8ff][i % 6] ?? 0xffd6e8, { rough: 0.9 }));
  },
  bookshop: (kit, x, y, z, i) => {
    let bx = x - 0.3;
    for (let b = 0; b < 5; b++) {
      const w = 0.07 + ((i + b) % 3) * 0.02;
      kit.box(bx, y, z - 0.1, bx + w, y + 0.26 + ((i * 3 + b) % 4) * 0.03, z + 0.1, BRIGHT[(i + b) % BRIGHT.length] ?? 0x3fa7ff, false, { rough: 0.7 });
      bx += w + 0.01;
    }
  },
  grocery: (kit, x, y, z, i) => {
    kit.box(x - 0.28, y, z - 0.18, x + 0.28, y + 0.12, z + 0.18, 0xb58a5a, false, { rough: 0.9 });
    const fruit = [0xd8322a, 0xff9f43, 0x6ccf5f, 0xffd23f][i % 4] ?? 0xd8322a;
    for (let f = 0; f < 3; f++) kit.sphere(x - 0.16 + f * 0.16, y + 0.18, z, 0.07, kit.mat(fruit, { rough: 0.5 }));
  },
  petshop: (kit, x, y, z, i) => {
    if (i % 3 === 0) {
      // A little fish tank with a glowing fish.
      kit.box(x - 0.25, y, z - 0.15, x + 0.25, y + 0.3, z + 0.15, kit.mat(0x7fc8f0, { rough: 0.05, opacity: 0.45 }), false);
      kit.sphere(x, y + 0.15, z, 0.05, kit.mat(0xff9f43, { emissive: 0xff7a20, emissiveIntensity: 0.6 }));
    } else if (i % 3 === 1) {
      // Bag of pet food.
      kit.box(x - 0.14, y, z - 0.08, x + 0.14, y + 0.34, z + 0.08, BRIGHT[i % BRIGHT.length] ?? 0x3fa7ff, false);
    } else {
      // A bunny resting on straw.
      kit.box(x - 0.2, y, z - 0.15, x + 0.2, y + 0.04, z + 0.15, 0xe8c070, false);
      const fur = kit.mat(i % 2 ? 0xf4f2ea : 0xb08a6a, { rough: 1 });
      kit.sphere(x, y + 0.12, z, 0.12, fur);
      kit.sphere(x, y + 0.24, z + 0.08, 0.07, fur);
      kit.box(x - 0.04, y + 0.3, z + 0.06, x - 0.01, y + 0.42, z + 0.09, fur, false);
      kit.box(x + 0.01, y + 0.3, z + 0.06, x + 0.04, y + 0.42, z + 0.09, fur, false);
    }
  },
  flowers: (kit, x, y, z, i) => {
    kit.cylinder(x, y, z, 0.13, 0.22, kit.mat(0x9aa0a8, { metal: 0.6, rough: 0.3 }), false, 0.15);
    const color = [0xff5a7a, 0xffd23f, 0xb07bff, 0xffffff, 0xff9f43][i % 5] ?? 0xff5a7a;
    for (let f = 0; f < 5; f++) {
      const a = f * 1.25;
      kit.box(x + Math.cos(a) * 0.05 - 0.005, y + 0.2, z + Math.sin(a) * 0.05 - 0.005, x + Math.cos(a) * 0.05 + 0.005, y + 0.45, z + Math.sin(a) * 0.05 + 0.005, 0x4f8a3a, false);
      kit.sphere(x + Math.cos(a) * 0.08, y + 0.47, z + Math.sin(a) * 0.08, 0.06, kit.mat(color, { rough: 0.6 }));
    }
  },
  sports: (kit, x, y, z, i) => {
    const color = BRIGHT[i % BRIGHT.length] ?? 0xff5a4f;
    if (i % 3 === 0) {
      kit.sphere(x, y + 0.14, z, 0.14, kit.mat(0xffffff, { rough: 0.5 }));
      kit.sphere(x, y + 0.14, z, 0.145, kit.mat(0x1d2a44, { rough: 0.5, opacity: 0.35 }));
    } else if (i % 3 === 1) {
      // Sneakers.
      kit.box(x - 0.18, y, z - 0.06, x - 0.02, y + 0.09, z + 0.12, color, false);
      kit.box(x + 0.02, y, z - 0.06, x + 0.18, y + 0.09, z + 0.12, color, false);
    } else {
      // A skateboard standing up.
      kit.box(x - 0.1, y, z - 0.02, x + 0.1, y + 0.55, z + 0.02, color, false);
    }
  },
};

export const LOOK: Record<ShopKind, { floor: () => THREE.Texture; wall: number; title: StringKey; lines: string[]; apron: number }> = {
  petshop: { floor: () => tiles('#f4f0e6', '#d8e8c8', 4), wall: 0xeef8e8, title: 'shopPets', lines: ['🐰', '🐠', '🐶', '🐹', '🥰'], apron: 0x2f8f5b },
  flowers: { floor: () => woodFloor('#b98a5a'), wall: 0xfff0f4, title: 'shopFlowers', lines: ['🌷', '🌻', '🌹', '💐', '😊'], apron: 0xff7eb6 },
  sports: { floor: () => tiles('#e8eef8', '#c8d4e8', 4), wall: 0xf0f4fa, title: 'shopSports', lines: ['⚽', '🏀', '🛹', '👟', '💪'], apron: 0x2f6fd6 },
  toyshop: { floor: () => carpet('#6a8fd8'), wall: 0xffe9f2, title: 'shopToys', lines: ['🧸', '🚂', '🎈', '🪁', '😍'], apron: 0xff7eb6 },
  bakery: { floor: () => tiles('#fbf3e6', '#e8c9a0', 4), wall: 0xfff3dc, title: 'shopBakery', lines: ['🥐', '🍞', '🎂', '😋', '🍪'], apron: 0xf4f4f0 },
  icecream: { floor: () => tiles('#ffe0ee', '#d8f4ff', 4), wall: 0xfff8ff, title: 'shopIceCream', lines: ['🍦', '🍨', '😋', '🍓', '🍫'], apron: 0x7fd8ff },
  bookshop: { floor: () => woodFloor('#9a6a3a'), wall: 0xf1e6d2, title: 'shopBooks', lines: ['📚', '📖', '🐉', '🚀', '🤓'], apron: 0x2f8f5b },
  grocery: { floor: () => tiles('#f4f4f0', '#dde6dd', 5), wall: 0xf4fbf4, title: 'shopGrocery', lines: ['🍎', '🥕', '🍌', '🛒', '🧀'], apron: 0x6ccf5f },
};

/**
 * A small corner shop in five flavours (toys, bakery, ice cream, books,
 * groceries): shelves along the walls and a middle island full of goods,
 * a counter with a shopkeeper, a sign, and (café shops) little tables.
 */
export function buildShop({ kit, i18n }: RoomContext, kind: ShopKind): RoomContent {
  const look = LOOK[kind];
  kit.shell({ width: W, depth: D, height: H, floor: look.floor(), floorTile: kind === 'toyshop' ? 3 : 2, wall: look.wall, ceiling: 0xfdfcf8, windows: false, lamps: [3, 2] }, i18n.t('exit'));
  const hw = W / 2;
  const hd = D / 2;
  const spots: RoomSpot[] = [];
  const shelfMat = kit.mat(kind === 'bookshop' ? 0x7a5230 : 0xf4f1ea, { rough: 0.6 });

  // Wall shelves (left and right) with goods.
  let n = 0;
  for (const side of [-1, 1]) {
    const x = side * (hw - 0.35);
    kit.box(x - 0.35, 0, -hd + 1, x + 0.35, 2.4, hd - 2.5, shelfMat);
    for (let level = 0; level < 4; level++) {
      const y = 0.35 + level * 0.55;
      kit.box(x - 0.36, y - 0.03, -hd + 1, x + 0.36, y, hd - 2.5, shelfMat, false);
      for (let z = -hd + 1.5; z < hd - 2.8; z += 0.75) GOODS[kind](kit, x - side * 0.45, y, z, n++);
    }
    for (let z = -hd + 2.5; z < hd - 3; z += 3.2) spots.push({ x: x - side * 1.3, z, facing: side > 0 ? Math.PI / 2 : -Math.PI / 2, kind: 'browse' });
  }
  // Middle island (skipped in café shops, which get tables instead).
  const cafe = kind === 'bakery' || kind === 'icecream';
  if (!cafe) {
    // Two rows of islands, with room to walk round them.
    for (const [cx, cz] of [[-4, -2.5], [4, -2.5], [-4, 2.5], [4, 2.5]] as const) {
      kit.box(cx - 2.5, 0, cz - 1, cx + 2.5, 1.0, cz + 1, shelfMat);
      for (let x = cx - 2.1; x <= cx + 2.1; x += 0.7) {
        GOODS[kind](kit, x, 1.0, cz - 0.6, n++);
        GOODS[kind](kit, x, 1.0, cz + 0.6, n++);
      }
      spots.push({ x: cx, z: cz + 2.1, facing: Math.PI, kind: 'browse' });
    }
    spots.push({ x: 0, z: 0, facing: -Math.PI / 2, kind: 'browse' });
  } else {
    for (const [tx, tz] of [[-5, -1], [0, -1], [5, -1], [-2.5, 3], [2.5, 3]] as const) {
      kit.cylinder(tx, 0, tz, 0.08, 0.72, 0x3a3f45);
      kit.cylinder(tx, 0.72, tz, 0.55, 0.04, kit.mat(0xffffff, { rough: 0.3 }), false);
      for (const s of [-1, 1]) {
        kit.cylinder(tx + s * 0.9, 0, tz, 0.2, 0.45, kit.mat(look.apron, { rough: 0.5 }));
        spots.push({ x: tx + s * 0.9, z: tz, facing: s > 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'sit' });
      }
    }
  }

  // Counter at the back with a glass front (goods on show) and the shopkeeper.
  kit.box(-4, 0, -hd + 1.6, 4, 1.05, -hd + 2.5, kit.mat(look.apron, { rough: 0.4 }));
  kit.box(-3.9, 1.05, -hd + 1.6, 3.9, 1.1, -hd + 2.5, 0xf4f4f0, false);
  if (cafe) {
    kit.box(-3.8, 1.1, -hd + 1.7, 3.8, 1.5, -hd + 2.45, kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.3 }), false);
    for (let x = -3.4; x <= 3.4; x += 0.8) GOODS[kind](kit, x, 1.1, -hd + 2.05, n++);
  }
  kit.box(2.5, 1.1, -hd + 1.8, 3.3, 1.45, -hd + 2.3, 0x3a3f45, false); // till
  spots.push({ x: 0, z: -hd + 1.0, facing: 0, kind: 'work', who: 'staff' });
  spots.push({ x: -1, z: -hd + 3.4, facing: Math.PI, kind: 'stand' });
  // Big sign above the counter.
  kit.panel(board(i18n.t(look.title), [], '#ffffff', '#f2701d', 1024, 200), 0, 3.3, -hd + 0.06, 7, 1.35, 0, 0.3);
  return { spots, visitors: 5, kids: 0.45, lines: look.lines, aisleZ: hd - 2.2, uniform: [look.apron, 0x2e3a5a] };
}
