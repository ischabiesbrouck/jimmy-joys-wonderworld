import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { type Cell, DECAL, FIN, type Finish, PLATES, decalMaterial, glassMaterial, onSheet } from '../../render/Finish';
import { Parts, rod } from '../../render/Parts';
import type { CarBody } from './CarBody';

export { Parts, rod };

/** The inside of a panel: same shape seen from the other side, set `inset` metres in. */
export function insideOf(g: THREE.BufferGeometry, inset: number): THREE.BufferGeometry {
  const out = g.clone();
  const p = out.getAttribute('position') as THREE.BufferAttribute;
  const n = out.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) - n.getX(i) * inset, p.getY(i) - n.getY(i) * inset, p.getZ(i) - n.getZ(i) * inset);
    n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  for (const attribute of [p, n]) {
    for (let i = 0; i < attribute.count; i += 3) {
      const [x, y, z] = [attribute.getX(i), attribute.getY(i), attribute.getZ(i)];
      attribute.setXYZ(i, attribute.getX(i + 1), attribute.getY(i + 1), attribute.getZ(i + 1));
      attribute.setXYZ(i + 1, x, y, z);
    }
  }
  return out;
}

export type WheelStyle = 'five' | 'multi' | 'steel' | 'truck';

/**
 * A wheel: tyre with rounded shoulders and a ribbed tread, a rim with real openings between the spokes, wheel nuts,
 * and the brake disc behind them. Spins about local X. `outer` is the side that shows its face (0 = both).
 */
export function wheelParts(p: Parts, radius: number, width: number, style: WheelStyle = 'five', outer: 1 | -1 | 0 = 0, fine = true): void {
  const r = radius;
  const w = width / 2;
  const rim = r * (style === 'truck' ? 0.6 : 0.68);
  const turned = (points: ReadonlyArray<readonly [number, number]>, sides: number): THREE.BufferGeometry =>
    new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sides).rotateZ(-Math.PI / 2);
  if (!fine) {
    p.fin(FIN.tyre, turned([[0.01, -w], [r * 0.94, -w], [r, -w * 0.6], [r, w * 0.6], [r * 0.94, w], [0.01, w]], 12));
    for (const s of outer === 0 ? [1, -1] : [outer]) p.fin([0x85898e, 0.35, 0.7], new THREE.CircleGeometry(rim * 0.92, 10).rotateY((s * Math.PI) / 2), [s * (w + 0.004), 0, 0]);
    return;
  }
  const groove = r * 0.022;
  p.fin(FIN.tyre, turned([
    [rim, -w * 0.8], [r * 0.8, -w], [r * 0.93, -w * 0.97], [r * 0.985, -w * 0.8], [r, -w * 0.55],
    [r, -w * 0.3], [r - groove, -w * 0.27], [r - groove, -w * 0.2], [r, -w * 0.17], [r, w * 0.17], [r - groove, w * 0.2], [r - groove, w * 0.27], [r, w * 0.3],
    [r, w * 0.55], [r * 0.985, w * 0.8], [r * 0.93, w * 0.97], [r * 0.8, w], [rim, w * 0.8],
  ], 28));
  // The barrel you see between the spokes (from inside), and the brake disc.
  p.fin(FIN.iron, insideOf(turned([[rim * 0.98, -w * 0.8], [rim * 0.94, w * 0.8]], 24).toNonIndexed(), 0));
  p.fin(FIN.disc, new THREE.CylinderGeometry(rim * 0.72, rim * 0.72, 0.022, 20).rotateZ(Math.PI / 2));
  const steel = style === 'steel' || style === 'truck';
  const face: Finish = steel ? [0xa9adb1, 0.38, 0.6] : FIN.alloy;
  for (const s of outer === 0 ? [1, -1] : [outer]) {
    const shape = new THREE.Shape().absarc(0, 0, rim * 1.02, 0, Math.PI * 2);
    const n = style === 'five' ? 5 : style === 'multi' ? 10 : 8;
    for (let i = 0; i < n; i++) {
      const c = (i / n) * Math.PI * 2;
      const hole = new THREE.Path();
      if (steel) hole.absarc(Math.cos(c) * rim * 0.66, Math.sin(c) * rim * 0.66, rim * 0.13, 0, Math.PI * 2, true);
      else {
        // A window between two spokes: wide outside, narrow at the hub.
        const half = Math.PI / n;
        const [o, inn] = style === 'five' ? [half * 0.72, half * 0.5] : [half * 0.72, half * 0.45];
        const steps = 5;
        for (let k = 0; k <= steps; k++) {
          const ang = c + o - (2 * o * k) / steps;
          const at: [number, number] = [Math.cos(ang) * rim * 0.89, Math.sin(ang) * rim * 0.89];
          if (k === 0) hole.moveTo(...at);
          else hole.lineTo(...at);
        }
        hole.lineTo(Math.cos(c - inn) * rim * 0.36, Math.sin(c - inn) * rim * 0.36);
        hole.lineTo(Math.cos(c + inn) * rim * 0.36, Math.sin(c + inn) * rim * 0.36);
        hole.closePath();
      }
      shape.holes.push(hole);
    }
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.008, bevelSize: rim * 0.025, bevelSegments: 1, curveSegments: steel ? 10 : 14 });
    // Dished: the spokes fall back toward the hub (trucks: a deep dish in front, bulging at the back axle).
    const pos = g.getAttribute('position');
    const dish = steel ? (style === 'truck' ? 0.4 : 0.14) * w : 0.22 * w;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) - dish * (1 - Math.min(1, (Math.hypot(pos.getX(i), pos.getY(i)) / rim) ** 2)));
    g.computeVertexNormals();
    p.fin(face, g.rotateY((s * Math.PI) / 2), [s * (w * 0.74), 0, 0]);
    const hub = s * (w * 0.74 - dish + 0.03);
    p.fin(steel ? FIN.iron : FIN.plastic, new THREE.CylinderGeometry(rim * 0.17, rim * 0.2, 0.03, 14).rotateZ((-s * Math.PI) / 2), [hub, 0, 0]);
    const nuts = style === 'truck' ? 10 : 5;
    for (let i = 0; i < nuts; i++) {
      const c = ((i + 0.5) / nuts) * Math.PI * 2;
      const at = rim * (style === 'truck' ? 0.36 : 0.27);
      p.fin(FIN.chrome, new THREE.CylinderGeometry(rim * 0.035, rim * 0.035, 0.03, 6).rotateZ(Math.PI / 2), [hub - s * 0.004, Math.cos(c) * at, Math.sin(c) * at]);
    }
  }
}

