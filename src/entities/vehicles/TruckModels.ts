import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { DECAL, FIN, type Finish, glassMaterial, paintMaterial } from '../../render/Finish';
import { CarBody, buildHouse, curve } from './CarBody';
import { Parts, addWheels, headlightPool, insideOf, pane, plate, seat, sitter, steeringWheel, underbody } from './CarParts';

export interface TruckBase {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
}

const WHITE: Finish = [0xeeeeea, 0.4, 0];
const HAZARD: Finish = [0xd9a21b, 0.45, 0];

/** A forward-control cab: tall windscreen, big mirrors, steps, lamps in the bumper, a driver at the wheel. */
function truckCab(p: Parts, coat: THREE.Material, front: number, axle: number, roof: number, driver: number): CarBody {
  const rear = front - 1.95;
  const body = new CarBody({
    front, rear, half: 1.18,
    sill: () => 0.48, deck: curve([[rear, 1.62], [front - 0.4, 1.6], [front, 1.52]]),
    roll: [0.03, 0.04], waist: 0.6, tuck: 0.03, lean: 0.01, crease: 0,
    frontCorner: [0.2, 0.26], rearCorner: [0.03, 0.05], bulge: [0.09, 0],
    nose: curve([[0.48, 0.03], [0.75, 0], [1.5, 0.05]]), tail: () => 0,
    axles: [axle], axleY: 0.5, archR: 0.58, flare: 0.012, crown: 0.02, open: [rear + 0.06, front - 0.28],
  });
  const house = {
    cowl: front - 0.12, base: rear + 0.01, top: [front - 0.24, rear + 0.01] as const, roof, inset: 0.07, bow: 0.02, crown: 0.05,
    drop: [0.1, 0.02] as const, bulge: [0.13, 0] as const, rear: 'paint' as const, head: 0.84,
    side: [{ q: 0.07, mat: 'paint' as const }, { q: 0.09, mat: 'black' as const }, { q: 0.6, mat: 'glass' as const }, { q: 0.62, mat: 'black' as const }, { q: 1, mat: 'paint' as const }],
  };
  for (const groups of [body.build(), buildHouse(body, house)]) {
    for (const [name, g] of groups) {
      if (name === 'glass') pane(p, g, true);
      else if (name === 'paint') {
        p.fin(FIN.lining, insideOf(g, 0.03));
        p.add(coat, g);
      } else p.fin(name === 'lip' ? FIN.under : FIN.black, g);
    }
  }
  underbody(p, body, 0.7);
  const z = front - 1.05;
  p.box(FIN.plastic, 2.2, 0.03, 1.8, [0, 1.12, front - 1.0]);
  p.soft(FIN.dash, 2.15, 0.34, 0.45, 0.08, [0, 1.52, front - 0.42]);
  for (const x of [0.62, -0.62]) seat(p, FIN.cloth, x, 1.42, z, 0.52);
  steeringWheel(p, 0.62, 1.78, z + 0.46, -0.9, 0.22);
  sitter(p, 0.62, 1.48, z, driver, true);
  // Grille, lamps, bumper, steps and mirrors.
  const on = (f: Finish, u0: number, u1: number, v0: number, v1: number, lift = 0.008): void => void p.fin(f, body.patch('front', [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], lift, 8, 2));
  on(FIN.plastic, -0.8, 0.8, 0.98, 1.42);
  for (let y = 1.04; y < 1.4; y += 0.08) on(FIN.iron, -0.78, 0.78, y - 0.018, y + 0.018, 0.018);
  on(FIN.plastic, -1.05, 1.05, 0.5, 0.86, 0.02);
  for (const s of [-1, 1]) {
    const r = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    on(FIN.lampBowl, ...r(0.62, 1.02), 0.6, 0.78, 0.026);
    on(FIN.headlight, ...r(0.66, 0.84), 0.62, 0.76, 0.032);
    on(FIN.amber, ...r(0.9, 1.0), 0.62, 0.76, 0.032);
    for (const y of [0.62, 0.92]) p.box(FIN.steel, 0.12, 0.03, 0.42, [s * 1.14, y, front - 0.42]);
    p.tube(FIN.iron, { x: s * 1.12, y: 2.35, z: front - 0.25 }, { x: s * 1.36, y: 2.3, z: front - 0.1 }, 0.018, 6);
    p.soft(FIN.plastic, 0.2, 0.44, 0.1, 0.04, [s * 1.4, 2.08, front - 0.08]);
    p.box(FIN.chrome, 0.16, 0.36, 0.01, [s * 1.4, 2.08, front - 0.135]);
    p.box(FIN.plastic, 0.03, 0.04, 0.2, [s * 1.19, 1.5, front - 1.0]);
  }
  plate(p, body, 'front', 0.55, driver);
  return body;
}

