import * as THREE from 'three';
import { FIELD, MINIGAMES, PARKOUR } from '../../config/minigames';
import type { StringKey } from '../../core/I18n';
import { Random } from '../../core/Random';
import type { SectorBuilders } from './Buildings';
import { G, type LandmarkOutput, at, solid } from './LandmarkKit';

type Sector = (x: number, z: number) => SectorBuilders;

const WOOD = 0xb98a52;
const DARK_WOOD = 0x6b5a40;
const WHITE = 0xf2f2ee;
const COLORS = [0xc4342c, 0xe0a72c, 0x2c62a8, 0x3c7a4b] as const;

/** A stall with a striped roof and the name of the game on it; whoever runs it stands in front (north). */
function stall(sector: Sector, out: LandmarkOutput, x: number, z: number, name: StringKey, color: number): void {
  const b = sector(x, z);
  b.detail.box(x - 1.7, G, z + 0.9, x + 1.7, G + 0.95, z + 1.6, WOOD);
  b.detail.box(x - 1.85, G + 0.95, z + 0.8, x + 1.85, G + 1.03, z + 1.7, DARK_WOOD);
  for (const sx of [-1.75, 1.75]) for (const dz of [0.85, 2.75]) b.detail.box(x + sx - 0.05, G, z + dz - 0.05, x + sx + 0.05, G + 2.5, z + dz + 0.05, DARK_WOOD);
  for (let k = 0; k < 8; k++) {
    const x0 = x - 2 + k * 0.5;
    const tint = k % 2 ? WHITE : color;
    b.detail.quad([x0, G + 2.3, z + 0.5], [x0, G + 2.85, z + 3], [x0 + 0.5, G + 2.85, z + 3], [x0 + 0.5, G + 2.3, z + 0.5], [[0, 0], [0, 1], [1, 1], [1, 0]], tint);
    b.detail.quad([x0 + 0.5, G + 2.28, z + 0.5], [x0 + 0.5, G + 2.83, z + 3], [x0, G + 2.83, z + 3], [x0, G + 2.28, z + 0.5], [[0, 0], [0, 1], [1, 1], [1, 0]], tint);
  }
  b.detail.box(x - 1.95, G + 2.45, z + 0.62, x + 1.95, G + 3.15, z + 0.7, 0x2b2f35);
  out.signs.push({ text: name, x, y: G + 2.8, z: z + 0.6, rotY: Math.PI, width: 3.6, background: `#${color.toString(16).padStart(6, '0')}`, foreground: '#ffffff' });
  solid(out, x - 1.8, G, z + 0.85, x + 1.8, G + 1.03, z + 1.65);
}

function parkour(sector: Sector, out: LandmarkOutput): void {
  PARKOUR.forEach((p, i) => {
    const b = sector(p.x, p.z);
    const [hw, hd] = [p.w / 2, p.d / 2];
    const top = G + p.y;
    b.detail.box(p.x - hw, top - 0.28, p.z - hd, p.x + hw, top, p.z + hd, p.flag ? 0xe8ddc4 : COLORS[i % 4]!, 1, true);
    b.detail.box(p.x - hw + 0.08, top, p.z - hd + 0.08, p.x + hw - 0.08, top + 0.012, p.z + hd - 0.08, p.flag ? WOOD : 0xd9c39a);
    solid(out, p.x - hw, top - 0.28, p.z - hd, p.x + hw, top, p.z + hd);
    // Posts under the corners (one row under a beam).
    const [px, pz] = [Math.max(0, hw - 0.25), Math.max(0, hd - 0.25)];
    if (p.y > 0.6) {
      for (const sx of px > 0.3 ? [-1, 1] : [0]) {
        for (const sz of pz > 0.3 ? [-1, 1] : [0]) b.detail.box(p.x + sx * px - 0.09, G, p.z + sz * pz - 0.09, p.x + sx * px + 0.09, top - 0.28, p.z + sz * pz + 0.09, DARK_WOOD);
      }
    }
    if (p.flag) {
      const [fx, fz] = [p.x - hw + 0.25, p.z + hd - 0.25];
      b.metal.geometry(new THREE.CylinderGeometry(0.035, 0.035, 2.4, 8), at(fx, top + 1.2, fz), 0xe8ecf0);
      b.detail.box(fx, top + 1.75, fz - 0.015, fx + 0.85, top + 2.35, fz + 0.015, i === PARKOUR.length - 1 ? 0xe0a72c : 0x3c7a4b);
    }
  });
  out.bare.push({ x0: 584, z0: 988, x1: 592, z1: 996 });
}

