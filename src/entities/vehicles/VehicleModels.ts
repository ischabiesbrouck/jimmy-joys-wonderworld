import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type AssetRegistry, bakeGeometry } from '../../core/AssetRegistry';
import { type Cell, FIN, type Finish, paintMaterial } from '../../render/Finish';
import { type BodyShape, CarBody, type Face, type HouseShape, buildHouse, curve } from './CarBody';
import { Parts, type WheelStyle, addWheels, bodyPicture, headlightPool, insideOf, pane, plate, rod, seat, sitter, steeringWheel, underbody, wheel } from './CarParts';

export { wheel };

/** A built vehicle model: merged static body plus separately animated parts. */
export interface VehicleModel {
  root: THREE.Group;
  /** Wheel pivots (spin about local X). Front wheels also steer about Y via their parent. */
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  wheelRadius: number;
  /** Spinning parts (rotors, propellers): rotated about `axis` at `speed` rad/s × power. */
  rotors: Array<{ node: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }>;
  /** Doors on hinges (turn about local Y by `open` radians when fully open), on the +X (1) or −X (−1) side. */
  doors?: Array<{ node: THREE.Object3D; open: number; side: 1 | -1 }>;
  /** Where the explorer sits at the wheel (feet, local): you see them through the windows. */
  driver?: THREE.Vector3Like;
  /** How big the explorer is drawn in there, so that head of hair fits under the roof. */
  driverScale?: number;
  /** Seats on the back bench (feet, local). */
  back?: THREE.Vector3Like[];
  /** Cranks that turn while riding: the axle (feet turn about it, local), the crank's length, and the pedals that stay level. */
  crank?: { node: THREE.Object3D; pedals: THREE.Object3D[]; length: number };
}

export interface CarOptions {
  /** Someone at the wheel (traffic); the number picks what they look like. */
  driver?: number;
  /** Simple version for far away: no interior, solid windows. */
  far?: boolean;
  /** Extra markings. */
  decorate?: (c: CarContext) => void;
}

export const PAINT_COLORS = [0xb3221d, 0x24539e, 0xd9a21b, 0xeceae4, 0x2a5f45, 0xc85f22, 0x5f7f8f, 0x5a4a6b, 0x25282d] as const;

/** Merge every mesh under `root` by material, except subtrees whose root is in `keep`. */
export function mergeStatic(root: THREE.Group, keep: Set<THREE.Object3D>): void {
  root.updateMatrixWorld(true);
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const remove: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (let p: THREE.Object3D | null = node; p; p = p.parent) if (keep.has(p)) return;
    const material = node.material as THREE.Material;
    const list = byMaterial.get(material) ?? [];
    list.push(bakeGeometry(node.geometry, material, node.matrixWorld));
    byMaterial.set(material, list);
    remove.push(node);
  });
  for (const mesh of remove) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  for (const [material, list] of byMaterial) {
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    root.add(mesh);
  }
}

/** One edge of a lamp: where along the face, and its lower and upper height there. */
type Edge = readonly [u: number, v0: number, v1: number];

/** What the dressing of a car works with. */
export class CarContext {
  readonly body: CarBody;
  readonly p: Parts;
  readonly fine: boolean;
  readonly paint: THREE.Material;
  /** Parts of the front doors (the body itself when the doors don't open). */
  readonly doors: Readonly<Record<'left' | 'right', Parts>>;

  constructor(body: CarBody, p: Parts, doors: Readonly<Record<'left' | 'right', Parts>>, paint: THREE.Material, fine: boolean) {
    this.body = body;
    this.p = p;
    this.doors = doors;
    this.paint = paint;
    this.fine = fine;
  }

  /** A rectangle on a face. */
  on(face: Face, f: Finish, u0: number, u1: number, v0: number, v1: number, lift = 0.005, nu = 8, nv = 2): void {
    this.p.fin(f, this.body.patch(face, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], lift, this.fine ? nu : 3, this.fine ? nv : 1));
  }

  /**
   * A lamp on both sides of the front or back, between an inner and an outer edge. `layers` are its parts, each over
   * a share of the width (from inside) and height.
   */
  lamps(face: 'front' | 'rear', inner: Edge, outer: Edge, layers: ReadonlyArray<readonly [Finish, u0: number, u1: number, v0: number, v1: number, lift?: number]>): void {
    const L = THREE.MathUtils.lerp;
    for (const [f, a, b, lo, hi, lift] of layers) {
      const at = (t: number, k: number): [number, number] => [L(inner[0], outer[0], t), L(L(inner[1], outer[1], t), L(inner[2], outer[2], t), k)];
      const [q0, q1, q2, q3] = [at(a, lo), at(b, lo), at(b, hi), at(a, hi)];
      this.p.fin(f, this.body.patch(face, [q0, q1, q2, q3], lift ?? 0.006, this.fine ? 8 : 2, this.fine ? 2 : 1));
      const m = ([u, v]: [number, number]): [number, number] => [-u, v];
      this.p.fin(f, this.body.patch(face, [m(q1), m(q0), m(q3), m(q2)], lift ?? 0.006, this.fine ? 8 : 2, this.fine ? 2 : 1));
    }
  }

  /** A band along both sides (split where the doors are, so it swings along with them). */
  band(f: Finish, z0: number, z1: number, y0: number, y1: number, lift = 0.004, slant = 0): void {
    const [d0, d1] = this.body.s.door ?? [0, 0];
    const cuts = [z0, ...[d0, d1].filter((z) => z > z0 && z < z1), z1];
    for (const side of ['left', 'right'] as const) {
      for (let i = 0; i + 1 < cuts.length; i++) {
        const [a, b] = [cuts[i]!, cuts[i + 1]!];
        const mid = (a + b) / 2;
        const part = mid > d0 && mid < d1 ? this.doors[side] : this.p;
        const g = this.body.patch(side, [[a, y0], [b, y0], [b + slant, y1], [a + slant, y1]], lift, this.fine ? Math.max(1, Math.ceil((b - a) / 0.14)) : 2, this.fine ? 3 : 1);
        part.fin(f, g);
      }
    }
  }

  /** Lettering on both sides. */
  letters(cell: Cell, z: number, y: number, w: number, h: number, glow = 0): void {
    const [d0, d1] = this.body.s.door ?? [0, 0];
    for (const side of ['left', 'right'] as const) {
      const part = z > d0 && z < d1 ? this.doors[side] : this.p;
      bodyPicture(part, this.body.patch(side, [[z - w / 2, y - h / 2], [z + w / 2, y - h / 2], [z + w / 2, y + h / 2], [z - w / 2, y + h / 2]], 0.007, 8, 3), cell, glow);
    }
  }

  /** A shut line on both sides. */
  seam(points: ReadonlyArray<readonly [number, number]>, inDoor = false): void {
    if (!this.fine) return;
    for (const side of ['left', 'right'] as const) for (const g of this.body.line(side, points)) (inDoor ? this.doors[side] : this.p).fin(FIN.under, g);
  }

  deckSeam(points: ReadonlyArray<readonly [number, number]>): void {
    if (!this.fine) return;
    for (const g of this.body.line('deck', points)) this.p.fin(FIN.under, g);
  }
}

