import * as THREE from 'three';
import type { StringKey } from '../../core/I18n';
import type { InteriorKit } from '../InteriorKit';
import { apronView, board, carpet, marble } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 64;
const D = 44;
const H = 11;
const hw = W / 2;
const hd = D / 2;
const NAVY: [number, number] = [0x1f2a44, 0x1f2a44];
const TEAL: [number, number] = [0x2ab0b0, 0x2e3a5a];
const BAGS = [0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b, 0x7b4f9d];

function suitcase(kit: InteriorKit, x: number, z: number, color: number): void {
  kit.box(x - 0.25, 0.05, z - 0.15, x + 0.25, 0.7, z + 0.15, color, false, { rough: 0.4 });
  kit.box(x - 0.08, 0.7, z - 0.02, x + 0.08, 0.95, z + 0.02, 0x3a3f45, false);
}

/** A cleaning cart with a mop and a yellow bucket. */
function cleaningCart(kit: InteriorKit, x: number, z: number): void {
  kit.box(x - 0.35, 0.15, z - 0.25, x + 0.35, 0.75, z + 0.25, 0x2ab0b0, false);
  kit.cylinder(x - 0.15, 0.75, z, 0.18, 0.35, 0xf2c230, false, 0.2);
  kit.box(x + 0.22, 0.2, z - 0.03, x + 0.26, 1.6, z + 0.01, 0x8a5a36, false);
}

/** A little shop along the right wall: open front, sign above, shelves, counter, keeper. */
function shop(kit: InteriorKit, t: (k: StringKey) => string, z: number, title: StringKey, color: number, goods: number[], spots: RoomSpot[]): void {
  const x0 = hw - 8;
  kit.box(x0, 0, z - 3.3, hw, 4.2, z - 3.1, 0xf4f1ea);
  kit.box(x0, 0, z + 3.1, hw, 4.2, z + 3.3, 0xf4f1ea);
  kit.box(x0, 4.2, z - 3.3, hw, 4.5, z + 3.3, 0xf4f1ea);
  kit.box(hw - 0.4, 0, z - 3.1, hw - 0.1, 4.2, z + 3.1, color, false, { rough: 0.8 });
  kit.box(x0 + 0.02, 0.005, z - 3.1, hw - 0.1, 0.02, z + 3.1, color, false, { rough: 0.6 });
  const sign = board(t(title), [], '#ffffff', `#${color.toString(16).padStart(6, '0')}`, 1024, 200);
  kit.panel(sign, x0 - 0.02, 3.75, z, 5.6, 1.1, -Math.PI / 2, 0.4);
  // Shelves on the back wall with goods.
  for (let level = 0; level < 3; level++) {
    const y = 0.5 + level * 0.65;
    kit.box(hw - 1, y - 0.04, z - 2.8, hw - 0.4, y, z + 2.8, 0xf4f4f0, false);
    for (let k = 0; k < 8; k++) {
      const gz = z - 2.5 + k * 0.7;
      const c = goods[(k + level) % goods.length] ?? color;
      if ((k + level) % 2 === 0) kit.sphere(hw - 0.7, y + 0.13, gz, 0.13, kit.mat(c, { rough: 0.4 }));
      else kit.box(hw - 0.85, y, gz - 0.12, hw - 0.55, y + 0.3, gz + 0.12, c, false);
    }
  }
  kit.box(hw - 3.2, 0, z - 1.6, hw - 2.5, 1.05, z + 1.6, kit.mat(color, { rough: 0.4 }));
  spots.push({ x: hw - 1.8, z, facing: -Math.PI / 2, kind: 'work', who: 'staff', uniform: [color, 0x2e3a5a] });
  spots.push({ x: hw - 4.2, z: z - 0.8, facing: Math.PI / 2, kind: 'browse', ax: x0 - 2, az: z - 0.8 });
}

/**
 * The airport terminal, inside: check-in desks with a baggage belt, three
 * little shops, the security line with scanner arches, and on the other
 * side the gate lounge, with rows of seats facing a huge window onto the
 * apron, a gate desk, a café and a play corner. Staff in uniforms (check-in,
 * security, shopkeepers, gate agent, cleaners) keep it running.
 */
