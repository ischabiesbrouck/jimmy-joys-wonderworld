import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, marble } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 40;
const D = 26;
const H = 10;

/** A little suitcase on the floor (for the airport). */
function suitcase(kit: InteriorKit, x: number, z: number, color: number): void {
  kit.box(x - 0.25, 0.05, z - 0.15, x + 0.25, 0.7, z + 0.15, color, false, { rough: 0.4 });
  kit.box(x - 0.08, 0.7, z - 0.02, x + 0.08, 0.95, z + 0.02, 0x3a3f45, false);
}

/**
 * A travel hall, shared by the train station and the airport terminal: a
 * big departure board, a clock, ticket or check-in counters, rows of
 * benches, plants and (airport) suitcases and a model plane, (station) a
 * model train.
 */
export function buildHall({ kit, i18n, rng }: RoomContext, airport: boolean): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: marble(airport ? '#e6eaee' : '#eee3d0'), floorTile: 4, wall: airport ? 0xeef3f7 : 0xf1dcc0, ceiling: 0xf8f8f6, windows: true, lamps: [4, 3] }, i18n.t('exit'));
  const hw = W / 2;
  const hd = D / 2;
  const spots: RoomSpot[] = [];
  const t = i18n.t.bind(i18n);

  // Departure board with times to the other towns.
  const places = [t('siteMaple'), t('siteDune'), t('siteSeaside'), airport ? '🏝️ Sunny Island' : t('siteWonder')];
  const times = ['09:15', '10:40', '12:05', '14:30'];
  const lines = places.map((p, i) => `${times[i]}  ${airport ? '✈' : '🚆'}  ${p}`);
  kit.box(-9, 4.6, -hd, 9, 9.2, -hd + 0.25, 0x1d2a44, false);
  kit.panel(board(airport ? '✈  DEPARTURES' : '🚆  DEPARTURES', lines, '#16213a', '#ffd23f'), 0, 6.9, -hd + 0.28, 17, 4.2, 0, 1.2);
  // Big clock.
  kit.geo(new THREE.CylinderGeometry(1.1, 1.1, 0.15, 32).rotateX(Math.PI / 2), 13, 7, -hd + 0.1, kit.mat(0xffffff, { rough: 0.4 }));
  kit.geo(new THREE.BoxGeometry(0.08, 0.8, 0.05), 13, 7.3, -hd + 0.2, kit.mat(0x1d2a44));
  kit.geo(new THREE.BoxGeometry(0.6, 0.08, 0.05), 13.25, 7, -hd + 0.2, kit.mat(0x1d2a44));
  spots.push({ x: -2, z: -hd + 6, facing: Math.PI, kind: 'look' }, { x: 3, z: -hd + 7, facing: Math.PI, kind: 'look' });

  // Counters along the back with staff.
  const counter = kit.mat(airport ? 0x2f6fd6 : 0x8a5a36, { rough: 0.5 });
  for (let i = 0; i < 4; i++) {
    const x = -15 + i * 4;
    kit.box(x - 1.5, 0, -hd + 2.5, x + 1.5, 1.1, -hd + 3.4, counter);
    kit.box(x - 1.4, 1.1, -hd + 2.5, x + 1.4, 1.15, -hd + 3.4, 0xf4f4f0, false);
    if (airport) kit.box(x + 1.5, 0, -hd + 2.8, x + 2.3, 0.45, -hd + 3.4, 0x3a3f45);
    spots.push({ x, z: -hd + 1.7, facing: 0, kind: 'work', who: 'staff' });
    spots.push({ x, z: -hd + 4.5, facing: Math.PI, kind: 'stand', az: -hd + 6 });
  }

  // Rows of benches in the middle.
  const seat = kit.mat(airport ? 0x3a4a6a : 0x6b4a34, { rough: 0.5 });
  const leg = kit.mat(0x8e949a, { rough: 0.3, metal: 0.8 });
  for (let r = 0; r < 3; r++) {
    for (const side of [-1, 1]) {
      const z = -1 + r * 3.2;
      const x0 = side < 0 ? -12 : 2;
      kit.box(x0, 0.42, z - 0.35, x0 + 8, 0.5, z + 0.35, seat);
      kit.box(x0, 0.5, z + 0.3, x0 + 8, 1.0, z + 0.36, seat, false);
      for (let l = 0; l < 3; l++) kit.box(x0 + 0.3 + l * 3.6, 0, z - 0.05, x0 + 0.45 + l * 3.6, 0.42, z + 0.05, leg, false);
      for (let s = 0; s < 4; s++) spots.push({ x: x0 + 1 + s * 2, z: z - 0.05, facing: Math.PI, kind: 'sit', ax: x0 + 1 + s * 2, az: z - 1.2 });
      if (airport && rng.chance(0.7)) suitcase(kit, x0 + rng.range(1, 7), z - 0.9, rng.pick([0xd8322a, 0x2f6fd6, 0xf2c230, 0x2f8f5b]));
    }
  }

  // Plants and a model (plane or train) on a stand by the right wall.
  for (const [px, pz] of [[-hw + 1, hd - 1.2], [hw - 1, hd - 1.2], [-hw + 1, -hd + 1.2]]) {
    kit.cylinder(px, 0, pz, 0.35, 0.6, 0xd9774a, true, 0.4);
    kit.sphere(px, 1.2, pz, 0.7, kit.mat(0x4f9a4a, { rough: 0.9 }));
  }
  const mx = hw - 4;
  const mz = 2;
  kit.box(mx - 1.6, 0, mz - 1, mx + 1.6, 0.9, mz + 1, 0x3a3f45);
  if (airport) {
    const white = kit.mat(0xf4f4f0, { rough: 0.3 });
    kit.geo(new THREE.CapsuleGeometry(0.22, 2.2, 6, 12).rotateZ(Math.PI / 2), mx, 1.4, mz, white);
    kit.geo(new THREE.BoxGeometry(0.5, 0.05, 2.6), mx, 1.4, mz, white);
    kit.geo(new THREE.BoxGeometry(0.3, 0.6, 0.05), mx - 1.2, 1.7, mz, kit.mat(0x2f6fd6));
  } else {
    const green = kit.mat(0x2f8f5b, { rough: 0.4 });
    for (let c = 0; c < 3; c++) kit.geo(new THREE.BoxGeometry(0.8, 0.45, 0.4), mx - 1 + c * 0.95, 1.2, mz, c === 0 ? kit.mat(0xd8322a) : green);
    kit.geo(new THREE.BoxGeometry(2.9, 0.04, 0.3), mx, 0.93, mz, kit.mat(0x8e949a, { metal: 0.8 }));
  }
  spots.push({ x: mx, z: mz + 2, facing: Math.PI, kind: 'look' }, { x: mx - 2.4, z: mz, facing: Math.PI / 2, kind: 'look' });
  return { spots, visitors: 16, kids: 0.35, lines: airport ? ['✈️', '🧳', '🏝️', '😊', '⏰', '🌍'] : ['🚆', '🎫', '⏰', '😊', '🧳', '👋'], aisleZ: hd - 3, uniform: [airport ? 0x2f6fd6 : 0x8a2a2a, 0x2e3a5a] };
}