interface CarDesign {
  shape: BodyShape;
  house: HouseShape;
  wheel: { r: number; width: number; style: WheelStyle; x: number };
  /** Front seat (cushion top), at ±x. */
  seat: THREE.Vector3Like;
  /** Benches behind (z, half width). */
  benches: ReadonlyArray<readonly [z: number, half: number]>;
  seatFinish: Finish;
  /** Extra lift of the explorer in the seat. */
  sit?: number;
  dress(c: CarContext): void;
}

/** Put a car together: skin, windows, interior, doors on hinges, wheels. */
function assemble(a: AssetRegistry, paint: number, d: CarDesign, o: CarOptions = {}): VehicleModel {
  const fine = !o.far;
  const root = new THREE.Group();
  const p = new Parts(a);
  const doors = fine && d.shape.door ? { left: new Parts(a), right: new Parts(a) } : { left: p, right: p };
  const body = new CarBody(d.shape, fine);
  const coat = paintMaterial(a, paint);
  const c = new CarContext(body, p, doors, coat, fine);
  const { deck, sill } = d.shape;
  const place = (groups: Map<string, THREE.BufferGeometry>, inset: number): void => {
    for (const [name, g] of groups) {
      const [door, mat] = name.includes(':') ? (name.split(':') as [string, string]) : ['', name];
      const part = door === 'L' ? doors.left : door === 'R' ? doors.right : p;
      if (mat === 'glass') {
        pane(part, g, fine);
        continue;
      }
      // Panels have an inside as well: door cards, roof lining.
      if (fine && mat !== 'lip' && (door || inset < 0.03)) part.fin(mat === 'black' ? FIN.plastic : FIN.lining, insideOf(g, inset));
      if (mat === 'paint') part.add(coat, g);
      else part.fin(mat === 'lip' ? FIN.under : FIN.black, g);
    }
  };
  place(body.build(), 0.035);
  place(buildHouse(body, d.house, fine), 0.018);
  underbody(p, body, d.shape.half - 0.42, fine);

  const s = d.seat;
  const cowl = d.house.cowl;
  const back = d.house.base;
  if (fine) {
    // Interior.
    const floor = sill(0) + 0.07;
    const wide = d.shape.half - 0.1;
    p.box([0x1b1c1e, 1, 0], wide * 2, 0.03, cowl - back, [0, floor, (cowl + back) / 2]);
    p.box(FIN.plastic, wide * 2, deck(cowl) - floor - 0.03, 0.04, [0, (deck(cowl) + floor) / 2 - 0.02, cowl + 0.04]);
    const dashZ = Math.min(cowl - 0.1, s.z + 0.98);
    const dashY = deck(cowl) - 0.02;
    p.soft(FIN.dash, wide * 1.96, 0.2, cowl + 0.14 - dashZ + 0.22, 0.07, [0, dashY - 0.1, (cowl + 0.14 + dashZ - 0.22) / 2]);
    p.soft(FIN.dash, 0.4, 0.09, 0.2, 0.04, [s.x, dashY + 0.03, dashZ - 0.08]);
    p.box([0x101a22, 0.1, 0, 0.8], 0.24, 0.13, 0.015, [0, dashY + 0.02, dashZ - 0.24, 0.2]);
    p.soft(FIN.dash, 0.2, 0.22, 0.85, 0.05, [0, s.y - 0.08, s.z + 0.35]);
    steeringWheel(p, s.x, s.y + 0.36, s.z + 0.46);
    for (const x of [s.x, -s.x]) seat(p, d.seatFinish, x, s.y, s.z);
    for (const [z, half] of d.benches) {
      p.soft(d.seatFinish, half * 2, 0.16, 0.5, 0.05, [0, s.y - 0.06, z + 0.1]);
      p.soft(d.seatFinish, half * 2, 0.56, 0.14, 0.05, [0, s.y + 0.22, z - 0.2, -0.24]);
      for (const x of [-half * 0.6, half * 0.6]) p.soft(d.seatFinish, 0.24, 0.13, 0.08, 0.03, [x, s.y + 0.55, z - 0.3]);
    }
    // Panels behind the front doors, inside.
    const from = d.shape.door?.[0] ?? cowl;
    const axle = Math.min(...d.shape.axles);
    const over = Math.min(deck(back) - 0.06, d.shape.axleY + d.shape.archR + 0.03);
    const end = back + 0.42;
    const ahead = axle + d.shape.archR + 0.05;
    for (const m of [-1, 1]) {
      p.box(FIN.lining, 0.03, deck(back) - 0.03 - over, from - end, [m * (wide - 0.03), (deck(back) - 0.03 + over) / 2, (from + end) / 2]);
      if (from > ahead) p.box(FIN.plastic, 0.03, over - floor, from - ahead, [m * (wide - 0.05), (over + floor) / 2, (from + ahead) / 2]);
    }
    p.box(FIN.dash, wide * 1.8, 0.03, 0.4, [0, deck(back) - 0.03, back + 0.2]);
    p.soft(FIN.plastic, 0.22, 0.06, 0.03, 0.01, [0, d.house.roof - 0.12, d.house.top[0] + 0.14]);
    if (o.driver !== undefined) sitter(p, s.x, s.y + 0.06, s.z, o.driver, true);
  }

  d.dress(c);
  o.decorate?.(c);

  // The front doors: shut lines, handle, mirror.
  const door = d.shape.door;
  const hinges: NonNullable<VehicleModel['doors']> = [];
  if (door) {
    const [z0, z1] = [door[0] + 0.006, door[1] - 0.006];
    const low = Math.max(sill(z0), sill(z1)) + 0.1 * (deck(0) - sill(0));
    c.seam([[z0, deck(z0) - 0.01], [z0, low], [z1, low], [z1, deck(z1) - 0.01]], true);
    for (const [side, m] of [['left', 1], ['right', -1]] as const) {
      const part = doors[side];
      if (fine) {
        const grip = body.at(side, z0 + 0.17, deck(z0) - 0.13);
        part.add(coat, new THREE.CapsuleGeometry(0.014, 0.17, 2, 8).rotateX(Math.PI / 2), [grip.x + m * 0.024, grip.y, grip.z]);
        part.fin(FIN.under, body.patch(side, [[z0 + 0.09, deck(z0) - 0.155], [z0 + 0.25, deck(z0) - 0.155], [z0 + 0.25, deck(z0) - 0.105], [z0 + 0.09, deck(z0) - 0.105]], 0.003, 2, 1));
        // Door card, armrest and the edge you see when it's open.
        const inX = body.halfWidth(s.z, s.y + 0.2) - 0.06;
        part.soft(FIN.plastic, 0.06, 0.05, 0.5, 0.02, [m * (inX - 0.02), s.y + 0.2, s.z + 0.25]);
        part.box(FIN.plastic, 0.04, deck(z0) - low - 0.06, 0.02, [m * (body.halfWidth(z0, low + 0.05) - 0.05), (deck(z0) + low) / 2 - 0.02, z0 + 0.014]);
      }
      const mz = z1 - 0.12;
      const mx = body.halfWidth(mz, deck(mz));
      const my = deck(mz) + 0.085;
      part.add(coat, mirrorShell(m, fine), [m * (mx + 0.1), my, mz]);
      part.fin(FIN.black, rod({ x: m * (mx - 0.03), y: my - 0.08, z: mz }, { x: m * (mx + 0.08), y: my - 0.03, z: mz }, 0.022, 6));
      if (fine) part.fin(FIN.chrome, new RoundedBoxGeometry(0.16, 0.095, 0.01, 1, 0.004), [m * (mx + 0.1), my, mz - 0.046]);
      if (fine) {
        const hinge = new THREE.Group();
        hinge.position.set(m * (body.halfWidth(door[1], 0.6) - 0.03), 0, door[1]);
        part.build(hinge, hinge.position);
        root.add(hinge);
        hinges.push({ node: hinge, open: m * -1.15, side: m });
      }
    }
  }
  headlightPool(p, d.shape.front);
  p.build(root);
  const { r, width, style, x } = d.wheel;
  const set = addWheels(a, root, x, d.shape.axles, r, width, style, fine);
  // Sitting, the explorer measures 1.05 m from the hips to the top of the hair, with the hips 0.42 m above the feet.
  const cushion = s.y + (d.sit ?? 0);
  const room = d.house.roof - 0.045 - cushion;
  const sink = room < 1.05 ? 0.05 : 0;
  const driverScale = Math.min(1, (room + sink) / 1.05);
  const rear = d.benches.slice(0, 1).flatMap(([z, half]) => [-1, 1].map((m) => ({ x: m * half * 0.6, y: s.y - 0.03 - sink - 0.42 * driverScale, z: z + 0.04 })));
  return { root, ...set, wheelRadius: r, rotors: [], doors: hinges, driver: { x: s.x, y: cushion - sink - 0.42 * driverScale, z: s.z - 0.06 }, driverScale, back: rear };
}