/** A wheel as its own spinning group. */
export function wheel(a: AssetRegistry, radius: number, width: number, style: WheelStyle = 'five', outer: 1 | -1 | 0 = 0, fine = true): THREE.Group {
  const p = new Parts(a);
  wheelParts(p, radius, width, style, outer, fine);
  return p.build(new THREE.Group());
}

/** The light the headlamps throw on the road at night, ahead of a front at `z`. */
export function headlightPool(p: Parts, z: number, wide = 2, long = 4.8): void {
  p.add(p.a.headlightMaterial(), new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2).scale(wide, 1, long), [0, 0.1, z + long * 0.72]);
}

export interface WheelSet {
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
}

/** Wheels on pivots at ±x on each axle; the first axle steers. */
export function addWheels(a: AssetRegistry, root: THREE.Group, x: number, axles: readonly number[], r: number, width: number, style: WheelStyle, fine = true): WheelSet {
  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  axles.forEach((z, i) => {
    for (const s of [-1, 1] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(s * x, r, z);
      const w = wheel(a, r, width, style, s, fine);
      pivot.add(w);
      root.add(pivot);
      wheels.push(w);
      if (i === 0) frontPivots.push(pivot);
    }
  });
  return { wheels, frontPivots };
}

/** Dark insides of the wheel arches, and the floor pan between them. */
export function underbody(p: Parts, body: CarBody, inner: number, fine = true): void {
  const { axles, axleY, archR, rear, front } = body.s;
  for (const z of axles) {
    const outer = body.halfWidth(z, axleY + archR) - 0.07;
    for (const s of [-1, 1]) {
      const arc = new THREE.CylinderGeometry(archR, archR, outer - inner, fine ? 14 : 6, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).toNonIndexed();
      p.fin(FIN.under, insideOf(arc, 0.002), [(s * (outer + inner)) / 2, axleY, z]);
      const wall = new THREE.Shape().moveTo(archR, 0.2 - axleY).absarc(0, 0, archR, 0, Math.PI).lineTo(-archR, 0.2 - axleY);
      p.fin(FIN.under, new THREE.ShapeGeometry(wall, fine ? 8 : 3).rotateY((s * Math.PI) / 2), [s * inner, axleY, z]);
    }
  }
  const y = body.s.sill((rear + front) / 2) + 0.03;
  p.box(FIN.under, inner * 2, 0.05, front - rear - 0.25, [0, y, (front + rear) / 2]);
  const [lo, hi] = [Math.min(...axles) + archR, Math.max(...axles) - archR];
  if (hi > lo) p.box(FIN.under, (body.s.half - 0.09) * 2, 0.05, hi - lo, [0, y, (lo + hi) / 2]);
}

const SHIRTS = [0x3d5a80, 0x8a3b3b, 0x47704c, 0xd8d3c7, 0x5b4a72, 0x2f3338] as const;
const HAIR = [0x2a1d15, 0x5c3b22, 0x8a8078, 0x1a1614, 0xb08a4a] as const;
const SKIN = [0xe0b091, 0xc48d67, 0x8c5a3c, 0xf0c8a8, 0x6e452f] as const;

