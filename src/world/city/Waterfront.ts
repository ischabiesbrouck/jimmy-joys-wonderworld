import * as THREE from 'three';
import { CITY } from '../../config/city';
import type { Random } from '../../core/Random';
import { type SectorBuilders, facadeBox } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { midrise } from './Midrises';
import { IN, type LandmarkOutput, TOP, at, solid } from './LandmarkKit';

/** Harbor: warehouse block, concrete quay into the bay, piers with boats, containers and a gantry crane. */
export function harbor(b: SectorBuilders, k: CityBlock, out: LandmarkOutput, rng: Random): void {
  const { x, z } = k;
  midrise(b, { x0: x - IN, z0: z - 12, x1: x + IN - 10, z1: z + 12, front: 'w' }, rng, 3, out.boxes);
  // Quay beyond the east street, reaching into the bay.
  const q0 = x + CITY.pitch / 2 + CITY.roadWidth / 2;
  const q1 = q0 + 84;
  b.concrete.box(q0, -6, z - 60, q1, TOP, z + 60, 0xd6d2c8, 3);
  solid(out, q0, -6, z - 60, q1, TOP, z + 60);
  out.signs.push({ text: 'signHarbor', x: q0 + 2, y: TOP + 4.5, z: z - 20, rotY: Math.PI / 2, width: 10, background: '#1f3f6f', foreground: '#ffffff' });
  b.metal.box(q0 + 1.6, TOP, z - 20.2, q0 + 1.9, TOP + 5.5, z - 19.8, 0x3a3f45);
  for (const pz of [-18, -6, 6, 18, 48]) out.pois({ kind: 'look', x: q1 - 1.5, y: TOP, z: z + pz, facing: Math.PI / 2 });
  // Wooden piers on posts.
  for (const pz of [z - 36, z + 36]) {
    b.detail.box(q1, TOP - 0.5, pz - 2.5, q1 + 70, TOP - 0.2, pz + 2.5, 0x9c7550);
    solid(out, q1, TOP - 0.5, pz - 2.5, q1 + 70, TOP - 0.2, pz + 2.5);
    for (let px = q1 + 4; px < q1 + 70; px += 6) {
      for (const s of [-2.2, 2.2]) b.detail.geometry(new THREE.CylinderGeometry(0.22, 0.22, 7, 8), at(px, TOP - 3.8, pz + s), 0x6b4a34);
    }
    // A moored boat beside each pier.
    const bx = q1 + 40;
    const bz = pz + (pz > z ? -7 : 7);
    b.detail.box(bx - 7, -0.6, bz - 2.2, bx + 7, 1.1, bz + 2.2, 0xf4f4f0);
    b.detail.geometry(new THREE.CylinderGeometry(2.2, 2.2, 1.7, 3).rotateX(Math.PI / 2).rotateY(Math.PI / 2), at(bx + 8, 0.25, bz), 0xf4f4f0);
    b.detail.box(bx - 4, 1.1, bz - 1.6, bx + 2, 3, bz + 1.6, 0x2d5d9f);
    b.detail.box(bx - 7.05, -0.2, bz - 2.25, bx + 7.05, 0.2, bz + 2.25, 0xc8322a);
  }
  // Container stacks.
  const colors = [0xc8322a, 0x2d5d9f, 0x2f7d5b, 0xe0a030, 0x7b4f9d, 0x8a8f96];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const cx = q0 + 12 + col * 7;
      const cz = z - 50 + row * 3;
      const height = rng.int(1, 3);
      for (let h = 0; h < height; h++) b.metal.box(cx, TOP + h * 2.6, cz, cx + 6.1, TOP + (h + 1) * 2.6 - 0.05, cz + 2.44, rng.pick(colors));
      solid(out, cx, TOP, cz, cx + 6.1, TOP + height * 2.6, cz + 2.44);
    }
  }
  // Gantry crane.
  const cx = q0 + 60;
  for (const [lx, lz] of [[-5, -8], [5, -8], [-5, 8], [5, 8]] as const) {
    b.metal.box(cx + lx - 0.5, TOP, z + lz - 0.5, cx + lx + 0.5, TOP + 24, z + lz + 0.5, 0xe0a030);
    solid(out, cx + lx - 0.5, TOP, z + lz - 0.5, cx + lx + 0.5, TOP + 24, z + lz + 0.5);
  }
  b.metal.box(cx - 6, TOP + 24, z - 9, cx + 6, TOP + 26, z + 9, 0xe0a030);
  b.metal.box(cx - 30, TOP + 26, z - 1, cx + 36, TOP + 27.5, z + 1, 0xc8322a);
  b.metal.box(cx - 2, TOP + 27.5, z - 2, cx + 3, TOP + 30.5, z + 2, 0xf4f4f0);
  for (let px = q0 + 4; px < q1; px += 10) b.metal.geometry(new THREE.CylinderGeometry(0.25, 0.3, 0.7, 10), at(px, TOP + 0.35, z + 58.5), 0x2a2e33);
}

/** Striped lighthouse with a gallery, glass lantern room and a keeper's cottage. `y` is the ground height. */
export function lighthouse(b: SectorBuilders, x: number, y: number, z: number, out: LandmarkOutput): void {
  const bands = 6;
  const height = 22;
  for (let i = 0; i < bands; i++) {
    const r0 = 3.2 - i / bands;
    const r1 = 3.2 - (i + 1) / bands;
    const h = height / bands;
    b.detail.geometry(new THREE.CylinderGeometry(r1, r0, h, 28, 1, true), at(x, y + (i + 0.5) * h, z), i % 2 ? 0xc8322a : 0xf4f2ec);
  }
  b.detail.geometry(new THREE.CylinderGeometry(3.3, 3.3, 0.8, 28), at(x, y + 0.4, z), 0x8e8a82);
  b.metal.geometry(new THREE.CylinderGeometry(3.0, 2.6, 0.35, 28), at(x, y + height + 0.15, z), 0x2e3236);
  b.metal.geometry(new THREE.TorusGeometry(2.9, 0.05, 4, 32).rotateX(Math.PI / 2), at(x, y + height + 1.2, z), 0x2e3236);
  b.glass.geometry(new THREE.CylinderGeometry(1.5, 1.5, 2.6, 16, 1, true), at(x, y + height + 1.6, z), 0xffffff);
  b.detail.geometry(new THREE.SphereGeometry(0.7, 16, 12), at(x, y + height + 1.6, z), 0xfff2b0);
  b.detail.geometry(new THREE.ConeGeometry(1.9, 1.8, 20), at(x, y + height + 3.8, z), 0xc8322a);
  solid(out, x - 3.2, y, z - 3.2, x + 3.2, y + height, z + 3.2);
  // Keeper's cottage.
  const cx = x - 9;
  facadeBox(b.facade, cx - 3.5, z - 3, cx + 3.5, z + 3, y, y + CITY.floorHeight, FacadeStyle.Siding, 0xffffff);
  b.roofTiles.geometry(new THREE.ConeGeometry(5.5, 2.8, 4).rotateY(Math.PI / 4), at(cx, y + CITY.floorHeight + 1.4, z), 0xc8322a);
  solid(out, cx - 3.5, y, z - 3, cx + 3.5, y + CITY.floorHeight, z + 3);
}
