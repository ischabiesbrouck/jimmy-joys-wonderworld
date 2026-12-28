import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, carpet, painting, tiles, woodFloor } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 22;
const D = 17;
/** Ground floor ceiling = upstairs floor (top of the slab). */
const STOREY = 3.6;
const H = STOREY * 2;
const hw = W / 2;
const hd = D / 2;
/** The staircase: along the right wall, going up toward the back. */
const STAIR = { x0: hw - 2.4, x1: hw - 0.3, zBottom: 4.2, steps: 16, run: 0.34 };

/** An interior wall from (x0, z0) to (x1, z1) on one storey, with optional door gaps (centers along the wall, 1.2 m wide). */
function wall(kit: InteriorKit, x0: number, z0: number, x1: number, z1: number, y0: number, color: number, doors: number[] = []): void {
  const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const a0 = alongX ? Math.min(x0, x1) : Math.min(z0, z1);
  const a1 = alongX ? Math.max(x0, x1) : Math.max(z0, z1);
  const t = 0.1;
  const mat = kit.mat(color, { rough: 0.9 });
  const seg = (s0: number, s1: number, ya: number, yb: number): void => {
    if (s1 - s0 < 0.01) return;
    if (alongX) kit.box(s0, ya, z0 - t, s1, yb, z0 + t, mat);
    else kit.box(x0 - t, ya, s0, x0 + t, yb, s1, mat);
  };
  let from = a0;
  for (const d of [...doors].sort((p, q) => p - q)) {
    seg(from, d - 0.6, y0, y0 + STOREY - 0.2);
    seg(d - 0.6, d + 0.6, y0 + 2.2, y0 + STOREY - 0.2);
    from = d + 0.6;
  }
  seg(from, a1, y0, y0 + STOREY - 0.2);
}

/** A window pane (view outside) on a side wall, upstairs. */
function upperWindow(kit: InteriorKit, side: number, z: number): void {
  const x = side * (hw - 0.02);
  kit.geo(new THREE.PlaneGeometry(1.8, 1.4), x, STOREY + 1.9, z, kit.windowMat(), side < 0 ? Math.PI / 2 : -Math.PI / 2);
  kit.box(x - 0.06, STOREY + 1.1, z - 1, x + 0.06, STOREY + 1.2, z + 1, 0xf4f1ea, false);
}

/**
 * The explorer's own home, built big enough for a person of their size: a
 * hall with a real staircase, a living room (sofa, TV, fireplace), a
 * kitchen where Mum or Dad is cooking, a little toilet; upstairs your own
 * bedroom (sleep in the bed), a bathroom with a bath and a rubber duck, and
 * a playroom with a train set, building blocks and a ball pit.
 */
