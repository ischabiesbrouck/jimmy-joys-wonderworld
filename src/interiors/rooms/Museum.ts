import * as THREE from 'three';
import type { InteriorKit } from '../InteriorKit';
import { board, marble, painting } from '../RoomTextures';
import type { RoomContent, RoomContext, RoomSpot } from './RoomTypes';

const W = 36;
const D = 28;
const H = 9;
const BONE = 0xe8dcc0;

/** A friendly long-necked dinosaur skeleton on a plinth, facing +X. */
function dinosaur(kit: InteriorKit, cx: number, cz: number): void {
  const bone = kit.mat(BONE, { rough: 0.8 });
  kit.box(cx - 7, 0, cz - 2.6, cx + 7, 0.45, cz + 2.6, 0x6b5a48);
  const y0 = 0.45;
  // Spine: a curve from the tail tip, over the hips, up the long neck to the head.
  const spine = new THREE.CatmullRomCurve3([
    new THREE.Vector3(cx - 7.5, y0 + 1.2, cz), new THREE.Vector3(cx - 4.5, y0 + 2.6, cz), new THREE.Vector3(cx - 1.5, y0 + 3.6, cz),
    new THREE.Vector3(cx + 1.5, y0 + 3.7, cz), new THREE.Vector3(cx + 3.5, y0 + 5.2, cz), new THREE.Vector3(cx + 4.6, y0 + 7.0, cz),
  ]);
  for (let i = 0; i <= 44; i++) {
    const p = spine.getPoint(i / 44);
    const r = 0.13 + 0.12 * Math.sin((i / 44) * Math.PI) ;
    kit.sphere(p.x, p.y, p.z, r, bone);
  }
  // Ribs along the body.
  for (let i = 0; i < 9; i++) {
    const p = spine.getPoint(0.36 + i * 0.03);
    kit.geo(new THREE.TorusGeometry(1.0 - Math.abs(i - 4) * 0.08, 0.05, 6, 16, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI), p.x, p.y, p.z, bone);
  }
  // Skull with jaw and eye holes.
  const head = spine.getPoint(1);
  kit.geo(new THREE.BoxGeometry(1.1, 0.5, 0.55), head.x + 0.45, head.y + 0.1, head.z, bone);
  kit.geo(new THREE.BoxGeometry(0.9, 0.14, 0.45), head.x + 0.5, head.y - 0.22, head.z, bone);
  for (const s of [-1, 1]) kit.sphere(head.x + 0.3, head.y + 0.2, head.z + s * 0.26, 0.09, 0x3a3025);
  // Four sturdy legs.
  for (const [lx, lz] of [[-2.3, -0.9], [-2.3, 0.9], [1.6, -0.9], [1.6, 0.9]]) {
    const top = spine.getPoint(0.5 + (lx as number) * 0.04);
    kit.cylinder(cx + (lx as number), y0, cz + (lz as number), 0.2, top.y - y0 - 0.2, bone, false, 0.28);
    kit.box(cx + (lx as number) - 0.35, y0, cz + (lz as number) - 0.3, cx + (lx as number) + 0.45, y0 + 0.15, cz + (lz as number) + 0.3, bone, false);
  }
  // Rope barrier around the plinth.
  const brass = kit.mat(0xd8b04a, { rough: 0.3, metal: 0.9 });
  const rope = kit.mat(0xb3202a, { rough: 0.8 });
  const corners: Array<[number, number]> = [[cx - 8, cz - 3.6], [cx + 8, cz - 3.6], [cx + 8, cz + 3.6], [cx - 8, cz + 3.6]];
  corners.forEach(([x, z], i) => {
    kit.cylinder(x, 0, z, 0.06, 0.95, brass);
    const [nx, nz] = corners[(i + 1) % 4] as [number, number];
    const len = Math.hypot(nx - x, nz - z);
    kit.geo(new THREE.CylinderGeometry(0.03, 0.03, len, 6).rotateZ(Math.PI / 2), (x + nx) / 2, 0.85, (z + nz) / 2, rope, Math.atan2(-(nz - z), nx - x));
  });
  kit.solid(cx - 8, 0, cz - 3.6, cx + 8, 1, cz + 3.6);
}

/**
 * The museum's great hall: a dinosaur skeleton in the middle, paintings
 * with little spotlights along the walls, glass cases with gems and vases,
 * a solar system hanging from the ceiling and benches to rest on.
 */
