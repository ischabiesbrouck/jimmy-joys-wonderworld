import * as THREE from 'three';
import { COMPANY_COLOR, COMPANY_NAME, type CompanyId, companyOf } from '../../world/city/PortalTower';
import type { InteriorKit } from '../InteriorKit';
import { board, marble } from '../RoomTextures';
import { liftSpot } from './Floors';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 64;
const D = 44;
const H = 16;
const hw = W / 2;
const hd = D / 2;
/** Mezzanine deck along the back (height and depth). */
const MEZZ_Y = 6.4;
const MEZZ_D = 11;
/** The two escalators (x of each, and where they start on the ground floor). */
const ESCALATORS = [-7, 7];
const STEPS = 24;
const STEP_RUN = 0.5;

const hex = (c: string): number => parseInt(c.slice(1), 16);

/**
 * Glass curtain walls: tall panes onto the city (the snapshot of the street
 * outside) between slim mullions, from `y0` up to the ceiling.
 */
export function curtainWalls(kit: InteriorKit, width: number, depth: number, height: number, sides: Array<'left' | 'right' | 'front' | 'back'>, y0 = 0.15, frontFrom = 4.6): void {
  const glass = kit.windowMat();
  const mullion = kit.mat(0x3a3f45, { rough: 0.4, metal: 0.7 });
  const hw2 = width / 2;
  const hd2 = depth / 2;
  for (const side of sides) {
    const alongX = side === 'front' || side === 'back';
    const span = alongX ? width : depth;
    const bottom = side === 'front' ? frontFrom : y0;
    const h = height - bottom - 0.2;
    const x = side === 'left' ? -hw2 + 0.04 : side === 'right' ? hw2 - 0.04 : 0;
    const z = side === 'front' ? hd2 - 0.04 : side === 'back' ? -hd2 + 0.04 : 0;
    const rot = side === 'left' ? Math.PI / 2 : side === 'right' ? -Math.PI / 2 : side === 'front' ? Math.PI : 0;
    kit.geo(new THREE.PlaneGeometry(span, h), x, bottom + h / 2, z, glass, rot);
    // Mullions every 3 m and a transom every 4 m.
    for (let u = -span / 2 + 3; u < span / 2; u += 3) {
      if (alongX) kit.box(u - 0.06, bottom, z - 0.08, u + 0.06, height, z + 0.08, mullion, false);
      else kit.box(x - 0.08, bottom, u - 0.06, x + 0.08, height, u + 0.06, mullion, false);
    }
    for (let y = bottom + 4; y < height - 0.5; y += 4) {
      if (alongX) kit.box(-span / 2, y - 0.05, z - 0.08, span / 2, y + 0.05, z + 0.08, mullion, false);
      else kit.box(x - 0.08, y - 0.05, -span / 2, x + 0.08, y + 0.05, span / 2, mullion, false);
    }
  }
}

/** Steel lift doors (decoration next to the working lift: a lift bank). */
function liftDoors(kit: InteriorKit, x: number, z: number): void {
  const steel = kit.mat(0xc8ced6, { rough: 0.25, metal: 0.85 });
  kit.box(x - 1.45, 0, z - 0.14, x + 1.45, 2.95, z, kit.mat(0x5a626c, { rough: 0.4, metal: 0.6 }), false);
  kit.box(x - 1.15, 0, z - 0.2, x - 0.02, 2.6, z - 0.12, steel, false);
  kit.box(x + 0.02, 0, z - 0.2, x + 1.15, 2.6, z - 0.12, steel, false);
  kit.box(x - 0.2, 3.05, z - 0.16, x + 0.2, 3.3, z - 0.12, 0x1d2a44, false, { emissive: 0xffd23f, emissiveIntensity: 0.6 });
}