/** Chassis rails, mudguards over the back wheels, tail lamps and plate. */
function chassis(p: Parts, rear: number, front: number, axles: readonly number[], r: number): void {
  for (const x of [-0.42, 0.42]) p.box(FIN.iron, 0.1, 0.22, front - rear, [x, 0.72, (front + rear) / 2]);
  for (const z of axles) {
    for (const s of [-1, 1]) {
      const g = new THREE.CylinderGeometry(r + 0.09, r + 0.09, 0.42, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).toNonIndexed();
      p.fin(FIN.plastic, insideOf(g, 0.004), [s * 0.96, r, z]).fin(FIN.plastic, g, [s * 0.96, r, z]);
    }
  }
  p.box(FIN.iron, 2.2, 0.12, 0.08, [0, 0.62, rear]);
  for (const s of [-1, 1]) {
    p.box(FIN.plastic, 0.42, 0.15, 0.05, [s * 0.86, 0.76, rear - 0.02]);
    for (const [k, f] of [FIN.tail, FIN.amber, FIN.tail].entries()) p.box(f, 0.11, 0.11, 0.03, [s * (0.73 + k * 0.13), 0.76, rear - 0.05]);
  }
  p.picture(DECAL.plate(3), 0.5, 0.115, [0, 0.76, rear - 0.05, 0, Math.PI]);
}

