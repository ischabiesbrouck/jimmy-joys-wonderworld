import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, carpet, tiles } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 50;
const D = 36;
const H = 5;
const hw = W / 2;
const hd = D / 2;
const NURSE: [number, number] = [0x7fc8e8, 0x7fc8e8];
const DOCTOR: [number, number] = [0xf4f4f0, 0x2f5fa6];
const DESK: [number, number] = [0x2f8f5b, 0x2e3a5a];

/** An X-ray light box: a glowing panel with a friendly skeleton hand. */
function xray(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#0d1a2a';
  ctx.fillRect(0, 0, 256, 320);
  ctx.strokeStyle = '#dff0ff';
  ctx.lineCap = 'round';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(128, 300);
  ctx.lineTo(128, 200);
  ctx.stroke();
  for (const [x, len] of [[70, 90], [100, 125], [130, 135], [160, 120], [190, 80]] as const) {
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(128 + (x - 128) * 0.3, 200);
    ctx.lineTo(x, 200 - len * 0.5);
    ctx.lineTo(x + (x - 128) * 0.05, 200 - len);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A hospital bed with a pillow, blanket, monitor and drip stand, behind a curtain rail. */
export function bed(kit: InteriorKit, x: number, z: number, blanket: number, spots: RoomSpot[]): void {
  const frame = kit.mat(0xd8dde3, { rough: 0.3, metal: 0.6 });
  kit.box(x - 0.55, 0, z - 1.1, x + 0.55, 0.6, z + 1.1, frame);
  kit.box(x - 0.5, 0.6, z - 1.05, x + 0.5, 0.72, z + 1.05, 0xffffff, false);
  kit.box(x - 0.52, 0.72, z - 0.4, x + 0.52, 0.78, z + 1.05, blanket, false, { rough: 0.9 });
  kit.box(x - 0.35, 0.72, z - 1.0, x + 0.35, 0.85, z - 0.65, 0xffffff, false);
  kit.box(x - 0.55, 0.6, z - 1.15, x + 0.55, 1.2, z - 1.05, frame, false);
  // Monitor with a green heartbeat, and a drip stand.
  kit.box(x + 0.8, 0, z - 1.1, x + 1.1, 1.3, z - 0.8, 0x3a3f45);
  kit.box(x + 0.75, 1.3, z - 1.15, x + 1.15, 1.65, z - 0.75, 0x1c2a36, false);
  kit.box(x + 0.78, 1.38, z - 0.74, x + 1.12, 1.58, z - 0.72, 0x6ccf5f, false, { emissive: 0x6ccf5f, emissiveIntensity: 1.2 });
  kit.cylinder(x - 0.85, 0, z - 0.9, 0.02, 1.9, 0x9aa0a8, false);
  kit.box(x - 0.95, 1.7, z - 0.95, x - 0.75, 1.95, z - 0.85, 0xcfe8ff, false, { opacity: 0.6 });
  // Curtain rail and a half-drawn curtain.
  kit.box(x - 1.4, 2.6, z - 1.5, x - 1.35, 2.65, z + 1.5, 0x9aa0a8, false);
  kit.box(x - 1.42, 0.3, z - 1.5, x - 1.33, 2.6, z - 0.2, 0x9fd8c8, false, { rough: 0.9 });
  spots.push({ x: x + 0.1, z: z + 0.2, facing: Math.PI / 2, kind: 'sit', ax: x + 1.6, az: z + 2 });
}

/**
 * The hospital, inside: an info desk, a waiting room with a children's
 * corner and a fish tank, the emergency treatment area with curtained beds
 * and heart monitors, an X-ray light box, a pharmacy counter, and doctors,
 * nurses, a pharmacist and a cleaner at work.
 */
export function buildHospital({ kit, i18n, rng }: RoomContext): RoomContent {
  const t = i18n.t.bind(i18n);
  kit.shell({ width: W, depth: D, height: H, floor: tiles('#f4f6f8', '#e2ecf2', 6), floorTile: 3, wall: 0xf4f8fa, ceiling: 0xffffff, windows: true, lamps: [6, 4], lampColor: 0xf0f6ff }, t('exit'));
  const spots: RoomSpot[] = [];
  // A colored guide line on the floor from the door to the emergency area.
  kit.box(-0.3, 0.005, -hd + 6, 0.3, 0.02, hd - 1.5, 0xd8322a, false);
  kit.box(-hw + 6, 0.005, -hd + 5.7, 0.3, 0.02, -hd + 6.3, 0xd8322a, false);

  // ---- info desk -----------------------------------------------------------------
  kit.box(-6, 0, 6, 6, 1.1, 7, kit.mat(0x2f8f5b, { rough: 0.5 }));
  kit.box(-6.05, 1.1, 5.95, 6.05, 1.15, 7.05, 0xf4f4f0, false);
  for (const sx of [-3, 3]) {
    kit.box(sx - 0.3, 1.15, 6.1, sx + 0.3, 1.5, 6.15, 0x1c2a36, false, { emissive: 0x3fa7ff, emissiveIntensity: 0.5 });
    spots.push({ x: sx, z: 5.2, facing: 0, kind: 'work', who: 'staff', uniform: DESK });
    spots.push({ x: sx, z: 8, facing: Math.PI, kind: 'stand' });
  }
  kit.panel(board(`ℹ️ ${t('hospitalInfo')}`, [], '#2f8f5b', '#ffffff', 1024, 200), 0, 3.6, 5.8, 7, 1.4, 0, 0.5);

  // ---- waiting room (front left) ----------------------------------------------------
  const seat = kit.mat(0x2f6fd6, { rough: 0.5 });
  for (let r = 0; r < 3; r++) {
    const z = 10 + r * 2.4;
    kit.box(-21, 0.42, z - 0.3, -10, 0.5, z + 0.3, seat);
    kit.box(-21, 0.5, z + 0.25, -10, 0.95, z + 0.3, seat, false);
    for (let s = 0; s < 5; s++) spots.push({ x: -20 + s * 2.2, z: z - 0.05, facing: Math.PI, kind: 'sit', ax: -20 + s * 2.2, az: z - 1 });
  }
  kit.panel(board(t('hospitalWaiting'), [], '#ffffff', '#2f6fd6', 1024, 200), -hw + 0.05, 3.2, 13, 6, 1.2, Math.PI / 2, 0.3);
  // Children's corner: a soft rug, blocks, a rocking horse and a fish tank.
  kit.box(-hw + 0.5, 0.005, hd - 7, -hw + 7, 0.03, hd - 1, kit.mat(0xffffff, { map: kit.own(carpet('#ffb3a0')), rough: 1 }), false);
  const toy = [0xff5a4f, 0x3fa7ff, 0xffd23f, 0x6ccf5f];
  for (let i = 0; i < 6; i++) kit.box(-hw + 1.5 + (i % 3) * 1.6, 0, hd - 5.5 + Math.floor(i / 3) * 1.6, -hw + 2.1 + (i % 3) * 1.6, 0.5, hd - 4.9 + Math.floor(i / 3) * 1.6, toy[i % 4] ?? 0xff5a4f, true, { rough: 0.8 });
  kit.geo(new THREE.CapsuleGeometry(0.22, 0.6, 4, 10).rotateX(Math.PI / 2), -hw + 5.8, 0.7, hd - 4, kit.mat(0xb07a45));
  kit.sphere(-hw + 5.8, 1.0, hd - 3.6, 0.18, kit.mat(0xb07a45));
  for (const [kx, kz] of [[-hw + 3, hd - 3], [-hw + 5, hd - 5.5]] as const) spots.push({ x: kx, z: kz, facing: rng.range(0, 6), kind: 'stand', who: 'kid' });
  kit.box(-9, 0, hd - 1.2, -5, 0.9, hd - 0.4, 0x3a3f45);
  kit.box(-8.9, 0.9, hd - 1.15, -5.1, 2.0, hd - 0.45, kit.mat(0x7fc8f0, { rough: 0.05, opacity: 0.45 }), false);
  for (let f = 0; f < 4; f++) kit.sphere(-8.4 + f * 0.9, 1.2 + (f % 2) * 0.4, hd - 0.8, 0.08, kit.mat(f % 2 ? 0xff9f43 : 0xffd23f, { emissive: 0xff7a20, emissiveIntensity: 0.4 }));
  spots.push({ x: -7, z: hd - 2.2, facing: 0, kind: 'look' });

  // ---- pharmacy (front right) ----------------------------------------------------------------
  kit.box(14, 0, 14, 22, 1.1, 15, kit.mat(0xffffff, { rough: 0.4 }));
  kit.box(14, 1.1, 14, 22, 1.15, 15, 0x2f8f5b, false);
  kit.box(14, 0, hd - 0.5, 22, 2.6, hd - 0.1, 0xf4f4f0);
  for (let i = 0; i < 16; i++) kit.box(14.3 + (i % 8) * 0.95, 0.6 + Math.floor(i / 8) * 0.8, hd - 0.75, 14.7 + (i % 8) * 0.95, 0.95 + Math.floor(i / 8) * 0.8, hd - 0.5, [0xffffff, 0x6ccf5f, 0x3fa7ff, 0xffd23f][i % 4] ?? 0xffffff, false);
  kit.panel(board(`💊 ${t('hospitalPharmacy')}`, [], '#ffffff', '#2f8f5b', 1024, 200), 18, 3.4, hd - 0.12, 6, 1.2, Math.PI, 0.3);
  spots.push({ x: 18, z: 16.3, facing: Math.PI, kind: 'work', who: 'staff', uniform: DESK });
  spots.push({ x: 18, z: 12.8, facing: 0, kind: 'stand' });

  // ---- emergency treatment area (back) -------------------------------------------------------
  kit.panel(board(`🚑 ${t('signEmergency')}`, [], '#d8322a', '#ffffff', 1024, 200), -12, 3.6, -hd + 0.06, 9, 1.75, 0, 0.6);
  const blankets = [0x9fd8ff, 0xffd6e8, 0xc8f0d0, 0xfff4c0, 0xd8c8ff];
  for (let i = 0; i < 5; i++) bed(kit, -21 + i * 4.4, -hd + 2.6, blankets[i] ?? 0x9fd8ff, spots);
  // Nurses' station in the middle of the ward.
  kit.box(-6, 0, -8, 2, 1.1, -7, kit.mat(0x7fc8e8, { rough: 0.5 }));
  kit.box(-6.05, 1.1, -8.05, 2.05, 1.15, -6.95, 0xf4f4f0, false);
  for (const sx of [-4, 0]) spots.push({ x: sx, z: -8.9, facing: 0, kind: 'work', who: 'staff', uniform: NURSE });
  // Doctors and a nurse by the beds.
  spots.push({ x: -17.6, z: -hd + 4.4, facing: Math.PI, kind: 'work', who: 'staff', uniform: DOCTOR });
  spots.push({ x: -8.8, z: -hd + 4.4, facing: Math.PI, kind: 'work', who: 'staff', uniform: NURSE });
  spots.push({ x: -4.4, z: -hd + 4.4, facing: Math.PI, kind: 'work', who: 'staff', uniform: DOCTOR });

  // ---- X-ray room (back right) with a light box --------------------------------------------
  kit.box(6, 0, -hd, 6.2, 3, -6, 0xf4f8fa);
  kit.panel(xray(), 14, 1.9, -hd + 0.06, 1.6, 2, 0, 1.2);
  kit.panel(xray(), 16, 1.9, -hd + 0.06, 1.6, 2, 0, 1.2);
  kit.box(10, 0, -12, 13, 0.8, -9, kit.mat(0xd8dde3, { rough: 0.3, metal: 0.4 }));
  kit.box(11, 0.8, -12, 12, 3.2, -11.6, 0x9aa0a8);
  kit.box(10.6, 2.6, -11.6, 12.4, 3.0, -9.6, 0xd8dde3, false);
  kit.panel(board(`🦴 ${t('hospitalXray')}`, [], '#1d2a44', '#dff0ff', 1024, 200), 15, 3.6, -hd + 0.06, 5, 1, 0, 0.6);
  spots.push({ x: 15, z: -hd + 2, facing: Math.PI, kind: 'work', who: 'staff', uniform: DOCTOR });
  spots.push({ x: 13.5, z: -8, facing: Math.PI, kind: 'look', ax: 13.5, az: -4 });

  // Cleaner with a trolley, plants and a water cooler.
  kit.box(4.6, 0.15, 2.7, 5.3, 0.75, 3.3, 0x2ab0b0, false);
  spots.push({ x: 4, z: 3, facing: Math.PI / 2, kind: 'work', who: 'staff', uniform: [0x2ab0b0, 0x2e3a5a] });
  for (const [px, pz] of [[hw - 1.2, hd - 1.2], [-hw + 1.2, -2], [hw - 1.2, -2]] as const) {
    kit.cylinder(px, 0, pz, 0.4, 0.7, 0xd9774a, true, 0.45);
    kit.sphere(px, 1.4, pz, 0.8, kit.mat(0x4f9a4a, { rough: 0.9 }));
  }
  kit.cylinder(9, 0, hd - 1, 0.3, 1.1, 0xf4f4f0);
  kit.cylinder(9, 1.1, hd - 1, 0.25, 0.5, kit.mat(0x9fd8ff, { rough: 0.05, opacity: 0.6 }), false);

  return { spots, visitors: 16, kids: 0.4, lines: ['🤒', '🩹', '😷', '💊', '🧸', '😊', '👩‍⚕️', '❤️'], aisleZ: hd - 3, uniform: NURSE };
}