/** A walkable escalator up to the mezzanine (steps you climb), with glass sides and black handrails. */
function escalator(kit: InteriorKit, x: number, zTop: number): void {
  const rise = MEZZ_Y / STEPS;
  const zBottom = zTop + STEPS * STEP_RUN;
  const tread = kit.mat(0x5a626c, { rough: 0.5, metal: 0.6 });
  const comb = kit.mat(0xffd23f, { rough: 0.5 });
  for (let i = 0; i < STEPS; i++) {
    const z1 = zBottom - i * STEP_RUN;
    const z0 = z1 - STEP_RUN;
    kit.box(x - 0.7, 0, z0, x + 0.7, (i + 1) * rise, z1, tread, false);
    kit.box(x - 0.7, (i + 1) * rise, z1 - 0.06, x + 0.7, (i + 1) * rise + 0.01, z1, comb, false);
  }
  // You ride (walk) up a smooth slope along the step edges.
  kit.ramp(x - 0.7, x + 0.7, zBottom + 0.1, 0, zTop, MEZZ_Y);
  // Sides: a sloped glass balustrade and the handrail on top (drawn as tilted boxes).
  const len = Math.hypot(STEPS * STEP_RUN, MEZZ_Y);
  const tilt = Math.atan2(MEZZ_Y, STEPS * STEP_RUN);
  for (const s of [-1, 1]) {
    const side = new THREE.BoxGeometry(0.06, 1.0, len).rotateX(tilt);
    kit.geo(side, x + s * 0.78, MEZZ_Y / 2 + 0.55, (zTop + zBottom) / 2, kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.35 }));
    const rail = new THREE.BoxGeometry(0.1, 0.08, len).rotateX(tilt);
    kit.geo(rail, x + s * 0.78, MEZZ_Y / 2 + 1.05, (zTop + zBottom) / 2, kit.mat(0x1c1c1c, { rough: 0.4 }));
    // Low solid sides so nobody falls off the edge.
    for (let i = 0; i < STEPS; i += 2) {
      const z1 = zBottom - i * STEP_RUN;
      kit.solid(x + s * 0.74, (i + 1) * (MEZZ_Y / STEPS), z1 - STEP_RUN * 2, x + s * 0.82, (i + 1) * (MEZZ_Y / STEPS) + 1.0, z1);
    }
  }
  // The landing at the bottom.
  kit.box(x - 0.8, 0, zBottom, x + 0.8, 0.02, zBottom + 1, 0x3a3f45, false);
}

