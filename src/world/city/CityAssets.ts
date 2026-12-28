import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { DECAL, FIN, type Finish, GRAIN, glassMaterial } from '../../render/Finish';
import { Parts } from '../../render/Parts';

/** Street furniture. Streetlight arms point along local +X (toward the road); a bus shelter opens toward +Z. */

const COATED: Finish = [0x34393e, 0.46, 0.45];
const GALVANISED: Finish = [0x8b9298, 0.48, 0.7];
const WOOD: Finish = [0xa4744a, 0.6, 0, GRAIN.x];
const WOOD_DARK: Finish = [0x8d613d, 0.64, 0, GRAIN.x];
const LAMP: Finish = [0xfff0cc, 0.16, 0, 5];
const LED: Finish = [0xfff6e0, 0.1, 0, 9];

function streetlight(p: Parts, near: boolean): void {
  const sides = near ? 14 : 5;
  const ring = (r0: number, r1: number, h: number, y: number, f: Finish = COATED): void => void p.fin(f, new THREE.CylinderGeometry(r1, r0, h, sides), [0, y + h / 2, 0]);
  if (near) {
    // Foot plate on bolts, the wide lower part with its service door, a collar, and a tapering pole.
    ring(0.21, 0.21, 0.03, 0);
    for (let k = 0; k < 4; k++) p.fin(GALVANISED, new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6), [Math.cos(k * 1.571 + 0.785) * 0.165, 0.05, Math.sin(k * 1.571 + 0.785) * 0.165]);
    ring(0.13, 0.112, 0.07, 0.03);
    ring(0.112, 0.108, 1.35, 0.1);
    ring(0.108, 0.08, 0.1, 1.45);
    ring(0.121, 0.121, 0.035, 1.43);
    ring(0.08, 0.048, 5.95, 1.55);
    p.soft([0x3b4147, 0.42, 0.45], 0.1, 0.42, 0.03, 0.012, [0, 0.72, 0.102]);
    p.fin(GALVANISED, new THREE.CylinderGeometry(0.012, 0.012, 0.012, 8).rotateX(Math.PI / 2), [0.028, 0.86, 0.12]);
    p.box([0xe9e6da, 0.5, 0], 0.075, 0.1, 0.006, [0, 1.95, 0.081]);
    p.box([0x23262a, 0.6, 0], 0.05, 0.016, 0.004, [0, 1.965, 0.085]);
    p.box([0x23262a, 0.6, 0], 0.035, 0.012, 0.004, [0, 1.935, 0.085]);
  } else {
    ring(0.12, 0.11, 1.5, 0);
    ring(0.08, 0.048, 6, 1.5);
  }
  const bend = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 7.4, 0), new THREE.Vector3(0, 8.15, 0), new THREE.Vector3(0.75, 8.24, 0), new THREE.Vector3(1.95, 8.2, 0));
  p.fin(COATED, new THREE.TubeGeometry(bend, near ? 16 : 4, 0.042, near ? 10 : 4));
  if (!near) {
    p.box(COATED, 0.95, 0.09, 0.32, [2.32, 8.2, 0]);
    p.box(LAMP, 0.66, 0.03, 0.24, [2.36, 8.145, 0]);
    return;
  }
  // The luminaire: a flat housing with cooling ribs, and rows of leds behind a clear lens.
  p.fin(COATED, new THREE.CylinderGeometry(0.056, 0.05, 0.2, 12).rotateZ(-Math.PI / 2), [1.94, 8.2, 0]);
  p.soft(COATED, 0.98, 0.075, 0.33, 0.035, [2.4, 8.215, 0]);
  p.soft(COATED, 0.42, 0.075, 0.22, 0.035, [2.17, 8.262, 0]);
  for (let k = 0; k < 7; k++) p.box(COATED, 0.014, 0.035, 0.24, [2.47 + k * 0.045, 8.265, 0]);
  p.box([0x202327, 0.6, 0.2], 0.72, 0.02, 0.27, [2.42, 8.172, 0]);
  p.box(LAMP, 0.66, 0.02, 0.22, [2.42, 8.158, 0]);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) p.fin(LED, new THREE.CircleGeometry(0.024, 8).rotateX(Math.PI / 2), [2.14 + i * 0.08, 8.146, (j - 1) * 0.068]);
  p.fin(FIN.plastic, new THREE.CylinderGeometry(0.03, 0.035, 0.05, 10), [2.1, 8.32, 0]);
}

