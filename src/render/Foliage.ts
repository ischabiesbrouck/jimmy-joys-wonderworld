import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import { Random } from '../core/Random';
import { addSnow } from './SnowCover';

/**
 * Leaves and bark. Foliage is drawn as twigs on small bent sheets: one drawn atlas (leafy twigs, birch twigs, a fir
 * branch, a palm frond, a closed wall of leaves), tinted per vertex. The leaf shader lets sunlight shine through,
 * keeps far trees as full as near ones, and gives every tree its own shade of green.
 */

const ATLAS = 1024;
type LeafCell = readonly [x: number, y: number, w: number, h: number];
export const LEAF = {
  broad: [0, 0, 512, 512],
  small: [512, 0, 512, 512],
  fir: [0, 512, 512, 512],
  frond: [512, 512, 256, 512],
  dense: [768, 512, 256, 256],
} as const satisfies Record<string, LeafCell>;

/** Vegetation sways this much per metre of height. */
export const WIND = 0.022;

function drawLeaves(): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  const rng = new Random(77);
  if (c) {
    /** One leaf from its stalk at (x, y) in direction `a`. `tone` 0 dark … 1 light. */
    const leaf = (x: number, y: number, a: number, len: number, wide: number, tone: number): void => {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      const l = 34 + tone * 44;
      const hue = 72 + rng.range(-9, 12);
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(len * 0.25, -wide, len * 0.7, -wide * 0.8, len, 0);
      c.bezierCurveTo(len * 0.7, wide * 0.8, len * 0.25, wide, 0, 0);
      c.fillStyle = `hsl(${hue}, 24%, ${l}%)`;
      c.fill();
      // One half catches the light; the midrib and side veins are paler.
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(len * 0.25, -wide, len * 0.7, -wide * 0.8, len, 0);
      c.fillStyle = `hsla(${hue - 6}, 26%, ${Math.min(94, l + 9)}%, 0.75)`;
      c.fill();
      c.strokeStyle = `hsla(${hue - 12}, 28%, ${Math.min(96, l + 18)}%, 0.8)`;
      c.lineWidth = Math.max(0.8, wide * 0.1);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(len * 0.95, 0);
      for (let k = 1; k < 4; k++) {
        const at = (len * k) / 4.4;
        c.moveTo(at, 0);
        c.lineTo(at + len * 0.14, -wide * 0.5);
        c.moveTo(at, 0);
        c.lineTo(at + len * 0.14, wide * 0.5);
      }
      c.stroke();
      c.restore();
    };
    const inCell = ([x, y, w, h]: LeafCell, draw: () => void): void => {
      c.save();
      c.beginPath();
      c.rect(x + 6, y + 6, w - 12, h - 12);
      c.clip();
      c.translate(x, y);
      draw();
      c.restore();
    };
    const stalk = (x0: number, y0: number, x1: number, y1: number, width: number): void => {
      c.strokeStyle = 'hsl(38, 22%, 38%)';
      c.lineWidth = width;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
      c.stroke();
    };
    /**
     * Forked twigs reaching unevenly from the bottom middle, with loose leaves and air between them; dark leaves
     * first, light ones on top.
     */
    const spray = (twigs: number, len: number, wide: number, gap: number, hang: number): void => {
      const lines: Array<[number, number, number, number]> = [];
      for (let i = 0; i < twigs; i++) {
        const a = -Math.PI / 2 + ((i + 0.5) / twigs - 0.5) * 2.5 + rng.range(-0.16, 0.16);
        const r = rng.range(150, 236);
        const [x, y] = [256 + Math.cos(a) * r, 330 + Math.sin(a) * r * 1.22];
        lines.push([256, 372, x, y]);
        for (const s of [-1, 1]) {
          const from = rng.range(0.35, 0.65);
          const b = a + s * rng.range(0.5, 0.9);
          const l = rng.range(60, 105);
          const [fx, fy] = [256 + (x - 256) * from, 372 + (y - 372) * from];
          lines.push([fx, fy, fx + Math.cos(b) * l, fy + Math.sin(b) * l]);
        }
      }
      stalk(256, 506, 256, 372, 6);
      for (const [a, b, x, y] of lines) stalk(a, b, x, y, 3);
      for (let layer = 0; layer < 2; layer++) {
        for (const [a, b, x, y] of lines) {
          const dir = Math.atan2(y - b, x - a);
          const n = Math.max(2, Math.round(Math.hypot(x - a, y - b) / gap));
          for (let k = 0; k < n; k++) {
            const t = (k + 0.6 + layer * 0.4) / n;
            const s = (k + layer) % 2 ? 1 : -1;
            const turn = dir + s * rng.range(0.4, 1.2) + hang * (Math.PI / 2 - dir) * 0.5;
            leaf(a + (x - a) * t, b + (y - b) * t, turn, len * rng.range(0.7, 1.15), wide * rng.range(0.8, 1.15), layer * 0.4 + rng.range(0, 0.5));
          }
          leaf(x, y, dir + rng.range(-0.3, 0.3), len, wide, 0.8);
        }
      }
    };
    inCell(LEAF.broad, () => spray(7, 50, 14.5, 25, 0));
    inCell(LEAF.small, () => spray(8, 33, 12, 19, 0.35));
    // A fir branch seen from above: side twigs in pairs, needles along all of them.
    inCell(LEAF.fir, () => {
      const needles = (x0: number, y0: number, x1: number, y1: number, len: number): void => {
        stalk(x0, y0, x1, y1, 4);
        const dir = Math.atan2(y1 - y0, x1 - x0);
        const n = Math.hypot(x1 - x0, y1 - y0) / 3.2;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          for (const s of [-1, 1]) {
            const a = dir + s * rng.range(0.5, 1.05);
            const l = len * (1 - t * 0.35) * rng.range(0.8, 1.15);
            c.strokeStyle = `hsl(${rng.range(76, 104)}, 20%, ${rng.range(36, 78)}%)`;
            c.lineWidth = rng.range(2.2, 3.4);
            c.beginPath();
            c.moveTo(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
            c.lineTo(x0 + (x1 - x0) * t + Math.cos(a) * l, y0 + (y1 - y0) * t + Math.sin(a) * l);
            c.stroke();
          }
        }
      };
      for (let k = 0; k < 9; k++) {
        const y = 470 - k * 48;
        const reach = (k === 0 ? 0.6 : 1 - k * 0.095) * 235;
        for (const s of [-1, 1]) needles(256, y, 256 + s * reach, y - reach * 0.55, 26);
      }
      needles(256, 506, 256, 30, 28);
    });
    // A palm frond: long leaflets from the rib, shorter toward the tip.
    inCell(LEAF.frond, () => {
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < 40; k++) {
          const t = k / 39;
          const y = 500 - t * 455;
          const reach = 124 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.8)) ** 0.7;
          for (const s of [-1, 1]) {
            const a = s > 0 ? -0.62 - t * 0.5 : Math.PI + 0.62 + t * 0.5;
            leaf(128, y + pass * 5, a + rng.range(-0.06, 0.06), reach, 6.5, pass * 0.45 + rng.range(0, 0.35));
          }
        }
      }
      stalk(128, 508, 128, 40, 6);
    });
    // Leaves all over, no gaps: the shady inside of a crown.
    const [dx, dy, dw, dh] = LEAF.dense;
    c.fillStyle = 'hsl(80, 20%, 26%)';
    c.fillRect(dx, dy, dw, dh);
    c.save();
    c.beginPath();
    c.rect(dx, dy, dw, dh);
    c.clip();
    for (let i = 0; i < 520; i++) leaf(dx + rng.range(-20, dw), dy + rng.range(-10, dh), rng.range(0, 6.28), rng.range(26, 44), rng.range(9, 14), (i / 520) * 0.6 + rng.range(0, 0.3));
    c.restore();
  }
  // Clear pixels take a leaf colour, so shrinking the picture leaves no dark rims.
  const data = c?.getImageData(0, 0, ATLAS, ATLAS).data ?? new Uint8ClampedArray(ATLAS * ATLAS * 4);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 24) {
      data[i] = 146;
      data[i + 1] = 152;
      data[i + 2] = 112;
    }
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), ATLAS, ATLAS, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** Leaf sheets (uv from `sheet`, tint in the vertex colour). */
export function leafMaterial(a: AssetRegistry): THREE.MeshStandardMaterial {
  return a.custom('leaves', () => {
    const m = new THREE.MeshStandardMaterial({ map: drawLeaves(), vertexColors: true, roughness: 0.72, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true });
    a.addWind(m, WIND, 'leaves-v1', (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          vec2 treeAt = vec2(0.0);
          #ifdef USE_INSTANCING
            treeAt = instanceMatrix[3].xz;
          #endif
          vShade = fract(sin(dot(floor(treeAt * 4.0), vec2(12.9898, 78.233))) * 43758.5453);
          // Twigs tremble, each in its own time.
          float twig = dot(position, vec3(3.1, 2.3, 2.7)) + vShade * 6.0;
          transformed += normal * sin(uWindTime * 3.1 + twig) * 0.022;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace(
          '#include <map_fragment>',
          /* glsl */ `#include <map_fragment>
          // Small mip levels average leaves with gaps: raise the cover again, or far trees turn bare.
          vec2 leafPx = vMapUv * ${ATLAS}.0;
          float leafMip = 0.5 * log2(max(max(dot(dFdx(leafPx), dFdx(leafPx)), dot(dFdy(leafPx), dFdy(leafPx))), 1.0));
          diffuseColor.a *= 1.0 + leafMip * 0.24;
          diffuseColor.rgb *= mix(vec3(0.84, 0.93, 0.92), vec3(1.16, 1.07, 0.9), vShade);`,
        )
        // A leaf sheet is lit as part of the round crown, whichever side of the sheet you see.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;')
        .replace(
          '#include <lights_physical_pars_fragment>',
          /* glsl */ `#include <lights_physical_pars_fragment>
          void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
            RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
            float behind = saturate(dot(geometryNormal, -directLight.direction) + 0.35) * 0.32;
            float toward = pow(saturate(dot(geometryViewDir, -directLight.direction)), 4.0) * 0.42;
            reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(material.diffuseColor * vec3(1.15, 1.2, 0.45)) * (behind + toward);
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Leaf`,
        );
    });
    addSnow(m, { amount: 0.85, key: 'leaves' });
    m.userData.noAO = true;
    return m;
  });
}

