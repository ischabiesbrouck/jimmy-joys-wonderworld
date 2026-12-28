import * as THREE from 'three';
import type { StringKey } from '../../core/I18n';
import type { InteriorKit } from '../InteriorKit';
import { apronView, blackboard, board, carpet, marble, painting, tiles, woodFloor } from '../RoomTextures';
import { bed } from './Hospital';
import type { RoomContent, RoomContext, RoomKind, RoomSpot, ShopKind } from './RoomTypes';
import { BRIGHT, GOODS, LOOK } from './Shops';
import { skyLounge, towerOffices } from './Tower';

/** What an upper floor is (each building has its own). */
export type FloorTheme = 'ward' | 'kidsWard' | 'shops' | 'food' | 'gallery' | 'space' | 'classes' | 'gates' | 'offices' | 'dorm' | 'shopUp' | 'towerOffices' | 'skyLounge';

const SHOP_KINDS: readonly ShopKind[] = ['toyshop', 'bakery', 'icecream', 'bookshop', 'grocery', 'petshop', 'flowers', 'sports'];

/** The floors above the ground floor, per building (shops all get an extra sales floor). */
const UPPER: Partial<Record<RoomKind, FloorTheme[]>> = {
  hospital: ['ward', 'kidsWard'],
  mall: ['shops', 'food'],
  museum: ['gallery', 'space'],
  school: ['classes'],
  terminal: ['gates'],
  police: ['offices'],
  station: ['offices'],
  fire: ['dorm'],
  tower: ['towerOffices', 'skyLounge'],
};

export function upperFloors(room: RoomKind): FloorTheme[] {
  return UPPER[room] ?? ((SHOP_KINDS as readonly string[]).includes(room) ? ['shopUp'] : []);
}

export const FLOOR_NAME: Record<FloorTheme, StringKey> = {
  ward: 'floorWard', kidsWard: 'floorKidsWard', shops: 'floorShops', food: 'floorFood', gallery: 'floorGallery', space: 'floorSpace',
  classes: 'floorClasses', gates: 'floorGates', offices: 'floorOffices', dorm: 'floorDorm', shopUp: 'floorShopUp',
  towerOffices: 'floorOffices', skyLounge: 'floorSkyLounge',
};

/** Where the lift doors are: in the front wall, left of the entrance (room coordinates). */
export function liftSpot(width: number, depth: number): { x: number; z: number } {
  return { x: -(width / 2 + 1.2) / 2, z: depth / 2 };
}

/** The two sliding lift doors (left, right) and their closed x positions (room coordinates). */
export interface LiftDoors {
  left: THREE.Mesh;
  right: THREE.Mesh;
  x: number;
}

/** Steel lift doors in the front wall (they slide open), a glowing call button and the floor number above. */
export function buildLift(kit: InteriorKit, floor: number, label: string): LiftDoors {
  const { width, depth } = kit.size;
  const { x, z } = liftSpot(width, depth);
  const steel = kit.mat(0xc8ced6, { rough: 0.25, metal: 0.85 });
  kit.box(x - 1.45, 0, z - 0.14, x + 1.45, 2.95, z, kit.mat(0x5a626c, { rough: 0.4, metal: 0.6 }), false);
  // The dark lift shaft behind the doors (seen when they open).
  kit.box(x - 1.15, 0, z - 0.1, x + 1.15, 2.6, z - 0.06, 0x1c1f24, false);
  const door = new THREE.BoxGeometry(1.14, 2.6, 0.06);
  const left = new THREE.Mesh(door, steel);
  const right = new THREE.Mesh(door, steel);
  left.position.set(x - 0.59, 1.3, z - 0.16);
  right.position.set(x + 0.59, 1.3, z - 0.16);
  for (const d of [left, right]) {
    d.castShadow = true;
    kit.group.add(d);
  }
  kit.box(x + 1.6, 1.05, z - 0.08, x + 1.85, 1.45, z, 0x3a3f45, false);
  kit.box(x + 1.66, 1.15, z - 0.1, x + 1.79, 1.35, z - 0.08, 0xffd23f, false, { emissive: 0xffd23f, emissiveIntensity: 1.5 });
  kit.panel(board(`${floor}`, [], '#1d2a44', '#ffd23f', 256, 160), x, 3.2, z - 0.15, 0.7, 0.44, Math.PI, 1);
  kit.panel(board(label, [], '#f4f4f0', '#1d2a44', 512, 160), x, 3.75, z - 0.15, 1.4, 0.44, Math.PI, 0.3);
  // A mat in front of the doors.
  kit.box(x - 1.2, 0, z - 1.6, x + 1.2, 0.02, z - 0.2, 0x4a5058, false, { rough: 1 });
  return { left, right, x };
}

/** Slide the lift doors: 0 = closed, 1 = open. */
export function setLiftDoors(doors: LiftDoors, open: number): void {
  const k = Math.max(0, Math.min(1, open));
  const e = k * k * (3 - 2 * k);
  doors.left.position.x = doors.x - 0.59 - e * 1.1;
  doors.right.position.x = doors.x + 0.59 + e * 1.1;
}

/** The inside of a lift car: what you see while riding between floors. */
export interface LiftCabin {
  /** Show the floor (text) and the direction on the display above the doors. */
  show(text: string, dir: 'up' | 'down' | 'none'): void;
}

/**
 * A lift car (2.6 × 2.4 m): brushed steel walls, a mirror on the back wall,
 * handrails, a lit panel of buttons, a ceiling light, closed doors in front
 * and a little screen above them that counts the floors.
 */