export function buildHome({ kit, i18n }: RoomContext): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: woodFloor('#b98a5a'), floorTile: 3, wall: 0xfff4e4, ceiling: 0xfdfbf5, windows: true, lamps: [3, 2] }, i18n.t('exit'));
  const spots: RoomSpot[] = [];
  const seats: NonNullable<RoomContent['seats']> = [];

  // ---- the upstairs floor (a slab with a hole for the stairs) and lights under it --------------------
  const slab = kit.mat(0xfdfbf5, { rough: 0.9 });
  const sx0 = STAIR.x0 - 0.1;
  const zTop = STAIR.zBottom - STAIR.steps * STAIR.run;
  kit.box(-hw, STOREY - 0.25, -hd, sx0, STOREY, hd, slab);
  kit.box(sx0, STOREY - 0.25, -hd, hw, STOREY, zTop - 0.1, slab);
  kit.box(sx0, STOREY - 0.25, STAIR.zBottom + 0.6, hw, STOREY, hd, slab);
  const upstairsFloor = kit.mat(0xffffff, { map: kit.own(carpet('#8fb8e0')), rough: 1 });
  kit.box(-hw, STOREY, -hd, sx0, STOREY + 0.02, hd, upstairsFloor, false);
  for (const [x, z] of [[-6, -4], [-6, 4], [4, -5], [3, 5]] as const) {
    kit.box(x - 0.6, STOREY - 0.3, z - 0.6, x + 0.6, STOREY - 0.25, z + 0.6, kit.mat(0xffffff, { emissive: 0xfff2d8, emissiveIntensity: 2 }), false);
    kit.light(x, STOREY - 0.6, z, 0xffe9c8, 10, 9);
  }

  // ---- the staircase: 16 steps you really climb, with a handrail and a railing round the hole upstairs ----
  const tread = kit.mat(0x8a5a36, { rough: 0.6 });
  const rise = STOREY / STAIR.steps;
  for (let i = 0; i < STAIR.steps; i++) {
    const z1 = STAIR.zBottom - i * STAIR.run;
    kit.box(STAIR.x0, 0, z1 - STAIR.run, STAIR.x1, (i + 1) * rise, z1, tread, false);
    kit.box(STAIR.x0, (i + 1) * rise - 0.02, z1 - 0.04, STAIR.x1, (i + 1) * rise + 0.005, z1, 0xf4f1ea, false);
  }
  // What you actually walk on: a smooth slope along the step edges.
  kit.ramp(STAIR.x0, STAIR.x1, STAIR.zBottom + 0.15, 0, zTop, STOREY);
  const len = Math.hypot(STAIR.steps * STAIR.run, STOREY);
  const tilt = Math.atan2(STOREY, STAIR.steps * STAIR.run);
  kit.geo(new THREE.BoxGeometry(0.06, 0.06, len).rotateX(tilt), STAIR.x0 - 0.05, STOREY / 2 + 0.95, (STAIR.zBottom + zTop) / 2, kit.mat(0x5a3a1c, { rough: 0.5 }));
  for (let i = 0; i <= STAIR.steps; i += 3) kit.box(STAIR.x0 - 0.08, i * rise, STAIR.zBottom - i * STAIR.run - 0.02, STAIR.x0 - 0.02, i * rise + 0.95, STAIR.zBottom - i * STAIR.run + 0.02, 0xf4f1ea, false);
  // Railing upstairs along the open side of the stairwell (so nobody falls down the hole).
  kit.box(sx0 - 0.05, STOREY, zTop - 0.1, sx0 + 0.05, STOREY + 1.0, STAIR.zBottom + 0.6, kit.mat(0xf4f1ea, { rough: 0.5 }));
  kit.box(sx0, STOREY, STAIR.zBottom + 0.55, hw, STOREY + 1.0, STAIR.zBottom + 0.65, kit.mat(0xf4f1ea, { rough: 0.5 }));

  // ---- ground floor ---------------------------------------------------------------------------------------
  const plaster = 0xfff4e4;
  // Living room (left) | hall and kitchen (right): a wall with two doorways.
  wall(kit, -1.5, -hd, -1.5, hd, 0, plaster, [-4, 4.5]);
  // Kitchen at the back right, behind a wall with a doorway.
  wall(kit, -1.5, -2.5, sx0, -2.5, 0, plaster, [2]);
  // Toilet by the front door.
  wall(kit, 1.2, 3, 1.2, hd, 0, 0xe8f0f4, [5.5]);
  wall(kit, 1.2, 3, 5, 3, 0, 0xe8f0f4);
  wall(kit, 5, 3, 5, hd, 0, 0xe8f0f4);
  kit.cylinder(3.1, 0, 7.7, 0.24, 0.42, kit.mat(0xffffff, { rough: 0.2 }));
  kit.box(2.8, 0.42, 7.85, 3.4, 0.95, 8.3, 0xffffff, false);
  kit.box(4.2, 0.8, 4.4, 4.9, 0.9, 5.0, kit.mat(0xffffff, { rough: 0.2 }));
  const toilets: NonNullable<RoomContent['toilets']> = [{ x: 3.1, z: 6, hx: 1.8, hz: 2.4 }];

  // Living room: rug, sofa facing the TV, fireplace, bookcase, a big painting.
  kit.box(-9, 0, -4, -3.5, 0.02, 3, kit.mat(0xffffff, { map: kit.own(carpet('#c86a5a')), rough: 1 }), false);
  const sofa = kit.mat(0x3f6fa8, { rough: 0.8 });
  kit.box(-9, 0, 2.2, -4, 0.45, 3.2, sofa);
  kit.box(-9, 0.45, 2.9, -4, 1.0, 3.2, sofa, false);
  for (const x of [-8, -6.5, -5]) seats.push({ x, z: 2.55, facing: Math.PI });
  kit.box(-8.2, 0, -5.4, -4.8, 0.5, -4.9, kit.mat(0x5a3a1c, { rough: 0.5 }));
  kit.box(-7.8, 0.5, -5.35, -5.2, 1.85, -5.25, 0x1c1c1c, false);
  kit.box(-7.7, 0.6, -5.24, -5.3, 1.75, -5.23, 0x3fa7ff, false, { emissive: 0x3fa7ff, emissiveIntensity: 0.7 });
  kit.box(-hw, 0, -1.5, -hw + 0.9, 1.4, 1.2, kit.mat(0xb8b0a4, { rough: 0.9 }));
  kit.box(-hw + 0.1, 0.2, -0.8, -hw + 0.85, 0.9, 0.5, 0x2a1a10, false);
  kit.box(-hw + 0.3, 0.2, -0.5, -hw + 0.85, 0.6, 0.2, 0xff8a1f, false, { emissive: 0xff6a10, emissiveIntensity: 1.5 });
  kit.light(-hw + 1.2, 0.8, -0.15, 0xff9a40, 4, 5);
  kit.panel(painting(77), -hw + 0.05, 2.3, 4.5, 2, 1.4, Math.PI / 2);
  kit.box(-3.5, 0, -hd, -1.7, 2.2, -hd + 0.5, kit.mat(0x8a5a36, { rough: 0.6 }));

  // Kitchen: counter with a stove and sink along the back wall, the fridge, a table with chairs.
  const counter = kit.mat(0xf4f1ea, { rough: 0.4 });
  kit.box(-1.4, 0, -hd, 6.5, 0.95, -hd + 0.7, counter);
  kit.box(-1.4, 0.95, -hd, 6.5, 1.0, -hd + 0.7, 0x5a626c, false);
  kit.box(1.5, 1.0, -hd + 0.1, 2.5, 1.02, -hd + 0.6, 0x1c1c1c, false);
  kit.box(6.6, 0, -hd, 7.6, 2.0, -hd + 0.8, kit.mat(0xe8eef4, { rough: 0.3, metal: 0.3 }));
  kit.box(1, 0, -6, 4, 0.76, -4.4, kit.mat(0xb98a5a, { rough: 0.5 }));
  for (const [x, z, f] of [[1.6, -3.8, Math.PI], [3.4, -3.8, Math.PI]] as const) seats.push({ x, z, facing: f });
  spots.push({ x: 2, z: -hd + 1.3, facing: Math.PI, kind: 'work', who: 'staff' });
  kit.panel(board('🍲', ['🥕 🍅 🧀'], '#fff4e4', '#c8643c', 512, 256), 4, 1.9, -hd + 0.06, 1.4, 0.7, 0);

  // ---- upstairs -------------------------------------------------------------------------------------------
  const Y = STOREY;
  // Rooms: bedroom (front left), playroom (back left), bathroom (back right of the landing).
  wall(kit, -1.5, -hd, -1.5, hd, Y, 0xe8f4ff, [1.2, -4.5]);
  wall(kit, -hw, 0, -1.5, 0, Y, 0xe8f4ff);
  wall(kit, -1.5, -3.5, sx0 - 0.1, -3.5, Y, 0xf0faf4, [1.5]);
  upperWindow(kit, -1, 4.5);
  upperWindow(kit, -1, -4.5);
  upperWindow(kit, 1, -6);
  // Bedroom: bed (sleep here), desk with a lamp, a toy box, posters.
  const bedX = -8.5;
  const bedZ = 5.5;
  kit.box(bedX - 1, Y, bedZ - 1.6, bedX + 1, Y + 0.5, bedZ + 1.6, kit.mat(0x8a5a36, { rough: 0.6 }));
  kit.box(bedX - 0.95, Y + 0.5, bedZ - 1.55, bedX + 0.95, Y + 0.68, bedZ + 1.55, 0xffffff, false);
  kit.box(bedX - 0.97, Y + 0.68, bedZ - 0.6, bedX + 0.97, Y + 0.74, bedZ + 1.55, kit.mat(0x6ccf5f, { rough: 0.9 }), false);
  kit.box(bedX - 0.6, Y + 0.68, bedZ - 1.5, bedX + 0.6, Y + 0.82, bedZ - 1.0, 0xffffff, false);
  kit.box(-4.5, Y, 7.3, -2.2, Y + 0.75, hd - 0.1, kit.mat(0xffffff, { rough: 0.5 }));
  kit.box(-3, Y + 0.75, 7.8, -2.85, Y + 1.2, 7.95, 0xffd23f, false, { emissive: 0xffd23f, emissiveIntensity: 1 });
  kit.box(-6, Y, 0.5, -4.4, Y + 0.6, 1.4, kit.mat(0xff7eb6, { rough: 0.5 }));
  kit.panel(board('🚀 ⭐ 🦕', [], '#1d2a44', '#ffd23f', 512, 256), -hw + 0.05, Y + 2, 1.8, 1.6, 0.8, Math.PI / 2, 0.2);
  kit.panel(board(i18n.t('homeMyRoom'), [], '#ffd23f', '#1d2a44', 512, 160), -1.6, Y + 2.6, 4, 1.4, 0.44, -Math.PI / 2, 0.3);
  // Playroom: train track loop with a train, building blocks, a ball pit, a little slide.
  const track = kit.mat(0x5a3a1c, { rough: 0.6 });
  kit.geo(new THREE.TorusGeometry(1.6, 0.06, 6, 40).rotateX(Math.PI / 2), -7, Y + 0.04, -5, track);
  kit.box(-8.7, Y, -5.25, -8.2, Y + 0.35, -4.75, 0xd8322a, false);
  kit.box(-8.2, Y, -5.2, -7.8, Y + 0.25, -4.8, 0x3fa7ff, false);
  for (let b = 0; b < 8; b++) kit.box(-4.5 + (b % 3) * 0.45, Y + Math.floor(b / 3) * 0.35, -2 + (b % 2) * 0.1, -4.15 + (b % 3) * 0.45, Y + 0.35 + Math.floor(b / 3) * 0.35, -1.65 + (b % 2) * 0.1, [0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f][b % 4] ?? 0xff5a4f, false);
  kit.box(-hw + 0.2, Y, -hd + 0.2, -hw + 3, Y + 0.6, -hd + 3, kit.mat(0xffffff, { rough: 0.3, opacity: 0.5 }));
  for (let k = 0; k < 40; k++) kit.sphere(-hw + 0.5 + (k % 7) * 0.37, Y + 0.35 + Math.floor(k / 14) * 0.1, -hd + 0.5 + Math.floor(k / 7) % 7 * 0.33, 0.15, kit.mat([0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f, 0xb07bff][k % 5] ?? 0xff5a4f, { rough: 0.4 }));
  // Bathroom: bath with a rubber duck, toilet, sink and mirror.
  kit.box(1, Y, -hd + 0.1, 4, Y + 0.6, -hd + 1.6, kit.mat(0xffffff, { rough: 0.2 }));
  kit.box(1.2, Y + 0.45, -hd + 0.3, 3.8, Y + 0.5, -hd + 1.4, kit.mat(0x9fd8ff, { rough: 0.05, emissive: 0x3f8fbf, emissiveIntensity: 0.15 }), false);
  kit.sphere(2.4, Y + 0.6, -hd + 0.9, 0.12, kit.mat(0xffd23f, { rough: 0.4 }));
  kit.cylinder(5.5, Y, -hd + 0.6, 0.24, 0.42, kit.mat(0xffffff, { rough: 0.2 }));
  kit.box(5.2, Y + 0.42, -hd + 0.1, 5.8, Y + 0.95, -hd + 0.35, 0xffffff, false);
  kit.box(-0.8, Y + 0.8, -hd + 0.1, 0.2, Y + 0.9, -hd + 0.6, kit.mat(0xffffff, { rough: 0.2 }));
  kit.box(-0.7, Y + 1.2, -hd + 0.02, 0.1, Y + 1.9, -hd + 0.04, kit.mat(0xcfe8ff, { rough: 0.02, metal: 0.9 }), false);
  toilets.push({ x: 5.5, z: -hd + 1.4, hx: 1.2, hz: 1.4, y: Y });
  // Sit on the edge of your bed.
  seats.push({ x: bedX + 1.15, z: bedZ, facing: Math.PI / 2, y: Y + 0.05 });
  // The cat, asleep on the landing.
  const fur = kit.mat(0xff9f43, { rough: 1 });
  kit.sphere(7.4, Y + 0.18, -6, 0.22, fur);
  kit.sphere(7.7, Y + 0.22, -5.85, 0.13, fur);
  kit.panel(board(i18n.t('homeTitle'), [], '#ffffff', '#3f6fa8', 512, 160), 0, 2.9, hd - 0.04, 1.6, 0.5, Math.PI, 0.2);

  return { spots, visitors: 0, kids: 0, lines: ['🍲', '😊', '🏡', '❤️'], aisleZ: 6, uniform: [0xd8322a, 0x2e3a5a], seats, toilets };
}