// ---- bark ----------------------------------------------------------------------------------------------------------

export type BarkKind = 'oak' | 'birch' | 'palm';

/** Smooth noise that repeats after (px, py) cells. */
function tileNoise(x: number, y: number, px: number, py: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const h = (i: number, j: number): number => {
    const s = Math.sin((((i % px) + px) % px) * 127.1 + (((j % py) + py) % py) * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi));
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}

const smoothstep = THREE.MathUtils.smoothstep;

/** Height (relief) and brightness of the bark at (u, v), both repeating. */
function barkAt(kind: BarkKind, u: number, v: number): [height: number, light: number] {
  const fine = tileNoise(u * 48, v * 48, 48, 48);
  if (kind === 'birch') {
    const mark = smoothstep(tileNoise(u * 6, v * 34, 6, 34) * 0.7 + tileNoise(u * 14, v * 60, 14, 60) * 0.3, 0.64, 0.72);
    const patch = smoothstep(tileNoise(u * 4 + 9, v * 5, 4, 5), 0.74, 0.86);
    const dark = Math.max(mark * 0.8, patch);
    return [0.6 - dark * 0.4 + fine * 0.08, 0.98 - dark * 0.78 - fine * 0.08];
  }
  if (kind === 'palm') {
    const ring = v * 6 + tileNoise(u * 6, v * 6, 6, 6) * 0.35;
    const f = ring - Math.floor(ring);
    const edge = smoothstep(f, 0, 0.16) * (1 - f * 0.45);
    const fibre = tileNoise(u * 40, v * 8, 40, 8);
    return [edge * 0.8 + fibre * 0.2, 0.42 + edge * 0.45 + fibre * 0.13];
  }
  // Oak and pine: long plates between deep cracks.
  const warp = tileNoise(u * 5, v * 6, 5, 6) * 1.6;
  const a = Math.abs(tileNoise(u * 11 + warp, v * 4, 11, 4) * 2 - 1);
  const b = Math.abs(tileNoise(u * 20, v * 9 + warp, 20, 9) * 2 - 1);
  const plate = smoothstep(a, 0.04, 0.42) * 0.7 + smoothstep(b, 0.02, 0.5) * 0.3;
  return [plate * 0.85 + fine * 0.15, 0.36 + plate * 0.5 + fine * 0.16];
}