export function buildLiftCabin(kit: InteriorKit, i18n: RoomContext['i18n']): LiftCabin {
  const w = 2.6;
  const d = 2.4;
  const h = 2.9;
  kit.shell({ width: w, depth: d, height: h, floor: carpet('#5a4a6a'), floorTile: 1, wall: 0xb8c0c8, ceiling: 0xe8eaee, windows: false, lamps: [1, 1], door: false }, '');
  const steel = kit.mat(0xc8ced6, { rough: 0.3, metal: 0.85 });
  // Side and back panels, the mirror, handrails.
  for (const side of [-1, 1]) kit.box(side * (w / 2 - 0.02), 0.1, -d / 2, side * (w / 2 - 0.04), h - 0.1, d / 2, steel, false);
  kit.box(-w / 2 + 0.2, 0.9, -d / 2 + 0.02, w / 2 - 0.2, 2.4, -d / 2 + 0.03, kit.mat(0xdfe8f0, { rough: 0.02, metal: 1 }), false);
  for (const side of [-1, 1]) kit.box(side * (w / 2 - 0.1), 0.88, -d / 2 + 0.2, side * (w / 2 - 0.06), 0.93, d / 2 - 0.3, 0x2a2c30, false);
  kit.box(-w / 2 + 0.2, 0.88, -d / 2 + 0.06, w / 2 - 0.2, 0.93, -d / 2 + 0.1, 0x2a2c30, false);
  // Doors (closed) and the button panel beside them.
  kit.box(-1.0, 0, d / 2 - 0.08, -0.01, 2.3, d / 2 - 0.03, steel, false);
  kit.box(0.01, 0, d / 2 - 0.08, 1.0, 2.3, d / 2 - 0.03, steel, false);
  kit.box(1.05, 0.9, d / 2 - 0.1, 1.25, 1.7, d / 2 - 0.04, 0x2a2c30, false);
  for (let b = 0; b < 6; b++) kit.box(1.1 + (b % 2) * 0.08, 1.0 + Math.floor(b / 2) * 0.2, d / 2 - 0.11, 1.16 + (b % 2) * 0.08, 1.06 + Math.floor(b / 2) * 0.2, d / 2 - 0.1, b === 3 ? 0xffd23f : 0xe8eaee, false, b === 3 ? { emissive: 0xffd23f, emissiveIntensity: 1.5 } : {});
  kit.box(-0.6, h - 0.06, -0.6, 0.6, h - 0.02, 0.6, kit.mat(0xffffff, { emissive: 0xfff2d8, emissiveIntensity: 2 }), false);
  kit.light(0, h - 0.4, 0, 0xfff0e0, 6, 5);
  // The floor display above the doors (redrawn as you ride).
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const tex = kit.own(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  const screen = kit.mat(0xffffff, { map: tex, emissive: 0xffffff, emissiveIntensity: 1 });
  screen.emissiveMap = tex;
  kit.geo(new THREE.PlaneGeometry(0.7, 0.26), 0, 2.55, d / 2 - 0.04, screen, Math.PI);
  kit.panel(board(i18n.t('lift'), [], '#2a2c30', '#ffd23f', 512, 160), 0, 2.78, d / 2 - 0.04, 0.5, 0.16, Math.PI, 0.6);
  const show = (text: string, dir: 'up' | 'down' | 'none'): void => {
    g.fillStyle = '#0c0e12';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#ff9a20';
    g.font = 'bold 64px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`${dir === 'up' ? '▲' : dir === 'down' ? '▼' : ''} ${text}`, 128, 50);
    tex.needsUpdate = true;
  };
  show('', 'none');
  return { show };
}

// ---- small helpers ------------------------------------------------------------------------------

/** A potted plant. */
function plant(kit: InteriorKit, x: number, z: number, size = 1): void {
  kit.cylinder(x, 0, z, 0.35 * size, 0.6 * size, kit.mat(0xc8643c, { rough: 0.8 }), true, 0.42 * size);
  kit.sphere(x, 0.6 * size + 0.55 * size, z, 0.6 * size, kit.mat(0x4f9a3a, { rough: 0.9 }));
}

/** A bench along X (or Z) with two seats. */
function bench(kit: InteriorKit, x: number, z: number, alongX: boolean, spots: RoomSpot[], facing: number): void {
  const wood = kit.mat(0xa8784a, { rough: 0.7 });
  if (alongX) kit.box(x - 1.2, 0.4, z - 0.3, x + 1.2, 0.5, z + 0.3, wood);
  else kit.box(x - 0.3, 0.4, z - 1.2, x + 0.3, 0.5, z + 1.2, wood);
  kit.box(x - 0.1, 0, z - 0.1, x + 0.1, 0.4, z + 0.1, 0x3a3f45, false);
  for (const s of [-0.6, 0.6]) spots.push({ x: alongX ? x + s : x, z: alongX ? z : z + s, facing, kind: 'sit' });
}

/** A table with chairs on two sides (people sit facing it). */
function table(kit: InteriorKit, x: number, z: number, top: number, spots: RoomSpot[]): void {
  kit.cylinder(x, 0, z, 0.08, 0.74, 0x3a3f45);
  kit.cylinder(x, 0.74, z, 0.6, 0.04, kit.mat(top, { rough: 0.35 }), false);
  for (const s of [-1, 1]) {
    kit.box(x + s * 0.95 - 0.22, 0, z - 0.22, x + s * 0.95 + 0.22, 0.45, z + 0.22, kit.mat(0xf4f1ea, { rough: 0.6 }));
    spots.push({ x: x + s * 0.95, z, facing: s > 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'sit', ax: x + s * 0.95, az: z + 1.2 });
  }
}

/** A big starry sky texture (for the space hall). */
function stars(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#0b1030');
  grad.addColorStop(1, '#241a4a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 420; i++) {
    g.fillStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.7})`;
    const r = Math.random() * 1.8 + 0.3;
    g.beginPath();
    g.arc(Math.random() * 1024, Math.random() * 512, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- the floors ---------------------------------------------------------------------------------

/** Build upper floor `theme` of building `room` (the lift is added by the caller). */
export function buildFloor(ctx: RoomContext, room: RoomKind, theme: FloorTheme): RoomContent {
  switch (theme) {
    case 'ward':
    case 'kidsWard':
      return ward(ctx, theme === 'kidsWard');
    case 'shops':
      return mallShops(ctx);
    case 'food':
      return foodCourt(ctx);
    case 'gallery':
      return gallery(ctx);
    case 'space':
      return spaceHall(ctx);
    case 'classes':
      return classes(ctx);
    case 'gates':
      return gates(ctx);
    case 'offices':
      return offices(ctx, room === 'police');
    case 'dorm':
      return dorm(ctx);
    case 'shopUp':
      return shopUp(ctx, room as ShopKind);
    case 'towerOffices':
      return towerOffices(ctx);
    case 'skyLounge':
      return skyLounge(ctx);
  }
}

/** Hospital wards: rows of beds with monitors, a nurses' station, and (kids' ward) a play corner. */
function ward({ kit, i18n }: RoomContext, kids: boolean): RoomContent {
  const W = 40;
  const D = 30;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 5, floor: kids ? tiles('#fff0f6', '#e0f0ff', 6) : tiles('#f4f6f8', '#e2ecf2', 6), floorTile: 3, wall: kids ? 0xfff4fa : 0xf4f8fa, ceiling: 0xf4f6f8, windows: true, lamps: [5, 3], lampColor: 0xf0f6ff, door: false }, '');
  const spots: RoomSpot[] = [];
  let i = 0;
  for (let x = -16; x <= 16; x += 4) {
    bed(kit, x, -hd + 2.4, kids ? (BRIGHT[i++ % BRIGHT.length] ?? 0xff7eb6) : 0x7fc8e8, spots);
    spots.push({ x: x + 1.7, z: -hd + 4.4, facing: Math.PI, kind: 'stand' });
  }
  for (let x = -12; x <= 12; x += 4) {
    bed(kit, x, -1, kids ? (BRIGHT[i++ % BRIGHT.length] ?? 0x3fa7ff) : 0x9fd8c8, spots);
    spots.push({ x: x + 1.7, z: 1, facing: Math.PI, kind: 'stand' });
  }
  // Nurses' station.
  kit.box(6, 0, 6, 14, 1.1, 7, kit.mat(kids ? 0xff7eb6 : 0x2f8f5b, { rough: 0.5 }));
  kit.box(5.95, 1.1, 5.95, 14.05, 1.15, 7.05, 0xf4f4f0, false);
  kit.box(9, 1.15, 6.2, 10, 1.6, 6.3, 0x1c2a36, false);
  spots.push(
    { x: 8, z: 5.2, facing: 0, kind: 'work', who: 'staff', uniform: [0x7fc8e8, 0x7fc8e8] },
    { x: 12, z: 5.2, facing: 0, kind: 'work', who: 'staff', uniform: [0x7fc8e8, 0x7fc8e8] },
    { x: -6.3, z: 1.2, facing: Math.PI, kind: 'work', who: 'staff', uniform: [0xf4f4f0, 0x2f5fa6] },
  );
  if (kids) {
    // Play corner: a soft rug, building blocks and a giant teddy.
    kit.box(-4, 0, 7, 4, 0.03, 12, kit.mat(0xffffff, { map: kit.own(carpet('#7fc8e8')), rough: 1 }), false);
    for (let b = 0; b < 9; b++) kit.box(-3 + (b % 3) * 0.7, 0.03 + Math.floor(b / 3) * 0.4, 9, -2.65 + (b % 3) * 0.7, 0.43 + Math.floor(b / 3) * 0.4, 9.4, BRIGHT[b % BRIGHT.length] ?? 0xff5a4f, false);
    const fur = kit.mat(0xb07a45, { rough: 1 });
    kit.sphere(2.4, 0.7, 10.5, 0.7, fur);
    kit.sphere(2.4, 1.7, 10.5, 0.5, fur);
    kit.sphere(2.05, 2.15, 10.5, 0.17, fur);
    kit.sphere(2.75, 2.15, 10.5, 0.17, fur);
    for (const [x, z] of [[-2, 8], [1, 11], [-1, 10.5]] as const) spots.push({ x, z, facing: 0, kind: 'stand', who: 'kid' });
  } else {
    for (let x = -3; x <= 3; x += 2) bench(kit, x, 10, true, spots, Math.PI);
  }
  plant(kit, hw - 1.2, hd - 1.2);
  plant(kit, -hw + 1.2, -hd + 6);
  kit.panel(board(i18n.t(kids ? 'floorKidsWard' : 'floorWard'), [], kids ? '#ff7eb6' : '#2f8f5b', '#ffffff', 1024, 200), 0, 4.1, -hd + 0.06, 8, 1.5, 0, 0.3);
  return { spots, visitors: 12, kids: kids ? 0.6 : 0.3, lines: kids ? ['🧸', '🎈', '😊', '🩹', '🍭', '📚'] : ['🩺', '💊', '😊', '🤒', '💐', '👍'], aisleZ: 4 };
}

/** Rotate a local box (around 0,0) by a quarter turn `q` and place it at (ox, oz). */
function qbox(kit: InteriorKit, ox: number, oz: number, q: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number | THREE.Material, solid = true, o = {}): void {
  const rot = (x: number, z: number): [number, number] => {
    const c = Math.round(Math.cos(q));
    const s = Math.round(Math.sin(q));
    return [ox + x * c + z * s, oz - x * s + z * c];
  };
  const [ax, az] = rot(x0, z0);
  const [bx, bz] = rot(x1, z1);
  kit.box(Math.min(ax, bx), y0, Math.min(az, bz), Math.max(ax, bx), y1, Math.max(az, bz), color, solid, o);
}

/** A shop front against a wall: colored pillars, a lit window full of goods, and a name sign. */
function storefront(kit: InteriorKit, ox: number, oz: number, q: number, title: string, color: number, k: number): void {
  const frame = kit.mat(color, { rough: 0.4 });
  qbox(kit, ox, oz, q, -2.7, 0, 0, -2.3, 4, 0.5, frame);
  qbox(kit, ox, oz, q, 2.3, 0, 0, 2.7, 4, 0.5, frame);
  qbox(kit, ox, oz, q, -2.7, 3.2, 0, 2.7, 4, 0.55, frame, false);
  qbox(kit, ox, oz, q, -2.3, 0, 0, 2.3, 3.2, 0.08, kit.mat(0xfff8ee, { emissive: 0xfff2d8, emissiveIntensity: 0.6 }), false);
  qbox(kit, ox, oz, q, -2.3, 0, 0.3, 2.3, 0.6, 0.5, kit.mat(0xf4f1ea, { rough: 0.6 }));
  for (let g = 0; g < 4; g++) qbox(kit, ox, oz, q, -1.8 + g * 1.1, 0.6, 0.32, -1.4 + g * 1.1, 0.6 + 0.3 + (g % 2) * 0.3, 0.46, BRIGHT[(k + g) % BRIGHT.length] ?? 0xff5a4f, false);
  // Sign: drawn on the lintel, facing out of the shop.
  const along = 0.57;
  const sx = ox + Math.round(Math.sin(q)) * along;
  const sz = oz + Math.round(Math.cos(q)) * along;
  kit.panel(board(title, [], '#ffffff', `#${color.toString(16).padStart(6, '0')}`, 1024, 200), sx, 3.6, sz, 4.6, 0.75, q, 0.3);
}

