import * as THREE from 'three';

/**
 * The airliner model shared by the sky traffic, the gates and the hangar.
 * Geometries and materials are built once and shared by every plane (only
 * the livery color differs), so a busy apron costs little. Origin is at the
 * main-gear height: the wheels touch the ground 2.3 m below it. Nose is +Z.
 */
export interface Airliner {
  root: THREE.Group;
  /** Landing gear (hidden once the plane has climbed away). */
  gear: THREE.Group;
  /** The little pushback tug at the nose (shown while pushing back). */
  tug: THREE.Group;
}

/** Ground clearance: the model's origin sits this far above the ground. */
export const AIRLINER_GEAR = 2.3;

let shared: {
  geo: Record<string, THREE.BufferGeometry>;
  mat: Record<string, THREE.MeshStandardMaterial>;
  livery: Map<number, THREE.MeshStandardMaterial>;
} | null = null;

const m = (color: number, emissive = 0, rough = 0.4, metal = 0.2): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, fog: false, emissive: emissive ? color : 0, emissiveIntensity: emissive });

function parts(): NonNullable<typeof shared> {
  if (shared) return shared;
  shared = {
    geo: {
      body: new THREE.CapsuleGeometry(1.9, 26, 8, 16).rotateX(Math.PI / 2),
      windows: new THREE.BoxGeometry(0.2, 0.5, 24),
      cockpit: new THREE.BoxGeometry(2.6, 0.55, 1.2).rotateX(-0.5),
      stripe: new THREE.BoxGeometry(3.9, 0.6, 26),
      wing: new THREE.BoxGeometry(15, 0.35, 4.5),
      engine: new THREE.CylinderGeometry(0.9, 0.8, 3.6, 16).rotateX(Math.PI / 2),
      intake: new THREE.CircleGeometry(0.82, 16),
      light: new THREE.SphereGeometry(0.18, 8, 6),
      stab: new THREE.BoxGeometry(5.5, 0.25, 2.2),
      fin: new THREE.BoxGeometry(0.35, 6, 3.6),
      strobe: new THREE.SphereGeometry(0.25, 8, 6),
      strut: new THREE.CylinderGeometry(0.12, 0.12, 3.2, 8),
      wheel: new THREE.CylinderGeometry(0.5, 0.5, 0.35, 16).rotateZ(Math.PI / 2),
      tugBody: new THREE.BoxGeometry(2.4, 1.0, 3.6),
      tugCab: new THREE.BoxGeometry(1.6, 0.9, 1.2),
      towbar: new THREE.BoxGeometry(0.15, 0.15, 2.4),
    },
    mat: {
      white: m(0xf4f6f8),
      windows: m(0x1c2a36, 0.25),
      engine: m(0xc8ccd2, 0, 0.3, 0.6),
      intake: m(0x2a2e33),
      red: m(0xff3030, 2),
      green: m(0x30ff60, 2),
      strobe: m(0xffffff, 0),
      gear: m(0x8e949a, 0, 0.4, 0.7),
      tire: m(0x1c1c1c, 0, 0.9, 0),
      tug: m(0xf2c230, 0, 0.5, 0.1),
      tugCab: m(0x3a4a6a, 0.1, 0.2, 0.3),
    },
    livery: new Map(),
  };
  return shared;
}

/** The shared tail strobe: AirTraffic blinks it for every plane at once. */
export function airlinerStrobe(): THREE.MeshStandardMaterial {
  return parts().mat.strobe as THREE.MeshStandardMaterial;
}

export function buildAirliner(livery: number): Airliner {
  const { geo, mat, livery: liveries } = parts();
  let paint = liveries.get(livery);
  if (!paint) {
    paint = m(livery);
    liveries.set(livery, paint);
  }
  const root = new THREE.Group();
  const add = (g: string, material: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = root): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo[g], material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const M = mat as Record<string, THREE.MeshStandardMaterial>;
  add('body', M.white!, 0, 3.2, 0);
  add('windows', M.windows!, 1.85, 3.9, 0.5);
  add('windows', M.windows!, -1.85, 3.9, 0.5);
  add('cockpit', M.windows!, 0, 4.15, 13.4);
  add('stripe', paint, 0, 2.7, 0);
  for (const s of [-1, 1]) {
    add('wing', M.white!, s * 8.5, 2.6, -1).rotation.y = s * 0.35;
    add('engine', M.engine!, s * 6, 1.6, 1.2);
    add('intake', M.intake!, s * 6, 1.6, 3.01);
    add('light', s > 0 ? M.green! : M.red!, s * 15.8, 2.6, -3.6);
    add('stab', M.white!, s * 3, 4.2, -13.5).rotation.y = s * 0.3;
  }
  add('fin', paint, 0, 7, -13.2).rotation.x = -0.35;
  add('strobe', M.strobe!, 0, 10, -15);

  // Landing gear: a nose leg and two main legs, wheels on the ground.
  const gear = new THREE.Group();
  for (const [x, z] of [[0, 10.5], [-2.6, -0.8], [2.6, -0.8]] as const) {
    add('strut', M.gear!, x, -0.2, z, gear);
    for (const dx of [-0.3, 0.3]) add('wheel', M.tire!, x + dx, -1.8, z, gear);
  }
  root.add(gear);

  // Pushback tug with its tow bar to the nose wheel.
  const tug = new THREE.Group();
  add('tugBody', M.tug!, 0, -1.8, 17.6, tug);
  add('tugCab', M.tugCab!, 0, -0.85, 18.6, tug);
  add('towbar', M.gear!, 0, -2.0, 15, tug);
  tug.visible = false;
  root.add(tug);
  return { root, gear, tug };
}
