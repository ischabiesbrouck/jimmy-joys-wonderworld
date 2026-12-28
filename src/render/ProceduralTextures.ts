import * as THREE from 'three';
import { Random } from '../core/Random';

/**
 * Runtime-generated, tileable textures. No image files and no network:
 * everything is drawn on canvases from a fixed seed.
 */

/** Tileable multi-octave value noise in 0..1 (size × size). */
export function tileNoise(size: number, baseCells: number, octaves: number, seed: number): Float32Array {
  const rng = new Random(seed);
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = baseCells << o;
    const lattice = new Float32Array(cells * cells).map(() => rng.next());
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const at = (i: number, j: number): number => lattice[((j % cells) * cells + (i % cells)) | 0] ?? 0;
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
        out[y * size + x] = (out[y * size + x] ?? 0) + (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) / total;
  return out;
}

function canvas(width: number, height = width): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

export function toTexture(source: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(source);
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

/** Paint a grayscale field (0..1) mapped into [lo, hi] brightness around a base color. */
function paintNoise(ctx: CanvasRenderingContext2D, size: number, field: Float32Array, base: [number, number, number], lo: number, hi: number): void {
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const k = lo + (hi - lo) * (field[i] ?? 0);
    img.data[i * 4] = Math.min(255, base[0] * k);
    img.data[i * 4 + 1] = Math.min(255, base[1] * k);
    img.data[i * 4 + 2] = Math.min(255, base[2] * k);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Neutral-gray ground detail (multiplied onto terrain vertex colors in the shader). */
export function terrainDetailTexture(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = canvas(size);
  const coarse = tileNoise(size, 8, 5, 11);
  const fine = tileNoise(size, 64, 2, 12);
  const field = coarse.map((v, i) => v * 0.6 + (fine[i] ?? 0) * 0.4);
  paintNoise(ctx, size, field, [255, 255, 255], 0.35, 0.75);
  return toTexture(c, false);
}

/**
 * Four tileable grayscale detail patterns packed into RGBA (a DataTexture,
 * so no canvas alpha premultiplication): R grass, G rock, B sand, A snow.
 * The terrain shader blends them by per-vertex surface weights and also
 * uses the result as a bump height.
 */
export function terrainSurfaceTexture(): THREE.DataTexture {
  const size = 512;
  const fine = tileNoise(size, 96, 2, 61);
  const mid = tileNoise(size, 24, 3, 62);
  const coarse = tileNoise(size, 6, 3, 63);
  const ridge = tileNoise(size, 12, 4, 64);
  const warp = tileNoise(size, 4, 2, 65);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const f = fine[i] ?? 0;
      const m = mid[i] ?? 0;
      const c = coarse[i] ?? 0;
      // Grass: tufty high-frequency clumps over soft patches.
      const grass = Math.pow(f, 1.6) * 0.55 + m * 0.3 + c * 0.15;
      // Rock: ridged strata with sharp cracks.
      const r = 1 - Math.abs((ridge[i] ?? 0.5) * 2 - 1);
      const rock = Math.min(1, r * r * 0.7 + f * 0.3 + (r > 0.93 ? -0.4 : 0));
      // Sand: wind ripples bent by low-frequency warp, plus grain.
      const ripple = 0.5 + 0.5 * Math.sin((x / size) * Math.PI * 2 * 22 + (warp[i] ?? 0) * 9);
      const sand = ripple * 0.45 + f * 0.35 + c * 0.2;
      // Snow: soft drifts with a little sparkle.
      const snow = 0.75 + c * 0.2 + (f > 0.86 ? 0.08 : 0);
      data[i * 4] = Math.max(0, Math.min(255, grass * 255));
      data[i * 4 + 1] = Math.max(0, Math.min(255, rock * 255));
      data[i * 4 + 2] = Math.max(0, Math.min(255, sand * 255));
      data[i * 4 + 3] = Math.max(0, Math.min(255, snow * 255));
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Tileable normal map for water ripples, derived from a noise height field. */
export function waterNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = canvas(size);
  const h = tileNoise(size, 8, 4, 21);
  const img = ctx.createImageData(size, size);
  const at = (x: number, y: number): number => h[((y + size) % size) * size + ((x + size) % size)] ?? 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 6;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 6;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      img.data[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      img.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, false);
}

/** Asphalt with grain and subtle tar patches. One tile = 8 m. */
export function asphaltTexture(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = canvas(size);
  const patches = tileNoise(size, 4, 3, 31);
  const grain = tileNoise(size, 128, 1, 32);
  paintNoise(ctx, size, patches.map((v, i) => v * 0.6 + (grain[i] ?? 0) * 0.4), [92, 90, 88], 0.72, 1.02);
  return toTexture(c);
}

/** Concrete sidewalk slabs with joints every 128 px (tile = 3 m → 1.5 m slabs). */
export function concreteTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = canvas(size);
  paintNoise(ctx, size, tileNoise(size, 16, 3, 41), [204, 196, 184], 0.84, 1.0);
  ctx.strokeStyle = 'rgba(90,82,74,0.28)';
  ctx.lineWidth = 1.5;
  for (const p of [0, 128]) {
    ctx.beginPath();
    ctx.moveTo(p + 1, 0);
    ctx.lineTo(p + 1, size);
    ctx.moveTo(0, p + 1);
    ctx.lineTo(size, p + 1);
    ctx.stroke();
  }
  return toTexture(c);
}

/**
 * Large-scale variation to layer over tiling surfaces (so the repeat never
 * shows) and to drive grime: R soft blotches, G vertical-friendly mid
 * noise (streaks when stretched), B fine speckle, A a second blotch field.
 */
export function macroNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const r = tileNoise(size, 4, 4, 91);
  const g = tileNoise(size, 16, 3, 92);
  const b = tileNoise(size, 48, 2, 93);
  const a = tileNoise(size, 6, 3, 94);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = (r[i] ?? 0) * 255;
    data[i * 4 + 1] = (g[i] ?? 0) * 255;
    data[i * 4 + 2] = (b[i] ?? 0) * 255;
    data[i * 4 + 3] = (a[i] ?? 0) * 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Flat-roof gravel/membrane. */
export function roofGravelTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = canvas(size);
  paintNoise(ctx, size, tileNoise(size, 64, 2, 51), [150, 148, 144], 0.7, 1.05);
  return toTexture(c);
}