/** A bus shelter: steel frame, glass walls, a lit poster case, bench, timetable, departures, and the stop's flag. */
function busShelter(p: Parts): void {
  const glass = glassMaterial(p.a, 0xaec6cc, 0.16);
  const wall = (w: number, h: number, at: readonly [number, number, number], side = false): void => {
    p.add(glass, side ? new THREE.BoxGeometry(0.012, h, w) : new THREE.BoxGeometry(w, h, 0.012), at);
    // Clamps, and a row of small squares so nobody walks into the glass.
    const n = Math.round(w / 0.16);
    for (let i = 0; i < n; i++) {
      const o = ((i + 0.5) / n - 0.5) * w;
      p.box([0xe8ecec, 0.6, 0], side ? 0.015 : 0.05, 0.05, side ? 0.05 : 0.015, [at[0] + (side ? 0 : o), 1.42, at[2] + (side ? o : 0)]);
    }
  };
  const post = (x: number, z: number): void => {
    p.soft(COATED, 0.08, 2.44, 0.08, 0.015, [x, 1.24, z]);
    p.box(GALVANISED, 0.17, 0.018, 0.17, [x, 0.012, z]);
  };
  for (const x of [-1.9, -0.63, 0.63, 1.9]) post(x, -0.7);
  for (const x of [-1.9, 1.9]) post(x, 0.62);
  for (const y of [0.2, 2.3]) {
    p.box(COATED, 3.8, 0.045, 0.05, [0, y, -0.7]);
    p.box(COATED, 0.05, 0.045, 1.3, [-1.9, y, -0.04]);
  }
  for (const x of [-1.265, 0, 1.265]) wall(1.17, 2.05, [x, 1.25, -0.7]);
  wall(1.22, 2.05, [-1.9, 1.25, -0.04], true);

  // Roof: a thin slab with a gutter at the back, solar panels on top and a strip of light below.
  p.soft(COATED, 4.24, 0.1, 1.86, 0.04, [0, 2.52, 0.02]);
  p.box([0x4a5157, 0.6, 0.3], 4.1, 0.03, 1.72, [0, 2.575, 0.02]);
  p.box(COATED, 4.24, 0.07, 0.06, [0, 2.6, -0.9]);
  for (const x of [-0.98, 0.98]) {
    p.box([0x101a2c, 0.12, 0.4], 1.7, 0.03, 1.2, [x, 2.62, 0.05, 0.03]);
    for (let k = 1; k < 6; k++) p.box([0x8a949e, 0.4, 0.6], 0.008, 0.034, 1.2, [x - 0.85 + k * 0.283, 2.62, 0.05, 0.03]);
    for (const z of [-0.15, 0.25]) p.box([0x8a949e, 0.4, 0.6], 1.7, 0.034, 0.008, [x, 2.62, z, 0.03]);
  }
  p.box([0xd9dcdc, 0.7, 0], 3.9, 0.012, 1.5, [0, 2.468, 0]);
  p.box(LAMP, 3.3, 0.02, 0.07, [0, 2.455, 0.25]);
  p.tube(COATED, { x: 1.9, y: 2.45, z: -0.78 }, { x: 1.9, y: 0.05, z: -0.78 }, 0.025);

  // The pool of light under the roof (at night).
  p.add(p.a.lightPoolMaterial(), new THREE.CircleGeometry(2.6, 24).rotateX(-Math.PI / 2).scale(1, 1, 0.62), [0, 0.04, 0.2]);

  // Lit poster case at the end, pictures on both sides.
  p.soft(COATED, 0.17, 2.0, 1.2, 0.02, [1.9, 1.28, -0.04]);
  p.box(COATED, 0.12, 0.26, 0.9, [1.9, 0.14, -0.04]);
  for (const s of [-1, 1]) {
    p.box([0x15171a, 0.25, 0], 0.01, 1.86, 1.1, [1.9 + s * 0.084, 1.28, -0.04]);
    p.picture(DECAL.poster(s > 0 ? 3 : 1), 1.04, 1.76, [1.9 + s * 0.092, 1.28, -0.04, 0, (s * Math.PI) / 2], 0.75);
  }

  // Bench of wooden slats on steel brackets.
  for (let i = 0; i < 4; i++) p.soft(i % 2 ? WOOD : WOOD_DARK, 2.5, 0.035, 0.095, 0.01, [0.05, 0.5, -0.56 + i * 0.108]);
  for (const x of [-1.0, 0.05, 1.1]) {
    p.box(COATED, 0.05, 0.05, 0.5, [x, 0.455, -0.45]);
    p.tube(COATED, { x, y: 0.44, z: -0.28 }, { x, y: 0.2, z: -0.66 }, 0.018, 6);
  }
  for (const x of [-0.42, 0.52]) p.fin(COATED, new THREE.TorusGeometry(0.11, 0.013, 6, 12, Math.PI).rotateY(Math.PI / 2), [x, 0.52, -0.4]);

  // Timetable and map in frames on the glass; departures under the roof.
  const frame = (x: number, w: number, h: number, cell: typeof DECAL.timetable | typeof DECAL.streetMap): void => {
    p.soft(COATED, w + 0.07, h + 0.07, 0.035, 0.012, [x, 1.55, -0.67]);
    p.picture(cell, w, h, [x, 1.55, -0.65], 0.3);
  };
  frame(-1.35, 0.5, 0.72, DECAL.timetable);
  frame(1.2, 0.62, 0.62, DECAL.streetMap);
  p.soft([0x15171a, 0.35, 0.1], 0.98, 0.34, 0.1, 0.02, [-0.9, 2.24, 0.45]);
  for (const x of [-1.25, -0.55]) p.tube(COATED, { x, y: 2.48, z: 0.45 }, { x, y: 2.4, z: 0.45 }, 0.014, 6);
  p.picture(DECAL.display, 0.9, 0.3, [-0.9, 2.24, 0.502], 1.4);
  p.picture(DECAL.display, 0.9, 0.3, [-0.9, 2.24, 0.398, 0, Math.PI], 1.4);

  // Litter bin on a post, and the flag that shows drivers where to stop.
  p.fin([0x2f5d45, 0.5, 0.1], new THREE.CylinderGeometry(0.15, 0.13, 0.42, 14), [-1.9, 0.78, 0.82]);
  p.fin(COATED, new THREE.TorusGeometry(0.15, 0.014, 6, 16).rotateX(Math.PI / 2), [-1.9, 0.99, 0.82]);
  p.fin(FIN.under, new THREE.CircleGeometry(0.14, 14).rotateX(-Math.PI / 2), [-1.9, 0.98, 0.82]);
  p.fin(COATED, new THREE.CylinderGeometry(0.036, 0.042, 2.95, 12), [2.4, 1.475, 0.6]);
  p.fin(GALVANISED, new THREE.CylinderGeometry(0.1, 0.11, 0.03, 12), [2.4, 0.015, 0.6]);
  p.fin(COATED, new THREE.SphereGeometry(0.04, 10, 6), [2.4, 2.95, 0.6]);
  p.soft([0xe4e6e6, 0.4, 0.2], 0.03, 0.54, 0.54, 0.012, [2.4, 2.62, 0.29]);
  p.soft([0xf0bd1e, 0.45, 0], 0.03, 0.14, 0.54, 0.01, [2.4, 2.26, 0.29]);
  p.soft(COATED, 0.05, 0.5, 0.36, 0.012, [2.4, 1.45, 0.42]);
  for (const s of [-1, 1]) {
    p.picture(DECAL.busFlag, 0.5, 0.5, [2.4 + s * 0.017, 2.62, 0.29, 0, (s * Math.PI) / 2], 0.12);
    p.picture(DECAL.timetable, 0.3, 0.44, [2.4 + s * 0.027, 1.45, 0.42, 0, (s * Math.PI) / 2]);
  }
}