/** Fire engine: cab, lockers behind roller shutters, hose reels, pump panel; the ladder is added by the caller. */
export function buildFireEngineBase(a: AssetRegistry): TruckBase {
  const root = new THREE.Group();
  const p = new Parts(a);
  const coat = paintMaterial(a, 0xb81f18);
  const body = truckCab(p, coat, 3.72, 2.62, 2.62, 4);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.05): void => void p.add(coat, new RoundedBoxGeometry(w, h, d, 2, r), [x, y, z]);
  box(2.4, 1.52, 5.25, 0, 1.74, -0.92);
  chassis(p, -3.6, 2.0, [-1.8, -2.9], 0.5);
  for (const s of [-1, 1]) {
    // Skirts between and beside the wheels, with roller shutters above.
    for (const [z0, z1] of [[-1.15, 1.66], [-3.54, -3.5]] as const) box(0.3, 0.55, z1 - z0, s * 1.04, 0.72, (z0 + z1) / 2, 0.02);
    for (let i = 0; i < 3; i++) {
      const z = -2.6 + i * 1.7;
      p.box(FIN.plastic, 0.02, 1.16, 1.56, [s * 1.2, 1.78, z]);
      for (let k = 0; k < 9; k++) p.fin(FIN.steel, new THREE.CylinderGeometry(0.062, 0.062, 1.48, 6, 1, false).rotateX(Math.PI / 2).scale(0.3, 1, 1), [s * 1.203, 1.28 + k * 0.124, z]);
      p.box(FIN.chrome, 0.03, 0.035, 0.5, [s * 1.225, 1.24, z]);
    }
    p.box(WHITE, 0.012, 0.1, 5.2, [s * 1.202, 1.09, -0.92]);
    p.box([0xe8c21a, 0.35, 0], 0.012, 0.05, 5.2, [s * 1.202, 1.005, -0.92]);
    const strip = body.patch(s > 0 ? 'left' : 'right', [[1.82, 1.04], [3.5, 1.04], [3.5, 1.14], [1.82, 1.14]], 0.006, 10, 1);
    p.fin(WHITE, strip);
    p.picture(DECAL.fire, 1.7, 0.27, [s * 1.206, 2.47, -0.92, 0, (s * Math.PI) / 2]);
    // Handrail along the roof, hose reel at the back.
    p.tube(FIN.chrome, { x: s * 1.08, y: 2.6, z: -3.3 }, { x: s * 1.08, y: 2.6, z: 1.5 }, 0.022, 6);
    for (const z of [-3.2, -1.6, 0, 1.4]) p.tube(FIN.chrome, { x: s * 1.08, y: 2.48, z }, { x: s * 1.08, y: 2.6, z }, 0.016, 5);
    p.fin([0xc9a13a, 0.9, 0], new THREE.TorusGeometry(0.24, 0.085, 8, 20).rotateY(Math.PI / 2), [s * 0.7, 1.55, -3.62]);
    p.fin(FIN.steel, new THREE.CylinderGeometry(0.07, 0.07, 0.34, 10).rotateZ(Math.PI / 2), [s * 0.7, 1.55, -3.62]);
  }
  // Pump panel between the reels: gauges and couplings.
  p.box(FIN.steel, 0.8, 0.95, 0.03, [0, 1.6, -3.56]);
  for (let i = 0; i < 4; i++) {
    const x = -0.24 + (i % 2) * 0.48;
    const y = 1.86 - Math.floor(i / 2) * 0.24;
    p.fin(FIN.chrome, new THREE.CylinderGeometry(0.09, 0.09, 0.03, 14).rotateX(Math.PI / 2), [x, y, -3.585]);
    p.fin(WHITE, new THREE.CircleGeometry(0.075, 14).rotateY(Math.PI), [x, y, -3.602]);
    p.fin(FIN.chrome, new THREE.CylinderGeometry(0.06, 0.075, 0.12, 12).rotateX(Math.PI / 2), [-0.27 + i * 0.18, 1.27, -3.62]);
  }
  p.picture(DECAL.fire, 1.5, 0.28, [0, 2.3, -3.56, 0, Math.PI]);
  p.add(coat, new THREE.CylinderGeometry(0.55, 0.64, 0.16, 20), [0, 2.55, -3.0]);
  headlightPool(p, 3.8, 2.6, 5.5);
  p.build(root);
  const front = addWheels(a, root, 1.0, [2.62], 0.5, 0.3, 'truck');
  const back = addWheels(a, root, 0.98, [-1.8, -2.9], 0.5, 0.36, 'truck');
  return { root, wheels: [...front.wheels, ...back.wheels], frontPivots: front.frontPivots };
}