/** The mall's shopping floor: shop fronts all round, planters, benches and a kiosk. */
function mallShops({ kit, i18n }: RoomContext): RoomContent {
  const W = 48;
  const D = 34;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 5.5, floor: marble('#f1ebe0'), floorTile: 3, wall: 0xfdf6ee, ceiling: 0xffffff, windows: false, lamps: [6, 4], lampColor: 0xfff6e8, door: false }, '');
  const spots: RoomSpot[] = [];
  const names: StringKey[] = ['shopFashion', 'shopGames', 'shopToys', 'shopShoes', 'shopMusic', 'shopBooks', 'shopSports', 'shopFlowers', 'shopPets', 'shopIceCream'];
  let k = 0;
  // Back wall (facing +Z) and both side walls (facing into the room).
  for (let x = -18; x <= 18; x += 7.2) {
    storefront(kit, x, -hd, 0, i18n.t(names[k % names.length] as StringKey), BRIGHT[k % BRIGHT.length] ?? 0xff5a4f, k);
    spots.push({ x, z: -hd + 2.2, facing: Math.PI, kind: 'browse' });
    if (k % 2 === 0) spots.push({ x: x + 1.6, z: -hd + 1.4, facing: 0, kind: 'work', who: 'staff' });
    k++;
  }
  for (const side of [-1, 1]) {
    for (const z of [-7, 1]) {
      storefront(kit, side * hw, z, side < 0 ? Math.PI / 2 : -Math.PI / 2, i18n.t(names[k % names.length] as StringKey), BRIGHT[k % BRIGHT.length] ?? 0x3fa7ff, k);
      spots.push({ x: side * (hw - 2.2), z, facing: side < 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'browse' });
      k++;
    }
  }
  // Middle: a big planter with benches round it, and a balloon kiosk.
  kit.box(-3, 0, -3, 3, 0.7, 3, kit.mat(0xd8cbb4, { rough: 0.8 }));
  kit.sphere(0, 1.6, 0, 1.6, kit.mat(0x4f9a3a, { rough: 0.9 }));
  kit.cylinder(0, 0.7, 0, 0.25, 2.6, 0x7a5230, false);
  kit.sphere(0, 3.6, 0, 1.4, kit.mat(0x5fae48, { rough: 0.9 }));
  bench(kit, 0, 4.2, true, spots, 0);
  bench(kit, 0, -4.2, true, spots, Math.PI);
  bench(kit, 4.2, 0, false, spots, Math.PI / 2);
  bench(kit, -4.2, 0, false, spots, -Math.PI / 2);
  kit.box(9, 0, 6, 12, 1.1, 8, kit.mat(0xff7eb6, { rough: 0.5 }));
  for (let b = 0; b < 6; b++) {
    kit.cylinder(9.5 + (b % 3) * 1, 1.1, 6.6 + Math.floor(b / 3) * 0.8, 0.01, 1.4, 0xf4f4f0, false);
    kit.sphere(9.5 + (b % 3) * 1, 2.7, 6.6 + Math.floor(b / 3) * 0.8, 0.3, kit.mat(BRIGHT[b] ?? 0xff5a4f, { rough: 0.3 }));
  }
  spots.push({ x: 10.5, z: 5.2, facing: 0, kind: 'work', who: 'staff', uniform: [0xff7eb6, 0x2e3a5a] });
  for (const [x, z] of [[-14, 8], [14, -12], [-14, -12], [18, 12]] as const) plant(kit, x, z, 1.2);
  return { spots, visitors: 18, kids: 0.4, lines: ['🛍️', '👗', '🎮', '👟', '🎵', '😍', '💸'], aisleZ: 8, uniform: [0x2f6fd6, 0x2e3a5a] };
}