/** The housing of a door mirror: flat behind, rounded in front, slimmer toward the outside. */
function mirrorShell(side: 1 | -1, fine: boolean): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(0.2, 0.135, 0.13, fine ? 3 : 1, 0.05);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const out = p.getX(i) * side * 5 + 0.5;
    const front = Math.max(0, p.getZ(i) / 0.065);
    p.setXYZ(i, p.getX(i), p.getY(i) * (1 - 0.18 * out) * (1 - 0.3 * front), p.getZ(i) - 0.045 * out * front);
  }
  g.computeVertexNormals();
  return g;
}

const LAMP_BASE: Finish = [0x0d0f11, 0.08, 0.3];

/**
 * A family car. `style` 0 = sedan, 1 = hatchback. Length along +Z, origin on the ground between the wheels.
 */
export function buildCar(a: AssetRegistry, paint: number, style: 0 | 1, o: CarOptions = {}): VehicleModel {
  const hatch = style === 1;
  const F = hatch ? 2.05 : 2.27;
  const B = hatch ? -1.95 : -2.27;
  const axles = hatch ? [1.24, -1.24] : [1.36, -1.34];
  const shape: BodyShape = {
    front: F, rear: B, half: 0.91,
    sill: curve([[B, 0.33], [B + 0.5, 0.23], [F - 0.5, 0.22], [F, 0.27]]),
    deck: hatch
      ? curve([[B, 0.96], [-1.4, 1.0], [-0.4, 0.98], [0.85, 0.94], [1.4, 0.86], [1.8, 0.75], [F, 0.6]])
      : curve([[B, 0.93], [-1.75, 0.985], [-0.8, 0.965], [0.4, 0.93], [0.95, 0.915], [1.6, 0.83], [2.0, 0.73], [F, 0.58]]),
    roll: [0.13, 0.11], waist: 0.66, tuck: 0.075, lean: 0.03, crease: 0.012,
    frontCorner: [0.36, 0.62], rearCorner: [0.2, 0.42], bulge: [0.13, 0.07],
    nose: curve([[0.22, 0.07], [0.4, 0], [0.55, 0.01], [0.9, 0.09]]),
    tail: curve([[0.25, 0.09], [0.5, 0], [0.62, 0.005], [0.68, 0.05], [1.0, 0.1]]),
    axles, axleY: 0.335, archR: 0.385, flare: 0.012, crown: 0.045,
    open: hatch ? [-1.75, 0.8] : [-1.72, 0.88],
    door: hatch ? [-0.36, 0.82] : [-0.32, 0.92],
  };
  const house: HouseShape = hatch
    ? {
        cowl: 0.92, base: -1.86, top: [0.1, -1.42], roof: 1.45, inset: 0.17, bow: 0.03, crown: 0.035, drop: [0.05, 0.07], bulge: [0.17, 0.07],
        side: [{ q: 0.05, mat: 'paint' }, { q: 0.075, mat: 'black', door: true }, { q: 0.438, mat: 'glass', door: true }, { q: 0.461, mat: 'black', door: true }, { q: 0.485, mat: 'black' }, { q: 0.8, mat: 'glass' }, { q: 0.82, mat: 'black' }, { q: 0.93, mat: 'paint' }, { q: 1, mat: 'paint' }],
        rear: 'glass',
      }
    : {
        cowl: 0.98, base: -1.78, top: [0.12, -1.0], roof: 1.43, inset: 0.18, bow: 0.03, crown: 0.035, drop: [0.05, 0.06], bulge: [0.17, 0.11],
        side: [{ q: 0.05, mat: 'paint' }, { q: 0.075, mat: 'black', door: true }, { q: 0.445, mat: 'glass', door: true }, { q: 0.471, mat: 'black', door: true }, { q: 0.495, mat: 'black' }, { q: 0.8, mat: 'glass' }, { q: 0.82, mat: 'black' }, { q: 0.92, mat: 'paint' }, { q: 1, mat: 'paint' }],
        rear: 'glass',
      };
  const dress = (c: CarContext): void => {
    const { p, body } = c;
    // Front: slim lamps running back into the wings, a grille with bars between them, a wide lower intake.
    c.lamps('front', [0.43, 0.545, 0.605], [0.83, 0.615, 0.735], [
      [LAMP_BASE, 0, 1, 0, 1, 0.004],
      [FIN.lampBowl, 0.1, 0.42, 0.18, 0.72, 0.007],
      [FIN.headlight, 0.15, 0.37, 0.26, 0.64, 0.01],
      [FIN.lampBowl, 0.48, 0.76, 0.18, 0.72, 0.007],
      [FIN.headlight, 0.53, 0.71, 0.26, 0.64, 0.01],
      [FIN.daylight, 0.05, 0.96, 0.84, 0.95, 0.009],
    ]);
    c.on('front', FIN.plastic, -0.41, 0.41, 0.47, 0.6);
    if (c.fine) for (const y of [0.495, 0.525, 0.555, 0.582]) c.on('front', FIN.chrome, -0.39, 0.39, y - 0.004, y + 0.004, 0.012, 8, 1);
    p.fin(FIN.chrome, new THREE.CylinderGeometry(0.045, 0.045, 0.02, 14).rotateX(Math.PI / 2), [0, 0.535, body.at('front', 0, 0.535).z + 0.014]);
    c.on('front', FIN.plastic, -0.62, 0.62, 0.275, 0.345);
    c.lamps('front', [0.62, 0.3, 0.36], [0.76, 0.3, 0.36], [[FIN.plastic, 0, 1, 0, 1, 0.005], [FIN.daylight, 0.2, 0.8, 0.2, 0.8, 0.008]]);
    if (c.fine) plate(p, body, 'front', 0.41, paint % 97);
    // Back: lamps that wrap round the corners, joined by a dark strip; plate, bumper insert, exhausts.
    const y = hatch ? 0.8 : 0.77;
    c.lamps('rear', [0.4, y, y + 0.07], [0.835, y - 0.025, y + 0.09], [
      [FIN.tailDark, 0, 1, 0, 1, 0.004],
      [FIN.tail, 0.04, 0.96, 0.62, 0.86, 0.008],
      [FIN.tail, 0.5, 0.94, 0.14, 0.36, 0.008],
      [FIN.amber, 0.3, 0.46, 0.14, 0.36, 0.008],
      [[0xe8eaec, 0.15, 0, 0.1], 0.1, 0.26, 0.14, 0.36, 0.008],
    ]);
    c.on('rear', FIN.tailDark, -0.41, 0.41, y + 0.025, y + 0.05, 0.006, 8, 1);
    c.on('rear', FIN.plastic, -0.7, 0.7, 0.3, 0.41);
    if (c.fine) {
      plate(p, body, 'rear', hatch ? 0.52 : 0.55, (paint >> 3) % 89);
      for (const s of [-1, 1]) {
        const at = body.at('rear', s * 0.52, 0.33);
        p.fin(FIN.chrome, new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10, 1, true).rotateX(Math.PI / 2), [at.x, 0.315, at.z - 0.005]);
        p.fin(FIN.under, new THREE.CircleGeometry(0.034, 10).rotateY(Math.PI), [at.x, 0.315, at.z - 0.04]);
        c.on('rear', FIN.tail, s * 0.6 - 0.05, s * 0.6 + 0.05, 0.43, 0.45, 0.006, 2, 1);
      }
      p.fin(FIN.chrome, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 12).rotateX(Math.PI / 2), [0, y + 0.09, body.at('rear', 0, y + 0.09).z - 0.008]);
    }
    // Shut lines: bonnet, boot, rear doors, fuel flap.
    c.deckSeam([[-0.68, 1.0], [-0.66, 1.5], [-0.56, F - 0.2], [0, F - 0.14], [0.56, F - 0.2], [0.66, 1.5], [0.68, 1.0]]);
    if (!hatch) c.deckSeam([[-0.62, -1.82], [-0.62, B + 0.16], [0.62, B + 0.16], [0.62, -1.82]]);
    if (!hatch) c.seam([[-0.95, 0.93], [-0.98, 0.7], [-0.93, 0.56], [-0.9, 0.31], [-0.34, 0.3]]);
    if (c.fine) {
      if (!hatch) for (const g of body.line('right', [[-1.5, 0.76], [-1.36, 0.76], [-1.36, 0.88], [-1.5, 0.88], [-1.5, 0.76]], 0.006)) p.fin(FIN.under, g);
      if (!hatch) {
        for (const [side, m] of [['left', 1], ['right', -1]] as const) {
          const grip = body.at(side, -0.78, 0.835);
          p.add(c.paint, new THREE.CapsuleGeometry(0.014, 0.17, 2, 8).rotateX(Math.PI / 2), [grip.x + m * 0.024, grip.y, grip.z]);
        }
      }
      // A fin on the roof, and a small spoiler above the hatch.
      p.add(c.paint, new THREE.ConeGeometry(0.05, 0.09, 6).scale(0.45, 1, 1.5), [0, house.roof + 0.05, house.top[1] + 0.2]);
      if (hatch) p.add(c.paint, new THREE.BoxGeometry(1.15, 0.03, 0.2), [0, house.roof - 0.015, house.top[1] - 0.13, -0.12]);
    }
    c.band(FIN.plastic, axles[1]! + 0.42, axles[0]! - 0.42, 0.235, 0.29, 0.008);
    c.band(FIN.chrome, B + 0.62, 0.86, shape.deck(0) - 0.012, shape.deck(0) - 0.002, 0.006);
  };
  return assemble(a, paint, {
    shape, house, dress,
    wheel: { r: 0.335, width: 0.225, style: hatch ? 'five' : 'multi', x: 0.785 },
    seat: { x: 0.37, y: 0.5, z: -0.1 },
    benches: [[hatch ? -1.0 : -1.02, 0.62]],
    seatFinish: FIN.seat,
  }, o);
}

