import * as THREE from 'three';
import type { StringKey } from '../../core/I18n';
import type { InteriorKit } from '../InteriorKit';
import { board, carpet, marble, tiles } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 60;
const D = 50;
const H = 13;
const hw = W / 2;
const hd = D / 2;
/** The upper floor (a mezzanine over the food court at the back). */
const UP = 5.5;
const UP_Z = -9;
const SHOP_FRONT = 23;

interface ShopSpec {
  title: StringKey;
  color: number;
  goods: number[];
}

const LEFT: ShopSpec[] = [
  { title: 'shopToys', color: 0xff5a4f, goods: [0xff5a4f, 0x3fa7ff, 0xffd23f, 0xb07bff] },
  { title: 'shopSweets', color: 0xff7eb6, goods: [0xff5a7a, 0xffd23f, 0x6ccf5f, 0xffffff] },
  { title: 'shopClothes', color: 0x7b4f9d, goods: [0x2f6fd6, 0xd8322a, 0xf2c230, 0x2f8f5b] },
  { title: 'shopShoes', color: 0x3a4a6a, goods: [0xf4f4f0, 0x1c1c1c, 0xd8322a, 0x3fa7ff] },
  { title: 'shopGames', color: 0x2f6fd6, goods: [0x1c2a36, 0x6ccf5f, 0xff5a4f, 0xb07bff] },
];
const RIGHT: ShopSpec[] = [
  { title: 'shopBooks', color: 0x2f8f5b, goods: [0x3fa7ff, 0xffd23f, 0xd8322a, 0x7b4f9d] },
  { title: 'shopPets', color: 0x6ccf5f, goods: [0xf4f2ea, 0xb08a6a, 0xff9f43, 0x7fc8f0] },
  { title: 'shopIceCream', color: 0x7fd8ff, goods: [0xffd6e8, 0xfff4c0, 0xc8f0d0, 0x8a5a36] },
  { title: 'shopSports', color: 0xf07830, goods: [0xffffff, 0x1d2a44, 0xff5a4f, 0x6ccf5f] },
  { title: 'shopFlowers', color: 0xff9ec7, goods: [0xff5a7a, 0xffd23f, 0xb07bff, 0xffffff] },
];

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** One shop unit along a side wall (side = -1 left, +1 right), centered on z. */
function shopUnit(kit: InteriorKit, t: (k: StringKey) => string, side: number, z: number, spec: ShopSpec, spots: RoomSpot[]): void {
  const front = side * SHOP_FRONT;
  const back = side * (hw - 0.3);
  const lo = Math.min(front, back);
  const hi = Math.max(front, back);
  // Floor, back wall in the shop's color, and a ceiling over the unit.
  kit.box(lo, 0.005, z - 3.9, hi, 0.02, z + 3.9, kit.mat(0xffffff, { map: kit.own(tiles('#f8f6f0', hex(spec.color), 4)), rough: 0.5 }), false);
  kit.box(back - side * 0.05, 0, z - 3.9, back + side * 0.25, 4.6, z + 3.9, spec.color, false, { rough: 0.8 });
  kit.box(lo, 4.6, z - 4, hi, 5.0, z + 4, 0xf4f1ea);
  // Sign above the open front, facing the mall.
  kit.panel(board(t(spec.title), [], '#ffffff', hex(spec.color), 1024, 200), front - side * 0.03, 4.05, z, 6.4, 1.2, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0.5);
  // Shelves along both side walls, full of goods.
  for (const sz of [z - 3.3, z + 3.3]) {
    kit.box(lo + 1, 0, sz - 0.3, hi - 1, 2.2, sz + 0.3, 0xf4f4f0);
    for (let level = 0; level < 3; level++) {
      const y = 0.55 + level * 0.6;
      for (let k = 0; k < 6; k++) {
        const gx = lo + 1.4 + k * ((hi - lo - 2.8) / 5);
        const gz = sz - Math.sign(sz - z) * 0.35;
        const c = spec.goods[(k + level) % spec.goods.length] ?? spec.color;
        if ((k + level) % 2 === 0) kit.sphere(gx, y + 0.13, gz, 0.13, kit.mat(c, { rough: 0.4 }));
        else kit.box(gx - 0.12, y, gz - 0.1, gx + 0.12, y + 0.32, gz + 0.1, c, false);
      }
    }
  }
  // Counter at the back with the shopkeeper behind it.
  const cx = side * (hw - 2.6);
  kit.box(cx - 0.4, 0, z - 1.8, cx + 0.4, 1.05, z + 1.8, kit.mat(spec.color, { rough: 0.4 }));
  kit.box(cx - 0.45, 1.05, z - 1.85, cx + 0.45, 1.1, z + 1.85, 0xf4f4f0, false);
  spots.push({ x: side * (hw - 1.4), z, facing: side < 0 ? Math.PI / 2 : -Math.PI / 2, kind: 'work', who: 'staff', uniform: [spec.color, 0x2e3a5a] });
  spots.push({ x: side * (hw - 4), z: z - 1, facing: side < 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'browse', ax: side * 20.5, az: z - 1 });
  spots.push({ x: side * 25.5, z: z + 2.2, facing: 0, kind: 'browse', ax: side * 20.5, az: z + 2.2 });
}