/** The company's own corner of the lobby. */
function companyCorner(kit: InteriorKit, company: CompanyId, spots: RoomSpot[], color: number): void {
  const cx = 22;
  const cz = -2;
  const brand = kit.mat(color, { rough: 0.4 });
  switch (company) {
    case 'bank': {
      // Teller windows (balies) with glass screens, a queue with rope posts, cash machines.
      for (let k = 0; k < 4; k++) {
        const z = cz - 6 + k * 3.2;
        kit.box(cx + 3, 0, z - 1.2, cx + 4, 1.1, z + 1.2, brand);
        kit.box(cx + 3, 1.1, z - 1.2, cx + 3.05, 2.2, z + 1.2, kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.35 }), false);
        spots.push({ x: cx + 4.8, z, facing: -Math.PI / 2, kind: 'work', who: 'staff', uniform: [0x1d2a44, 0x1d2a44] });
        spots.push({ x: cx + 1.8, z, facing: Math.PI / 2, kind: 'stand' });
      }
      for (let z = cz - 6; z <= cz + 6; z += 1.5) kit.cylinder(cx - 0.5, 0, z, 0.06, 1.0, 0xc8a050, false);
      for (const z of [cz + 8, cz + 10]) {
        kit.box(hw - 0.9, 0, z - 0.5, hw - 0.2, 1.7, z + 0.5, 0x3a3f45);
        kit.box(hw - 0.92, 1.1, z - 0.3, hw - 0.9, 1.5, z + 0.3, 0x7fc8ff, false, { emissive: 0x7fc8ff, emissiveIntensity: 0.8 });
        spots.push({ x: hw - 1.8, z, facing: Math.PI / 2, kind: 'stand' });
      }
      break;
    }
    case 'telecom': {
      // Display tables with the newest phones, a giant screen.
      for (const [x, z] of [[cx - 2, cz - 5], [cx + 3, cz - 5], [cx - 2, cz + 1], [cx + 3, cz + 1]] as const) {
        kit.box(x - 1.4, 0, z - 0.7, x + 1.4, 0.95, z + 0.7, kit.mat(0xf4f4f0, { rough: 0.3 }));
        for (let p = 0; p < 4; p++) kit.box(x - 1.1 + p * 0.7, 0.95, z - 0.12, x - 0.85 + p * 0.7, 0.97, z + 0.32, 0x1c1c1c, false, { emissive: 0x7fc8ff, emissiveIntensity: 0.6 });
        spots.push({ x, z: z + 1.4, facing: Math.PI, kind: 'browse' });
      }
      spots.push({ x: cx + 0.5, z: cz - 2, facing: 0, kind: 'work', who: 'staff', uniform: [color, 0x1d2a44] }, { x: cx + 5, z: cz + 3, facing: Math.PI, kind: 'work', who: 'staff', uniform: [color, 0x1d2a44] });
      kit.panel(board('📱 5G', ['📶📶📶'], '#1d2a44', '#ffffff'), hw - 0.3, 5, cz, 8, 4, -Math.PI / 2, 0.9);
      break;
    }
    case 'tech': {
      // Beanbags, standing desks with screens, a slide! (decoration).
      for (let b = 0; b < 6; b++) {
        const x = cx - 3 + (b % 3) * 2.5;
        const z = cz + 3 + Math.floor(b / 3) * 2.5;
        kit.sphere(x, 0.35, z, 0.55, kit.mat([0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f, 0xb07bff, 0xff9f43][b] ?? 0xff5a4f, { rough: 0.9 }));
        spots.push({ x, z: z + 0.1, facing: Math.PI, kind: 'sit' });
      }
      for (let k = 0; k < 3; k++) {
        const z = cz - 7 + k * 3;
        kit.box(cx + 2, 0, z - 0.6, cx + 4, 1.1, z + 0.6, 0xf4f4f0);
        kit.box(cx + 3.6, 1.1, z - 0.5, cx + 3.7, 1.7, z + 0.5, 0x1c1c1c, false, { emissive: 0x6ccf5f, emissiveIntensity: 0.7 });
        spots.push({ x: cx + 2.9, z, facing: Math.PI / 2, kind: 'work', who: 'staff', uniform: [0x2a2c30, 0x3f4fd6] });
      }
      kit.panel(board('</> 🚀', ['💡 🤖 💻'], '#3f4fd6', '#ffffff'), hw - 0.3, 5, cz, 8, 4, -Math.PI / 2, 0.9);
      break;
    }
    case 'insurance': {
      // Advice desks with two chairs each.
      for (let k = 0; k < 3; k++) {
        const z = cz - 6 + k * 5;
        kit.box(cx, 0, z - 0.8, cx + 2, 0.75, z + 0.8, kit.mat(0xe8dcc8, { rough: 0.5 }));
        spots.push({ x: cx + 2.8, z, facing: -Math.PI / 2, kind: 'sit', who: 'staff', uniform: [color, 0x1d2a44] });
        spots.push({ x: cx - 0.8, z, facing: Math.PI / 2, kind: 'sit' });
        kit.box(cx - 1.1, 0, z - 0.3, cx - 0.5, 0.45, z + 0.3, brand);
        kit.box(cx + 2.5, 0, z - 0.3, cx + 3.1, 0.45, z + 0.3, brand);
      }
      kit.panel(board('☂️ 🏠 🚗', ['👍'], '#f07830', '#ffffff'), hw - 0.3, 5, cz, 8, 4, -Math.PI / 2, 0.9);
      break;
    }
    case 'news': {
      // A TV studio: news desk, cameras on tripods, a wall of screens and the ON AIR light.
      kit.box(cx + 1, 0, cz - 3, cx + 3, 0.9, cz + 3, brand);
      spots.push({ x: cx + 3.6, z: cz - 1, facing: -Math.PI / 2, kind: 'sit', who: 'staff', uniform: [0xf4f4f0, 0x1d2a44] }, { x: cx + 3.6, z: cz + 1, facing: -Math.PI / 2, kind: 'sit', who: 'staff', uniform: [color, 0x1d2a44] });
      for (const z of [cz - 3, cz + 3]) {
        kit.cylinder(cx - 4, 0, z, 0.05, 1.4, 0x2a2c30, false);
        kit.box(cx - 4.4, 1.4, z - 0.3, cx - 3.6, 1.9, z + 0.3, 0x2a2c30, false);
        spots.push({ x: cx - 4.8, z, facing: Math.PI / 2, kind: 'work', who: 'staff', uniform: [0x2a2c30, 0x2a2c30] });
      }
      kit.panel(board('📺 LIVE', ['🌍 ☀️ ⚽'], '#d8322a', '#ffffff'), hw - 0.3, 5, cz, 9, 4.5, -Math.PI / 2, 1);
      kit.box(cx + 1.6, 3.4, cz - 0.6, cx + 2.4, 3.8, cz + 0.6, 0xd8322a, false, { emissive: 0xff3030, emissiveIntensity: 2 });
      break;
    }
  }
}