/** A low sports car: long nose, swelling wings, bubble cockpit, wide wheels, wing on the tail, racing stripes. */
export function buildSportsCar(a: AssetRegistry, paint: number, o: CarOptions = {}): VehicleModel {
  const shape: BodyShape = {
    front: 2.3, rear: -2.22, half: 0.97,
    sill: curve([[-2.22, 0.3], [-1.8, 0.17], [1.8, 0.15], [2.3, 0.17]]),
    deck: curve([[-2.22, 0.8], [-1.8, 0.87], [-1.3, 0.9], [-0.6, 0.82], [0.4, 0.76], [1.0, 0.79], [1.35, 0.82], [1.8, 0.68], [2.3, 0.42]]),
    roll: [0.17, 0.09], waist: 0.6, tuck: 0.09, lean: 0.04, crease: 0.02,
    frontCorner: [0.42, 0.75], rearCorner: [0.16, 0.36], bulge: [0.18, 0.05],
    nose: curve([[0.15, 0.03], [0.24, 0], [0.45, 0.08], [0.8, 0.2]]),
    tail: curve([[0.2, 0.16], [0.42, 0.03], [0.6, 0], [0.84, 0.02]]),
    axles: [1.36, -1.32], axleY: 0.34, archR: 0.385, flare: 0.02, crown: -0.03,
    open: [-1.35, 0.72], door: [-0.45, 0.72],
  };
  const house: HouseShape = {
    cowl: 0.82, base: -1.5, top: [-0.12, -0.78], roof: 1.14, inset: 0.25, bow: 0.045, crown: 0.035, drop: [0.03, 0.04], bulge: [0.24, 0.1],
    side: [{ q: 0.05, mat: 'paint' }, { q: 0.075, mat: 'black', door: true }, { q: 0.53, mat: 'glass', door: true }, { q: 0.55, mat: 'black', door: true }, { q: 0.58, mat: 'black' }, { q: 0.76, mat: 'glass' }, { q: 0.9, mat: 'paint' }, { q: 1, mat: 'paint' }],
    rear: 'glass',
  };
  const stripe: Finish = [0xf2efe6, 0.25, 0];
  const dress = (c: CarContext): void => {
    const { p, body } = c;
    c.lamps('front', [0.46, 0.41, 0.46], [0.86, 0.55, 0.66], [
      [LAMP_BASE, 0, 1, 0, 1, 0.004],
      [FIN.headlight, 0.12, 0.34, 0.25, 0.7, 0.009],
      [FIN.headlight, 0.42, 0.64, 0.25, 0.7, 0.009],
      [FIN.daylight, 0.04, 0.98, 0.84, 0.97, 0.008],
    ]);
    c.on('front', FIN.plastic, -0.5, 0.5, 0.2, 0.33);
    if (c.fine) for (const y of [0.225, 0.255, 0.285]) c.on('front', FIN.iron, -0.48, 0.48, y - 0.004, y + 0.004, 0.012, 8, 1);
    for (const s of [-1, 1]) {
      c.on('deck', stripe, s * 0.17 - 0.08, s * 0.17 + 0.08, 0.98, 2.24, 0.004, 1, 12);
      c.on('deck', stripe, s * 0.17 - 0.08, s * 0.17 + 0.08, -2.16, -1.6, 0.004, 1, 6);
    }
    for (const s of [-1, 1]) p.fin(stripe, new THREE.BoxGeometry(0.16, 0.006, 0.6), [s * 0.17, house.roof + 0.034, -0.45, -0.01]);
    // Vents in the flanks, side skirts, splitter and diffuser.
    c.band(FIN.plastic, -0.88, -0.62, 0.4, 0.66, 0.004, -0.06);
    c.band(FIN.black, -0.9, 0.93, 0.17, 0.24, 0.018);
    p.fin(FIN.black, new THREE.CylinderGeometry(0.86, 0.86, 0.018, 28, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.62), [0, 0.158, 1.98]);
    c.on('rear', FIN.plastic, -0.76, 0.76, 0.3, 0.46);
    if (c.fine) for (const x of [-0.45, -0.15, 0.15, 0.45]) p.box(FIN.black, 0.015, 0.16, 0.2, [x, 0.32, -2.12]);
    c.lamps('rear', [0.3, 0.64, 0.7], [0.86, 0.625, 0.705], [[FIN.tailDark, 0, 1, 0, 1, 0.004], [FIN.tail, 0.03, 0.97, 0.3, 0.7, 0.008]]);
    if (c.fine) {
      plate(p, body, 'rear', 0.53, paint % 71);
      for (const s of [-1, 1]) for (const d of [0, 0.12]) p.fin(FIN.chrome, new THREE.CylinderGeometry(0.042, 0.042, 0.12, 10, 1, true).rotateX(Math.PI / 2), [s * (0.2 + d), 0.37, -2.25]);
    }
    // The wing on its two struts.
    p.fin(FIN.black, new THREE.CylinderGeometry(0.16, 0.16, 1.66, 12, 1, false).rotateZ(Math.PI / 2).scale(1, 0.13, 1), [0, 1.08, -2.02, -0.1]);
    for (const s of [-1, 1]) {
      p.box(FIN.black, 0.02, 0.24, 0.1, [s * 0.5, 0.97, -2.0]);
      p.box(FIN.black, 0.02, 0.13, 0.32, [s * 0.83, 1.07, -2.02]);
    }
    c.deckSeam([[-0.62, 0.95], [-0.58, 1.5], [-0.3, 2.0], [0.3, 2.0], [0.58, 1.5], [0.62, 0.95]]);
  };
  return assemble(a, paint, {
    shape, house, dress,
    wheel: { r: 0.34, width: 0.29, style: 'five', x: 0.81 },
    seat: { x: 0.36, y: 0.34, z: -0.36 }, benches: [], seatFinish: FIN.leather, sit: -0.02,
  }, o);
}

