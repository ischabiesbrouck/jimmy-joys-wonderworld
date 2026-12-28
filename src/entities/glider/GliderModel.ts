import * as THREE from 'three';
import type { AssetRegistry } from '../../core/AssetRegistry';
import { SurfaceBuilder } from '../../render/SurfaceBuilder';

/** Canopy stripes, left to right (a cheerful rainbow). */
const STRIPES = [0xff5a4f, 0xff9b3d, 0xffd23f, 0x6ccf5f, 0x3fa7ff, 0x7b6cff, 0x3fa7ff, 0x6ccf5f, 0xffd23f, 0xff9b3d, 0xff5a4f];
const CELLS = STRIPES.length;
/** Arc of the canopy: radius (m), half-angle, and where the lines meet (carabiners, above the shoulders). */
const RADIUS = 4;
const WHITE = new THREE.Color(0xffffff);
const HALF_ANGLE = THREE.MathUtils.degToRad(64);
const ARC_CENTER_Y = 1.25;
export const RISER_Y = 1.25;

export function registerGliderAssets(assets: AssetRegistry): void {
  assets.register('avatar.glider', (registry) => buildGlider(registry));
}

/**
 * A kid-sized paraglider: an arched wing of airfoil cells in rainbow stripes, with lines down to the harness
 * risers. Origin at the pilot's feet (it is parented to the explorer), the wing trailing slightly behind. Wing
 * and lines hang together in 'canopy', which turns about the point where the lines meet.
 */
function buildGlider(a: AssetRegistry): THREE.Group {
  const root = new THREE.Group();
  root.name = 'glider';
  const canopy = new THREE.Group();
  canopy.name = 'canopy';
  canopy.position.y = RISER_Y;
  root.add(canopy);

  const { smoothstep } = THREE.MathUtils;
  /** Point on the wing: u across (0..1), phi round the section (0 = nose, half a turn = trailing edge). */
  const wing = (u: number, phi: number, bulge: number, out: THREE.Vector3): THREE.Vector3 => {
    const angle = (u * 2 - 1) * HALF_ANGLE;
    // Tips are thinner and shorter (tapered wing) and close to an edge; the middle is a proper airfoil.
    const mid = 1 - Math.abs(u - 0.5) * 2;
    const chord = 1.2 + 0.75 * Math.sin((mid * Math.PI) / 2);
    const thick = (0.13 + 0.17 * mid) * smoothstep(mid, -0.02, 0.1) + bulge;
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    // Fat behind the nose, running out to a sharp trailing edge; flatter underneath. The nose points a little up.
    const h = s * thick * (0.52 + 0.48 * c) * (s > 0 ? 0.85 : 0.5) + c * chord * 0.06;
    const r = RADIUS + h;
    return out.set(Math.sin(angle) * r, ARC_CENTER_Y - RISER_Y + Math.cos(angle) * r, -0.35 + (c * chord) / 2);
  };
  const b = new SurfaceBuilder();
  const color = new THREE.Color();
  for (let i = 0; i < CELLS; i++) {
    color.set(STRIPES[i] ?? 0xffffff);
    // Each cell billows between its ribs, and shows lighter from below, where the sky shines through.
    b.grid(28, 5, false, (r, c, out, k) => {
      const phi = -r * Math.PI * 2;
      wing((i + c) / CELLS, phi, 0.05 * Math.sin(Math.PI * c), out);
      k.copy(color);
      if (Math.sin(phi) < 0) k.lerp(WHITE, 0.4);
    });
  }
  const cloth = new THREE.Mesh(b.build(), a.material(0xffffff, { roughness: 0.62, vertexColors: true }));
  cloth.castShadow = true;
  cloth.receiveShadow = true;
  canopy.add(cloth);

  // Lines from the ribs, front and back, down to the riser on their side.
  const linePoints: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= CELLS; i++) {
    const side = i > CELLS / 2 ? 1 : -1;
    for (const phi of [-0.75, -2.1]) {
      wing(THREE.MathUtils.clamp(i / CELLS, 0.012, 0.988), phi, 0, p);
      linePoints.push(p.x, p.y, p.z, 0.22 * side, 0, 0);
    }
  }
  const lines = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(linePoints, 3)),
    new THREE.LineBasicMaterial({ color: 0x5b6270, transparent: true, opacity: 0.8 }),
  );
  lines.name = 'lines';
  canopy.add(lines);
  // Risers (the straps from the harness to the lines).
  for (const side of [1, -1]) {
    const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6), a.material(0x2e3a5a));
    riser.position.set(0.22 * side, RISER_Y - 0.2, 0);
    root.add(riser);
  }
  return root;
}