/** A lantern for parks: a slim fluted post with a glass drum under a flat hat, and its light on the path. */
function parkLamp(p: Parts): void {
  const ring = (r0: number, r1: number, h: number, y: number, f: Finish = COATED): void => void p.fin(f, new THREE.CylinderGeometry(r1, r0, h, 14), [0, y + h / 2, 0]);
  ring(0.17, 0.17, 0.04, 0);
  ring(0.13, 0.1, 0.1, 0.04);
  ring(0.095, 0.08, 0.7, 0.14);
  ring(0.105, 0.105, 0.04, 0.84);
  ring(0.055, 0.042, 2.75, 0.88);
  ring(0.05, 0.13, 0.12, 3.62);
  ring(0.15, 0.17, 0.42, 3.75, LAMP);
  for (let k = 0; k < 4; k++) p.box(COATED, 0.018, 0.44, 0.018, [Math.cos(k * 1.571) * 0.172, 3.96, Math.sin(k * 1.571) * 0.172]);
  ring(0.3, 0.27, 0.035, 4.17);
  ring(0.24, 0.05, 0.12, 4.2);
  p.fin(COATED, new THREE.SphereGeometry(0.04, 8, 6), [0, 4.35, 0]);
  p.add(p.a.lightPoolMaterial(), new THREE.CircleGeometry(3.6, 24).rotateX(-Math.PI / 2), [0, 0.06, 0]);
}