/** The food court on the top floor: food stalls along the back, lots of tables. */
function foodCourt({ kit, i18n }: RoomContext): RoomContent {
  const W = 44;
  const D = 30;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 5.5, floor: tiles('#fbf3e6', '#e8d4b8', 6), floorTile: 3, wall: 0xfff6ea, ceiling: 0xffffff, windows: true, lamps: [6, 4], lampColor: 0xfff0d8, door: false }, '');
  const spots: RoomSpot[] = [];
  const stalls: Array<[StringKey, number, number]> = [['foodPizza', 0xd8322a, 0xffd23f], ['foodPancakes', 0xff9f43, 0xf4c27a], ['foodNoodles', 0x2ec4b6, 0xffffff], ['foodFries', 0xffd23f, 0xd8322a], ['foodSalad', 0x6ccf5f, 0xd8322a]];
  stalls.forEach(([name, color, food], s) => {
    const x = -16 + s * 8;
    kit.box(x - 3.2, 0, -hd, x + 3.2, 4.2, -hd + 0.4, kit.mat(color, { rough: 0.5 }));
    kit.box(x - 3, 0, -hd + 2.4, x + 3, 1.1, -hd + 3.2, kit.mat(0xf4f1ea, { rough: 0.4 }));
    for (let f = 0; f < 4; f++) kit.cylinder(x - 2.2 + f * 1.45, 1.1, -hd + 2.8, 0.3, 0.08, kit.mat(food, { rough: 0.6 }), false);
    kit.panel(board(i18n.t(name), [], '#ffffff', `#${color.toString(16).padStart(6, '0')}`, 1024, 220), x, 3.4, -hd + 0.42, 5.6, 1.2, 0, 0.4);
    spots.push({ x, z: -hd + 1.5, facing: 0, kind: 'work', who: 'staff', uniform: [color, 0x2e3a5a] });
    spots.push({ x: x + 1.5, z: -hd + 4.2, facing: Math.PI, kind: 'stand' });
  });
  let c = 0;
  for (let x = -15; x <= 15; x += 6) {
    for (const z of [-3, 2.5, 8]) {
      if (x < -8 && z > 7) continue;
      table(kit, x, z, BRIGHT[c++ % BRIGHT.length] ?? 0xffffff, spots);
    }
  }
  plant(kit, 20, 12);
  plant(kit, 20, -6);
  return { spots, visitors: 22, kids: 0.4, lines: ['🍕', '🥞', '🍜', '🍟', '🥗', '😋', '🥤'], aisleZ: 11 };
}

