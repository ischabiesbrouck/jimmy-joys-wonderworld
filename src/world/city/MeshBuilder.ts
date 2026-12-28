import * as THREE from 'three';

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];

const color = new THREE.Color();
const normalMatrix = new THREE.Matrix3();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();

/**
 * Accumulates non-indexed triangles (position, normal, uv, color and an
 * optional facade style) and emits one merged BufferGeometry. The city is
 * built from thousands of quads and boxes merged per sector and material.
 */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly styles: number[] = [];
  private readonly withStyle: boolean;

  constructor(withStyle = false) {
    this.withStyle = withStyle;
  }

  get empty(): boolean {
    return this.positions.length === 0;
  }

  /** Quad p0→p1→p2→p3, counter-clockwise when seen from the front. */
  quad(p0: V3, p1: V3, p2: V3, p3: V3, uv: readonly [V2, V2, V2, V2], tint: number, style = 0): void {
    a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    c.crossVectors(a, b).normalize();
    this.triangle(p0, p1, p2, uv[0], uv[1], uv[2], tint, style);
    this.triangle(p0, p2, p3, uv[0], uv[2], uv[3], tint, style);
  }

  /** Triangle with a face normal. */
  tri(p0: V3, p1: V3, p2: V3, uv: readonly [V2, V2, V2], tint: number, style = 0): void {
    a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    c.crossVectors(a, b).normalize();
    this.triangle(p0, p1, p2, uv[0], uv[1], uv[2], tint, style);
  }

  /** Axis-aligned box with world-scaled UVs (1 UV unit = `uvSize` meters). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tint: number, uvSize = 1, bottom = false): void {
    const u = (v: number): number => v / uvSize;
    const w = x1 - x0;
    const d = z1 - z0;
    const h = y1 - y0;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [[0, 0], [u(w), 0], [u(w), u(h)], [0, u(h)]], tint);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [[0, 0], [u(w), 0], [u(w), u(h)], [0, u(h)]], tint);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [[0, 0], [u(d), 0], [u(d), u(h)], [0, u(h)]], tint);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [[0, 0], [u(d), 0], [u(d), u(h)], [0, u(h)]], tint);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [[u(x0), u(z1)], [u(x1), u(z1)], [u(x1), u(z0)], [u(x0), u(z0)]], tint);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [[0, 0], [u(w), 0], [u(w), u(d)], [0, u(d)]], tint);
  }

  /** Append any Three.js geometry, transformed, in a flat tint. */
  geometry(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, tint: number, style = 0): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    normalMatrix.getNormalMatrix(matrix);
    color.setHex(tint);
    for (let i = 0; i < pos.count; i++) {
      a.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      this.positions.push(a.x, a.y, a.z);
      if (nor) b.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      else b.set(0, 1, 0);
      this.normals.push(b.x, b.y, b.z);
      this.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      this.colors.push(color.r, color.g, color.b);
      if (this.withStyle) this.styles.push(style);
    }
    if (g !== geometry) g.dispose();
    geometry.dispose();
  }

  /** Copy every triangle of another builder into this one. */
  append(other: MeshBuilder): void {
    this.positions.push(...other.positions);
    this.normals.push(...other.normals);
    this.uvs.push(...other.uvs);
    this.colors.push(...other.colors);
    if (this.withStyle) {
      if (other.withStyle) this.styles.push(...other.styles);
      else for (let i = 0; i < other.positions.length / 3; i++) this.styles.push(0);
    }
  }

  build(): THREE.BufferGeometry | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.withStyle) g.setAttribute('aStyle', new THREE.Float32BufferAttribute(this.styles, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  private triangle(p0: V3, p1: V3, p2: V3, t0: V2, t1: V2, t2: V2, tint: number, style: number): void {
    color.setHex(tint);
    for (const [p, t] of [[p0, t0], [p1, t1], [p2, t2]] as const) {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(c.x, c.y, c.z);
      this.uvs.push(t[0], t[1]);
      this.colors.push(color.r, color.g, color.b);
      if (this.withStyle) this.styles.push(style);
    }
  }
}