/** Someone sitting (hips at y): driving with both hands on the wheel, or riding along. */
export function sitter(p: Parts, x: number, hip: number, z: number, seed: number, drives: boolean, shirt?: number): void {
  const top: Finish = [shirt ?? SHIRTS[seed % SHIRTS.length]!, 0.9, 0];
  const skin: Finish = [SKIN[(seed * 3 + 1) % SKIN.length]!, 0.6, 0];
  const hair: Finish = [HAIR[(seed * 2 + 1) % HAIR.length]!, 0.8, 0];
  p.fin(top, new THREE.CapsuleGeometry(0.155, 0.27, 3, 10).scale(1.15, 1, 0.78), [x, hip + 0.27, z - 0.05, -0.14]);
  p.fin(skin, new THREE.CylinderGeometry(0.05, 0.055, 0.12, 8), [x, hip + 0.55, z - 0.08]);
  p.fin(skin, new THREE.SphereGeometry(0.1, 12, 9).scale(0.92, 1.2, 1.05), [x, hip + 0.68, z - 0.05]);
  p.fin(hair, new THREE.SphereGeometry(0.11, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.98, 1.12, 1.08), [x, hip + 0.695, z - 0.075, -0.62]);
  for (const s of [-1, 1]) {
    const shoulder = { x: x + s * 0.18, y: hip + 0.44, z: z - 0.06 };
    const elbow = { x: x + s * 0.24, y: hip + 0.2, z: z + 0.1 };
    const hand = drives ? { x: x + s * 0.14, y: hip + 0.36, z: z + 0.36 } : { x: x + s * 0.1, y: hip + 0.1, z: z + 0.25 };
    p.fin(top, rod(shoulder, elbow, 0.052, 7));
    p.fin(top, rod(elbow, hand, 0.045, 7, 0.035));
    p.fin(skin, new THREE.SphereGeometry(0.045, 7, 6), [hand.x, hand.y, hand.z]);
    p.fin([0x2b3038, 0.9, 0], rod({ x: x + s * 0.09, y: hip + 0.04, z }, { x: x + s * 0.12, y: hip + 0.08, z: z + 0.4 }, 0.075, 7, 0.06));
  }
}

/** A car seat with bolsters and a headrest; `y` is the height of the cushion's top. */
export function seat(p: Parts, f: Finish, x: number, y: number, z: number, w = 0.48): void {
  p.soft(f, w, 0.16, 0.5, 0.05, [x, y - 0.08, z + 0.08, -0.08]);
  p.soft(f, w * 0.92, 0.58, 0.13, 0.05, [x, y + 0.26, z - 0.2, -0.2]);
  for (const s of [-1, 1]) p.soft(f, 0.07, 0.44, 0.1, 0.03, [x + s * w * 0.44, y + 0.2, z - 0.15, -0.2]);
  p.soft(f, 0.25, 0.15, 0.09, 0.04, [x, y + 0.63, z - 0.29, -0.12]);
}

export function steeringWheel(p: Parts, x: number, y: number, z: number, tilt = -0.42, r = 0.17): void {
  p.fin(FIN.plastic, new THREE.TorusGeometry(r, 0.016, 6, 20), [x, y, z, tilt]);
  p.box(FIN.plastic, r * 1.9, 0.035, 0.02, [x, y, z, tilt]);
  p.fin(FIN.plastic, new THREE.CylinderGeometry(0.05, 0.06, 0.05, 10).rotateX(Math.PI / 2), [x, y, z, tilt]);
  p.tube(FIN.plastic, { x, y, z }, { x, y: y - 0.12, z: z + 0.3 }, 0.03, 6);
}

/** Number plate on the front or back of a body. */
export function plate(p: Parts, body: CarBody, face: 'front' | 'rear', y: number, id: number): void {
  const front = face === 'front';
  const at = body.at(face, 0, y);
  const z = at.z + (front ? 0.012 : -0.012);
  p.box(FIN.plastic, 0.55, 0.135, 0.02, [0, y, z]);
  p.picture(DECAL.plate(Math.abs(id) % PLATES), 0.52, 0.12, [0, y, z + (front ? 0.012 : -0.012), 0, front ? 0 : Math.PI]);
}

/** Lettering or a picture that lies on the bodywork. */
export function bodyPicture(p: Parts, g: THREE.BufferGeometry, cell: Cell, glow = 0): void {
  p.add(decalMaterial(p.a), onSheet(g, cell, glow));
}

/** Window glass (near models), or glossy black where you can't look in anyway (far models). */
export function pane(p: Parts, g: THREE.BufferGeometry, clear: boolean): void {
  if (clear) p.add(glassMaterial(p.a), g);
  else p.fin(FIN.black, g);
}
