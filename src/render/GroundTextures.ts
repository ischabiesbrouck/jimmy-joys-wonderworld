import * as THREE from 'three';
import { Random } from '../core/Random';
import { tileNoise } from './ProceduralTextures';

/**
 * Everything you walk on in town, drawn once at the start: paving slabs, clinker bricks, gravel, and one sheet with
 * the street's stone and iron (kerbs, gutters, drains, manhole covers, tactile slabs). Each comes as colour, normal
 * and surface (green: roughness, blue: metal) made from the same heights, so joints, studs and slots catch the light.
 */

const SIZE = 1024;
const N = SIZE * SIZE;

export interface Ground {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  /** Green roughness, blue metalness. */
  surface: THREE.DataTexture;
}

export function disposeGround(g: Ground): void {
  g.map.dispose();
  g.normalMap.dispose();
  g.surface.dispose();
}

/** The same three noises serve every texture. */
let shared: { speck: Float32Array; mid: Float32Array; cloud: Float32Array } | null = null;
const noises = (): NonNullable<typeof shared> => (shared ??= { speck: tileNoise(SIZE, 330, 1, 71), mid: tileNoise(SIZE, 48, 2, 73), cloud: tileNoise(SIZE, 7, 3, 72) });

class Plate {
  readonly rgb = new Uint8Array(N * 4);
  readonly height = new Float32Array(N);
  readonly surface = new Uint8Array(N * 4);

