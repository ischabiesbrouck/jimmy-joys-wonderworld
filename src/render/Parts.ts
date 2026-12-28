import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type AssetRegistry, bakeGeometry } from '../core/AssetRegistry';
import { type Cell, type Finish, decal, decalMaterial, finishMaterial, withFinish } from './Finish';

/** Where a part goes: position and turn (radians). */
export type At = readonly [x: number, y: number, z: number, rx?: number, ry?: number, rz?: number];

/** Collects shapes per material; `build` turns them into one mesh per material. */
export class Parts {
  readonly a: AssetRegistry;
  private readonly lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  constructor(a: AssetRegistry) {
    this.a = a;
  }

  add(material: THREE.Material, g: THREE.BufferGeometry, at: At = [0, 0, 0]): this {
    this.m.compose(new THREE.Vector3(at[0], at[1], at[2]), this.q.setFromEuler(this.e.set(at[3] ?? 0, at[4] ?? 0, at[5] ?? 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    let list = this.lists.get(material);
    if (!list) this.lists.set(material, (list = []));
    list.push(bakeGeometry(g, material, this.m));
    g.dispose();
    return this;
  }

  fin(f: Finish, g: THREE.BufferGeometry, at?: At): this {
    return this.add(finishMaterial(this.a), withFinish(g, f), at);
  }

  box(f: Finish, w: number, h: number, d: number, at: At): this {
    return this.fin(f, new THREE.BoxGeometry(w, h, d), at);
  }

  /** A box with softened edges (seats, housings). */
  soft(f: Finish, w: number, h: number, d: number, r: number, at: At): this {
    return this.fin(f, new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), at);
  }

  /** A round bar from one point to another. */
  tube(f: Finish, from: THREE.Vector3Like, to: THREE.Vector3Like, radius: number, sides = 8): this {
    return this.fin(f, rod(from, to, radius, sides));
  }

  picture(cell: Cell, w: number, h: number, at: At, glow = 0): this {
    return this.add(decalMaterial(this.a), decal(cell, w, h, glow), at);
  }

  /** Meshes under `group`, with everything moved by −`origin`. */
  build(group: THREE.Group, origin: THREE.Vector3Like = { x: 0, y: 0, z: 0 }): THREE.Group {
    for (const [material, list] of this.lists) {
      const g = mergeGeometries(list, false);
      list.forEach((x) => x.dispose());
      if (!g) continue;
      g.translate(-origin.x, -origin.y, -origin.z);
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.lists.clear();
    return group;
  }
}

export function rod(from: THREE.Vector3Like, to: THREE.Vector3Like, radius: number, sides = 8, end = radius): THREE.BufferGeometry {
  const a = new THREE.Vector3(from.x, from.y, from.z);
  const b = new THREE.Vector3(to.x, to.y, to.z);
  const g = new THREE.CylinderGeometry(end, radius, a.distanceTo(b), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  a.add(b).multiplyScalar(0.5);
  return g.translate(a.x, a.y, a.z);
}