/**
 * The shopping mall at the airport: ten shops along both sides (toys,
 * sweets, clothes, shoes, games, books, pets, ice cream, sports and
 * flowers), a fountain with benches in the middle, a food court under the
 * upper floor, and upstairs (by the stairs or alongside the escalator) an
 * arcade, a soft-play corner and the cinema.
 */
export function buildMall({ kit, i18n, rng }: RoomContext): RoomContent {
  const t = i18n.t.bind(i18n);
  kit.shell({ width: W, depth: D, height: H, floor: marble('#f1ebe0'), floorTile: 3, wall: 0xfdf6ee, ceiling: 0xffffff, windows: false, lamps: [5, 4], lampColor: 0xfff6e8 }, t('exit'));
  const spots: RoomSpot[] = [];

  // A skylight glowing in the ceiling over the fountain.
  kit.box(-8, H - 0.1, -4, 8, H - 0.02, 12, 0xdff0ff, false, { emissive: 0xdff0ff, emissiveIntensity: 1.4 - kit.night });
  kit.light(0, H - 2, 4, 0xfff4e0, 30, 30);

  // ---- shops ------------------------------------------------------------------------------
  LEFT.forEach((spec, i) => shopUnit(kit, t, -1, -16 + i * 8, spec, spots));
  RIGHT.forEach((spec, i) => shopUnit(kit, t, 1, -16 + i * 8, spec, spots));
  // Walls above the shop units up to the ceiling.
  kit.box(-hw, 5, -20, -SHOP_FRONT, H, 20, 0xfdf6ee, false);
  kit.box(SHOP_FRONT, 5, -20, hw, H, 20, 0xfdf6ee, false);

  // ---- fountain with benches -----------------------------------------------------------------
  const fz = 3;
  kit.cylinder(0, 0, fz, 3.2, 0.6, kit.mat(0xd8d0c0, { rough: 0.6 }));
  kit.cylinder(0, 0.56, fz, 2.9, 0.02, kit.mat(0x7fc8f0, { rough: 0.05, emissive: 0x3fa7ff, emissiveIntensity: 0.35 }), false);
  kit.cylinder(0, 0.6, fz, 0.35, 1.6, kit.mat(0xd8d0c0, { rough: 0.6 }));
  kit.cylinder(0, 2.2, fz, 1.2, 0.2, kit.mat(0xd8d0c0, { rough: 0.6 }), false, 0.9);
  kit.sphere(0, 2.75, fz, 0.35, kit.mat(0xbfe6ff, { rough: 0.05, emissive: 0x7fd8ff, emissiveIntensity: 0.5, opacity: 0.6 }));
  for (const [bx, bz, facing] of [[5.6, fz, -Math.PI / 2], [-5.6, fz, Math.PI / 2], [0, fz + 5.6, Math.PI]] as const) {
    const along = Math.abs(bx) > 0;
    const hx = along ? 0.35 : 1.4;
    const hz = along ? 1.4 : 0.35;
    kit.box(bx - hx, 0.42, bz - hz, bx + hx, 0.5, bz + hz, kit.mat(0xa8744a, { rough: 0.7 }));
    for (const d of [-1, 0, 1]) spots.push({ x: bx + (along ? 0 : d * 0.9), z: bz + (along ? d * 0.9 : 0), facing, kind: 'sit' });
  }
  // Trees in planters.
  for (const [px, pz] of [[-4, 14], [4, 14], [-17, -4], [-17, 12], [17, 12]] as const) {
    kit.cylinder(px, 0, pz, 0.9, 0.7, 0xc8b89a, true, 1);
    kit.cylinder(px, 0.7, pz, 0.12, 1.6, 0x6e4b33, false);
    kit.sphere(px, 2.9, pz, 1.3, kit.mat(0x4f9a4a, { rough: 0.9 }));
  }

  // ---- food court under the upper floor -------------------------------------------------------
  const stalls: Array<[number, string, string]> = [[-15, '🍕 PIZZA', '#d8322a'], [0, '🍔 BURGER', '#f07830'], [15, '🍣 SUSHI', '#2f8f5b']];
  for (const [sx, title, color] of stalls) {
    kit.box(sx - 4, 0, -hd, sx + 4, 4.8, -hd + 0.3, Number.parseInt(color.slice(1), 16), false, { rough: 0.7 });
    kit.box(sx - 4, 0, -22.4, sx + 4, 1.1, -21.6, kit.mat(0xf4f1ea, { rough: 0.5 }));
    kit.box(sx - 4.05, 1.1, -22.45, sx + 4.05, 1.15, -21.55, 0x3a3f45, false);
    kit.panel(board(title, [], color, '#ffffff', 1024, 200), sx, 3.4, -hd + 0.35, 6.6, 1.3, 0, 0.7);
    for (const dx of [-2, 2]) spots.push({ x: sx + dx, z: -23.4, facing: 0, kind: 'work', who: 'staff', uniform: [Number.parseInt(color.slice(1), 16), 0xf4f4f0] });
    spots.push({ x: sx, z: -20.6, facing: Math.PI, kind: 'stand', az: -6 });
  }
  for (const tx of [-17, -6, 6, 17]) {
    for (const tz of [-17.5, -13]) {
      kit.cylinder(tx, 0, tz, 0.08, 0.72, 0x3a3f45);
      kit.cylinder(tx, 0.72, tz, 0.7, 0.04, kit.mat(0xffffff, { rough: 0.3 }), false);
      for (const s of [-1, 1]) {
        kit.cylinder(tx + s * 1.1, 0, tz, 0.22, 0.45, kit.mat(0xff9f43, { rough: 0.5 }));
        spots.push({ x: tx + s * 1.1, z: tz, facing: s > 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'sit', az: -6 });
      }
    }
  }

  // ---- upper floor: deck, columns, glass railing, stairs and an escalator ----------------------------
  kit.box(-SHOP_FRONT, UP - 0.3, -hd, SHOP_FRONT, UP, UP_Z, kit.mat(0xffffff, { map: kit.own(marble('#e8e2d6')), rough: 0.5 }));
  for (const cx of [-20, -10, 10, 20]) kit.cylinder(cx, 0, UP_Z + 0.4, 0.3, UP - 0.3, 0xf4f1ea);
  const rail = kit.mat(0xcfe8ff, { rough: 0.05, metal: 0.2, opacity: 0.35 });
  kit.box(-SHOP_FRONT, UP, UP_Z - 0.1, 11.5, UP + 1.1, UP_Z, rail);
  kit.box(15.5, UP, UP_Z - 0.1, SHOP_FRONT, UP + 1.1, UP_Z, rail);
  kit.box(-SHOP_FRONT, UP + 1.1, UP_Z - 0.12, SHOP_FRONT, UP + 1.18, UP_Z + 0.02, 0x9aa0a8, false);
  for (const side of [-1, 1]) kit.box(side * SHOP_FRONT - 0.05, UP, -hd, side * SHOP_FRONT + 0.05, UP + 1.1, UP_Z, rail);
  // Stairs: 18 steps of about 30 cm (climbed automatically), from the fountain side up to the deck.
  const steps = 18;
  for (let i = 0; i < steps; i++) {
    const top = ((i + 1) * UP) / steps;
    const z1 = UP_Z + (steps - i) * 0.6;
    kit.box(12, 0, z1 - 0.6, 15, top, z1, i % 2 ? 0xd8d0c0 : 0xcfc6b4);
  }
  kit.box(11.8, 0, UP_Z, 12, UP + 1.1, UP_Z + steps * 0.6, 0x9aa0a8, false);
  kit.box(15, 0, UP_Z, 15.2, UP + 1.1, UP_Z + steps * 0.6, 0x9aa0a8, false);
  // Escalator beside the stairs (to look at; the stairs are the way up).
  const run = steps * 0.6;
  const tilt = Math.atan2(UP, run);
  kit.geo(new THREE.BoxGeometry(1.8, 0.35, Math.hypot(run, UP)).rotateX(tilt), 9.8, UP / 2, UP_Z + run / 2, kit.mat(0x3a3f45, { rough: 0.4, metal: 0.5 }));
  for (const ex of [8.8, 10.8]) kit.geo(new THREE.BoxGeometry(0.12, 0.9, Math.hypot(run, UP)).rotateX(tilt), ex, UP / 2 + 0.6, UP_Z + run / 2, rail);

  // Upstairs: an arcade, a soft-play corner and the cinema doors.
  kit.panel(board(`🎬 ${t('cinema')}`, [], '#1d2a44', '#ffd23f', 1024, 200), 16, UP + 2.6, -hd + 0.32, 9, 1.75, 0, 0.9);
  kit.box(12.5, UP, -hd + 0.3, 19.5, UP + 3.2, -hd + 0.5, 0x7b1f2a, false);
  for (let i = 0; i < 7; i++) {
    const ax = -21 + i * 2.2;
    const glow = [0x3fa7ff, 0xff5a4f, 0x6ccf5f, 0xffd23f, 0xb07bff][i % 5] ?? 0x3fa7ff;
    kit.box(ax - 0.75, UP, -hd + 0.6, ax + 0.75, UP + 2, -hd + 1.6, 0x1c2a36);
    kit.box(ax - 0.6, UP + 1.1, -hd + 1.62, ax + 0.6, UP + 1.8, -hd + 1.66, glow, false, { emissive: glow, emissiveIntensity: 1.3 });
    kit.box(ax - 0.6, UP + 0.9, -hd + 1.6, ax + 0.6, UP + 1.0, -hd + 2.0, 0x3a3f45, false);
  }
  kit.panel(board('🕹️ ARCADE', [], '#1c2a36', '#6ccf5f', 1024, 200), -14.5, UP + 3.3, -hd + 0.32, 7, 1.35, 0, 1);
  kit.box(-4, UP + 0.005, -22, 8, UP + 0.03, -12, kit.mat(0xffffff, { map: kit.own(carpet('#3fa7ff')), rough: 1 }), false);
  const soft = [0xff5a4f, 0xffd23f, 0x6ccf5f, 0xb07bff, 0xff9f43];
  for (let i = 0; i < 9; i++) {
    const bx = -2.5 + (i % 3) * 3.5 + rng.range(-0.4, 0.4);
    const bz = -20.5 + Math.floor(i / 3) * 3;
    kit.box(bx - 0.55, UP, bz - 0.55, bx + 0.55, UP + 0.5 + (i % 3) * 0.35, bz + 0.55, soft[i % soft.length] ?? 0xff5a4f, true, { rough: 0.9 });
  }
  for (let i = 0; i < 12; i++) kit.sphere(rng.range(-3.5, 7.5), UP + 0.2, rng.range(-21.5, -12.5), 0.2, kit.mat(soft[i % soft.length] ?? 0xff5a4f, { rough: 0.6 }));
  kit.light(0, UP + 3, -17, 0xfff0e0, 10, 18);

  // Cleaner and a security guard by the doors.
  kit.box(-6.4, 0.15, 14.75, -5.7, 0.75, 15.25, 0x2ab0b0, false);
  spots.push({ x: -6, z: 14, facing: 0, kind: 'work', who: 'staff', uniform: [0x2ab0b0, 0x2e3a5a] });
  spots.push({ x: 4, z: hd - 2.5, facing: Math.PI, kind: 'work', who: 'staff', uniform: [0x1f2a44, 0x1f2a44] });
  spots.push({ x: -8, z: 10, facing: Math.PI, kind: 'look' }, { x: 8, z: 9, facing: Math.PI, kind: 'look' });

  return { spots, visitors: 30, kids: 0.5, lines: ['🛍️', '😍', '🍦', '🎈', '👟', '🧸', '😊', '🍕'], aisleZ: hd - 3, uniform: [0xff7eb6, 0x2e3a5a] };
}
