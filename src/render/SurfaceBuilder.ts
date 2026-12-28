import * as THREE from 'three';

/** Points in rows and columns turned into a smooth surface; `closed` joins the last column to the first. */
export class SurfaceBuilder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];

  grid(rows: number, cols: number, closed: boolean, at: (r: number, c: number, out: THREE.Vector3, color: THREE.Color) => void, uvAt?: (r: number, c: number) => [number, number]): void {
    const base = this.pos.length / 3;
    const stride = closed ? cols : cols + 1;
    const p = new THREE.Vector3();
    const k = new THREE.Color();
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c < stride; c++) {
        k.setRGB(1, 1, 1);
        at(r / rows, c / cols, p, k);
        this.pos.push(p.x, p.y, p.z);
        this.col.push(k.r, k.g, k.b);
        const [u, v] = uvAt ? uvAt(r / rows, c / cols) : [c / cols, r / rows];
        this.uv.push(u, v);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = base + r * stride + c;
        const b = base + r * stride + ((c + 1) % stride);
        this.idx.push(a, a + stride, b, b, a + stride, b + stride);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}