function football(sector: Sector, out: LandmarkOutput): void {
  const g = FIELD.goal;
  const b = sector(g.x, g.z);
  const post = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r = 0.06): void => {
    const [a, c] = [new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize());
    b.metal.geometry(new THREE.CylinderGeometry(r, r, a.distanceTo(c), 10), new THREE.Matrix4().compose(a.clone().add(c).multiplyScalar(0.5), turn, new THREE.Vector3(1, 1, 1)), WHITE);
  };
  for (const s of [-1, 1]) {
    const x = g.x + s * g.half;
    post(x, G, g.z, x, G + g.height, g.z);
    post(x, G + g.height, g.z, x, G, g.z + 1.8, 0.035);
    solid(out, x - 0.07, G, g.z - 0.07, x + 0.07, G + g.height, g.z + 0.07);
  }
  post(g.x - g.half, G + g.height, g.z, g.x + g.half, G + g.height, g.z);
  // The net.
  for (let k = 0; k <= 16; k++) {
    const x = g.x - g.half + (k / 16) * g.half * 2;
    post(x, G + g.height, g.z, x, G, g.z + 1.8, 0.008);
  }
  for (let k = 1; k <= 7; k++) {
    const t = k / 7;
    post(g.x - g.half, G + g.height * (1 - t), g.z + 1.8 * t, g.x + g.half, G + g.height * (1 - t), g.z + 1.8 * t, 0.008);
  }
  // Lines on the grass.
  const line = (x0: number, z0: number, x1: number, z1: number): void => void b.markings.box(x0, G + 0.01, z0, x1, G + 0.03, z1, WHITE);
  line(g.x - 12, g.z - 0.06, g.x + 12, g.z + 0.06);
  line(g.x - 9, g.z - 9, g.x + 9, g.z - 8.88);
  for (const s of [-1, 1]) line(g.x + s * 9 - 0.06, g.z - 9, g.x + s * 9 + 0.06, g.z);
  b.markings.geometry(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 18), at(g.x, G + 0.02, g.spot), WHITE);
}

/** Bales of hay to jump on, in the coin meadow. */
export const BALES: ReadonlyArray<readonly [number, number]> = [[322, 992], [360, 988], [346, 1010], [318, 1024], [362, 1034], [336, 1044]];

