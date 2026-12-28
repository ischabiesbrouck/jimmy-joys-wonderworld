import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, tiles } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 30;
const D = 22;
const H = 4.4;
const hw = W / 2;
const hd = D / 2;
const OFFICER: [number, number] = [0x1f3f8f, 0x1c2a44];

/** A wall map of Wonder City: a grid of streets, parks, the harbor and a pin. */
function cityMap(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#f4efe0';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#9fd8ff';
  ctx.fillRect(440, 0, 72, 512);
  ctx.fillStyle = '#8fcf7a';
  for (const [x, y] of [[180, 320], [340, 120], [60, 140]] as const) ctx.fillRect(x, y, 60, 60);
  ctx.strokeStyle = '#9aa0a8';
  ctx.lineWidth = 10;
  for (let i = 40; i < 512; i += 80) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.moveTo(0, i);
    ctx.lineTo(440, i);
    ctx.stroke();
  }
  ctx.fillStyle = '#d8322a';
  ctx.beginPath();
  ctx.arc(250, 250, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1d2a44';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 506);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** An office desk with a computer and a chair (and an officer). */
function desk(kit: InteriorKit, x: number, z: number, spots: RoomSpot[]): void {
  kit.box(x - 1, 0, z - 0.45, x + 1, 0.75, z + 0.45, kit.mat(0x9a7a5a, { rough: 0.6 }));
  kit.box(x - 0.35, 0.75, z - 0.35, x + 0.35, 1.2, z - 0.3, 0x1c2a36, false, { emissive: 0x3fa7ff, emissiveIntensity: 0.6 });
  kit.box(x - 0.3, 0.75, z - 0.05, x + 0.3, 0.78, z + 0.15, 0x3a3f45, false);
  kit.cylinder(x, 0, z + 0.9, 0.25, 0.45, 0x2a2c30);
  spots.push({ x, z: z + 0.95, facing: Math.PI, kind: 'sit', who: 'staff', uniform: OFFICER });
}

/**
 * The police station, inside: the front desk with two officers, a waiting
 * bench, a notice board, a lost-and-found shelf full of things people
 * forgot, desks with computers, a big map of the city and a coffee corner.
 */
export function buildPoliceStation({ kit, i18n }: RoomContext): RoomContent {
  const t = i18n.t.bind(i18n);
  kit.shell({ width: W, depth: D, height: H, floor: tiles('#e8edf4', '#cfd8e6', 4), floorTile: 2, wall: 0xeef2f8, ceiling: 0xffffff, windows: true, lamps: [4, 3] }, t('exit'));
  const spots: RoomSpot[] = [];

  // Front desk with a blue front and the station sign.
  kit.box(-6, 0, 2, 6, 1.15, 3, kit.mat(0x1f3f8f, { rough: 0.5 }));
  kit.box(-6.05, 1.15, 1.95, 6.05, 1.2, 3.05, 0xf4f4f0, false);
  kit.panel(board(`🚓 ${t('signPolice')}`, [], '#1f3f8f', '#ffffff', 1024, 200), 0, 3.3, -hd + 0.06, 8, 1.55, 0, 0.6);
  for (const sx of [-3, 3]) {
    spots.push({ x: sx, z: 1.2, facing: 0, kind: 'work', who: 'staff', uniform: OFFICER });
    spots.push({ x: sx, z: 4, facing: Math.PI, kind: 'stand' });
  }
  // Waiting bench by the door.
  kit.box(-hw + 1, 0.42, hd - 4, -hw + 1.7, 0.5, hd - 1, kit.mat(0x6b4a34, { rough: 0.6 }));
  for (let s = 0; s < 3; s++) spots.push({ x: -hw + 1.35, z: hd - 3.5 + s, facing: Math.PI / 2, kind: 'sit' });

  // Notice board: missing pets and a friendly reminder.
  kit.panel(board(`📌 ${t('policeNotice')}`, ['🐶  Max?', '🐱  Minoes?', '🚲  ?'], '#c8a070', '#1d2a44', 1024, 512), hw - 0.06, 2, 4, 3.2, 1.6, -Math.PI / 2, 0.2);
  spots.push({ x: hw - 1.8, z: 4, facing: Math.PI / 2, kind: 'look' });
  // Lost and found: shelves with an umbrella, a teddy, balls and a hat.
  kit.box(hw - 0.8, 0, -3, hw - 0.2, 2.2, 1, 0xf4f4f0);
  kit.panel(board(`🧸 ${t('policeLostFound')}`, [], '#ffffff', '#1f3f8f', 1024, 200), hw - 0.06, 2.6, -1, 3.6, 0.7, -Math.PI / 2, 0.2);
  for (let i = 0; i < 6; i++) {
    const y = 0.6 + Math.floor(i / 3) * 0.8;
    const z = -2.4 + (i % 3) * 1.2;
    if (i % 3 === 0) kit.sphere(hw - 0.5, y + 0.15, z, 0.15, kit.mat([0xff5a4f, 0x3fa7ff][i % 2] ?? 0xff5a4f, { rough: 0.5 }));
    else if (i % 3 === 1) kit.sphere(hw - 0.5, y + 0.15, z, 0.16, kit.mat(0xb07a45, { rough: 1 }));
    else kit.box(hw - 0.65, y, z - 0.15, hw - 0.35, y + 0.4, z + 0.15, 0xffd23f, false);
  }
  // Offices at the back: desks, the city map and a coffee corner.
  for (const [dx, dz] of [[-10, -6], [-5, -6], [5, -6], [10, -6]] as const) desk(kit, dx, dz, spots);
  kit.panel(cityMap(), -hw + 0.06, 2.1, -4, 3, 3, Math.PI / 2, 0.15);
  spots.push({ x: -hw + 2, z: -4, facing: -Math.PI / 2, kind: 'work', who: 'staff', uniform: OFFICER });
  kit.box(-1.5, 0, -hd + 0.4, 1.5, 0.95, -hd + 1.1, 0x3a3f45);
  kit.box(-0.5, 0.95, -hd + 0.5, 0.2, 1.4, -hd + 0.9, 0x1c1c1c, false);
  kit.cylinder(0.7, 0.95, -hd + 0.7, 0.07, 0.12, 0xffffff, false);
  spots.push({ x: 0, z: -hd + 2, facing: Math.PI, kind: 'stand', who: 'staff', uniform: OFFICER });
  // Lockers and a plant.
  for (let i = 0; i < 5; i++) kit.box(hw - 0.6, 0, -hd + 1 + i * 0.7, hw - 0.1, 2, -hd + 1.65 + i * 0.7, 0x5a6a8a);
  kit.cylinder(-hw + 1.2, 0, -hd + 1.2, 0.4, 0.7, 0xd9774a, true, 0.45);
  kit.sphere(-hw + 1.2, 1.4, -hd + 1.2, 0.8, kit.mat(0x4f9a4a, { rough: 0.9 }));
  return { spots, visitors: 5, kids: 0.4, lines: ['👮', '🐶', '🔍', '☕', '👍', '😊'], aisleZ: hd - 2.5, uniform: OFFICER };
}
