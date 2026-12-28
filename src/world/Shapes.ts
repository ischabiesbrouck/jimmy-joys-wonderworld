import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Organic procedural shapes for vegetation and rocks: noise-displaced
 * blobs with baked vertex-color shading (darker underneath and inside),
 * so canopies read as soft volumes instead of boxes.
 */

/** Smooth 3D value noise from a hash; identical input → identical output (seamless displacement). */
function hash(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number): number => hash(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

const tmp = new THREE.Vector3();
const col = new THREE.Color();

/** Paint vertex colors: base color darkened toward the bottom (fake ambient occlusion) with slight variation. */
export function shadeVertical(geometry: THREE.BufferGeometry, base: number, ao: number, variation = 0.08, seed = 0): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const baseColor = new THREE.Color(base);
  const h = Math.max(0.001, box.max.y - box.min.y);
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i);
    const t = (tmp.y - box.min.y) / h;
    const n = noise3(tmp.x * 1.7 + seed, tmp.y * 1.7, tmp.z * 1.7);
    const k = (1 - ao) + ao * Math.pow(t, 0.7);
    col.copy(baseColor).multiplyScalar(k * (1 - variation / 2 + variation * n));
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Lumpy sphere (canopy, bush, cloud puff). */
export function blob(radius: number, detail: number, bumpiness: number, seed: number, squashY = 1): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i);
    const n = noise3(tmp.x / radius * 1.6 + seed, tmp.y / radius * 1.6 + seed * 0.3, tmp.z / radius * 1.6);
    tmp.multiplyScalar(1 + (n - 0.5) * 2 * bumpiness);
    tmp.y *= squashY;
    pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Faceted rock: displaced low-detail icosahedron (flat-shaded material recommended). */
export function rock(radius: number, seed: number, squashY = 0.65): THREE.BufferGeometry {
  const g = blob(radius, 1, 0.28, seed, squashY);
  return g.toNonIndexed();
}

/** Tapered, slightly bent trunk. */
export function trunk(bottomRadius: number, topRadius: number, height: number, bend: number, segments = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(topRadius, bottomRadius, height, segments, 5);
  g.translate(0, height / 2, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / height;
    pos.setX(i, pos.getX(i) + bend * y * y);
  }
  g.computeVertexNormals();
  return g;
}

/** A long curved leaf/frond, drooping along +X (for palms and ferns; use a double-sided material). */
export function frond(length: number, width: number, droop: number, segments = 6): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(length, width, segments, 1);
  g.translate(length / 2, 0, 0);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getX(i) / length;
    // Taper to a point and curve downward.
    pos.setZ(i, pos.getZ(i) * (1 - t * 0.85));
    pos.setY(i, -droop * t * t + Math.abs(pos.getZ(i)) * 0.25);
  }
  g.computeVertexNormals();
  return g;
}