export function barkMaterial(a: AssetRegistry, kind: BarkKind = 'oak'): THREE.MeshStandardMaterial {
  return a.custom(`bark|${kind}`, () => {
    const S = 256;
    const height = new Float32Array(S * S);
    const color = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const [h, l] = barkAt(kind, x / S, y / S);
        const i = y * S + x;
        height[i] = h;
        color.set([l * 255, l * 252, l * 246, 255], i * 4);
      }
    }
    const normal = new Uint8Array(S * S * 4);
    const depth = kind === 'birch' ? 1.6 : 4;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const at = (i: number, j: number): number => height[((j + S) % S) * S + ((i + S) % S)]!;
        const nx = (at(x - 1, y) - at(x + 1, y)) * depth;
        const ny = (at(x, y - 1) - at(x, y + 1)) * depth;
        const n = 1 / Math.hypot(nx, ny, 1);
        normal.set([(nx * n * 0.5 + 0.5) * 255, (ny * n * 0.5 + 0.5) * 255, (n * 0.5 + 0.5) * 255, 255], (y * S + x) * 4);
      }
    }
    const texture = (data: Uint8Array, srgb: boolean): THREE.DataTexture => {
      const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.anisotropy = 4;
      t.needsUpdate = true;
      return t;
    };
    const m = new THREE.MeshStandardMaterial({ map: texture(color, true), normalMap: texture(normal, false), vertexColors: true, roughness: 0.92 });
    a.addWind(m, WIND);
    return m;
  });
}

// ---- shapes --------------------------------------------------------------------------------------------------------