/** An open-plan office floor high up: rows of desks, meeting rooms in glass boxes, the city all round. */
export function towerOffices({ kit, i18n, seed }: RoomContext): RoomContent {
  const company = companyOf(seed);
  const color = hex(COMPANY_COLOR[company]);
  const w = 56;
  const d = 40;
  kit.shell({ width: w, depth: d, height: 5, floor: marble('#d8d4cc'), floorTile: 4, wall: 0xe0dad0, ceiling: 0xf8f8f6, windows: false, lamps: [7, 5], door: false }, '');
  curtainWalls(kit, w, d, 5, ['left', 'right', 'back'], 0.15);
  const spots: RoomSpot[] = [];
  const top = kit.mat(0xf4f1ea, { rough: 0.4 });
  for (let x = -20; x <= 20; x += 8) {
    for (const z of [-12, -6, 0]) {
      kit.box(x - 3, 0, z - 0.8, x + 3, 0.75, z + 0.8, top);
      for (const s of [-1.5, 1.5]) {
        kit.box(x + s - 0.35, 0.75, z - 0.5, x + s + 0.35, 1.25, z - 0.45, 0x1c2a36, false);
        kit.box(x + s - 0.32, 0.79, z - 0.45, x + s + 0.32, 1.21, z - 0.44, 0x7fc8ff, false, { emissive: 0x7fc8ff, emissiveIntensity: 0.8 });
        spots.push({ x: x + s, z: z + 1.1, facing: Math.PI, kind: 'sit', who: Math.abs(s + x) % 3 < 1.5 ? 'staff' : 'any' });
      }
    }
  }
  // Glass meeting rooms by the right-hand windows.
  for (const z of [6, 12]) {
    kit.box(14, 0, z - 2.5, 24, 3, z - 2.45, kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.3 }));
    kit.box(14, 0, z + 2.45, 24, 3, z + 2.5, kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.3 }));
    kit.box(17, 0, z - 0.8, 22, 0.75, z + 0.8, kit.mat(0x8a5a36, { rough: 0.5 }));
    for (const x of [18, 20, 21.5]) spots.push({ x, z: z + 1.3, facing: Math.PI, kind: 'sit' });
  }
  kit.panel(board(i18n.t(COMPANY_NAME[company]), [], COMPANY_COLOR[company], '#ffffff', 1024, 200), -10, 3.6, d / 2 - 0.06, 8, 1.6, Math.PI, 0.4);
  kit.box(-6, 0, 8, -2, 1.0, 10, kit.mat(color, { rough: 0.5 }));
  spots.push({ x: -4, z: 7.2, facing: 0, kind: 'work', who: 'staff', uniform: [color, 0x1d2a44] });
  return { spots, visitors: 8, kids: 0.15, lines: ['💻', '📞', '☕', '📈', '👍', '😊'], aisleZ: 4, uniform: [color, 0x1d2a44] };
}