/** The games field with its stalls, the climbing course, the goal and the orchard. */
export function buildGamesField(sector: Sector, out: LandmarkOutput): void {
  const rng = new Random(0x9a3e);
  for (let x = FIELD.x0; x < FIELD.x1 - 6; x += 50) {
    const b = sector(x + 25, 960);
    b.detail.box(x, G, FIELD.path.z0, Math.min(FIELD.x1 - 6, x + 50), G + 0.05, FIELD.path.z1, 0xd8c49c);
  }
  out.bare.push({ x0: FIELD.x0, z0: FIELD.path.z0, x1: FIELD.x1 - 6, z1: FIELD.path.z1 });
  MINIGAMES.forEach((g, i) => {
    if (g.z > 964 && g.x > 300) stall(sector, out, g.x, g.z, g.name, COLORS[i % 4]!);
  });
  // The car slalom starts in the paddock: only a board.
  const cones = MINIGAMES.find((g) => g.id === 'cones')!;
  const cb = sector(cones.x, cones.z);
  for (const s of [-1.7, 1.7]) cb.detail.box(cones.x + s - 0.06, G, cones.z + 1.5, cones.x + s + 0.06, G + 2.6, cones.z + 1.62, DARK_WOOD);
  cb.detail.box(cones.x - 1.95, G + 1.75, cones.z + 1.48, cones.x + 1.95, G + 2.45, cones.z + 1.56, 0x2b2f35);
  out.signs.push({ text: cones.name, x: cones.x, y: G + 2.1, z: cones.z + 1.46, rotY: Math.PI, width: 3.6, background: '#b5431f', foreground: '#ffffff' });

  parkour(sector, out);
  football(sector, out);

  for (const [x, z] of BALES) {
    const b = sector(x, z);
    b.detail.box(x - 1.1, G, z - 0.8, x + 1.1, G + 1, z + 0.8, 0xd9b25a, 1, true);
    for (const s of [-0.5, 0.5]) b.fine.box(x + s - 0.03, G, z - 0.82, x + s + 0.03, G + 1.02, z + 0.82, 0x8a6a2c);
    solid(out, x - 1.1, G, z - 0.8, x + 1.1, G + 1, z + 0.8);
  }

  // The orchard: fruit trees on three sides of the mown square.
  const f = FIELD.fruit;
  for (let k = 0; k < 11; k++) {
    const a = -0.35 * Math.PI + (k / 10) * 1.7 * Math.PI;
    const [x, z] = [f.x + Math.cos(a) * (f.hx + 5), f.z + Math.sin(a) * (f.hz + 5)];
    if (z < 990) continue;
    out.props.add('prop.tree.round', x, G, z, rng.range(0, 6), rng.range(1, 1.25));
    solid(out, x - 0.25, G, z - 0.25, x + 0.25, G + 3, z + 0.25);
  }
  // Where you take off for the rings.
  const pad = FIELD.pad;
  sector(pad.x, pad.z).detail.geometry(new THREE.CylinderGeometry(3, 3.1, 0.14, 40), at(pad.x, G + 0.07, pad.z), 0x8e949a);
  sector(pad.x, pad.z).markings.geometry(new THREE.TorusGeometry(2.4, 0.09, 6, 48).rotateX(Math.PI / 2).scale(1, 0.1, 1), at(pad.x, G + 0.15, pad.z), WHITE);

  // Trees along the south and east sides, and strings of flags over the path.
  for (let k = 0; k < 62; k++) {
    const x = FIELD.x0 + 4 + k * 8 + rng.range(-1.5, 1.5);
    const z = FIELD.z1 - rng.range(0, 3);
    if (Math.abs(x - FIELD.goal.x) < 14) continue;
    out.props.add(rng.chance(0.6) ? 'prop.tree.round' : 'veg.tree.birch', x, G, z, rng.range(0, 6), rng.range(0.9, 1.3));
    solid(out, x - 0.25, G, z - 0.25, x + 0.25, G + 3, z + 0.25);
  }
  for (let k = 0; k < 9; k++) {
    const x = 314 + k * 52;
    const b = sector(x, 960);
    for (const z of [FIELD.path.z0 + 0.1, FIELD.path.z1 + 0.6]) b.detail.box(x - 0.06, G, z - 0.06, x + 0.06, G + 4.2, z + 0.06, DARK_WOOD);
    const span = FIELD.path.z1 + 0.5 - FIELD.path.z0;
    for (let q = 0; q < 9; q++) {
      const t = (q + 0.5) / 9;
      const z = FIELD.path.z0 + 0.1 + t * span;
      const y = G + 4.1 - 4 * t * (1 - t) * 0.5;
      const c = COLORS[q % 4]!;
      b.fine.quad([x, y, z - 0.22], [x, y, z + 0.22], [x, y - 0.42, z + 0.01], [x, y - 0.42, z - 0.01], [[0, 0], [1, 0], [1, 1], [0, 1]], c);
      b.fine.quad([x, y, z + 0.22], [x, y, z - 0.22], [x, y - 0.42, z - 0.01], [x, y - 0.42, z + 0.01], [[0, 0], [1, 0], [1, 1], [0, 1]], c);
      b.fine.box(x - 0.008, y - 0.005, z - 0.33, x + 0.008, y + 0.01, z + 0.33, 0x3b4046);
    }
  }
}