/** A sturdy off-roader: upright cab, flat wings, big tyres, roof rack, snorkel, spare wheel on the tail. */
export function buildJeep(a: AssetRegistry, paint: number, o: CarOptions = {}): VehicleModel {
  const shape: BodyShape = {
    front: 2.05, rear: -2.02, half: 0.93,
    sill: curve([[-2.02, 0.56], [-1.4, 0.5], [1.4, 0.5], [2.05, 0.58]]),
    deck: curve([[-2.02, 1.21], [-0.5, 1.2], [0.75, 1.18], [1.6, 1.14], [2.05, 1.07]]),
    roll: [0.05, 0.05], waist: 0.7, tuck: 0.03, lean: 0.015, crease: 0.01,
    frontCorner: [0.09, 0.14], rearCorner: [0.06, 0.1], bulge: [0.03, 0.02],
    nose: curve([[0.5, 0.02], [0.8, 0], [1.1, 0.04]]),
    tail: () => 0,
    axles: [1.32, -1.28], axleY: 0.46, archR: 0.54, flare: 0.035, crown: 0.03,
    open: [-1.9, 0.62], door: [-0.36, 0.72],
  };
  const house: HouseShape = {
    cowl: 0.72, base: -1.98, top: [0.44, -1.93], roof: 1.93, inset: 0.1, bow: 0.01, crown: 0.03, drop: [0.03, 0.02], bulge: [0.05, 0.02],
    side: [{ q: 0.035, mat: 'paint' }, { q: 0.05, mat: 'black', door: true }, { q: 0.37, mat: 'glass', door: true }, { q: 0.39, mat: 'black', door: true }, { q: 0.43, mat: 'paint' }, { q: 0.44, mat: 'black' }, { q: 0.88, mat: 'glass' }, { q: 0.89, mat: 'black' }, { q: 0.97, mat: 'paint' }, { q: 1, mat: 'paint' }],
    rear: 'glass', head: 0.88,
  };
  const dress = (c: CarContext): void => {
    const { p, body } = c;
    // Grille with upright bars, round lamps in dark rings.
    c.on('front', FIN.black, -0.86, 0.86, 0.76, 1.03);
    if (c.fine) for (let i = -3; i <= 3; i++) c.on('front', FIN.steel, i * 0.11 - 0.022, i * 0.11 + 0.022, 0.79, 1.0, 0.016, 1, 1);
    const z = body.at('front', 0.66, 0.9).z;
    for (const s of [-1, 1]) {
      p.fin(FIN.chrome, new THREE.TorusGeometry(0.125, 0.018, 6, 22), [s * 0.64, 0.9, z + 0.02]);
      p.fin(FIN.headlight, new THREE.SphereGeometry(0.12, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).rotateX(Math.PI / 2), [s * 0.64, 0.9, z + 0.01]);
      p.fin(FIN.amber, new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10).rotateX(Math.PI / 2), [s * 0.82, 0.8, z + 0.01]);
      for (const [y, f] of [[1.02, FIN.tail], [0.91, FIN.amber], [0.8, FIN.tail]] as const) p.fin(f, new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12).rotateX(Math.PI / 2), [s * 0.8, y, -2.04]);
      // Tow hooks, steps along the sills, the snorkel up the right windscreen pillar.
      p.fin(FIN.iron, new THREE.TorusGeometry(0.045, 0.014, 6, 12), [s * 0.42, 0.66, 2.24]);
      p.tube(FIN.iron, { x: s * 0.98, y: 0.42, z: -0.7 }, { x: s * 0.98, y: 0.42, z: 0.72 }, 0.035);
    }
    p.soft(FIN.iron, 1.84, 0.17, 0.17, 0.04, [0, 0.66, 2.14]);
    p.soft(FIN.iron, 1.8, 0.15, 0.13, 0.04, [0, 0.64, -2.09]);
    p.tube(FIN.plastic, { x: -0.93, y: 1.1, z: 0.95 }, { x: -0.86, y: 1.24, z: 0.74 }, 0.04);
    p.tube(FIN.plastic, { x: -0.86, y: 1.24, z: 0.74 }, { x: -0.8, y: 1.94, z: 0.5 }, 0.04);
    p.soft(FIN.plastic, 0.11, 0.13, 0.12, 0.03, [-0.8, 2.0, 0.51]);
    // Roof rack with a jerrycan and a rolled canvas, spare wheel on the tailgate.
    const top = house.roof + 0.13;
    for (const s of [-1, 1]) {
      p.tube(FIN.iron, { x: s * 0.72, y: top, z: 0.3 }, { x: s * 0.72, y: top, z: -1.8 }, 0.018, 6);
      for (const zz of [0.2, -0.75, -1.7]) p.tube(FIN.iron, { x: s * 0.72, y: top, z: zz }, { x: s * 0.72, y: top - 0.14, z: zz }, 0.015, 5);
    }
    for (let zz = 0.3; zz >= -1.8; zz -= 0.35) p.tube(FIN.iron, { x: -0.72, y: top - 0.03, z: zz }, { x: 0.72, y: top - 0.03, z: zz }, 0.013, 5);
    p.fin([0x7a7256, 0.95, 0], new THREE.CylinderGeometry(0.11, 0.11, 1.15, 10).rotateZ(Math.PI / 2), [0, top + 0.08, -1.45]);
    p.soft([0x4c5a3c, 0.6, 0.1], 0.18, 0.34, 0.42, 0.04, [0.45, top + 0.16, -0.75]);
    if (c.fine) {
      p.fin(FIN.tyre, new THREE.TorusGeometry(0.33, 0.115, 10, 26), [0.1, 1.13, -2.17]);
      p.fin([0xa9adb1, 0.4, 0.6], new THREE.CylinderGeometry(0.25, 0.25, 0.1, 18).rotateX(Math.PI / 2), [0.1, 1.13, -2.17]);
      p.fin(FIN.iron, new THREE.CylinderGeometry(0.06, 0.06, 0.13, 10).rotateX(Math.PI / 2), [0.1, 1.13, -2.2]);
      p.picture([208, 0, 208, 48], 0.5, 0.115, [0, 0.66, 2.232]);
      p.picture([0, 0, 208, 48], 0.42, 0.1, [-0.55, 0.72, -2.17, 0, Math.PI]);
      for (const s of [-1, 1]) for (const zz of [-0.45, 0.95]) p.fin(FIN.iron, new THREE.CylinderGeometry(0.015, 0.015, 0.08, 6), [s * 0.95, 0.95, zz]);
    } else p.fin(FIN.tyre, new THREE.CylinderGeometry(0.42, 0.42, 0.22, 12).rotateX(Math.PI / 2), [0.1, 1.13, -2.17]);
    c.deckSeam([[-0.7, 0.78], [-0.7, 1.96], [0.7, 1.96], [0.7, 0.78]]);
    c.band(FIN.plastic, -1.9, 1.95, 1.09, 1.12, 0.004);
  };
  return assemble(a, paint, {
    shape, house, dress,
    wheel: { r: 0.46, width: 0.3, style: 'steel', x: 0.82 },
    seat: { x: 0.4, y: 0.84, z: 0.0 }, benches: [[-1.0, 0.65]], seatFinish: FIN.leather,
  }, o);
}