/** The sky lounge at the top: floor-to-ceiling glass on every side, telescopes, a café and sofas. */
export function skyLounge({ kit, i18n }: RoomContext): RoomContent {
  const w = 48;
  const d = 36;
  kit.shell({ width: w, depth: d, height: 7, floor: marble('#2f3440'), floorTile: 4, wall: 0x2f3440, ceiling: 0x1d2230, windows: false, lamps: [4, 3], lampColor: 0xfff0d8, door: false }, '');
  curtainWalls(kit, w, d, 7, ['left', 'right', 'back'], 0.15);
  const spots: RoomSpot[] = [];
  // Telescopes along the windows.
  for (const [x, z, f] of [[-22, -10, -Math.PI / 2], [-22, 4, -Math.PI / 2], [22, -10, Math.PI / 2], [22, 4, Math.PI / 2], [-8, -16, Math.PI], [8, -16, Math.PI]] as const) {
    kit.cylinder(x, 0, z, 0.06, 1.2, 0x9aa0a8, false);
    kit.geo(new THREE.CylinderGeometry(0.1, 0.14, 0.7, 12).rotateX(Math.PI / 2).rotateY(f), x, 1.3, z, kit.mat(0x2a2c30, { rough: 0.3, metal: 0.6 }));
    spots.push({ x: x - Math.sin(f) * 0.9, z: z - Math.cos(f) * 0.9, facing: f, kind: 'look' });
  }
  // Sofas facing the view, low tables, a bar.
  const sofa = kit.mat(0xb02a3a, { rough: 0.8 });
  for (const x of [-12, -4, 4, 12]) {
    kit.box(x - 2, 0, -8, x + 2, 0.45, -7, sofa);
    kit.box(x - 2, 0.45, -7.3, x + 2, 0.95, -7, sofa, false);
    for (const s of [-1, 0, 1]) spots.push({ x: x + s * 1.2, z: -7.5, facing: Math.PI, kind: 'sit' });
  }
  kit.box(-6, 0, 6, 6, 1.1, 7.2, kit.mat(0x8a5a36, { rough: 0.4 }));
  kit.box(-6, 1.1, 6, 6, 1.15, 7.2, 0xf4f1ea, false);
  spots.push({ x: 0, z: 5.2, facing: 0, kind: 'work', who: 'staff', uniform: [0x2a2c30, 0x2a2c30] });
  for (const x of [-3, 3]) spots.push({ x, z: 8.2, facing: Math.PI, kind: 'stand' });
  kit.panel(board(i18n.t('floorSkyLounge'), ['🌆 🔭 ☕'], '#1d2230', '#ffd23f', 1024, 400), 10, 3.4, d / 2 - 0.06, 6, 2.4, Math.PI, 0.8);
  kit.light(0, 5, 0, 0xffe0b0, 20, 30);
  return { spots, visitors: 14, kids: 0.35, lines: ['😮', '🌆', '🔭', '☕', '📸', '🤩'], aisleZ: 10, uniform: [0x2a2c30, 0x2a2c30] };
}

/**
 * An office tower's lobby, built far bigger than a person: a 16 m high
 * atrium with glass curtain walls onto the city, a mezzanine reached by two
 * escalators, a long reception desk (balie) under the company's name, a
 * lift bank, security gates, a lounge with sofas and a reflecting pool, a
 * café, a giant hanging sculpture, and the company's own corner (bank
 * tellers, phone tables, a tech playground, advice desks or a TV studio).
 */
