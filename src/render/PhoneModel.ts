import * as THREE from 'three';

/** Room around the screen (for a screen of a few hundred units wide). */
const EDGE = { side: 11, top: 25, bottom: 15 };
const DEPTH = 27;
const BEVEL = 6;
export const SCREEN_RADIUS = 32;

/** A rectangle with round corners, around the origin. */
function plate(w: number, h: number, r: number): THREE.Shape {
  const x = w / 2;
  const y = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function star(outer: number, inner: number): THREE.Shape {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? inner : outer;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return s;
}

export interface PhoneModel {
  root: THREE.Group;
  /** The lit part of the front; its texture coordinates run from 0 to 1. */
  screen: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** How far the screen lies in front of the middle of the phone. */
  front: number;
  height: number;
  width: number;
  dispose(): void;
}

/**
 * The phone itself: a metal frame with rounded edges, glass on the front, a
 * coloured back with the star, two lenses and a flash, and buttons on the
 * sides. `w` × `h` is the size of the screen, whose middle is the origin.
 */
export function buildPhone(w: number, h: number, paint: number): PhoneModel {
  const root = new THREE.Group();
  const width = w + EDGE.side * 2;
  const height = h + EDGE.top + EDGE.bottom;
  const middle = (EDGE.top - EDGE.bottom) / 2;
  const radius = SCREEN_RADIUS + EDGE.side;
  const metal = new THREE.MeshStandardMaterial({ color: 0xd8d2c6, metalness: 1, roughness: 0.3 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.05 });
  const back = new THREE.MeshPhysicalMaterial({ color: paint, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf6bd3f, roughness: 0.4 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff4d6, roughness: 0.3 });
  const lit = new THREE.MeshBasicMaterial({ color: 0xfbf9f4, toneMapped: false });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  const half = DEPTH / 2;

  add(new THREE.ExtrudeGeometry(plate(width - BEVEL * 2, height - BEVEL * 2, radius - BEVEL), { depth: DEPTH - BEVEL * 2, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 6, curveSegments: 14 }), metal, 0, middle, BEVEL - half);
  add(new THREE.ShapeGeometry(plate(width - BEVEL * 1.6, height - BEVEL * 1.6, radius - BEVEL), 14), glass, 0, middle, half + 0.3);
  add(new THREE.ShapeGeometry(plate(width - BEVEL * 1.6, height - BEVEL * 1.6, radius - BEVEL), 14), back, 0, middle, -half - 0.3).rotation.y = Math.PI;

  const g = new THREE.ShapeGeometry(plate(w, h, SCREEN_RADIUS), 14);
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  const screen = add(g, lit, 0, 0, half + 0.8) as PhoneModel['screen'];

  // Above the screen: where the sound comes out, and the front camera.
  add(new THREE.ShapeGeometry(plate(56, 5, 2.4), 6), new THREE.MeshStandardMaterial({ color: 0x3a3b3d, roughness: 0.7 }), 0, h / 2 + 12, half + 0.7);
  add(new THREE.CircleGeometry(4.2, 20), new THREE.MeshPhysicalMaterial({ color: 0x1b2b46, roughness: 0.1, clearcoat: 1 }), 48, h / 2 + 12, half + 0.7);

  // The back: lenses in the corner, the star in the middle.
  const cx = width / 2 - 66;
  const cy = middle + height / 2 - 72;
  add(new THREE.ExtrudeGeometry(plate(84, 100, 26), { depth: 4, bevelThickness: 2, bevelSize: 2, bevelSegments: 4, curveSegments: 10 }), back, cx, cy, -half - 5.5);
  for (const dy of [23, -23]) {
    const ring = add(new THREE.CylinderGeometry(19, 20, 6, 32), metal, cx + 10, cy + dy, -half - 9.5);
    ring.rotation.x = Math.PI / 2;
    const lens = add(new THREE.SphereGeometry(16, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.22, 1), glass, cx + 10, cy + dy, -half - 12);
    lens.rotation.x = -Math.PI / 2;
  }
  add(new THREE.CircleGeometry(6.5, 20), lamp, cx - 26, cy + 23, -half - 7.8).rotation.y = Math.PI;
  add(new THREE.ExtrudeGeometry(star(34, 15), { depth: 1.5, bevelThickness: 1, bevelSize: 1.5, bevelSegments: 3 }), yellow, 0, middle - 10, -half - 2);

  // Sound louder and softer on one side, on and off on the other.
  const key = (length: number): THREE.BufferGeometry => new THREE.CapsuleGeometry(4, length, 6, 12).scale(0.7, 1, 1);
  add(key(38), metal, -width / 2 - 0.6, h * 0.24, 0);
  add(key(38), metal, -width / 2 - 0.6, h * 0.24 - 58, 0);
  add(key(58), metal, width / 2 + 0.6, h * 0.2, 0);

  return {
    root, screen, front: half + 1, width, height,
    dispose: () => {
      root.removeFromParent();
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        (o.geometry as THREE.BufferGeometry).dispose();
        (o.material as THREE.Material).dispose();
      });
    },
  };
}

/** Whose phone is it? */
export const phonePaint = (figure: string): number => (figure === 'joy' ? 0x8d6fb0 : 0x2f6fd6);

/** The same phone, small enough to hold: it hangs on the forearm, with the screen to the face. */
export function handPhone(figure: string): THREE.Group {
  const hold = new THREE.Group();
  const { root } = buildPhone(150, 290, phonePaint(figure));
  root.scale.setScalar(0.00088);
  root.rotation.z = Math.PI;
  root.traverse((o) => (o.castShadow = true));
  hold.add(root);
  hold.position.set(0, -0.36, 0.075);
  return hold;
}