/** Museum gallery: paintings all round, sculptures on plinths, benches to sit and look. */
function gallery({ kit, rng }: RoomContext): RoomContent {
  const W = 42;
  const D = 30;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 6, floor: woodFloor('#b98a5a'), floorTile: 3, wall: 0xf3ead8, ceiling: 0xf8f5ee, windows: false, lamps: [5, 4], lampColor: 0xfff6e8, door: false }, '');
  const spots: RoomSpot[] = [];
  let seed = rng.int(1, 9999);
  const frame = kit.mat(0xc8a050, { rough: 0.3, metal: 0.7 });
  for (let x = -16; x <= 16; x += 6.4) {
    kit.box(x - 1.7, 1.1, -hd, x + 1.7, 3.7, -hd + 0.08, frame, false);
    kit.panel(painting(seed++), x, 2.4, -hd + 0.1, 3.1, 2.3, 0);
    spots.push({ x, z: -hd + 3, facing: Math.PI, kind: 'look' });
  }
  for (const side of [-1, 1]) {
    for (let z = -9; z <= 3; z += 6) {
      kit.box(side * hw - side * 0.08, 1.1, z - 1.7, side * hw, 3.7, z + 1.7, frame, false);
      kit.panel(painting(seed++), side * (hw - 0.1), 2.4, z, 3.1, 2.3, -side * Math.PI / 2);
      spots.push({ x: side * (hw - 3), z, facing: side * Math.PI / 2, kind: 'look' });
    }
  }
  // Sculptures on plinths, with a little rope round each.
  const shapes = [new THREE.TorusKnotGeometry(0.45, 0.14, 80, 10), new THREE.IcosahedronGeometry(0.6, 0), new THREE.TorusGeometry(0.5, 0.18, 12, 30), new THREE.OctahedronGeometry(0.6)];
  let s = 0;
  for (const x of [-8, 0, 8]) {
    for (const z of [-5, 2]) {
      kit.box(x - 0.6, 0, z - 0.6, x + 0.6, 1.1, z + 0.6, 0xf4f1ea);
      kit.geo(shapes[s % shapes.length]!.clone(), x, 1.75, z, kit.mat([0xc8a050, 0xd8322a, 0x3fa7ff, 0x6ccf5f][s % 4] ?? 0xc8a050, { rough: 0.3, metal: 0.5 }), s * 0.7);
      for (const [px, pz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]] as const) kit.cylinder(x + px, 0, z + pz, 0.05, 0.8, 0xc8a050, false);
      spots.push({ x, z: z + 2, facing: Math.PI, kind: 'look' });
      s++;
    }
  }
  shapes.forEach((g) => g.dispose());
  bench(kit, -4, 8, true, spots, Math.PI);
  bench(kit, 4, 8, true, spots, Math.PI);
  spots.push({ x: 12, z: 9, facing: Math.PI, kind: 'work', who: 'staff' }, { x: -15, z: -2, facing: Math.PI / 2, kind: 'work', who: 'staff' });
  return { spots, visitors: 14, kids: 0.4, lines: ['🖼️', '🎨', '😮', '🤔', '✨', '👍'], aisleZ: 11, uniform: [0x8a2a3a, 0x2e3a5a] };
}