type V = THREE.Vector3;

/** Leaf sheets being collected into one geometry. */
export class LeafSheets {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly c = new THREE.Color();
  private readonly n = new THREE.Vector3();

  /**
   * A sheet of `nu` × `nv` pieces showing `cell`: `shape(s, t)` gives the point for s across (−1 … 1) and t from the
   * twig's foot (0) to its tip (1); `normal` and `tint` look at that point.
   */
  sheet(cell: LeafCell, nu: number, nv: number, shape: (s: number, t: number) => V, normal: (p: V, out: V) => V, tint: (p: V, out: THREE.Color) => THREE.Color): void {
    const corner = (i: number, j: number): void => {
      const s = i / nu;
      const t = j / nv;
      const p = shape(s * 2 - 1, t);
      this.pos.push(p.x, p.y, p.z);
      const n = normal(p, this.n).normalize();
      this.nor.push(n.x, n.y, n.z);
      this.uv.push((cell[0] + s * cell[2]) / ATLAS, (cell[1] + (1 - t) * cell[3]) / ATLAS);
      const c = tint(p, this.c);
      this.col.push(c.r, c.g, c.b);
    };
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        corner(i, j);
        corner(i + 1, j);
        corner(i + 1, j + 1);
        corner(i, j);
        corner(i + 1, j + 1);
        corner(i, j + 1);
      }
    }
  }

  /** Cover a solid shape in closed foliage (the shady core of a crown). */
  solid(g: THREE.BufferGeometry, at: V, tint: (p: V, out: THREE.Color) => THREE.Color): void {
    const flat = g.index ? g.toNonIndexed() : g;
    const pos = flat.getAttribute('position');
    const nor = flat.getAttribute('normal');
    const [x, y, w, h] = LEAF.dense;
    const pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
    const [mid, u, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < pos.count; i += 3) {
      pts.forEach((p, k) => p.fromBufferAttribute(pos, i + k));
      // Every face takes its own patch of leaves, about life size.
      mid.copy(pts[0]).add(pts[1]).add(pts[2]).divideScalar(3);
      u.copy(pts[1]).sub(pts[0]).normalize();
      v.copy(pts[2]).sub(pts[0]).cross(u).cross(u).normalize();
      pts.forEach((p, k) => {
        const at2 = (axis: V): number => THREE.MathUtils.clamp(0.5 + p.clone().sub(mid).dot(axis) * 0.8, 0.03, 0.97);
        this.uv.push((x + at2(u) * w) / ATLAS, (y + at2(v) * h) / ATLAS);
        this.nor.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k));
      });
      for (const p of pts) {
        p.add(at);
        this.pos.push(p.x, p.y, p.z);
        const c = tint(p, this.c);
        this.col.push(c.r, c.g, c.b);
      }
    }
    if (flat !== g) flat.dispose();
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/**
 * A trunk or bough through `path` ([x, y, z, radius] from foot to tip) with bark all round. `flare` widens the foot
 * into roots.
 */
export function bough(path: ReadonlyArray<readonly [number, number, number, number]>, color: number, sides: number, rings: number, flare = 0): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const length = line.getLength();
  const around = Math.max(1, Math.round(path[0]![3] * 9));
  const g = new THREE.PlaneGeometry(1, 1, sides, rings);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const colors = new Float32Array(pos.count * 3);
  const base = new THREE.Color(color);
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const u = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const v = uv.getY(i);
    const a = uv.getX(i) * Math.PI * 2;
    line.getPoint(v, p);
    line.getTangent(v, t);
    const k = v * (path.length - 1);
    const lo = Math.min(path.length - 2, Math.floor(k));
    let r = path[lo]![3] + (path[lo + 1]![3] - path[lo]![3]) * (k - lo);
    const foot = flare * Math.exp(-v * length * 3.2);
    r *= 1 + foot * (0.65 + 0.35 * Math.cos(a * 5 + 1));
    u.set(0, 0, 1).cross(t).normalize();
    w.copy(t).cross(u).normalize();
    p.addScaledVector(u, Math.cos(a) * r).addScaledVector(w, -Math.sin(a) * r);
    pos.setXYZ(i, p.x, p.y, p.z);
    uv.setXY(i, uv.getX(i) * around, v * length * 0.75);
    // Dirt at the foot, shade under the crown.
    const shade = 0.72 + 0.28 * Math.min(1, v * length * 1.6);
    colors.set([base.r * shade, base.g * shade, base.b * shade], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  // Close the seam in the shading.
  const nor = g.getAttribute('normal');
  for (let j = 0; j <= rings; j++) {
    const a = j * (sides + 1);
    const b = a + sides;
    t.set(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, t.x, t.y, t.z);
    nor.setXYZ(b, t.x, t.y, t.z);
  }
  return g;
}
