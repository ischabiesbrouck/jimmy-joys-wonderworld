import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { DECAL, FIN, type Finish } from '../../render/Finish';
import { Parts } from './CarParts';
import { buildFireEngineBase } from './TruckModels';
import { type CarContext, type VehicleModel, buildCar, buildVan } from './VehicleModels';

export type ServiceKind = 'police' | 'fire' | 'ambulance' | 'mechanic';

/** An emergency vehicle: its model, the beacon materials that flash, and (fire engine) the ladder. */
export interface EmergencyModel {
  model: VehicleModel;
  /** Beacon lenses, alternately lit while on a call (each has its own color). */
  beacons: THREE.MeshStandardMaterial[];
  /** Fire engine: the ladder pivot (rotate X to raise) and its sliding top section (move along +Z to extend). */
  ladder?: { pivot: THREE.Group; slide: THREE.Group };
  /** Half length along +Z, for spacing. */
  half: number;
}

const BLUE: Finish = [0x1d3f8f, 0.32, 0];
const RED: Finish = [0xc4321f, 0.32, 0];
const WHITE: Finish = [0xf1f1ec, 0.35, 0];

function beacon(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.2, emissive: color, emissiveIntensity: 0.15, toneMapped: false });
}

/** A low light bar across the roof: dark base, end caps, a lens per beacon. */
function lightBar(root: THREE.Object3D, a: AssetRegistry, y: number, z: number, width: number, colors: number[]): THREE.MeshStandardMaterial[] {
  const p = new Parts(a);
  p.soft(FIN.black, width, 0.05, 0.3, 0.02, [0, y, z]);
  for (const s of [-1, 1]) p.box(FIN.iron, 0.05, 0.08, 0.12, [s * width * 0.36, y - 0.05, z]);
  root.add(p.build(new THREE.Group()));
  return colors.map((c, i) => {
    const m = beacon(c);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.13, width / colors.length - 0.03, 10, 1).rotateZ(Math.PI / 2).scale(1, 0.62, 1), m);
    lens.position.set(-width / 2 + (i + 0.5) * (width / colors.length), y + 0.075, z);
    root.add(lens);
    return m;
  });
}

/** Round beacons on the roof. */
function domes(root: THREE.Object3D, a: AssetRegistry, spots: ReadonlyArray<readonly [x: number, y: number, z: number, color: number]>): THREE.MeshStandardMaterial[] {
  const p = new Parts(a);
  const out = spots.map(([x, y, z, color]) => {
    p.fin(FIN.black, new THREE.CylinderGeometry(0.11, 0.12, 0.05, 14), [x, y, z]);
    const m = beacon(color);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.25, 1), m);
    lens.position.set(x, y + 0.025, z);
    root.add(lens);
    return m;
  });
  root.add(p.build(new THREE.Group()));
  return out;
}

/** The slanted blue and red stripes of the Dutch emergency services. */
function stripes(c: CarContext, z0: number, z1: number, y0: number, y1: number): void {
  const step = 0.17;
  let k = 0;
  for (let z = z0; z + step <= z1; z += step) c.band(k++ % 2 ? BLUE : RED, z, z + step * 0.62, y0, y1, 0.005, 0.12);
}

/** White patrol car with slanted stripes, lettering and a blue light bar. */
export function buildPoliceCar(a: AssetRegistry): EmergencyModel {
  const model = buildCar(a, 0xeef0f1, 0, {
    driver: 8,
    decorate: (c) => {
      stripes(c, -0.92, 0.72, 0.36, 0.56);
      c.letters(DECAL.police, 0.25, 0.72, 1.0, 0.19);
      for (const s of [-1, 1]) c.on('deck', s > 0 ? BLUE : RED, s * 0.34 - 0.07, s * 0.34 + 0.07, 1.06, 2.0, 0.005, 1, 10);
    },
  });
  const beacons = lightBar(model.root, a, 1.535, -0.35, 1.16, [0x2f6fff, 0xff3030, 0x2f6fff]);
  return { model, beacons, half: 2.3 };
}

/** A yellow ambulance: long, tall van with red and blue stripes, dark side windows and blue beacons. */
export function buildAmbulance(a: AssetRegistry): EmergencyModel {
  const roof = 2.52;
  const model = buildVan(a, 0xdfb613, {
    driver: 2,
    decorate: (c) => {
      stripes(c, -1.5, 0.35, 0.7, 0.95);
      c.band(RED, -2.55, 1.9, 0.985, 1.04, 0.005);
      for (const s of [-1, 1]) {
        c.p.soft(FIN.black, 0.03, 0.4, 0.9, 0.012, [s * 0.955, 1.72, -0.35, 0, 0, s * 0.085]);
        c.p.picture(DECAL.ambulance, 1.7, 0.32, [s * 0.925, 2.13, -1.3, 0, (s * Math.PI) / 2, 0]);
        // A blue six-armed star: medical help.
        for (let k = 0; k < 3; k++) c.p.box(BLUE, 0.02, 0.44, 0.12, [s * 0.968, 1.6, -1.55, (k * Math.PI) / 3]);
      }
      c.p.picture(DECAL.ambulance, 1.3, 0.24, [0, 2.1, -2.72, 0, Math.PI]);
    },
  }, { front: 2.62, rear: -2.74, roof });
  const beacons = domes(model.root, a, [[-0.62, roof - 0.02, 1.0, 0x2f6fff], [0.62, roof - 0.02, 1.0, 0x2f6fff], [-0.7, roof + 0.02, -2.4, 0x2f6fff], [0.7, roof + 0.02, -2.4, 0xff3030]]);
  return { model, beacons, half: 2.75 };
}