/** Proportions of a panel van; ambulances and service vans are longer or taller ones. */
export interface VanSize {
  front?: number;
  rear?: number;
  roof?: number;
}

/** A panel van: short sloping nose, big windscreen, sliding door, double doors at the back. */
export function buildVan(a: AssetRegistry, paint: number, o: CarOptions = {}, size: VanSize = {}): VehicleModel {
  const F = size.front ?? 2.42;
  const B = size.rear ?? -2.42;
  const roof = size.roof ?? 2.12;
  const axles = [F - 0.86, B + 0.92];
  const shape: BodyShape = {
    front: F, rear: B, half: 0.99,
    sill: curve([[B, 0.36], [B + 0.5, 0.29], [F - 0.6, 0.28], [F, 0.31]]),
    deck: curve([[B, 1.14], [F - 1.5, 1.14], [F - 0.85, 1.12], [F - 0.4, 0.98], [F, 0.76]]),
    roll: [0.09, 0.09], waist: 0.62, tuck: 0.05, lean: 0.015, crease: 0.008,
    frontCorner: [0.3, 0.5], rearCorner: [0.05, 0.08], bulge: [0.12, 0.015],
    nose: curve([[0.28, 0.05], [0.45, 0], [0.9, 0.09]]),
    tail: curve([[0.3, -0.03], [0.55, -0.03], [0.62, 0.01], [1.2, 0.02]]),
    axles, axleY: 0.37, archR: 0.43, flare: 0.012, crown: 0.04,
    open: [B + 0.06, F - 0.92], door: [F - 1.95, F - 0.86],
  };
  const cowl = F - 0.68;
  const base = B + 0.02;
  const len = cowl - base;
  const at = (z: number): number => (cowl - z) / len;
  const house: HouseShape = {
    cowl, base, top: [F - 1.52, B + 0.06], roof, inset: 0.13, bow: 0.03, crown: 0.04, drop: [0.07, 0.03], bulge: [0.16, 0.015],
    side: [
      { q: at(F - 0.8), mat: 'paint' }, { q: at(F - 0.86), mat: 'black', door: true }, { q: at(F - 1.88), mat: 'glass', door: true }, { q: at(F - 1.95), mat: 'black', door: true },
      { q: at(F - 2.05), mat: 'paint' }, { q: at(-0.2), mat: 'paint' }, { q: at(B + 0.7), mat: 'paint' }, { q: at(B + 0.12), mat: 'paint' }, { q: 1, mat: 'paint' },
    ],
    rear: 'paint', head: 0.8,
  };
  const dress = (c: CarContext): void => {
    const { p, body } = c;
    c.lamps('front', [0.5, 0.66, 0.78], [0.92, 0.72, 0.96], [
      [LAMP_BASE, 0, 1, 0, 1, 0.004],
      [FIN.lampBowl, 0.12, 0.7, 0.12, 0.62, 0.007],
      [FIN.headlight, 0.22, 0.58, 0.2, 0.54, 0.01],
      [FIN.daylight, 0.06, 0.95, 0.8, 0.92, 0.009],
      [FIN.amber, 0.76, 0.94, 0.15, 0.6, 0.008],
    ]);
    c.on('front', FIN.plastic, -0.46, 0.46, 0.62, 0.78);
    if (c.fine) for (const y of [0.655, 0.7, 0.745]) c.on('front', FIN.iron, -0.44, 0.44, y - 0.008, y + 0.008, 0.012, 8, 1);
    p.fin(FIN.chrome, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 14).rotateX(Math.PI / 2), [0, 0.7, body.at('front', 0, 0.7).z + 0.016]);
    c.on('front', FIN.plastic, -0.78, 0.78, 0.33, 0.52, 0.006, 36);
    c.lamps('front', [0.62, 0.37, 0.45], [0.76, 0.37, 0.45], [[FIN.daylight, 0, 0.8, 0, 1, 0.014]]);
    if (c.fine) plate(p, body, 'front', 0.44, paint % 61);
    // Back: tall lamps, two doors with windows, plate, step.
    const back = body.at('rear', 0, 0.9).z;
    c.lamps('rear', [0.8, 0.72, 1.1], [0.93, 0.72, 1.1], [[FIN.tail, 0, 1, 0.55, 1, 0.006], [FIN.amber, 0, 1, 0.32, 0.52, 0.006], [[0xe8eaec, 0.15, 0, 0.1], 0, 1, 0.16, 0.29, 0.006], [FIN.tail, 0, 1, 0, 0.13, 0.006]]);
    c.on('rear', FIN.plastic, -0.94, 0.94, 0.36, 0.52, 0.02);
    const slope = Math.atan2(0.04, roof - 1.14);
    for (const s of [-1, 1]) {
      p.soft(FIN.black, 0.62, 0.44, 0.03, 0.01, [s * 0.37, 1.55, back + 0.02, slope]);
    }
    if (c.fine) {
      p.box(FIN.under, 0.012, roof - 0.62, 0.012, [0, (roof + 0.5) / 2, back + 0.012, slope * 0.6]);
      p.box(FIN.plastic, 0.03, 0.12, 0.03, [-0.08, 0.95, back - 0.015]);
      plate(p, body, 'rear', 0.66, (paint >> 2) % 53);
      p.box(FIN.tail, 0.3, 0.025, 0.03, [0, roof - 0.06, back + 0.05]);
      // Sliding door on both sides: its rail, outline and grip.
      const [d0, d1] = [F - 3.2, F - 1.99];
      c.seam([[d0, 1.14], [d0, 0.42], [d1, 0.42], [d1, 1.14]]);
      c.band(FIN.under, B + 0.25, d0, 1.0, 1.022, 0.004);
      for (const [side, m] of [['left', 1], ['right', -1]] as const) {
        const grip = body.at(side, d1 - 0.15, 0.98);
        p.box(FIN.plastic, 0.03, 0.17, 0.035, [grip.x + m * 0.015, 0.98, grip.z]);
      }
    }
    c.band(FIN.plastic, axles[1]! + 0.47, axles[0]! - 0.47, 0.6, 0.665, 0.014);
    c.band(FIN.plastic, axles[1]! + 0.47, axles[0]! - 0.47, 0.31, 0.38, 0.006);
  };
  return assemble(a, paint, {
    shape, house, dress,
    wheel: { r: 0.37, width: 0.24, style: 'steel', x: 0.85 },
    seat: { x: 0.44, y: 0.78, z: F - 1.62 }, benches: [], seatFinish: FIN.cloth,
  }, o);
}