/** The space hall: a starry room with planets overhead and a rocket you can walk round. */
function spaceHall({ kit }: RoomContext): RoomContent {
  const W = 44;
  const D = 34;
  const hw = W / 2;
  const hd = D / 2;
  const H = 9;
  kit.shell({ width: W, depth: D, height: H, floor: carpet('#2a3358'), floorTile: 4, wall: 0x1a2238, ceiling: 0x0e1428, windows: false, lamps: [3, 2], lampColor: 0x9fb8ff, door: false }, '');
  const spots: RoomSpot[] = [];
  const sky = stars();
  kit.panel(sky, 0, H / 2, -hd + 0.05, W - 0.4, H - 0.4, 0, 0.9);
  kit.panel(stars(), -hw + 0.05, H / 2, 0, D - 0.4, H - 0.4, Math.PI / 2, 0.9);
  kit.panel(stars(), hw - 0.05, H / 2, 0, D - 0.4, H - 0.4, -Math.PI / 2, 0.9);
  // Planets hanging from the ceiling.
  const planets: Array<[number, number, number, number, number]> = [[-14, 6.5, -8, 1.6, 0xff9f43], [-6, 7.2, -12, 0.8, 0x3fa7ff], [10, 6.8, -10, 2.2, 0xe8c070], [16, 7.4, 2, 0.9, 0xd8322a], [-16, 7, 4, 1.1, 0x6ccf5f]];
  planets.forEach(([x, y, z, r, color], i) => {
    kit.sphere(x, y, z, r, kit.mat(color, { rough: 0.6, emissive: color, emissiveIntensity: 0.35 }));
    kit.cylinder(x, y + r, z, 0.02, H - y - r, 0x9aa0a8, false);
    if (i === 2) kit.geo(new THREE.TorusGeometry(r * 1.6, 0.12, 6, 40).rotateX(Math.PI / 2 - 0.3), x, y, z, kit.mat(0xf4e0b0, { rough: 0.5, emissive: 0xf4e0b0, emissiveIntensity: 0.3 }));
  });
  // The rocket, on a launch pad with a railing.
  const white = kit.mat(0xf4f6f8, { rough: 0.35, metal: 0.2 });
  const red = kit.mat(0xd8322a, { rough: 0.4 });
  kit.cylinder(0, 0, -4, 3.2, 0.3, 0x5a626c);
  kit.cylinder(0, 0.3, -4, 1.1, 5.2, white);
  kit.geo(new THREE.ConeGeometry(1.1, 2, 20), 0, 6.5, -4, red);
  kit.geo(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 20).rotateX(Math.PI / 2), 0, 4.2, -2.86, kit.mat(0x7fc8ff, { emissive: 0x7fc8ff, emissiveIntensity: 0.8 }));
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    kit.geo(new THREE.BoxGeometry(0.12, 1.6, 1.1), Math.sin(a) * 1.3, 1.1, -4 + Math.cos(a) * 1.3, red, a);
  }
  for (let r = 0; r < 16; r++) {
    const a = (r / 16) * Math.PI * 2;
    kit.cylinder(Math.sin(a) * 4, 0, -4 + Math.cos(a) * 4, 0.05, 1, 0xc8ced6, false);
    spots.push(...(r % 4 === 0 ? [{ x: Math.sin(a) * 5, z: -4 + Math.cos(a) * 5, facing: a + Math.PI, kind: 'look' as const }] : []));
  }
  // An astronaut suit on a stand, and a moon rock under glass.
  const suit = kit.mat(0xf4f4f0, { rough: 0.8 });
  kit.box(10.5, 0, 6.5, 11.5, 0.4, 7.5, 0x3a3f45);
  kit.box(10.65, 0.4, 6.75, 11.35, 1.3, 7.25, suit);
  kit.box(10.55, 1.3, 6.7, 11.45, 2.2, 7.3, suit);
  kit.sphere(11, 2.55, 7, 0.38, suit);
  kit.sphere(11, 2.55, 7.25, 0.24, kit.mat(0xffc040, { rough: 0.05, metal: 0.9 }));
  kit.box(-11.5, 0, 6.5, -10.5, 1, 7.5, 0x3a3f45);
  kit.sphere(-11, 1.25, 7, 0.25, kit.mat(0x8a8a90, { rough: 1 }));
  kit.box(-11.4, 1, 6.6, -10.6, 1.7, 7.4, kit.mat(0xcfe8ff, { rough: 0.05, opacity: 0.3 }), false);
  spots.push({ x: 11, z: 9, facing: Math.PI, kind: 'look' }, { x: -11, z: 9, facing: Math.PI, kind: 'look' });
  spots.push({ x: 4, z: 3, facing: 0, kind: 'work', who: 'staff' });
  kit.light(0, 6, -4, 0x9fb8ff, 30, 20);
  return { spots, visitors: 12, kids: 0.6, lines: ['🚀', '🪐', '👩‍🚀', '🌙', '⭐', '😮'], aisleZ: 9, uniform: [0x1d2a44, 0x1d2a44] };
}

/** Upstairs at school: three classrooms side by side, lockers and a reading corner. */
function classes({ kit }: RoomContext): RoomContent {
  const W = 42;
  const D = 28;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 4.6, floor: woodFloor('#c49a64'), floorTile: 3, wall: 0xfff1d0, ceiling: 0xfdfbf5, windows: true, lamps: [6, 3], door: false }, '');
  const spots: RoomSpot[] = [];
  const wall = kit.mat(0xf6e4bc, { rough: 0.9 });
  for (const x of [-7, 7]) kit.box(x - 0.1, 0, -hd, x + 0.1, 2, -2, wall);
  for (const cx of [-14, 0, 14]) {
    kit.panel(blackboard(), cx, 2.2, -hd + 0.06, 5, 1.8, 0);
    kit.box(cx - 1, 0, -hd + 1.8, cx + 1, 0.8, -hd + 2.6, kit.mat(0x8a5a36, { rough: 0.6 }));
    spots.push({ x: cx + 1.8, z: -hd + 2.2, facing: 0, kind: 'work', who: 'staff' });
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 3; c++) {
        const x = cx - 3 + c * 3;
        const z = -hd + 5.5 + r * 2.6;
        kit.box(x - 0.6, 0, z - 0.35, x + 0.6, 0.72, z + 0.35, kit.mat(0xe8c890, { rough: 0.6 }));
        kit.box(x - 0.25, 0, z + 0.55, x + 0.25, 0.42, z + 1.0, kit.mat(BRIGHT[(r * 3 + c) % BRIGHT.length] ?? 0x3fa7ff, { rough: 0.5 }));
        spots.push({ x, z: z + 0.8, facing: Math.PI, kind: 'sit', who: 'kid', ax: x, az: z + 1.6 });
      }
    }
  }
  // Lockers along the right wall and a reading corner.
  for (let z = -2; z < 10; z += 0.8) kit.box(hw - 0.6, 0, z, hw, 1.9, z + 0.75, BRIGHT[Math.round(z * 2) % BRIGHT.length] ?? 0x3fa7ff);
  kit.box(-4, 0, 5, 4, 0.03, 10, kit.mat(0xffffff, { map: kit.own(carpet('#d86a6a')), rough: 1 }), false);
  for (const x of [-2, 0, 2]) spots.push({ x, z: 7.5, facing: 0, kind: 'sit', who: 'kid' });
  plant(kit, -hw + 1.2, 4);
  return { spots, visitors: 22, kids: 0.85, lines: ['📚', '✏️', '🔢', '🎨', '🤓', '🙋'], aisleZ: 3, uniform: [0x7b4f9d, 0x2e3a5a] };
}