/** The shelter from far away: posts, roof, glass and the lit poster. */
function busShelterFar(p: Parts): void {
  for (const x of [-1.9, 1.9]) for (const z of [-0.7, 0.62]) p.box(COATED, 0.08, 2.44, 0.08, [x, 1.24, z]);
  p.box(COATED, 4.24, 0.12, 1.86, [0, 2.54, 0.02]);
  p.box(LAMP, 3.3, 0.02, 0.07, [0, 2.455, 0.25]);
  p.box(WOOD, 2.5, 0.04, 0.42, [0.05, 0.5, -0.4]);
  p.add(glassMaterial(p.a, 0xaec6cc, 0.16), new THREE.BoxGeometry(3.8, 2.05, 0.012), [0, 1.25, -0.7]);
  p.box(COATED, 0.17, 2.0, 1.2, [1.9, 1.28, -0.04]);
  for (const s of [-1, 1]) p.picture(DECAL.poster(s > 0 ? 3 : 1), 1.04, 1.76, [1.9 + s * 0.095, 1.28, -0.04, 0, (s * Math.PI) / 2], 0.75);
  p.box(COATED, 0.08, 2.95, 0.08, [2.4, 1.475, 0.6]);
  for (const s of [-1, 1]) p.picture(DECAL.busFlag, 0.5, 0.5, [2.4 + s * 0.05, 2.62, 0.29, 0, (s * Math.PI) / 2], 0.12);
}