  put(i: number, r: number, g: number, b: number, height: number, rough: number, metal = 0): void {
    const o = i * 4;
    this.rgb[o] = r < 0 ? 0 : r > 255 ? 255 : r;
    this.rgb[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    this.rgb[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    this.rgb[o + 3] = 255;
    this.height[i] = height;
    this.surface[o + 1] = rough * 255;
    this.surface[o + 2] = metal * 255;
    this.surface[o + 3] = 255;
  }

  bake(relief: number, repeat = true): Ground {
    const normal = new Uint8Array(N * 4);
    const h = this.height;
    const mask = SIZE - 1;
    for (let y = 0; y < SIZE; y++) {
      const up = ((y - 1) & mask) * SIZE;
      const down = ((y + 1) & mask) * SIZE;
      for (let x = 0; x < SIZE; x++) {
        const dx = (h[y * SIZE + ((x + 1) & mask)]! - h[y * SIZE + ((x - 1) & mask)]!) * relief;
        const dy = (h[down + x]! - h[up + x]!) * relief;
        const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
        const o = (y * SIZE + x) * 4;
        normal[o] = (-dx * inv * 0.5 + 0.5) * 255;
        normal[o + 1] = (-dy * inv * 0.5 + 0.5) * 255;
        normal[o + 2] = (inv * 0.5 + 0.5) * 255;
        normal[o + 3] = 255;
      }
    }
    const texture = (data: Uint8Array, srgb: boolean): THREE.DataTexture => {
      const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    return { map: texture(this.rgb, true), normalMap: texture(normal, false), surface: texture(this.surface, false) };
  }
}

// ---- laid stones ----------------------------------------------------------------------------------------------------

interface Stone {
  /** Colour (0..255) and how much it leans. */
  r: number;
  g: number;
  b: number;
  leanX: number;
  leanY: number;
  /** Broken corner: which one (−1 none) and how big (px). */
  chip: number;
  chipSize: number;
  stain: number;
}

interface Laid {
  stones: Stone[];
  /** Fills `out` with stone id, place in the stone (px) and its size (px). */
  find(x: number, y: number, out: { id: number; u: number; v: number; w: number; h: number }): void;
  joint: number;
  bevel: number;
  speckle: number;
  rough: number;
}

function lay(o: Laid): Ground {
  const { speck, mid, cloud } = noises();
  const plate = new Plate();
  const at = { id: 0, u: 0, v: 0, w: 1, h: 1 };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      o.find(x, y, at);
      const s = o.stones[at.id]!;
      const [sp, md, cl] = [speck[i]!, mid[i]!, cloud[i]!];
      // Joints wander a little, and corners are rounded or broken off.
      const [ex, ey] = [Math.min(at.u, at.w - at.u), Math.min(at.v, at.h - at.v)];
      let edge = Math.min(ex, ey) + (md - 0.5) * 2.4;
      const round = o.bevel;
      if (ex < round && ey < round) edge = Math.min(edge, round - Math.hypot(round - ex, round - ey));
      if (s.chip >= 0) {
        const cx = s.chip & 1 ? at.w - at.u : at.u;
        const cy = s.chip & 2 ? at.h - at.v : at.v;
        edge = Math.min(edge, cx + cy - s.chipSize + (md - 0.5) * 14);
      }
      if (edge < o.joint) {
        // Sand, dirt, and moss where it stays damp.
        const moss = Math.max(0, Math.min(1, (cl - 0.52) * 7)) * (0.4 + md * 0.6);
        const v = 84 + sp * 46;
        plate.put(i, v * (1 - 0.32 * moss), v * (0.95 + 0.06 * moss), v * (0.84 - 0.36 * moss), moss * 0.35 + sp * 0.12, 1);
        continue;
      }
      const rise = Math.min(1, (edge - o.joint) / o.bevel);
      const grain = (sp - 0.5) * o.speckle + (md - 0.5) * o.speckle * 0.5;
      // Dirt gathers along the rim; what's walked on most is a shade lighter.
      let k = 1 + grain - (1 - rise) * 0.16 + (cl - 0.5) * 0.16;
      k *= 1 - s.stain * Math.max(0, Math.min(1, (md + cl - 0.85) * 4));
      const height = Math.sqrt(rise) + (at.u / at.w - 0.5) * s.leanX + (at.v / at.h - 0.5) * s.leanY + grain * 0.35;
      plate.put(i, s.r * k, s.g * k, s.b * k, height, o.rough + (sp - 0.5) * 0.2 + (1 - rise) * 0.1);
    }
  }
  return plate.bake(1.6);
}

/** Grey 30 × 30 cm slabs in half-brick bond. The texture covers 3 × 3 m. */
export function paverGround(): Ground {
  const n = 10;
  const step = SIZE / n;
  const rng = new Random(4242);
  const stones: Stone[] = [];
  for (let k = 0; k < n * n; k++) {
    const v = 176 + rng.range(-15, 13) - (rng.chance(0.08) ? 22 : 0);
    const warm = rng.range(-0.02, 0.035);
    stones.push({
      r: v * (1 + warm), g: v * (1 + warm * 0.3), b: v * (0.965 - warm), leanX: rng.range(-1, 1) ** 3 * 1.6, leanY: rng.range(-1, 1) ** 3 * 1.6,
      chip: rng.chance(0.07) ? rng.int(0, 3) : -1, chipSize: rng.range(9, 26), stain: rng.chance(0.2) ? rng.range(0.1, 0.34) : 0,
    });
  }
  return lay({
    stones, joint: 2.6, bevel: 5, speckle: 0.2, rough: 0.86,
    find: (x, y, out) => {
      const row = Math.min(n - 1, Math.floor(y / step));
      const sx = (x + (row & 1 ? step / 2 : 0)) % SIZE;
      const col = Math.min(n - 1, Math.floor(sx / step));
      out.id = row * n + col;
      out.u = sx - col * step;
      out.v = y - row * step;
      out.w = out.h = step;
    },
  });
}

/** Clinker bricks (20 × 10 cm) in herringbone, brown to purple. The texture covers 2 × 2 m. */
export function clinkerGround(): Ground {
  const n = 20;
  const cell = SIZE / n;
  const rng = new Random(77);
  const kiln = [[126, 84, 70], [108, 72, 62], [140, 98, 78], [92, 68, 64], [118, 88, 78], [146, 106, 88]] as const;
  const stones: Stone[] = [];
  for (let k = 0; k < n * n; k++) {
    const c = kiln[rng.int(0, kiln.length - 1)]!;
    const v = rng.range(0.88, 1.1);
    stones.push({ r: c[0] * v, g: c[1] * v, b: c[2] * v, leanX: rng.range(-0.8, 0.8), leanY: rng.range(-0.8, 0.8), chip: rng.chance(0.05) ? rng.int(0, 3) : -1, chipSize: rng.range(6, 14), stain: rng.chance(0.15) ? 0.3 : 0 });
  }
  return lay({
    stones, joint: 2.2, bevel: 6, speckle: 0.24, rough: 0.8,
    find: (x, y, out) => {
      const i = Math.min(n - 1, Math.floor(x / cell));
      const j = Math.min(n - 1, Math.floor(y / cell));
      const [fx, fy] = [x - i * cell, y - j * cell];
      // Which half of a lying or a standing brick this is, going up the diagonal.
      const m = (((i - j) % 4) + 4) % 4;
      const lying = m < 2;
      const [si, sj] = [m === 1 ? (i + n - 1) % n : i, m === 2 ? (j + n - 1) % n : j];
      out.id = sj * n + si;
      out.u = fx + (m === 1 ? cell : 0);
      out.v = fy + (m === 2 ? cell : 0);
      out.w = lying ? cell * 2 : cell;
      out.h = lying ? cell : cell * 2;
    },
  });
}

/** Rolled gravel: small stones in sand, nearly white so the tint decides (paths, play floors, soil). Covers 2 × 2 m. */
export function gravelGround(): Ground {
  const { speck, mid, cloud } = noises();
  const n = 128;
  const cell = SIZE / n;
  const rng = new Random(909);
  const count = n * n;
  const [px, py, pr, pv] = [new Float32Array(count), new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  for (let k = 0; k < count; k++) {
    px[k] = rng.range(0.12, 0.88);
    py[k] = rng.range(0.12, 0.88);
    pr[k] = rng.range(0.3, 0.78);
    pv[k] = rng.range(0.74, 1.12);
  }
  const plate = new Plate();
  for (let y = 0; y < SIZE; y++) {
    const cy = y / cell;
    const j = Math.floor(cy);
    for (let x = 0; x < SIZE; x++) {
      const cx = x / cell;
      const i = Math.floor(cx);
      let best = 9;
      let who = 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const k = (((j + dj) & (n - 1)) * n + ((i + di) & (n - 1))) | 0;
          const [ax, ay] = [i + di + px[k]! - cx, j + dj + py[k]! - cy];
          const d = Math.sqrt(ax * ax + ay * ay) / pr[k]!;
          if (d < best) [best, who] = [d, k];
        }
      }
      const o = y * SIZE + x;
      const dome = Math.max(0, 1 - best * best);
      const sand = 0.7 + (speck[o]! - 0.5) * 0.3;
      const v = 214 * (dome > 0 ? pv[who]! * (0.84 + 0.16 * dome) : sand) * (1 + (cloud[o]! - 0.5) * 0.3 + (mid[o]! - 0.5) * 0.12);
      plate.put(o, v, v * 0.985, v * 0.955, Math.sqrt(dome) * 0.8 + speck[o]! * 0.12, 0.92);
    }
  }
  return plate.bake(1.3);
}