/** A city bike (`small`: a low one the explorers can reach the pedals of): painted frame, chain guard, mudguards, luggage carrier, wicker basket, lamps. Length along +Z. */
export function buildBike(a: AssetRegistry, paint: number, o: { far?: boolean; small?: boolean } = {}): VehicleModel {
  const fine = !o.far;
  const small = o.small === true;
  const root = new THREE.Group();
  const p = new Parts(a);
  const coat = paintMaterial(a, paint);
  const V = (x: number, y: number, z: number): THREE.Vector3Like => ({ x, y, z });
  const r = 0.34;
  const F = 0.6;
  const B = -0.55;
  const crank = small ? V(0, 0.36, -0.1) : V(0, 0.29, -0.08);
  /** The saddle and what holds it sit this much lower on the small one, the handlebar this much. */
  const down = small ? 0.245 : 0;
  const bars = small ? 0.07 : 0;
  const tube = (from: THREE.Vector3Like, to: THREE.Vector3Like, radius: number): void => void p.add(coat, rod(from, to, radius, fine ? 9 : 5));
  tube(crank, V(0, 0.86 - down, -0.27), 0.019); // seat tube
  tube(crank, V(0, 0.66, 0.42), 0.022); // down tube
  tube(V(0, 0.72 - down * 0.75, -0.22), V(0, small ? 0.76 : 0.8, 0.39), 0.019); // top tube
  tube(V(0, 0.6, 0.44), V(0, 0.93, 0.36), 0.024); // head tube
  for (const s of [-1, 1]) {
    tube(V(s * 0.05, r, B), V(s * 0.03, crank.y, -0.1), 0.011);
    tube(V(s * 0.05, r, B), V(s * 0.015, 0.76 - down * 0.85, -0.25), 0.009);
    tube(V(s * 0.05, r, F), V(s * 0.045, 0.62, 0.47), 0.013);
    tube(V(s * 0.045, 0.62, 0.47), V(0, 0.68, 0.43), 0.014);
  }
  // Bars that sweep back to the grips, saddle on its post, cranks and pedals.
  p.tube(FIN.chrome, V(0, 0.9, 0.37), V(0, 1.1 - bars, 0.33), 0.013);
  p.tube(FIN.chrome, V(0, 0.84 - down, -0.264), V(0, 0.97 - down, -0.3), 0.013);
  p.fin(FIN.leather, new THREE.SphereGeometry(0.12, 12, 8).scale(0.72, 0.32, 1), [0, 0.99 - down, -0.33]);
  p.fin(FIN.leather, new THREE.SphereGeometry(0.06, 10, 8).scale(0.6, 0.45, 1.8), [0, 0.985 - down, -0.22]);
  for (const s of [-1, 1]) {
    p.tube(FIN.chrome, V(0, 1.1 - bars, 0.33), V(s * 0.2, 1.13 - bars, 0.38), 0.011);
    p.tube(FIN.chrome, V(s * 0.2, 1.13 - bars, 0.38), V(s * 0.29, 1.12 - bars, 0.24), 0.011);
    p.tube(FIN.rubber, V(s * 0.29, 1.12 - bars, 0.26), V(s * 0.3, 1.115 - bars, 0.14), 0.017);
    if (!small) {
      p.tube(FIN.steel, V(s * 0.07, 0.29, -0.08), V(s * 0.085, 0.29 + s * 0.13, -0.08 + s * 0.09), 0.01, 6);
      p.box(FIN.rubber, 0.09, 0.022, 0.07, [s * 0.135, 0.29 + s * 0.13, -0.08 + s * 0.09]);
    }
    if (fine) p.tube(FIN.iron, V(s * 0.05, r, B), V(s * 0.06, 0.72, -0.6), 0.006, 5);
  }
  // Chain guard, mudguards, carrier, basket.
  p.soft(FIN.black, 0.03, 0.1, 0.56, 0.015, [-0.055, small ? 0.355 : 0.31, -0.3, small ? 0 : -0.07]);
  p.fin(FIN.steel, new THREE.CylinderGeometry(0.075, 0.075, 0.012, 16).rotateZ(Math.PI / 2), [-0.045, crank.y, crank.z]);
  for (const [z, from, span] of [[F, -0.75, 2.35], [B, -0.55, 2.75]] as const) {
    p.add(coat, new THREE.CylinderGeometry(r + 0.016, r + 0.016, 0.052, 14, 1, true, 0, span).toNonIndexed().rotateZ(Math.PI / 2).rotateX(from), [0, r, z]);
    p.fin(FIN.under, insideOf(new THREE.CylinderGeometry(r + 0.014, r + 0.014, 0.052, 14, 1, true, 0, span).toNonIndexed().rotateZ(Math.PI / 2).rotateX(from), 0), [0, r, z]);
  }
  for (const x of [-0.06, 0, 0.06]) p.tube(FIN.iron, V(x, 0.73, -0.36), V(x, 0.73, -0.78), 0.007, 5);
  for (const z of [-0.4, -0.58, -0.77]) p.tube(FIN.iron, V(-0.065, 0.73, z), V(0.065, 0.73, z), 0.006, 5);
  const wicker: Finish = [0x9a6f43, 0.85, 0];
  if (fine) {
    for (let i = 0; i < 6; i++) {
      const w = 0.3 + i * 0.012;
      const d = 0.22 + i * 0.01;
      const y = 0.88 + i * 0.038;
      for (const s of [-1, 1]) {
        p.box(i % 2 ? wicker : [0x86603a, 0.85, 0], w, 0.03, 0.012, [0, y, 0.6 + (s * d) / 2]);
        p.box(i % 2 ? wicker : [0x86603a, 0.85, 0], 0.012, 0.03, d, [(s * w) / 2, y, 0.6]);
      }
    }
    p.box(wicker, 0.29, 0.012, 0.21, [0, 0.87, 0.6]);
  } else p.box(wicker, 0.34, 0.22, 0.25, [0, 0.98, 0.6]);
  p.fin(FIN.chrome, new THREE.CylinderGeometry(0.04, 0.025, 0.06, 12).rotateX(Math.PI / 2), [0, 0.8, 0.5]);
  p.fin(FIN.headlight, new THREE.CylinderGeometry(0.036, 0.036, 0.012, 12).rotateX(Math.PI / 2), [0, 0.8, 0.535]);
  p.box(FIN.tail, 0.07, 0.035, 0.025, [0, 0.68, -0.8]);
  p.fin(FIN.chrome, new THREE.SphereGeometry(0.025, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), [0.13, 1.125 - bars, 0.36]);
  p.build(root);

  let turning: VehicleModel['crank'];
  if (small) {
    const length = 0.075;
    const node = new THREE.Group();
    node.position.set(crank.x, crank.y, crank.z);
    const arms = new Parts(a);
    arms.tube(FIN.steel, V(-0.08, 0, 0), V(0.08, 0, 0), 0.012, 8);
    // The left pedal (+X) starts at the top, the right one below.
    for (const s of [1, -1]) arms.tube(FIN.steel, V(s * 0.078, 0, 0), V(s * 0.085, s * length, 0), 0.01, 6);
    arms.build(node);
    const pedals = [1, -1].map((s) => {
      const pedal = new THREE.Group();
      pedal.position.set(s * 0.125, s * length, 0);
      const block = new Parts(a);
      block.box(FIN.rubber, 0.085, 0.02, 0.07, [0, 0, 0]);
      block.build(pedal);
      node.add(pedal);
      return pedal;
    });
    root.add(node);
    turning = { node, pedals, length };
  }

  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  for (const [z, front] of [[F, true], [B, false]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(0, r, z);
    const w = new Parts(a);
    w.fin(FIN.tyre, new THREE.TorusGeometry(r - 0.021, 0.021, fine ? 8 : 5, fine ? 32 : 14).rotateY(Math.PI / 2));
    w.fin(FIN.alloy, new THREE.TorusGeometry(r - 0.046, 0.011, 5, fine ? 32 : 14).rotateY(Math.PI / 2));
    w.fin(FIN.steel, new THREE.CylinderGeometry(0.024, 0.024, 0.1, 10).rotateZ(Math.PI / 2));
    const spokes = fine ? 20 : 6;
    for (let s = 0; s < spokes; s++) {
      const c = (s / spokes) * Math.PI * 2;
      const side = s % 2 ? 0.03 : -0.03;
      w.tube(FIN.alloy, V(side, Math.cos(c + 0.5) * 0.024, Math.sin(c + 0.5) * 0.024), V(0, Math.cos(c) * (r - 0.05), Math.sin(c) * (r - 0.05)), 0.0022, 3);
    }
    const spin = w.build(new THREE.Group());
    pivot.add(spin);
    root.add(pivot);
    wheels.push(spin);
    if (front) frontPivots.push(pivot);
  }
  return { root, wheels, frontPivots, wheelRadius: r, rotors: [], ...(turning && { crank: turning }) };
}