/** A green garbage truck: cab, big ribbed compactor body with a tilting rear hatch, and the bin lifter. */
export function buildGarbageTruck(a: AssetRegistry): { root: THREE.Group; wheels: THREE.Object3D[]; body: THREE.Object3D; lifter: THREE.Object3D } {
  const root = new THREE.Group();
  const p = new Parts(a);
  const coat = paintMaterial(a, 0x2f6b48);
  truckCab(p, coat, 3.6, 2.4, 2.6, 7);
  chassis(p, -3.5, 1.7, [-1.5, -2.7], 0.5);
  p.add(coat, new RoundedBoxGeometry(2.36, 2.05, 4.75, 2, 0.12), [0, 2.05, -0.78]);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) p.add(coat, new RoundedBoxGeometry(0.09, 1.85, 0.12, 1, 0.03), [s * 1.19, 2.04, -2.85 + i * 0.83]);
    p.box(WHITE, 0.012, 0.09, 4.6, [s * 1.182, 1.28, -0.78]);
    p.box(FIN.plastic, 0.1, 0.42, 2.3, [s * 1.1, 0.78, 0.2]);
    // The recycling arrows: three bent arrows in white.
    for (let k = 0; k < 3; k++) {
      const c = (k / 3) * Math.PI * 2 + 0.4;
      p.box(WHITE, 0.012, 0.34, 0.09, [s * 1.245, 2.15 + Math.cos(c) * 0.24, 0.45 + Math.sin(c) * 0.24, c + 1.57]);
      p.fin(WHITE, new THREE.CylinderGeometry(0.11, 0.11, 0.012, 3).rotateZ(Math.PI / 2), [s * 1.245, 2.15 + Math.cos(c + 0.78) * 0.29, 0.45 + Math.sin(c + 0.78) * 0.29, c + 0.4]);
    }
  }
  p.box(FIN.plastic, 0.9, 0.05, 0.16, [0, 2.7, 2.7]);
  for (const x of [-0.36, 0.36]) p.fin([0xe08a12, 0.2, 0, 0.8], new THREE.CylinderGeometry(0.075, 0.085, 0.13, 12), [x, 2.78, 2.7]);
  headlightPool(p, 3.6, 2.6, 5.5);
  p.build(root);
  const hatch = new Parts(a);
  hatch.add(coat, new RoundedBoxGeometry(2.34, 1.5, 0.86, 2, 0.12), [0, -0.78, -0.42]);
  hatch.add(coat, new RoundedBoxGeometry(2.3, 0.75, 0.62, 2, 0.1), [0, -1.75, -0.34]);
  hatch.box(FIN.under, 1.9, 0.62, 0.05, [0, -1.62, -0.66]);
  for (const s of [-1, 1]) {
    hatch.tube(FIN.steel, { x: s * 1.1, y: -1.6, z: -0.2 }, { x: s * 1.1, y: -0.2, z: -0.65 }, 0.04, 8);
    for (let k = 0; k < 5; k++) hatch.box(k % 2 ? WHITE : [0xb3221d, 0.4, 0], 0.13, 0.1, 0.02, [s * (0.55 + k * 0.13), -2.06, -0.67]);
  }
  const body = hatch.build(new THREE.Group());
  body.position.set(0, 3.1, -3.2);
  const lift = new Parts(a);
  for (const x of [-0.6, 0.6]) {
    lift.box(FIN.iron, 0.1, 1.2, 0.1, [x, 0.6, 0]);
    lift.tube(FIN.chrome, { x, y: 0.25, z: 0.08 }, { x, y: 0.8, z: 0.08 }, 0.03, 8);
  }
  lift.box(HAZARD, 1.4, 0.14, 0.12, [0, 0.9, -0.05]);
  for (let k = 0; k < 8; k++) lift.box(FIN.steel, 0.05, 0.09, 0.05, [-0.6 + k * 0.171, 0.99, -0.07]);
  lift.box(FIN.iron, 1.4, 0.1, 0.1, [0, 0.2, 0]);
  const lifter = lift.build(new THREE.Group());
  lifter.position.set(0, 0.35, -4.15);
  root.add(body, lifter);
  const front = addWheels(a, root, 1.0, [2.4], 0.5, 0.3, 'truck');
  const back = addWheels(a, root, 0.98, [-1.5, -2.7], 0.5, 0.38, 'truck');
  return { root, wheels: [...front.wheels, ...back.wheels], body, lifter };
}