/** A big red fire engine with a turntable ladder that can rise and extend. */
export function buildFireEngine(a: AssetRegistry): EmergencyModel {
  const base = buildFireEngineBase(a);
  const { root } = base;
  const beacons = lightBar(root, a, 2.78, 3.05, 1.8, [0x2f6fff, 0xff3030, 0x2f6fff, 0xff3030]);
  // Ladder: pivots at the back of the roof, lies forward over the cab.
  const pivot = new THREE.Group();
  pivot.position.set(0, 2.85, -3.0);
  const ladder = (len: number, w: number): THREE.Group => {
    const p = new Parts(a);
    for (const s of [-1, 1]) {
      const x = (s * w) / 2;
      p.box(FIN.steel, 0.05, 0.05, len, [x, 0, len / 2]);
      p.box(FIN.steel, 0.035, 0.035, len, [x, 0.24, len / 2]);
      // Lattice between the lower and the upper rail.
      const n = Math.round(len / 0.45);
      for (let i = 0; i < n; i++) {
        const [z0, z1] = [(i * len) / n, ((i + 1) * len) / n];
        p.tube(FIN.steel, { x, y: i % 2 ? 0.24 : 0, z: z0 }, { x, y: i % 2 ? 0 : 0.24, z: z1 }, 0.012, 5);
      }
    }
    for (let r = 0.3; r < len; r += 0.32) p.tube(FIN.steel, { x: -w / 2, y: 0, z: r }, { x: w / 2, y: 0, z: r }, 0.018, 6);
    return p.build(new THREE.Group());
  };
  const lower = ladder(6, 0.75);
  const slide = ladder(5.8, 0.6);
  slide.position.y = 0.07;
  pivot.add(lower, slide);
  root.add(pivot);
  return { model: { ...base, wheelRadius: 0.5, rotors: [] }, beacons, ladder: { pivot, slide }, half: 3.8 };
}

/** Roadside help: an orange van with white bands, amber beacons, a roof rack and a tool box on the back. */
export function buildRoadsideVan(a: AssetRegistry): EmergencyModel {
  const roof = 2.12;
  const model = buildVan(a, 0xd9701a, {
    driver: 9,
    decorate: (c) => {
      c.band(WHITE, -2.25, 1.7, 0.94, 1.03, 0.006);
      stripesHazard(c);
      const p = c.p;
      for (const s of [-1, 1]) {
        p.picture(DECAL.service, 1.9, 0.38, [s * 0.95, 1.6, -0.95, 0, (s * Math.PI) / 2, 0]);
        p.tube(FIN.steel, { x: s * 0.68, y: roof + 0.13, z: 0.3 }, { x: s * 0.68, y: roof + 0.13, z: -2.2 }, 0.022, 6);
        for (const z of [0.2, -1, -2.1]) p.tube(FIN.steel, { x: s * 0.68, y: roof - 0.02, z }, { x: s * 0.68, y: roof + 0.13, z }, 0.016, 5);
      }
      for (let z = 0.2; z > -2.2; z -= 0.48) p.tube(FIN.steel, { x: -0.68, y: roof + 0.12, z }, { x: 0.68, y: roof + 0.12, z }, 0.014, 5);
      // A stepladder and pipes on the rack; the tool box.
      for (const x of [0.2, 0.5]) p.box(FIN.steel, 0.04, 0.07, 2.1, [x, roof + 0.18, -1.0]);
      for (let z = -1.9; z < 0; z += 0.3) p.box(FIN.steel, 0.3, 0.025, 0.05, [0.35, roof + 0.18, z]);
      p.fin([0xb9b4a8, 0.6, 0], new THREE.CylinderGeometry(0.07, 0.07, 2.2, 10).rotateX(Math.PI / 2), [-0.35, roof + 0.21, -1.0]);
      p.soft([0xa8261d, 0.4, 0.2], 1.1, 0.32, 0.3, 0.04, [0, 0.62, -2.62]);
      p.box(FIN.chrome, 0.2, 0.03, 0.04, [0, 0.72, -2.79]);
    },
  });
  const beacons = domes(model.root, a, [[-0.55, roof + 0.0, 0.62, 0xffb020], [0.55, roof + 0.0, 0.62, 0xffb020]]);
  return { model, beacons, half: 2.65 };
}

function stripesHazard(c: CarContext): void {
  for (let z = -1.0; z < 0.55; z += 0.24) c.band(WHITE, z, z + 0.12, 0.42, 0.56, 0.006, 0.1);
}

export function buildEmergencyVehicle(a: AssetRegistry, kind: ServiceKind): EmergencyModel {
  if (kind === 'mechanic') return buildRoadsideVan(a);
  return kind === 'police' ? buildPoliceCar(a) : kind === 'fire' ? buildFireEngine(a) : buildAmbulance(a);
}