/** The departure gates: a huge window onto the planes, rows of seats, two gate desks. */
function gates({ kit, i18n }: RoomContext): RoomContent {
  const W = 50;
  const D = 30;
  const hd = D / 2;
  const H = 7;
  kit.shell({ width: W, depth: D, height: H, floor: marble('#e6eaee'), floorTile: 4, wall: 0xeef3f7, ceiling: 0xf8f8f6, windows: false, lamps: [6, 3], door: false }, '');
  const spots: RoomSpot[] = [];
  kit.panel(apronView(kit.night), 0, H / 2, -hd + 0.06, W - 1, H - 1, 0, 1);
  for (let x = -24; x <= 24; x += 4) kit.box(x - 0.12, 0, -hd, x + 0.12, H, -hd + 0.2, 0xc8ced6, false);
  const seat = kit.mat(0x2f6fd6, { rough: 0.5 });
  for (const z of [-5, -1, 3]) {
    for (let x = -16; x <= 16; x += 1) {
      if (Math.abs(x) < 2) continue;
      kit.box(x - 0.4, 0.42, z - 0.3, x + 0.4, 0.5, z + 0.3, seat, false);
      kit.box(x - 0.4, 0.5, z + 0.25, x + 0.4, 1.05, z + 0.32, seat, false);
      if (x % 2 === 0) spots.push({ x, z, facing: Math.PI, kind: 'sit', ax: x, az: z + 1.2 });
    }
    // Two halves, with a walkway down the middle.
    kit.box(-16.5, 0, z - 0.1, -1.5, 0.42, z + 0.1, 0x9aa0a8);
    kit.box(1.5, 0, z - 0.1, 16.5, 0.42, z + 0.1, 0x9aa0a8);
  }
  for (const [x, gate] of [[-20, 'A1'], [20, 'A2']] as const) {
    kit.box(x - 2, 0, -hd + 4, x + 2, 1.1, -hd + 4.8, kit.mat(0x2f5fa6, { rough: 0.4 }));
    kit.panel(board(gate, ['✈️'], '#1d2a44', '#ffd23f', 512, 320), x, 2.8, -hd + 4.85, 1.6, 1, 0, 0.8);
    spots.push({ x, z: -hd + 3.2, facing: 0, kind: 'work', who: 'staff' });
  }
  kit.panel(board(i18n.t('floorGates'), ['A1  ✈️  10:30', 'A2  ✈️  11:15', 'A1  ✈️  12:40'], '#1d2a44', '#ffd23f'), 12, 4.3, hd - 0.1, 5, 2.5, Math.PI, 0.8);
  plant(kit, 23, 12);
  return { spots, visitors: 24, kids: 0.35, lines: ['✈️', '🧳', '😴', '🌍', '🕐', '😊'], aisleZ: 8, uniform: [0x2f5fa6, 0x1d2a44] };
}

/** Offices: desks with computers, a meeting table, a whiteboard and a water cooler. */
function offices({ kit, i18n }: RoomContext, police: boolean): RoomContent {
  const W = 38;
  const D = 28;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 4.4, floor: carpet(police ? '#4a5a7a' : '#6a7a8a'), floorTile: 4, wall: police ? 0xeef2f8 : 0xf4f1ea, ceiling: 0xffffff, windows: true, lamps: [5, 3], door: false }, '');
  const spots: RoomSpot[] = [];
  let n = 0;
  for (let x = -14; x <= 14; x += 7) {
    for (const z of [-9, -3]) {
      kit.box(x - 1.2, 0, z - 0.5, x + 1.2, 0.75, z + 0.5, kit.mat(0xe8dcc8, { rough: 0.5 }));
      kit.box(x - 0.4, 0.75, z - 0.35, x + 0.4, 1.25, z - 0.3, 0x1c2a36, false);
      kit.box(x - 0.36, 0.79, z - 0.3, x + 0.36, 1.21, z - 0.29, 0x7fc8ff, false, { emissive: 0x7fc8ff, emissiveIntensity: 0.9 });
      kit.box(x - 0.3, 0, z + 0.7, x + 0.3, 0.45, z + 1.2, kit.mat(0x2a2c30, { rough: 0.6 }), false);
      spots.push({ x, z: z + 0.9, facing: Math.PI, kind: n++ % 2 === 0 ? 'sit' : 'work', who: n % 3 === 0 ? 'any' : 'staff' });
    }
  }
  // Meeting table and whiteboard.
  kit.box(4, 0, 4, 12, 0.75, 6.5, kit.mat(0x8a5a36, { rough: 0.5 }));
  for (let x = 5; x <= 11; x += 2) spots.push({ x, z: 7.3, facing: Math.PI, kind: 'sit' });
  kit.panel(board(police ? '👮 🗺️' : '📋', police ? ['📍 🚓 📍', '☕ 🍩'] : ['✅ 📅', '☕'], '#ffffff', '#1d2a44'), 8, 2.2, -hd + 0.06, 4, 2, 0);
  kit.cylinder(hw - 1, 0, 9, 0.3, 1.1, 0xf4f4f0);
  kit.cylinder(hw - 1, 1.1, 9, 0.22, 0.5, kit.mat(0x7fc8ff, { rough: 0.05, opacity: 0.6 }), false);
  plant(kit, -hw + 1.2, 2);
  plant(kit, hw - 1.2, -hd + 1.2);
  kit.panel(board(i18n.t('floorOffices'), [], police ? '#1f3f8f' : '#2f5fa6', '#ffffff', 1024, 200), -8, 3.6, -hd + 0.06, 6, 1.2, 0, 0.3);
  return { spots, visitors: 6, kids: 0.2, lines: police ? ['👮', '📞', '☕', '🗺️', '👍'] : ['📞', '☕', '🚆', '🕐', '👍'], aisleZ: 10, uniform: police ? [0x1f3f8f, 0x1c2a44] : [0x2f5fa6, 0x2e3a5a] };
}

