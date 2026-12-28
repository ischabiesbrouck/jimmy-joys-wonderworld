import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { DECAL, FIN, type Finish, paintMaterial } from '../../render/Finish';
import { CarBody, type HousePane, buildHouse, curve } from './CarBody';
import { Parts, addWheels, headlightPool, insideOf, pane, plate, seat, sitter, steeringWheel, underbody } from './CarParts';
import { type VehicleModel, buildCar } from './VehicleModels';

/** Half-length of the city bus (m); traffic uses it for spacing and its collider. */
export const BUS_HALF_LENGTH = 5.6;

const YELLOW: Finish = [0xd9a21b, 0.35, 0];

/**
 * A low-floor city bus: smooth body in the paint color, big windows with seats and people behind them, two wide
 * glass doors on the right (curb) side, a lit destination display, roof units. Length along +Z, origin on the ground.
 */
export function buildBus(a: AssetRegistry, paint: number, o: { far?: boolean; empty?: boolean } = {}): VehicleModel {
  const fine = !o.far;
  const root = new THREE.Group();
  const p = new Parts(a);
  const coat = paintMaterial(a, paint);
  const L = BUS_HALF_LENGTH;
  const axles = [L - 2.75, -L + 2.75];
  const body = new CarBody({
    front: L, rear: -L, half: 1.26,
    sill: curve([[-L, 0.42], [-L + 0.8, 0.32], [L - 0.8, 0.3], [L, 0.34]]),
    deck: () => 1.22, roll: [0.012, 0.03], waist: 0.6, tuck: 0.035, lean: 0.005, crease: 0,
    frontCorner: [0.26, 0.36], rearCorner: [0.12, 0.18], bulge: [0.14, 0.03],
    nose: curve([[0.3, 0.05], [0.6, 0], [1.2, 0.03]]), tail: curve([[0.4, 0.05], [0.7, 0], [1.2, 0.01]]),
    axles, axleY: 0.48, archR: 0.56, flare: 0.006, crown: 0, open: [-L + 0.1, L - 0.4],
  }, fine);
  // Windows: evenly spaced panes in a dark band.
  const cowl = L - 0.13;
  const base = -L + 0.04;
  const at = (z: number): number => (cowl - z) / (cowl - base);
  const side: HousePane[] = [{ q: at(L - 0.24), mat: 'black' }];
  const n = 7;
  for (let i = 0; i < n; i++) {
    side.push({ q: at(L - 0.3 - ((i + 1) * 9.4) / n + 0.06), mat: 'glass' }, { q: at(L - 0.3 - ((i + 1) * 9.4) / n), mat: 'black' });
  }
  side.push({ q: at(-L + 0.75), mat: 'paint' }, { q: at(-L + 0.2), mat: 'paint' }, { q: 1, mat: 'paint' });
  const house = buildHouse(body, {
    cowl, base, top: [L - 0.24, -L + 0.08], roof: 2.96, inset: 0.05, bow: 0.012, crown: 0.07, drop: [0.03, 0.02], bulge: [0.17, 0.04], side, rear: 'glass', head: 0.86,
  }, fine);
  for (const groups of [body.build(), house]) {
    for (const [name, g] of groups) {
      if (name === 'glass') pane(p, g, fine);
      else if (name === 'paint') {
        if (fine) p.fin([0xc9c8c2, 0.7, 0], insideOf(g, 0.03));
        p.add(coat, g);
      } else p.fin(name === 'lip' ? FIN.under : FIN.black, g);
    }
  }
  underbody(p, body, 0.72, fine);
  const on = (face: 'front' | 'rear', f: Finish, u0: number, u1: number, v0: number, v1: number, lift = 0.006): void => void p.fin(f, body.patch(face, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], lift, fine ? 8 : 2, fine ? 2 : 1));
  for (const s of [-1, 1]) {
    const r = (u: number, v: number): [number, number] => (s > 0 ? [u, v] : [-v, -u]);
    on('front', FIN.black, ...r(0.62, 1.14), 0.62, 0.86);
    on('front', FIN.headlight, ...r(0.68, 0.84), 0.68, 0.8, 0.011);
    on('front', FIN.headlight, ...r(0.88, 1.02), 0.68, 0.8, 0.011);
    on('front', FIN.daylight, ...r(0.64, 1.12), 0.832, 0.848, 0.011);
    on('rear', FIN.tailDark, ...r(1.0, 1.2), 0.7, 1.12);
    on('rear', FIN.tail, ...r(1.03, 1.17), 0.96, 1.09, 0.011);
    on('rear', FIN.amber, ...r(1.03, 1.17), 0.84, 0.93, 0.011);
    on('rear', FIN.tail, ...r(1.03, 1.17), 0.73, 0.81, 0.011);
    // Mirrors on long arms.
    p.tube(FIN.plastic, { x: s * 1.1, y: 2.78, z: L + 0.02 }, { x: s * 1.42, y: 2.62, z: L + 0.24 }, 0.022, 6);
    p.soft(FIN.plastic, 0.2, 0.42, 0.1, 0.04, [s * 1.42, 2.4, L + 0.22]);
    if (fine) p.box(FIN.chrome, 0.16, 0.35, 0.01, [s * 1.42, 2.4, L + 0.165]);
  }
  on('front', FIN.plastic, -1.0, 1.0, 0.36, 0.5);
  on('rear', FIN.plastic, -0.85, 0.85, 0.5, 1.05);
  if (fine) {
    for (let y = 0.56; y < 1.02; y += 0.07) on('rear', FIN.iron, -0.82, 0.82, y - 0.014, y + 0.014, 0.014);
    plate(p, body, 'front', 0.58, 2);
    plate(p, body, 'rear', 0.42, 5);
    // A pale sweep along the flanks.
    for (const face of ['left', 'right'] as const) p.fin([0xeeeeea, 0.35, 0], body.patch(face, [[-L + 0.3, 0.98], [L - 0.45, 0.66], [L - 0.45, 0.72], [-L + 0.3, 1.14]], 0.004, 40, 2));
  }
  // The destination display in a dark box above the windscreen, and the line number at the back and the side.
  p.soft(FIN.black, 1.9, 0.34, 0.16, 0.05, [0, 2.84, L - 0.09, -0.06]);
  const line: readonly [number, number, number, number] = [736, 530, 272, 44];
  p.picture(line, 1.7, 0.27, [0, 2.84, L - 0.004, -0.06], 1.6);
  p.picture(line, 1.0, 0.16, [0, 2.76, -L - 0.03, 0, Math.PI], 1.6);
  // Doors on the right-hand (curb) side: −X when facing +Z. Two glass leaves in dark rubber each.
  for (const z of [L - 1.4, -0.6]) {
    for (const s of [-1, 1]) {
      const zz = z + s * 0.325;
      const x = -1.262;
      p.box(FIN.plastic, 0.035, 0.09, 0.64, [x, 0.4, zz]);
      p.box(FIN.plastic, 0.035, 0.09, 0.64, [x + 0.03, 2.52, zz]);
      for (const e of [-1, 1]) p.box(FIN.plastic, 0.035, 2.2, 0.055, [x + 0.012, 1.46, zz + e * 0.29]);
      p.fin(FIN.black, new THREE.PlaneGeometry(0.54, 2.05).rotateY(-Math.PI / 2), [x - 0.002, 1.46, zz]);
      if (fine) p.tube(YELLOW, { x: x - 0.02, y: 0.95, z: zz - s * 0.2 }, { x: x - 0.02, y: 1.65, z: zz - s * 0.2 }, 0.013, 6);
    }
  }
  // Roof: a long fairing with the air-conditioning and battery units.
  p.fin([0xdedfdb, 0.5, 0], new RoundedBoxGeometry(1.7, 0.26, 3.2, 2, 0.1), [0, 3.1, -2.6]);
  p.fin([0xdedfdb, 0.5, 0], new RoundedBoxGeometry(1.6, 0.22, 2.0, 2, 0.1), [0, 3.08, 1.6]);
  if (fine) {
    for (const z of [-3.4, -2.6, -1.8]) p.fin(FIN.plastic, new THREE.CylinderGeometry(0.27, 0.27, 0.02, 18), [0, 3.235, z]);
    // Inside: floor, rows of seats with people on some of them, yellow poles, the driver.
    p.box([0x3a3f45, 0.9, 0], 2.36, 0.04, L * 2 - 0.4, [0, 0.42, 0]);
    let k = 0;
    for (let z = -4.6; z < 2.6; z += 0.95) {
      const high = z < -2.1 ? 0.35 : 0.06;
      if (high > 0.1) p.box([0x3a3f45, 0.9, 0], 2.34, 0.32, 0.95, [0, 0.6, z]);
      for (const x of [-0.92, -0.46, 0.46, 0.92]) {
        // (No seats in the way of the second door.)
        if (x < 0 && z > -1.7 && z < 0.4) continue;
        seat(p, [0x2f4f7a, 0.9, 0], x, 0.88 + high, z, 0.42);
        if (!o.empty && (k * 7 + 3) % 5 < 2) sitter(p, x, 0.94 + high, z, k + 1, false);
        k++;
      }
    }
    for (const [x, z] of [[-0.24, 2.9], [0.24, 2.9], [-0.24, 0.4], [-0.24, -1.7], [0.24, -0.6]] as const) p.tube(YELLOW, { x, y: 0.44, z }, { x, y: 2.9, z }, 0.017, 6);
    for (const x of [-0.45, 0.45]) p.tube(YELLOW, { x, y: 2.45, z: -4.8 }, { x, y: 2.45, z: 3.2 }, 0.014, 6);
    p.box([0xf4f2e8, 0.6, 0, 1.1], 0.16, 0.02, 8.6, [0, 2.93, -0.6]);
    p.soft(FIN.dash, 2.3, 0.36, 0.5, 0.1, [0, 1.22, L - 0.35]);
    p.box(FIN.plastic, 0.95, 0.95, 0.04, [0.7, 1.2, L - 1.65]);
    seat(p, FIN.cloth, 0.68, 1.12, L - 1.22, 0.52);
    sitter(p, 0.68, 1.18, L - 1.22, 3, true, 0x27406b);
    steeringWheel(p, 0.68, 1.46, L - 0.8, -0.95, 0.22);
  }
  headlightPool(p, L, 2.7, 5.5);
  p.build(root);
  const set = addWheels(a, root, 1.05, axles, 0.48, 0.3, 'truck', fine);
  return { root, ...set, wheelRadius: 0.48, rotors: [] };
}