// ---- stone and iron -------------------------------------------------------------------------------------------------

/** Places on the street sheet (px from the top left; v runs down). */
export const STREET = {
  /** Two metres of kerb: top, worn edge, and the side facing the road. */
  kerb: (i: number) => ({ x: 0, y: (i & 3) * 64, w: 1024, top: 32, edge: 40, h: 64 }),
  /** Two metres of gutter, kerb side first. */
  gutter: (i: number) => ({ x: 0, y: 256 + (i & 1) * 128, w: 1024, h: 128 }),
  drain: { x: 0, y: 512, w: 256, h: 256 },
  manhole: { x: 256, y: 512, w: 256, h: 256 },
  hatch: { x: 512, y: 512, w: 256, h: 256 },
  tactile: { x: 768, y: 512, w: 256, h: 256 },
} as const;

export function streetGround(): Ground {
  const { speck, mid, cloud } = noises();
  const make = (): CanvasRenderingContext2D => {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    return ctx;
  };
  // Colour, height (grey), and surface (green roughness, blue metal, red: how grainy).
  const [col, hei, sur] = [make(), make(), make()];
  const paint = (colour: string | null, height: number | null, surface: string | null, draw: (c: CanvasRenderingContext2D) => void): void => {
    for (const [ctx, style] of [[col, colour], [hei, height === null ? null : `rgb(${height},${height},${height})`], [sur, surface]] as const) {
      if (style === null) continue;
      ctx.fillStyle = ctx.strokeStyle = style;
      draw(ctx);
    }
  };
  const box = (x: number, y: number, w: number, h: number) => (c: CanvasRenderingContext2D): void => c.fillRect(x, y, w, h);
  const GRANITE = 'rgb(255,196,0)';
  const CONCRETE = 'rgb(120,225,0)';
  const IRON = 'rgb(60,130,190)';
  const DARK = 'rgb(0,255,0)';

  // Kerbs: granite, a stone a metre, the edge worn smooth.
  const shades = ['#a3a19c', '#9a9994', '#aba89f', '#94938f'];
  for (let r = 0; r < 4; r++) {
    const y = r * 64;
    for (const s of [0, 1]) {
      paint(shades[(r + s * 2 + s) & 3]!, 190, GRANITE, box(s * 512, y, 512, 64));
      paint('#4c473f', 90, DARK, box(s * 512 - 2, y, 5, 64));
    }
    paint(null, null, 'rgb(150,150,0)', box(0, y + 29, 1024, 12));
    paint('rgba(40,36,30,0.35)', null, null, box(0, y + 54, 1024, 10));
  }
  // Gutters: concrete stones half a metre long, dirty along the kerb.
  for (let r = 0; r < 2; r++) {
    const y = 256 + r * 128;
    paint('#8d8b85', 180, CONCRETE, box(0, y, 1024, 128));
    for (let k = 0; k < 24; k++) paint(null, 130 + k * 2, null, box(0, y + k * 2, 1024, 2));
    for (let k = 0; k < 4; k++) paint('#3e3a34', 80, DARK, box(k * 256 - 2, y, 4, 128));
    paint('#4a463e', 90, DARK, box(0, y + 122, 1024, 6));
    for (let k = 0; k < 16; k++) paint(`rgba(38,34,28,${0.5 - k * 0.03})`, null, null, box(0, y + k * 2, 1024, 2));
  }
  // The drain: a frame round slots you can see nothing in.
  {
    const { x, y } = STREET.drain;
    paint('#4f5254', 150, IRON, box(x, y, 256, 256));
    paint('#2b2d2e', 90, IRON, box(x + 12, y + 12, 232, 232));
    paint('#5a5d5f', 175, IRON, box(x + 18, y + 18, 220, 220));
    for (let k = 0; k < 8; k++) paint('#08090a', 0, DARK, box(x + 32 + k * 25, y + 32, 13, 88));
    for (let k = 0; k < 8; k++) paint('#08090a', 0, DARK, box(x + 32 + k * 25, y + 136, 13, 88));
  }
  // A manhole cover: a ring of concrete, the iron rim, and raised blocks round the town's name.
  {
    const [cx, cy] = [STREET.manhole.x + 128, STREET.manhole.y + 128];
    const disc = (r: number) => (c: CanvasRenderingContext2D): void => {
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();
    };
    paint('#7f7d77', 150, CONCRETE, box(256, 512, 256, 256));
    paint('#4a4d4f', 160, IRON, disc(122));
    paint('#151617', 60, DARK, disc(107));
    paint('#54575a', 140, IRON, disc(103));
    for (let ring = 0; ring < 3; ring++) {
      const r = 92 - ring * 16;
      const n = 28 - ring * 5;
      for (let k = 0; k < n; k++) {
        paint('#6b6f72', 205, IRON, (c) => {
          c.save();
          c.translate(cx, cy);
          c.rotate(((k + ring * 0.5) / n) * Math.PI * 2);
          c.fillRect(r - 5, -5, 10, 10);
          c.restore();
        });
      }
    }
    paint('#54575a', 140, IRON, box(cx - 78, cy - 20, 156, 40));
    paint('#7a7e81', 215, IRON, (c) => {
      c.font = 'bold 25px "Arial Narrow", Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('WONDER CITY', cx, cy + 1, 150);
    });
    for (const s of [-1, 1]) paint('#0b0c0d', 10, DARK, box(cx - 12, cy + s * 34 - 4, 24, 8));
  }
  // A square hatch for cables: two leaves with bars pressed into them.
  {
    const { x, y } = STREET.hatch;
    paint('#45484a', 150, IRON, box(x, y, 256, 256));
    for (const s of [0, 1]) {
      paint('#101112', 50, DARK, box(x + 12, y + 12 + s * 118, 232, 114));
      paint('#5b5f61', 150, IRON, box(x + 16, y + 16 + s * 118, 224, 106));
      for (let k = 0; k < 12; k++) {
        for (let j = 0; j < 5; j++) {
          paint('#73777a', 210, IRON, (c) => {
            c.save();
            c.translate(x + 32 + k * 17.5, y + 32 + s * 118 + j * 18.5);
            c.rotate((k + j) & 1 ? 0.785 : -0.785);
            c.fillRect(-7, -2, 14, 4);
            c.restore();
          });
        }
      }
      paint('#0b0c0d', 10, DARK, box(x + 118, y + 104 + s * 40, 20, 8));
    }
  }
  // Slabs with studs, felt through your shoes before a crossing.
  {
    const { x, y } = STREET.tactile;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      paint('#5a564d', 90, DARK, box(x + i * 128, y + j * 128, 128, 128));
      paint('#d8d3c4', 140, CONCRETE, box(x + i * 128 + 2, y + j * 128 + 2, 124, 124));
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) {
          for (const [r, h, c0] of [[11, 120, '#8f897a'], [9, 190, '#d2ccbc'], [7, 240, '#f0ecdf']] as const) {
            paint(c0, h, null, (c) => {
              c.beginPath();
              c.arc(x + i * 128 + 19 + a * 30, y + j * 128 + 19 + b * 30, r, 0, Math.PI * 2);
              c.fill();
            });
          }
        }
      }
    }
  }

  const [cd, hd, sd] = [col, hei, sur].map((c) => c.getImageData(0, 0, SIZE, SIZE).data) as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
  const plate = new Plate();
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    const grain = sd[o]! / 255;
    const [sp, md, cl] = [speck[i]!, mid[i]!, cloud[i]!];
    // Granite: black mica and pale quartz.
    const mica = grain > 0.5 ? (sp > 0.72 ? -0.34 : sp < 0.24 ? 0.2 : 0) * grain : 0;
    const k = 1 + (sp - 0.5) * 0.3 * (0.35 + grain) + mica + (md - 0.5) * 0.18 + (cl - 0.5) * 0.2;
    // Rust, where the iron is not walked bare.
    const rust = sd[o + 2]! > 60 ? Math.max(0, Math.min(1, (md + cl - 1.02) * 3)) * 0.55 : 0;
    plate.put(i, cd[o]! * k * (1 + rust * 0.45), cd[o + 1]! * k * (1 - rust * 0.05), cd[o + 2]! * k * (1 - rust * 0.45), (hd[o]! / 255) * 1.6 + (sp - 0.5) * 0.12 * (0.4 + grain), Math.min(1, sd[o + 1]! / 255 + rust * 0.4 + (sp - 0.5) * 0.08), (sd[o + 2]! / 255) * (1 - rust));
  }
  return plate.bake(1.6, false);
}