export function buildTerminal({ kit, i18n, rng }: RoomContext): RoomContent {
  const t = i18n.t.bind(i18n);
  kit.shell({ width: W, depth: D, height: H, floor: marble('#e6eaee'), floorTile: 4, wall: 0xeef3f7, ceiling: 0xf8f8f6, windows: false, lamps: [6, 4] }, t('exit'));
  const spots: RoomSpot[] = [];

  // ---- landside: check-in -------------------------------------------------------
  kit.box(-29.5, 0.35, 3.4, -10.5, 0.75, 4.2, 0x2a2c30);
  kit.box(-29.5, 0.75, 3.35, -10.5, 0.85, 3.45, 0x9aa0a8, false);
  kit.box(-29.5, 0.75, 4.15, -10.5, 0.85, 4.25, 0x9aa0a8, false);
  for (let i = 0; i < 5; i++) {
    const x = -27 + i * 3.6;
    kit.box(x - 1.4, 0, 5.6, x + 1.4, 1.1, 6.4, kit.mat(0x2f6fd6, { rough: 0.5 }));
    kit.box(x - 1.3, 1.1, 5.6, x + 1.3, 1.15, 6.4, 0xf4f4f0, false);
    kit.box(x + 1.4, 0, 5.8, x + 1.75, 0.35, 6.4, 0x3a3f45);
    kit.box(x - 0.25, 1.15, 5.7, x + 0.25, 1.5, 5.75, 0x1c2a36, false, { emissive: 0x3fa7ff, emissiveIntensity: 0.6 });
    spots.push({ x, z: 4.8, facing: 0, kind: 'work', who: 'staff', uniform: [0x2f6fd6, 0x2e3a5a] });
    spots.push({ x, z: 7.6, facing: Math.PI, kind: 'stand' });
    if (rng.chance(0.7)) suitcase(kit, x + 0.7, 7.9, rng.pick(BAGS));
    // Queue posts with belts.
    for (const qz of [9.4, 11.6]) {
      kit.cylinder(x - 1.2, 0, qz, 0.05, 1, 0x9aa0a8, false);
      kit.cylinder(x + 1.2, 0, qz, 0.05, 1, 0x9aa0a8, false);
      kit.box(x - 1.2, 0.88, qz - 0.02, x + 1.2, 0.95, qz + 0.02, 0xd8322a, false);
    }
  }
  kit.panel(board(t('checkIn'), [], '#2f6fd6', '#ffffff', 1024, 200), -20, 4.6, 3.3, 10, 1.9, 0, 0.6);
  // Departure board on the left wall.
  const places = [t('siteMaple'), t('siteDune'), t('siteSeaside'), '🏝️ Sunny Island', '🏔️ Snowy Peak'];
  const times = ['09:15', '10:40', '12:05', '14:30', '16:50'];
  kit.box(-hw, 4.2, 6, -hw + 0.25, 9.2, 18, 0x1d2a44, false);
  kit.panel(board(`✈  ${t('departures')}`, places.map((p, i) => `${times[i]}  ✈  ${p}`), '#16213a', '#ffd23f'), -hw + 0.28, 6.7, 12, 11.4, 4.6, Math.PI / 2, 1.2);
  spots.push({ x: -24, z: 12, facing: -Math.PI / 2, kind: 'look' }, { x: -25, z: 15, facing: -Math.PI / 2, kind: 'look' });

  // ---- landside: shops ------------------------------------------------------------
  shop(kit, t, 16, 'shopSweets', 0xff7eb6, [0xff5a7a, 0xffd23f, 0x6ccf5f, 0xb07bff], spots);
  shop(kit, t, 9, 'shopSouvenirs', 0x2ec4b6, [0x3fa7ff, 0xf07830, 0xffffff, 0xd8322a], spots);
  shop(kit, t, 2, 'shopBooks', 0x2f8f5b, [0x3fa7ff, 0xffd23f, 0xd8322a, 0x7b4f9d], spots);
  // Cleaner in the hall.
  cleaningCart(kit, 1.2, 12.8);
  spots.push({ x: 0, z: 12, facing: Math.PI, kind: 'work', who: 'staff', uniform: TEAL });
  // Plants.
  for (const [px, pz] of [[-hw + 1.2, hd - 1.2], [hw - 1.2, hd - 1.2], [-6, 15], [6, 15]] as const) {
    kit.cylinder(px, 0, pz, 0.4, 0.7, 0xd9774a, true, 0.45);
    kit.sphere(px, 1.4, pz, 0.8, kit.mat(0x4f9a4a, { rough: 0.9 }));
  }

  // ---- security line -----------------------------------------------------------------
  const glass = kit.mat(0xcfe8ff, { rough: 0.05, metal: 0.2, opacity: 0.35 });
  kit.box(-hw, 0, -2.1, -7.5, 3, -1.9, glass);
  kit.box(7.5, 0, -2.1, hw, 3, -1.9, glass);
  kit.box(-hw, 3, -2.15, hw, 3.12, -1.85, 0x9aa0a8, false);
  for (const [a, b] of [[-7.5, -5.1], [-3.9, -0.6], [0.6, 3.9], [5.1, 7.5]] as const) {
    kit.box(a, 0, -2.6, b, 0.85, -1.4, 0x3a3f45);
    kit.box(a, 0.85, -2.5, b, 0.9, -1.5, 0x2a2c30, false);
    kit.box(a + 0.3, 0.9, -2.4, b - 0.3, 1.7, -1.6, 0xd8dde3, false);
  }
  for (const gx of [-4.5, 0, 4.5]) {
    kit.box(gx - 0.72, 0, -2.1, gx - 0.6, 2.25, -1.9, 0xd8dde3);
    kit.box(gx + 0.6, 0, -2.1, gx + 0.72, 2.25, -1.9, 0xd8dde3);
    kit.box(gx - 0.72, 2.25, -2.1, gx + 0.72, 2.45, -1.9, 0xd8dde3, false, { emissive: 0x6ccf5f, emissiveIntensity: 0.6 });
  }
  kit.panel(board(t('security'), [], '#1f2a44', '#ffffff', 1024, 200), 0, 4.4, -1.8, 9, 1.75, 0, 0.6);
  for (const sx of [-6.3, -2.2, 2.2, 6.3]) spots.push({ x: sx, z: -3.4, facing: 0, kind: 'work', who: 'staff', uniform: NAVY });

  // ---- airside: gate lounge ------------------------------------------------------------
  kit.panel(apronView(kit.night), 0, 4.6, -hd + 0.06, 58, 7.2, 0, 0.9 - kit.night * 0.5);
  kit.box(-hw, 0, -hd, hw, 1.0, -hd + 0.3, 0xd8dde3, false);
  const seat = kit.mat(0x3a4a6a, { rough: 0.5 });
  const leg = kit.mat(0x8e949a, { rough: 0.3, metal: 0.8 });
  for (const rz of [-16, -12.5, -9]) {
    for (const [x0, x1] of [[-16, -4], [4, 16]] as const) {
      kit.box(x0, 0.42, rz - 0.35, x1, 0.5, rz + 0.35, seat);
      kit.box(x0, 0.5, rz + 0.3, x1, 1.0, rz + 0.36, seat, false);
      for (let l = x0 + 0.5; l < x1; l += 3) kit.box(l, 0, rz - 0.05, l + 0.15, 0.42, rz + 0.05, leg, false);
      for (let sx = x0 + 1; sx < x1; sx += 2) spots.push({ x: sx, z: rz - 0.05, facing: Math.PI, kind: 'sit', ax: 0, az: rz - 1.2 });
      if (rng.chance(0.6)) suitcase(kit, x0 + rng.range(1, x1 - x0 - 1), rz - 0.9, rng.pick(BAGS));
    }
  }
  spots.push({ x: -2, z: -19.5, facing: Math.PI, kind: 'look', ax: 0, az: -18 }, { x: 8, z: -19.5, facing: Math.PI, kind: 'look', ax: 0, az: -18 });
  // Gate desk.
  kit.box(23, 0, -12, 25, 1.1, -8, kit.mat(0x2f6fd6, { rough: 0.5 }));
  kit.box(23, 1.1, -12, 25, 1.15, -8, 0xf4f4f0, false);
  kit.panel(board(`${t('gate')} 1`, ['✈  🏝️ Sunny Island', '⏰  14:30'], '#16213a', '#ffd23f', 1024, 512), 22.9, 3.6, -10, 4.4, 2.2, -Math.PI / 2, 1.1);
  spots.push({ x: 26, z: -10, facing: -Math.PI / 2, kind: 'work', who: 'staff', uniform: [0x2f6fd6, 0x2e3a5a] });
  spots.push({ x: 21.6, z: -10.5, facing: Math.PI / 2, kind: 'stand', ax: 0, az: -10.5 });
  // Café with a counter, a coffee machine and little tables.
  kit.box(-26, 0, -20, -25, 1.1, -12, kit.mat(0x8a5a36, { rough: 0.5 }));
  kit.box(-26.05, 1.1, -20, -24.95, 1.15, -12, 0xf4f4f0, false);
  kit.box(-27.6, 1.0, -17, -27, 1.8, -16, 0x3a3f45, false);
  kit.panel(board('☕ CAFÉ', [], '#8a5a36', '#ffffff', 1024, 200), -hw + 0.05, 3.4, -16, 6, 1.2, Math.PI / 2, 0.4);
  spots.push({ x: -27.5, z: -14, facing: Math.PI / 2, kind: 'work', who: 'staff', uniform: [0x8a5a36, 0x2e3a5a] });
  for (const tz of [-19, -15.5, -12]) {
    kit.cylinder(-20.5, 0, tz, 0.07, 0.72, 0x3a3f45);
    kit.cylinder(-20.5, 0.72, tz, 0.55, 0.04, kit.mat(0xffffff, { rough: 0.3 }), false);
    for (const s of [-1, 1]) {
      kit.cylinder(-20.5 + s * 0.95, 0, tz, 0.2, 0.45, kit.mat(0x8a5a36, { rough: 0.5 }));
      spots.push({ x: -20.5 + s * 0.95, z: tz, facing: s > 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'sit', ax: 0, az: tz - 0.9 });
    }
  }
  // Play corner: soft blocks and a little slide.
  kit.box(18, 0.005, -21.5, 30, 0.03, -14.5, kit.mat(0xffffff, { map: kit.own(carpet('#6ccf5f')), rough: 1 }), false);
  const soft = [0xff5a4f, 0x3fa7ff, 0xffd23f, 0xb07bff, 0xff9f43];
  for (let i = 0; i < 7; i++) {
    const bx = 19.5 + (i % 4) * 2.6;
    const bz = -20 + Math.floor(i / 4) * 3;
    kit.box(bx - 0.5, 0, bz - 0.5, bx + 0.5, 0.45 + (i % 2) * 0.4, bz + 0.5, soft[i % soft.length] ?? 0xff5a4f, true, { rough: 0.9 });
  }
  kit.box(27, 0, -17.5, 28.4, 1.6, -16.2, 0x3fa7ff);
  kit.geo(new THREE.BoxGeometry(1.1, 0.1, 2.6).rotateX(-0.6), 27.7, 0.8, -15.2, kit.mat(0xffd23f, { rough: 0.5 }));
  for (const [kx, kz] of [[20, -16], [24, -19], [22.5, -15.5]] as const) spots.push({ x: kx, z: kz, facing: rng.range(0, 6), kind: 'stand', who: 'kid', ax: 0, az: kz });
  // Model plane in front of the window.
  kit.box(-1, 0, -21.3, 1, 0.9, -19.7, 0x3a3f45);
  const white = kit.mat(0xf4f4f0, { rough: 0.3 });
  kit.geo(new THREE.CapsuleGeometry(0.22, 2.2, 6, 12).rotateZ(Math.PI / 2), 0, 1.4, -20.5, white);
  kit.geo(new THREE.BoxGeometry(0.5, 0.05, 2.6), 0, 1.4, -20.5, white);
  kit.geo(new THREE.BoxGeometry(0.3, 0.6, 0.05), -1.2, 1.7, -20.5, kit.mat(0x2f6fd6));
  // Airside cleaner.
  cleaningCart(kit, 11, -5);
  spots.push({ x: 10, z: -5.6, facing: 0, kind: 'work', who: 'staff', uniform: TEAL });
  for (const [px, pz] of [[-hw + 1.2, -hd + 1.4], [hw - 1.2, -hd + 1.4], [-hw + 1.2, -4]] as const) {
    kit.cylinder(px, 0, pz, 0.4, 0.7, 0xd9774a, true, 0.45);
    kit.sphere(px, 1.4, pz, 0.8, kit.mat(0x4f9a4a, { rough: 0.9 }));
  }

  return { spots, visitors: 26, kids: 0.4, lines: ['✈️', '🧳', '🏝️', '😊', '⏰', '🌍', '🛂'], aisleZ: hd - 3, uniform: [0x2f6fd6, 0x2e3a5a] };
}