/** A small street-sweeping machine: glass cab, hopper, suction hose and two spinning brushes in front. */
export function buildSweeper(a: AssetRegistry): { root: THREE.Group; wheels: THREE.Object3D[]; brushes: THREE.Object3D[] } {
  const root = new THREE.Group();
  const p = new Parts(a);
  const coat = paintMaterial(a, 0xd9701f);
  p.add(coat, new RoundedBoxGeometry(1.42, 0.95, 1.5, 3, 0.12), [0, 1.22, -0.78]);
  p.fin(WHITE, new RoundedBoxGeometry(1.36, 0.36, 1.35, 2, 0.1), [0, 1.8, -0.8]);
  p.add(coat, new RoundedBoxGeometry(1.36, 0.42, 1.3, 3, 0.1), [0, 0.72, 0.62]);
  p.box(FIN.under, 1.1, 0.22, 2.5, [0, 0.46, -0.2]);
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) p.box(FIN.plastic, 0.012, 0.025, 0.7, [s * 0.712, 1.1 + k * 0.06, -0.9]);
  // Cab: posts, roof, glass all round, the driver inside.
  const glass = glassMaterial(a);
  const [w, z0, z1, y0, y1] = [0.64, -0.02, 1.2, 0.92, 2.12];
  for (const s of [-1, 1]) {
    p.tube(FIN.iron, { x: s * w, y: y0, z: z1 }, { x: s * (w - 0.06), y: y1, z: z1 - 0.2 }, 0.03, 6);
    p.tube(FIN.iron, { x: s * w, y: y0, z: z0 }, { x: s * (w - 0.06), y: y1, z: z0 + 0.03 }, 0.03, 6);
    p.add(glass, new THREE.PlaneGeometry(z1 - z0 - 0.1, y1 - y0).rotateY((s * Math.PI) / 2), [s * (w - 0.03), (y0 + y1) / 2, (z0 + z1) / 2 - 0.05, 0, 0, s * 0.05]);
    p.soft(FIN.plastic, 0.08, 0.28, 0.14, 0.03, [s * 0.86, 1.72, 1.1]);
    p.tube(FIN.iron, { x: s * 0.6, y: 1.95, z: 1.0 }, { x: s * 0.86, y: 1.86, z: 1.1 }, 0.014, 5);
    p.fin(FIN.headlight, new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12).rotateX(Math.PI / 2), [s * 0.48, 0.78, 1.28]);
    p.box(FIN.tail, 0.08, 0.16, 0.03, [s * 0.6, 1.1, -1.54]);
  }
  p.add(glass, new THREE.PlaneGeometry(1.2, y1 - y0), [0, (y0 + y1) / 2, z1 - 0.09, -0.165]);
  p.soft(WHITE, 1.34, 0.12, 1.25, 0.05, [0, y1 + 0.05, 0.55]);
  seat(p, FIN.cloth, 0, 1.08, 0.35);
  sitter(p, 0, 1.14, 0.35, 11, true, 0xd9701f);
  steeringWheel(p, 0, 1.44, 0.8, -0.7, 0.15);
  p.box(FIN.plastic, 0.3, 0.06, 0.16, [0, y1 + 0.13, 0.5]);
  p.fin([0xe08a12, 0.2, 0, 0.8], new THREE.CylinderGeometry(0.07, 0.08, 0.13, 12), [0, y1 + 0.2, 0.5]);
  // Suction mouth and hose under the belly.
  p.fin(FIN.rubber, new THREE.TorusGeometry(0.26, 0.09, 8, 14, Math.PI / 2), [0, 0.42, 0.42, 0, Math.PI / 2]);
  p.box(HAZARD, 1.3, 0.08, 0.02, [0, 0.62, -1.54]);
  headlightPool(p, 1.28, 1.5, 3);
  p.build(root);
  const front = addWheels(a, root, 0.6, [0.62], 0.34, 0.2, 'steel');
  const back = addWheels(a, root, 0.6, [-1.05], 0.34, 0.22, 'steel');
  const brushes: THREE.Object3D[] = [];
  for (const x of [-0.72, 0.72]) {
    const b = new Parts(a);
    b.fin(FIN.iron, new THREE.CylinderGeometry(0.2, 0.24, 0.07, 14), [0, 0.13, 0]);
    b.fin(HAZARD, new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8), [0, 0.2, 0]);
    // Bristles splayed out to the ground.
    for (let k = 0; k < 30; k++) {
      const c = (k / 30) * Math.PI * 2;
      b.tube(k % 5 ? [0x2b2a28, 1, 0] : HAZARD, { x: Math.cos(c) * 0.2, y: 0.1, z: Math.sin(c) * 0.2 }, { x: Math.cos(c + 0.15) * 0.43, y: -0.1, z: Math.sin(c + 0.15) * 0.43 }, 0.022, 4);
    }
    const brush = b.build(new THREE.Group());
    brush.position.set(x, 0.12, 1.4);
    root.add(brush);
    brushes.push(brush);
  }
  return { root, wheels: [...front.wheels, ...back.wheels], brushes };
}