const BUILDERS: Record<string, (p: Parts) => void> = {
  'city.streetlight': (p) => streetlight(p, true),
  'city.streetlight#lod': (p) => streetlight(p, false),
  'city.parklamp': parkLamp,
  'city.busstop': busShelter,
  'city.busstop#lod': busShelterFar,
  // An airfield light: a flange, a glass dome and a small cage.
  'airport.light': (p) => {
    p.fin(COATED, new THREE.CylinderGeometry(0.15, 0.17, 0.05, 12), [0, 0.025, 0]);
    p.fin([0xe0a51c, 0.5, 0.1], new THREE.CylinderGeometry(0.055, 0.07, 0.34, 10), [0, 0.21, 0]);
    p.fin(COATED, new THREE.CylinderGeometry(0.12, 0.1, 0.06, 12), [0, 0.4, 0]);
    p.fin([0xffecc0, 0.14, 0, 6], new THREE.CapsuleGeometry(0.095, 0.05, 4, 12), [0, 0.5, 0]);
    for (const r of [0, Math.PI / 2]) p.fin(COATED, new THREE.TorusGeometry(0.125, 0.008, 5, 12, Math.PI), [0, 0.49, 0, 0, r]);
  },
  'city.bench': (p) => {
    for (let i = 0; i < 5; i++) p.soft(i % 2 ? WOOD : WOOD_DARK, 1.84, 0.035, 0.075, 0.01, [0, 0.45 - Math.abs(i - 2.4) * 0.004, -0.19 + i * 0.09]);
    for (let i = 0; i < 4; i++) p.soft(i % 2 ? WOOD : WOOD_DARK, 1.84, 0.075, 0.03, 0.01, [0, 0.57 + i * 0.092, -0.25 - i * 0.022, -0.22]);
    // Cast-iron ends: legs, a swept arm, and the strut behind the back.
    for (const x of [-0.8, 0.8]) {
      const bar = (pts: ReadonlyArray<readonly [number, number]>, r: number): void =>
        void p.fin(COATED, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(x, y, z))), 12, r, 7));
      bar([[0.26, 0], [0.18, 0.2], [0.2, 0.42]], 0.022);
      bar([[-0.34, 0], [-0.2, 0.2], [-0.22, 0.44], [-0.31, 0.88]], 0.022);
      bar([[0.2, 0.42], [-0.02, 0.4], [-0.22, 0.42]], 0.02);
      bar([[0.2, 0.42], [0.25, 0.6], [0.1, 0.67], [-0.26, 0.64]], 0.018);
      for (const z of [0.26, -0.34]) p.fin(COATED, new THREE.CylinderGeometry(0.04, 0.045, 0.025, 10), [x, 0.012, z]);
      // A scroll under the arm, and a coach bolt through every slat.
      p.fin(COATED, new THREE.TorusGeometry(0.075, 0.011, 6, 18, 4.9).rotateY(Math.PI / 2), [x, 0.53, 0.1]);
      for (let i = 0; i < 5; i++) p.fin(GALVANISED, new THREE.SphereGeometry(0.0115, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1), [x, 0.467 - Math.abs(i - 2.4) * 0.004, -0.19 + i * 0.09]);
      for (let i = 0; i < 4; i++) p.fin(GALVANISED, new THREE.SphereGeometry(0.0115, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1).rotateX(Math.PI / 2 - 0.22), [x, 0.572 + i * 0.092, -0.234 - i * 0.022]);
    }
    // A flat bar holds the slats together in the middle, and a small brass plate says who gave the bench.
    p.box(COATED, 0.045, 0.012, 0.42, [0, 0.424, -0.01]);
    p.box(COATED, 0.045, 0.36, 0.01, [0, 0.705, -0.306, -0.22]);
    p.soft([0xc9a24a, 0.3, 0.85], 0.15, 0.045, 0.006, 0.002, [0, 0.76, -0.274, -0.22]);
  },
  'city.bin': (p) => {
    const green: Finish = [0x2c5741, 0.48, 0.15];
    p.fin(COATED, new THREE.CylinderGeometry(0.25, 0.27, 0.06, 18), [0, 0.03, 0]);
    p.fin([0x1c2622, 0.7, 0.1], new THREE.CylinderGeometry(0.25, 0.25, 0.74, 18), [0, 0.43, 0]);
    for (let k = 0; k < 18; k++) p.box(green, 0.055, 0.72, 0.022, [Math.sin((k / 18) * 6.2832) * 0.275, 0.43, Math.cos((k / 18) * 6.2832) * 0.275, 0, (k / 18) * 6.2832]);
    for (const y of [0.12, 0.76]) p.fin(green, new THREE.TorusGeometry(0.278, 0.018, 6, 24).rotateX(Math.PI / 2), [0, y, 0]);
    for (let k = 0; k < 4; k++) p.box(COATED, 0.03, 0.18, 0.02, [Math.sin(k * 1.571) * 0.25, 0.86, Math.cos(k * 1.571) * 0.25, 0, k * 1.571]);
    p.fin(COATED, new THREE.SphereGeometry(0.31, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.38, 1), [0, 0.94, 0]);
    p.fin(COATED, new THREE.CylinderGeometry(0.31, 0.31, 0.025, 18), [0, 0.94, 0]);
  },
  'city.hydrant': (p) => {
    const red: Finish = [0xb52a22, 0.42, 0.12];
    const turned = (points: ReadonlyArray<readonly [number, number]>): THREE.BufferGeometry => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 18);
    p.fin(red, turned([[0.2, 0], [0.2, 0.05], [0.145, 0.07], [0.135, 0.12], [0.13, 0.5], [0.165, 0.52], [0.165, 0.57], [0.14, 0.59], [0.135, 0.66], [0.1, 0.75], [0.04, 0.79], [0.001, 0.79]]));
    p.fin(GALVANISED, new THREE.CylinderGeometry(0.03, 0.035, 0.06, 5), [0, 0.81, 0]);
    for (let k = 0; k < 8; k++) p.fin(GALVANISED, new THREE.CylinderGeometry(0.014, 0.014, 0.03, 6), [Math.cos(k * 0.785) * 0.172, 0.06, Math.sin(k * 0.785) * 0.172]);
    // Hose caps on three sides, with nuts and a chain.
    for (const [a, r] of [[0, 0.058], [Math.PI, 0.058], [Math.PI / 2, 0.08]] as const) {
      const [x, z] = [Math.cos(a), Math.sin(a)];
      p.tube(red, { x: x * 0.1, y: 0.42, z: z * 0.1 }, { x: x * 0.2, y: 0.42, z: z * 0.2 }, r, 14);
      p.tube(GALVANISED, { x: x * 0.2, y: 0.42, z: z * 0.2 }, { x: x * 0.235, y: 0.42, z: z * 0.235 }, r * 1.12, 12);
      p.tube(GALVANISED, { x: x * 0.235, y: 0.42, z: z * 0.235 }, { x: x * 0.265, y: 0.42, z: z * 0.265 }, r * 0.35, 5);
    }
    p.fin([0xe8e4d8, 0.4, 0], turned([[0.1315, 0.28], [0.1335, 0.28], [0.1335, 0.32], [0.1315, 0.32]]));
  },
};

export function registerCityAssets(assets: AssetRegistry): void {
  for (const [id, build] of Object.entries(BUILDERS)) {
    assets.register(id, (a) => {
      const p = new Parts(a);
      build(p);
      return p.build(new THREE.Group());
    });
  }
  // Soft pool of lamplight on the pavement (additive; fades in at night).
  assets.register('city.lightpool', (a) => {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(5.5, 24).rotateX(-Math.PI / 2), a.lightPoolMaterial());
    mesh.position.set(2.3, 0.06, 0);
    return new THREE.Group().add(mesh);
  });
}