export function buildMuseum({ kit, i18n, rng }: RoomContext): RoomContent {
  kit.shell({ width: W, depth: D, height: H, floor: marble('#ece6da'), floorTile: 4, wall: 0xf3ead8, ceiling: 0xf8f5ee, windows: false, lamps: [4, 3], lampColor: 0xfff6e8 }, i18n.t('exit'));
  const hw = W / 2;
  const hd = D / 2;
  const spots: RoomSpot[] = [];

  dinosaur(kit, -2, -2);
  for (const [x, z, f] of [[-2, 3.4, Math.PI], [4, 3.4, Math.PI], [-8, 3.4, Math.PI], [6.8, -2, -Math.PI / 2], [-10.5, -2, Math.PI / 2]] as const) {
    spots.push({ x, z: z + (f === Math.PI ? 1 : 0), facing: f, kind: 'look' });
  }
  kit.panel(board('🦕  Diplodocus', [], '#2f4f3a', '#ffe9a8', 768, 160), -2, 1.1, 1.7, 2.4, 0.5, 0);

  // Paintings with frames and warm picture lights on both side walls and the back wall.
  const frame = kit.mat(0xb8913a, { rough: 0.35, metal: 0.8 });
  const art = (x: number, z: number, rotY: number, seed: number): void => {
    const nx = Math.sin(rotY);
    const nz = Math.cos(rotY);
    kit.geo(new THREE.BoxGeometry(2.3, 2.8, 0.08), x - nx * 0.02, 3.2, z - nz * 0.02, frame, rotY);
    kit.panel(painting(seed), x + nx * 0.03, 3.2, z + nz * 0.03, 2.0, 2.5, rotY);
    kit.light(x + nx * 1.4, 5, z + nz * 1.4, 0xffe0b0, 6, 6);
    spots.push({ x: x + nx * 2.4, z: z + nz * 2.4, facing: rotY + Math.PI, kind: 'look' });
  };
  for (let i = 0; i < 4; i++) {
    const z = -hd + 4 + i * 6;
    art(-hw + 0.05, z, Math.PI / 2, 101 + i);
    art(hw - 0.05, z, -Math.PI / 2, 201 + i);
  }
  for (const x of [-10, 10]) art(x, -hd + 0.05, 0, 301 + x);

  // Glass display cases with gems and vases (front half of the hall).
  const glass = kit.mat(0xcfe8ff, { rough: 0.05, metal: 0.1, opacity: 0.25 });
  const gemColors = [0xff4d6d, 0x3fa7ff, 0x6ccf5f, 0xffd23f, 0xb07bff];
  for (const x of [-12, 12]) {
    const z = hd - 7;
    kit.box(x - 1.5, 0, z - 0.8, x + 1.5, 1.0, z + 0.8, 0x3a3f45);
    kit.box(x - 1.45, 1.0, z - 0.75, x + 1.45, 1.9, z + 0.75, glass, false);
    kit.solid(x - 1.5, 1.0, z - 0.8, x + 1.5, 1.9, z + 0.8);
    for (let g = 0; g < 4; g++) {
      const color = rng.pick(gemColors);
      if (x < 0) kit.geo(new THREE.OctahedronGeometry(0.2), x - 1 + g * 0.66, 1.25, z, kit.mat(color, { rough: 0.1, metal: 0.2, emissive: color, emissiveIntensity: 0.35 }));
      else kit.geo(new THREE.LatheGeometry([new THREE.Vector2(0.05, 0), new THREE.Vector2(0.18, 0.1), new THREE.Vector2(0.2, 0.3), new THREE.Vector2(0.08, 0.5), new THREE.Vector2(0.1, 0.62)], 16), x - 1 + g * 0.66, 1.0, z, kit.mat(color, { rough: 0.3 }));
    }
    spots.push({ x, z: z + 1.8, facing: Math.PI, kind: 'look' });
  }

  // A solar system hanging from the ceiling over the front of the hall.
  const sunC = new THREE.Vector3(8, H - 2.6, 4);
  kit.sphere(sunC.x, sunC.y, sunC.z, 0.9, kit.mat(0xffc93c, { emissive: 0xffa020, emissiveIntensity: 1.4 }));
  const planets: Array<[number, number, number]> = [[1.6, 0.18, 0x9a8a7a], [2.4, 0.3, 0xe8c080], [3.3, 0.32, 0x3fa7ff], [4.2, 0.24, 0xd8603a], [5.4, 0.62, 0xd9b27a]];
  const wire = kit.mat(0x9aa0a8, { metal: 0.8, rough: 0.3 });
  planets.forEach(([r, size, color], i) => {
    const a = i * 1.7;
    const px = sunC.x + Math.cos(a) * r;
    const pz = sunC.z + Math.sin(a) * r;
    const py = sunC.y + 0.4 - i * 0.15;
    kit.sphere(px, py, pz, size, kit.mat(color, { rough: 0.6 }));
    kit.geo(new THREE.CylinderGeometry(0.01, 0.01, H - py, 4), px, (H + py) / 2, pz, wire);
  });
  kit.geo(new THREE.CylinderGeometry(0.01, 0.01, H - sunC.y, 4), sunC.x, (H + sunC.y) / 2, sunC.z, wire);

  // Benches to rest and look.
  for (const [x, z] of [[-9, 8], [5, 8], [12, -2]] as const) {
    kit.box(x - 1.4, 0.4, z - 0.35, x + 1.4, 0.48, z + 0.35, 0x8a5a36);
    kit.box(x - 1.3, 0, z - 0.25, x - 1.1, 0.4, z + 0.25, 0x3a3f45, false);
    kit.box(x + 1.1, 0, z - 0.25, x + 1.3, 0.4, z + 0.25, 0x3a3f45, false);
    spots.push({ x: x - 0.6, z, facing: Math.PI, kind: 'sit' }, { x: x + 0.6, z, facing: Math.PI, kind: 'sit' });
  }
  // Ticket desk by the entrance with a guide.
  kit.box(hw - 7, 0, hd - 5, hw - 3, 1.05, hd - 4, 0x6b4a34);
  spots.push({ x: hw - 5, z: hd - 5.6, facing: 0, kind: 'work', who: 'staff' });
  return { spots, visitors: 14, kids: 0.45, lines: ['🦕', '😮', '🖼️', '💎', '🪐', 'Wow!', '🤩'], aisleZ: hd - 3, uniform: [0x2e3a5a, 0x2e3a5a] };
}