/** A yellow taxi: the sedan with a checker band and a lit roof sign. */
export function buildTaxi(a: AssetRegistry, o: { far?: boolean } = {}): VehicleModel {
  return buildCar(a, 0xdba514, 0, {
    driver: 5,
    far: o.far,
    decorate: (c) => {
      const size = 0.075;
      if (c.fine) {
        for (let i = 0; i < 24; i++) {
          const z = -0.92 + i * size;
          const row = i % 2;
          c.band(FIN.black, z, z + size, 0.6 + row * size, 0.6 + (row + 1) * size, 0.006);
          c.band([0xf1f1ec, 0.35, 0], z, z + size, 0.6 + (1 - row) * size, 0.6 + (2 - row) * size, 0.006);
        }
      } else c.band(FIN.black, -0.92, 0.88, 0.6, 0.75, 0.006);
      c.p.box(FIN.plastic, 0.62, 0.03, 0.2, [0, 1.485, -0.35]);
      c.p.soft([0xf3e6b0, 0.4, 0, 1.6], 0.58, 0.17, 0.15, 0.05, [0, 1.58, -0.35]);
      for (const s of [1, -1]) c.p.picture(DECAL.taxi, 0.44, 0.13, [0, 1.58, -0.35 + s * 0.077, 0, s > 0 ? 0 : Math.PI], 1.6);
    },
  });
}