export function buildTower({ kit, i18n, seed }: RoomContext): RoomContent {
  const company = companyOf(seed);
  const color = hex(COMPANY_COLOR[company]);
  kit.shell({ width: W, depth: D, height: H, floor: marble('#e8e4dc'), floorTile: 4, wall: 0xe0dad0, ceiling: 0xf8f8f6, windows: false, lamps: [6, 4] }, i18n.t('exit'));
  curtainWalls(kit, W, D, H, ['left', 'right', 'front']);
  const spots: RoomSpot[] = [];

  // Mezzanine deck along the back, with a glass balustrade (open where the escalators arrive).
  const deckFront = -hd + MEZZ_D;
  kit.box(-hw, MEZZ_Y - 0.4, -hd, hw, MEZZ_Y, deckFront, kit.mat(0xd8d0c4, { rough: 0.6 }));
  const glassRail = kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.35 });
  let from = -hw;
  for (const ex of [...ESCALATORS, hw + 1]) {
    const to = Math.min(hw, ex - 0.8);
    if (to > from) {
      kit.box(from, MEZZ_Y, deckFront - 0.06, to, MEZZ_Y + 1.1, deckFront, glassRail, false);
      kit.box(from, MEZZ_Y + 1.05, deckFront - 0.08, to, MEZZ_Y + 1.12, deckFront + 0.02, 0x9aa0a8, false);
      kit.solid(from, MEZZ_Y, deckFront - 0.06, to, MEZZ_Y + 1.1, deckFront);
    }
    from = ex + 0.8;
  }
  for (const ex of ESCALATORS) escalator(kit, ex, deckFront);
  // Up on the mezzanine: meeting tables and plants (decoration you can walk round).
  for (const x of [-24, -16, 16, 24]) {
    kit.box(x - 2, MEZZ_Y, -hd + 3, x + 2, MEZZ_Y + 0.75, -hd + 5, kit.mat(0x8a5a36, { rough: 0.5 }));
    kit.cylinder(x + 3, MEZZ_Y, -hd + 8, 0.4, 0.6, 0xc8643c);
    kit.sphere(x + 3, MEZZ_Y + 1.2, -hd + 8, 0.7, kit.mat(0x4f9a3a, { rough: 0.9 }));
  }
  // The company's name, huge, on the back wall above the mezzanine.
  kit.panel(board(i18n.t(COMPANY_NAME[company]), [], COMPANY_COLOR[company], '#ffffff', 1024, 220), 0, MEZZ_Y + 5, -hd + 0.06, 22, 4.7, 0, 0.6);

  // Reception (balie): a long curved-looking desk in front of the escalators, three receptionists.
  const desk = kit.mat(0xf4f1ea, { rough: 0.35 });
  kit.box(-6, 0, 7, 6, 1.1, 8.2, desk);
  kit.box(-7.4, 0, 6.2, -6, 1.1, 8.2, desk);
  kit.box(6, 0, 6.2, 7.4, 1.1, 8.2, desk);
  kit.box(-6, 0.15, 8.2, 6, 0.95, 8.22, color, false, { emissive: color, emissiveIntensity: 0.3 });
  for (const x of [-3.5, 0, 3.5]) {
    kit.box(x - 0.3, 1.1, 7.1, x + 0.3, 1.45, 7.15, 0x1c2a36, false);
    spots.push({ x, z: 6.2, facing: 0, kind: 'work', who: 'staff', uniform: [color, 0x1d2a44] });
    spots.push({ x, z: 9.6, facing: Math.PI, kind: 'stand' });
  }

  // Security gates (poortjes) between the door and the lifts.
  for (let x = -3.6; x <= 3.6; x += 1.8) {
    kit.box(x - 0.15, 0, 13.5, x + 0.15, 1.0, 14.5, 0x9aa0a8);
    kit.box(x - 0.14, 1.0, 13.6, x + 0.14, 1.03, 14.4, 0x6ccf5f, false, { emissive: 0x6ccf5f, emissiveIntensity: 1 });
  }

  // A lift bank: the working lift (added by the lift system) with two more doors beside it.
  const lift = liftSpot(W, D);
  liftDoors(kit, lift.x - 3.3, hd);
  liftDoors(kit, lift.x + 3.3, hd);

  // Lounge with sofas round a low table, and a reflecting pool with stepping stones.
  const sofa = kit.mat(0x2f3a4a, { rough: 0.8 });
  const lx = -22;
  const lz = 10;
  kit.box(lx - 3, 0, lz - 3.4, lx + 3, 0.45, lz - 2.4, sofa);
  kit.box(lx - 3, 0.45, lz - 3.4, lx + 3, 0.95, lz - 3.1, sofa, false);
  kit.box(lx - 3.4, 0, lz - 2.4, lx - 2.4, 0.45, lz + 2.4, sofa);
  kit.box(lx - 1.2, 0, lz - 1, lx + 1.2, 0.4, lz + 1, kit.mat(0x8a5a36, { rough: 0.4 }));
  for (const x of [-2, 0, 2]) spots.push({ x: lx + x, z: lz - 2.85, facing: 0, kind: 'sit' });
  for (const z of [-1, 1]) spots.push({ x: lx - 2.9, z: lz + z, facing: Math.PI / 2, kind: 'sit' });
  kit.box(-28, 0, -6, -16, 0.35, 2, kit.mat(0x9aa0a8, { rough: 0.5 }));
  kit.box(-27.6, 0.2, -5.6, -16.4, 0.3, 1.6, kit.mat(0x3f8fbf, { rough: 0.05, metal: 0.3, emissive: 0x1f5f8f, emissiveIntensity: 0.25 }), false);
  for (const [x, z] of [[-22, -3], [-22, 0]] as const) spots.push({ x, z: z + 3.6, facing: Math.PI, kind: 'look' });
  // Big planters with trees.
  for (const [x, z] of [[-28, 18], [28, 18], [-12, -4], [12, -4]] as const) {
    kit.cylinder(x, 0, z, 1.3, 0.9, kit.mat(0xd8d0c4, { rough: 0.7 }));
    kit.cylinder(x, 0.9, z, 0.2, 3.5, 0x7a5230, false);
    kit.sphere(x, 5, z, 2.2, kit.mat(0x4f9a3a, { rough: 0.9 }));
  }

  // Café by the windows.
  kit.box(16, 0, 14, 22, 1.1, 15.2, kit.mat(0x8a5a36, { rough: 0.5 }));
  kit.box(16.5, 1.1, 14.2, 17.3, 1.6, 14.9, 0x3a3f45, false);
  spots.push({ x: 19, z: 13.2, facing: 0, kind: 'work', who: 'staff', uniform: [0x2a2c30, 0x8a5a36] });
  for (const [x, z] of [[18, 18], [24, 18], [26, 12]] as const) {
    kit.cylinder(x, 0, z, 0.08, 0.74, 0x3a3f45);
    kit.cylinder(x, 0.74, z, 0.55, 0.04, kit.mat(0xffffff, { rough: 0.3 }), false);
    for (const s of [-1, 1]) spots.push({ x: x + s * 0.9, z, facing: s > 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'sit' });
  }

  // A giant sculpture hanging in the atrium: three golden rings.
  for (let r = 0; r < 3; r++) {
    kit.geo(new THREE.TorusGeometry(3.6 - r * 0.9, 0.12, 10, 48).rotateX(Math.PI / 2 + r * 0.5).rotateY(r * 1.1), 0, 11.5, 2, kit.mat(0xd8b050, { rough: 0.25, metal: 0.9 }));
  }
  kit.cylinder(0, 14.4, 2, 0.02, H - 14.4, 0x9aa0a8, false);
  spots.push({ x: 0, z: 11.5, facing: Math.PI, kind: 'look' }, { x: -2.5, z: 12, facing: Math.PI, kind: 'look' });

  companyCorner(kit, company, spots, color);
  return { spots, visitors: 22, kids: 0.3, lines: ['💼', '☕', '📞', '👋', '🏢', '😊'], aisleZ: 16, uniform: [color, 0x1d2a44] };
}