/** Upstairs at the fire station: bunk beds, a big kitchen table, a gym corner and the fire pole. */
function dorm({ kit }: RoomContext): RoomContent {
  const W = 36;
  const D = 28;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 4.6, floor: woodFloor('#a8784a'), floorTile: 3, wall: 0xe9c6b0, ceiling: 0xf0ece6, windows: true, lamps: [4, 3], door: false }, '');
  const spots: RoomSpot[] = [];
  const metal = kit.mat(0xd8322a, { rough: 0.4 });
  for (let z = -11; z <= 1; z += 4) {
    const x = -hw + 1.3;
    for (const y of [0.45, 1.75]) {
      kit.box(x - 1, y, z - 1.1, x + 1, y + 0.15, z + 1.1, metal, y < 1);
      kit.box(x - 0.95, y + 0.15, z - 1.05, x + 0.95, y + 0.35, z + 1.05, 0xf4f4f0, false);
      kit.box(x - 0.95, y + 0.35, z - 0.4, x + 0.95, y + 0.4, z + 1.05, 0x2f5fa6, false);
    }
    for (const [dx, dz] of [[-1, -1.1], [1, -1.1], [-1, 1.1], [1, 1.1]] as const) kit.box(x + dx - 0.05, 0, z + dz - 0.05, x + dx + 0.05, 2.3, z + dz + 0.05, metal, false);
  }
  // Kitchen along the back wall, and the long table.
  kit.box(-6, 0, -hd, 6, 0.95, -hd + 0.8, kit.mat(0xf4f1ea, { rough: 0.4 }));
  kit.box(-1, 0.95, -hd + 0.1, 1, 1.0, -hd + 0.7, 0x2a2c30, false);
  spots.push({ x: 0, z: -hd + 1.4, facing: Math.PI, kind: 'work', who: 'staff' });
  kit.box(-4, 0, -4, 4, 0.75, -2.4, kit.mat(0x8a5a36, { rough: 0.5 }));
  for (let x = -3; x <= 3; x += 2) {
    spots.push({ x, z: -1.6, facing: Math.PI, kind: 'sit', who: 'staff' });
    spots.push({ x, z: -4.8, facing: 0, kind: 'sit' });
  }
  // Gym corner.
  kit.box(8, 0, -10, 16, 0.08, -4, 0x2f8f5b, false);
  for (const z of [-9, -7]) {
    kit.box(10, 0.4, z - 0.05, 12, 0.48, z + 0.05, 0x9aa0a8, false);
    for (const x of [10, 12]) kit.cylinder(x, 0.2, z, 0.25, 0.4, 0x2a2c30, false);
  }
  spots.push({ x: 14, z: -6, facing: -Math.PI / 2, kind: 'work', who: 'staff' });
  // The fire pole (with a hole in the floor round it).
  kit.cylinder(12, 0, 8, 0.08, 4.6, kit.mat(0xd8c070, { rough: 0.2, metal: 0.9 }));
  kit.cylinder(12, 0.005, 8, 0.9, 0.02, 0x1c1c1c, false);
  kit.cylinder(12, 0.025, 8, 0.6, 0.02, 0x0c0c0c, false);
  spots.push({ x: 10.5, z: 9.5, facing: Math.PI / 2, kind: 'look' });
  return { spots, visitors: 4, kids: 0.5, lines: ['🚒', '🔥', '💪', '🍝', '😴', '👍'], aisleZ: 9, uniform: [0x30343a, 0x30343a] };
}

/** A shop's upstairs sales floor: long shelf rows full of goods and a help desk. */
function shopUp({ kit, i18n }: RoomContext, kind: ShopKind): RoomContent {
  const look = LOOK[kind] ?? LOOK.toyshop;
  const goods = GOODS[kind] ?? GOODS.toyshop;
  const W = 30;
  const D = 24;
  const hw = W / 2;
  const hd = D / 2;
  kit.shell({ width: W, depth: D, height: 4.4, floor: look.floor(), floorTile: 2, wall: look.wall, ceiling: 0xfdfcf8, windows: true, lamps: [4, 3], door: false }, '');
  const spots: RoomSpot[] = [];
  const shelf = kit.mat(kind === 'bookshop' ? 0x7a5230 : 0xf4f1ea, { rough: 0.6 });
  let n = 0;
  for (const z of [-7, -2.5, 2]) {
    kit.box(-10, 0, z - 0.45, 10, 1.6, z + 0.45, shelf);
    for (const y of [0.5, 1.05, 1.6]) {
      for (let x = -9.4; x <= 9.4; x += 1) {
        goods(kit, x, y, z - 0.25, n++);
        if (y < 1.6) goods(kit, x, y, z + 0.25, n++);
      }
    }
    spots.push({ x: -5, z: z + 1.2, facing: Math.PI, kind: 'browse' }, { x: 5, z: z + 1.2, facing: Math.PI, kind: 'browse' });
  }
  kit.box(8, 0, 6, 12, 1.05, 7, kit.mat(look.apron, { rough: 0.4 }));
  spots.push({ x: 10, z: 5.2, facing: 0, kind: 'work', who: 'staff' });
  plant(kit, -hw + 1.2, -hd + 1.2);
  plant(kit, hw - 1.2, -hd + 1.2);
  kit.panel(board(i18n.t(look.title), [], '#ffffff', '#f2701d', 1024, 200), 0, 3.4, -hd + 0.06, 7, 1.35, 0, 0.3);
  return { spots, visitors: 7, kids: 0.45, lines: look.lines, aisleZ: hd - 3, uniform: [look.apron, 0x2e3a5a] };
}