/** Clay roof tiles in neutral tones (tinted per house by vertex color). One tile = 2 m. */
export function roofTilesTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = canvas(size);
  ctx.fillStyle = '#d8d0c8';
  ctx.fillRect(0, 0, size, size);
  const rows = 8;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? size / 16 : 0;
    for (let k = -1; k < 8; k++) {
      const x = k * (size / 8) + offset;
      const grad = ctx.createLinearGradient(0, r * rowH, 0, (r + 1) * rowH);
      grad.addColorStop(0, '#f2ece6');
      grad.addColorStop(1, '#a89e94');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x + 2, r * rowH + 1, size / 8 - 4, rowH - 2, 6);
      ctx.fill();
    }
  }
  return toTexture(c);
}

/** A text sign (e.g. "MUSEUM") on a colored panel. */
export function signTexture(text: string, background: string, foreground: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 192);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 192);
  ctx.strokeStyle = foreground;
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 1000, 168);
  ctx.fillStyle = foreground;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fontSize = 120;
  do {
    ctx.font = `800 ${fontSize}px "Segoe UI", "Arial Rounded MT Bold", Arial, sans-serif`;
    fontSize -= 6;
  } while (ctx.measureText(text).width > 920 && fontSize > 40);
  ctx.fillText(text, 512, 100);
  return toTexture(c, true, false);
}
