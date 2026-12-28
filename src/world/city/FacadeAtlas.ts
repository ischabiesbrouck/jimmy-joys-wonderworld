import * as THREE from 'three';
import { Random } from '../../core/Random';

/** Facade styles, one texture layer each. A cell is one window bay (3 m) × one floor (3.3 m), unless noted. */
export const FacadeStyle = {
  Glass: 0,
  Office: 1,
  Brick: 2,
  Stucco: 3,
  Modern: 4,
  Shop: 5,
  Siding: 6,
  Blank: 7,
  /** Art deco: a window strip between limestone piers, over cast bronze spandrels. */
  Deco: 8,
  /** International style: bronze mullions and spandrels, tinted glass. */
  Bronze: 9,
  /** A double-height glass lobby (one cell = two floors). */
  Lobby: 10,
  /** Early skyscraper: a wide three-part window in moulded terracotta. */
  Terracotta: 11,
  /** Apartments: floor-to-ceiling sliding doors. */
  Loft: 12,
  /** Plant-room floor: metal louvres. */
  Louvre: 13,
  /** Coursed stone blocks without windows. */
  Ashlar: 14,
} as const;
export const FACADE_STYLES = 15;
/** Which wall scan each style's plain wall gets in the shader: 0 bricks, 1 plaster, 2 concrete/stone, -1 none (painted). */
export const WALL_SCAN: readonly number[] = [-1, 2, 0, 1, -1, -1, -1, 2, 2, -1, -1, 1, 1, -1, 2];
/** How mirror-like the window glass is (coated tower glass reflects much more than a house window). */
export const GLASS_COAT: readonly number[] = [0.42, 0.2, 0.07, 0.07, 0.16, 0.05, 0.06, 0.06, 0.12, 0.3, 0.06, 0.1, 0.12, 0.05, 0.05];

/** Texture size of a cell; the painters draw in a 256 × 256 space that is scaled up. */
const SIZE = 512;
const CELL = 256;
const SCALE = SIZE / CELL;
type Ctx = CanvasRenderingContext2D;

/** Heights (0..1) of the facade's relief; 0.5 is the wall plane. */
const WALL = 0.5;
const GLASS = 0.22;
const FRAME = 0.64;
const SILL = 0.78;

/** What a painter draws into: color, glass mask, metal mask, and relief height (gray). */
interface Paint {
  c: Ctx;
  m: Ctx;
  k: Ctx;
  h: Ctx;
  rng: Random;
}

const gray = (v: number): string => {
  const g = Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${g},${g},${g})`;
};

/** A flat piece. Painted over glass it covers it; `metal` marks it as metal (glossy, reflective). */
function rect(p: Paint, x: number, y: number, w: number, h: number, color: string | null, height: number | null, metal = false): void {
  if (color) {
    p.c.fillStyle = color;
    p.c.fillRect(x, y, w, h);
    if (height !== null) {
      p.m.clearRect(x, y, w, h);
      if (metal) p.k.fillRect(x, y, w, h);
      else p.k.clearRect(x, y, w, h);
    }
  }
  if (height !== null) {
    p.h.fillStyle = gray(height);
    p.h.fillRect(x, y, w, h);
  }
}

/** A recessed glass pane (the shader draws the room behind it and the reflections on it). */
function glass(p: Paint, x: number, y: number, w: number, h: number): void {
  p.c.fillStyle = '#ffffff';
  p.c.fillRect(x, y, w, h);
  p.m.fillRect(x, y, w, h);
  p.k.clearRect(x, y, w, h);
  rect(p, x, y, w, h, null, GLASS);
}

function frame(p: Paint, x: number, y: number, w: number, h: number, color: string, t: number, height = FRAME, metal = false): void {
  rect(p, x - t, y - t, w + 2 * t, t, color, height, metal);
  rect(p, x - t, y + h, w + 2 * t, t, color, height, metal);
  rect(p, x - t, y, t, h, color, height, metal);
  rect(p, x + w, y, t, h, color, height, metal);
}

/** A stone sill that sticks out, with faint rain streaks running down the wall below it. */
function sill(p: Paint, x: number, y: number, w: number, color: string): void {
  rect(p, x, y, w, 9, color, SILL);
  rect(p, x, y + 7.5, w, 1.5, 'rgba(0,0,0,0.25)', null);
  for (let i = 0; i < 4; i++) {
    const sx = x + p.rng.range(6, w - 6);
    const len = p.rng.range(18, 46);
    const g = p.c.createLinearGradient(0, y + 9, 0, y + 9 + len);
    g.addColorStop(0, `rgba(60,55,50,${p.rng.range(0.1, 0.18)})`);
    g.addColorStop(1, 'rgba(60,55,50,0)');
    p.c.fillStyle = g;
    p.c.fillRect(sx, y + 9, p.rng.range(2, 5), len);
  }
}

/** Rows of stone blocks with V-joints (running bond). */
function blocks(p: Paint, rows: number, perRow: number, base: [number, number, number], joint: number, depth: number): void {
  const bh = CELL / rows;
  const bw = CELL / perRow;
  for (let r = 0; r < rows; r++) {
    for (let k = -1; k <= perRow; k++) {
      const x = k * bw + (r % 2) * bw * 0.5;
      // (The block that wraps round the cell's edge gets the same shade on both sides.)
      const v = 1 + (((r * 7 + ((k + perRow) % perRow) * 13) % 9) - 4) * 0.012;
      rect(p, x, r * bh, bw, bh, `rgb(${base.map((c) => Math.round(Math.min(255, c * v))).join(',')})`, WALL);
      rect(p, x, r * bh, joint, bh, 'rgba(40,34,26,0.32)', WALL - depth);
      rect(p, x, r * bh, bw, joint, 'rgba(40,34,26,0.32)', WALL - depth);
      rect(p, x + joint, r * bh + joint, bw - joint, 1, 'rgba(255,255,255,0.22)', null);
    }
  }
}

/** Each painter draws one cell (bay × floor). */
const PAINTERS: Array<(p: Paint) => void> = [
  // Glass curtain wall: two panes a bay in slim aluminium, over an insulated spandrel panel behind glass.
  (p) => {
    glass(p, 0, 0, CELL, CELL);
    rect(p, 0, CELL - 40, CELL, 40, '#3a434c', 0.3, true);
    for (const x of [0, CELL / 2]) {
      rect(p, x - 2.5, 0, 5, CELL, '#a9b2ba', 0.62, true);
      if (x === 0) rect(p, CELL - 2.5, 0, 2.5, CELL, '#a9b2ba', 0.62, true);
    }
    rect(p, 0, CELL - 42, CELL, 3.5, '#b9c1c8', 0.6, true);
    rect(p, 0, CELL - 3, CELL, 3, '#8d969e', 0.56, true);
  },
  // Office: precast concrete with a horizontal ribbon window, a drip ledge and panel joints.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#dcdad4', WALL);
    glass(p, 0, 62, CELL, 126);
    rect(p, 0, 58, CELL, 4, '#6c7277', 0.4, true);
    for (const x of [0, 64, 128, 192]) rect(p, x - 2, 62, 4, 126, '#6c7277', 0.42, true);
    rect(p, CELL - 2, 62, 2, 126, '#6c7277', 0.42, true);
    rect(p, 0, 184, CELL, 4, '#6c7277', 0.42, true);
    rect(p, 0, 188, CELL, 10, '#cfccc4', 0.72);
    rect(p, 0, 0, CELL, 2.5, '#a8a49b', 0.42);
    rect(p, 0, 198, 2, 58, '#a8a49b', 0.42);
    rect(p, 0, 0, 2, 58, '#a8a49b', 0.42);
  },
  // Brick apartment: running-bond bricks, a flat arch of standing bricks, a sash window and a stone sill.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#8e8a84', 0.4);
    for (let row = 0; row < CELL / 10; row++) {
      for (let k = -1; k < CELL / 24 + 1; k++) {
        const shade = 150 + p.rng.int(-18, 18);
        rect(p, k * 24 + (row % 2) * 12 + 1, row * 10 + 1, 22, 8, `rgb(${shade + 25},${shade - 60},${shade - 80})`, 0.52 + p.rng.range(-0.02, 0.02));
      }
    }
    for (let i = 0; i < 15; i++) {
      const shade = 140 + p.rng.int(-14, 14);
      rect(p, 56 + i * 9.6, 18, 8.4, 24, `rgb(${shade + 20},${shade - 62},${shade - 82})`, 0.6);
    }
    rect(p, 120, 12, 16, 32, '#ddd5c6', 0.72);
    glass(p, 72, 48, 112, 150);
    frame(p, 72, 48, 112, 150, '#f0ede6', 6);
    rect(p, 126, 48, 4, 150, '#f0ede6', 0.5);
    rect(p, 72, 118, 112, 6, '#f0ede6', 0.58);
    sill(p, 60, 204, 136, '#cfc8bb');
  },
  // Stucco townhouse: warm plaster, a moulded surround, a window with glazing bars and louvred shutters.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#efe8dc', WALL);
    rect(p, 72, 34, 112, 10, '#fbf7ee', 0.74);
    glass(p, 84, 56, 88, 140);
    frame(p, 84, 56, 88, 140, '#fdfcf8', 7);
    rect(p, 126, 56, 4, 140, '#fdfcf8', 0.55);
    for (const y of [102, 148]) rect(p, 84, y, 88, 3, '#fdfcf8', 0.5);
    for (const sx of [46, 180]) {
      rect(p, sx, 50, 30, 152, '#5c7f6a', 0.6);
      for (let y = 56; y < 196; y += 7) {
        rect(p, sx + 4, y, 22, 2.5, 'rgba(0,0,0,0.28)', 0.55);
        rect(p, sx + 4, y + 2.5, 22, 1.5, 'rgba(255,255,255,0.16)', null);
      }
    }
    sill(p, 76, 202, 104, '#e2dbcd');
  },
  // Modern: large white panels with shadow joints and a tall deep-set window with a slim opening light.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#f1f1ee', WALL);
    rect(p, 0, CELL - 3, CELL, 3, '#8f8f8a', 0.36);
    rect(p, CELL - 3, 0, 3, CELL, '#8f8f8a', 0.36);
    rect(p, 44, 12, 168, 228, '#c9c9c4', 0.4);
    glass(p, 56, 22, 144, 208);
    frame(p, 56, 22, 144, 208, '#2f3337', 5, 0.34, true);
    rect(p, 150, 22, 4, 208, '#2f3337', 0.34, true);
    rect(p, 56, 172, 94, 4, '#2f3337', 0.34, true);
  },
  // Shopfront: a display window with a transom light and a panelled stall riser, under a sign band.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#e9e5de', WALL);
    rect(p, 0, 0, CELL, 44, '#d2cbbf', 0.6);
    rect(p, 0, 42, CELL, 6, '#b1a999', 0.76);
    glass(p, 14, 58, CELL - 28, 162);
    frame(p, 14, 58, CELL - 28, 162, '#33373b', 7, 0.62, true);
    rect(p, 14, 92, CELL - 28, 5, '#33373b', 0.56, true);
    rect(p, 126, 58, 4, 38, '#33373b', 0.5, true);
    rect(p, 8, 227, CELL - 16, 29, '#3d4146', 0.56);
    for (const x of [18, 134]) {
      rect(p, x, 232, 104, 18, '#494e54', 0.48);
      rect(p, x, 232, 104, 1.5, 'rgba(0,0,0,0.35)', null);
    }
  },
  // Wooden lap siding with a small framed window.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#f2f0ea', WALL);
    for (let y = 0; y < CELL; y += 16) {
      // Each board leans out a little at its lower edge.
      const g = p.h.createLinearGradient(0, y, 0, y + 16);
      g.addColorStop(0, gray(0.44));
      g.addColorStop(0.85, gray(0.58));
      g.addColorStop(1, gray(0.4));
      p.h.fillStyle = g;
      p.h.fillRect(0, y, CELL, 16);
      p.c.fillStyle = 'rgba(0,0,0,0.12)';
      p.c.fillRect(0, y + 13.5, CELL, 2.5);
      // Wood grain, and a butt joint here and there.
      for (let i = 0; i < 5; i++) {
        p.c.fillStyle = `rgba(70,60,45,${p.rng.range(0.02, 0.05)})`;
        p.c.fillRect(p.rng.range(-30, CELL), y + p.rng.range(1, 12), p.rng.range(40, 130), 0.8);
      }
      if (p.rng.chance(0.35)) {
        p.c.fillStyle = 'rgba(0,0,0,0.22)';
        p.c.fillRect(p.rng.range(10, CELL - 10), y, 1, 14);
      }
    }
    rect(p, 74, 46, 108, 14, '#ffffff', 0.72);
    glass(p, 86, 66, 84, 110);
    frame(p, 86, 66, 84, 110, '#ffffff', 9);
    rect(p, 126, 66, 4, 110, '#ffffff', 0.54);
    rect(p, 86, 118, 84, 5, '#ffffff', 0.58);
    sill(p, 76, 185, 104, '#ffffff');
  },
  // Blank concrete or stone: formwork joints, tie holes and weathering streaks.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#d9d5cd', WALL);
    for (const y of [84, 170]) rect(p, 0, y, CELL, 2, 'rgba(0,0,0,0.08)', 0.44);
    rect(p, 127, 0, 2, CELL, 'rgba(0,0,0,0.06)', 0.44);
    for (let i = 0; i < 14; i++) {
      p.c.fillStyle = `rgba(90,85,80,${p.rng.range(0.03, 0.08)})`;
      p.c.fillRect(p.rng.range(0, CELL), 0, p.rng.range(2, 8), p.rng.range(40, CELL));
    }
    rect(p, 0, CELL - 4, CELL, 4, 'rgba(0,0,0,0.07)', 0.46);
  },
  // Art deco: limestone piers, a pair of tall sashes, and a cast bronze spandrel with a fluted sunburst.
  (p) => {
    blocks(p, 4, 1, [226, 217, 200], 1.6, 0.05);
    rect(p, 44, 0, 168, CELL, '#cfc5b2', 0.42);
    glass(p, 54, 8, 148, 164);
    frame(p, 54, 8, 148, 164, '#4b4034', 4, 0.36, true);
    rect(p, 122, 4, 12, 172, '#cfc5b2', 0.5);
    for (const x of [54, 134]) rect(p, x, 84, 68, 5, '#4b4034', 0.32, true);
    rect(p, 50, 180, 156, 76, '#6a5437', 0.34, true);
    for (let i = 0; i < 13; i++) {
      // Flutes, longest in the middle, like a rising sun.
      const len = 60 - Math.abs(i - 6) * 7;
      rect(p, 56 + i * 11.4, 252 - len, 5.6, len, '#a88a58', 0.5, true);
    }
    rect(p, 50, 178, 156, 6, '#b09262', 0.54, true);
  },
  // Bronze and tinted glass: slim full-height panes, a bronze spandrel and a mullion on every half bay.
  (p) => {
    glass(p, 0, 0, CELL, CELL);
    rect(p, 0, CELL - 58, CELL, 58, '#5d4732', 0.34, true);
    rect(p, 0, CELL - 61, CELL, 4, '#7c6143', 0.5, true);
    rect(p, 0, CELL - 3, CELL, 3, '#7c6143', 0.5, true);
    for (const x of [0, CELL / 2]) rect(p, x - 3, 0, 6, CELL, '#745a3e', 0.66, true);
    rect(p, CELL - 3, 0, 3, CELL, '#745a3e', 0.66, true);
  },
  // Double-height lobby: big sheets of glass on steel fins, a transom above door height and a stone plinth.
  (p) => {
    glass(p, 0, 0, CELL, CELL);
    rect(p, 0, 0, CELL, 16, '#3b4147', 0.62, true);
    for (const x of [0, CELL / 2]) rect(p, x - 2, 0, 4, CELL, '#b7bec4', 0.6, true);
    rect(p, CELL - 2, 0, 2, CELL, '#b7bec4', 0.6, true);
    rect(p, 0, 142, CELL, 5, '#b7bec4', 0.58, true);
    rect(p, 0, CELL - 7, CELL, 7, '#4a4642', 0.6);
  },
  // Terracotta: a wide fixed pane between two narrow sashes, a moulded surround, and a panel with a rosette.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#ece2cd', WALL);
    for (const x of [0, 240]) rect(p, x, 0, 16, CELL, '#f3ead8', 0.6);
    rect(p, 22, 26, 212, 10, '#f6eede', 0.74);
    rect(p, 28, 36, 200, 4, '#cfc3a9', 0.44);
    glass(p, 32, 42, 192, 138);
    frame(p, 32, 42, 192, 138, '#f3ead8', 5, 0.6);
    for (const x of [74, 176]) rect(p, x, 42, 6, 138, '#5b4a39', 0.46);
    for (const x of [32, 182]) rect(p, x, 108, 42, 5, '#5b4a39', 0.44);
    sill(p, 24, 186, 208, '#f6eede');
    rect(p, 34, 206, 188, 38, '#ddd1b7', 0.42);
    frame(p, 34, 206, 188, 38, '#f3ead8', 2.5, 0.6);
    for (const cx of [70, 128, 186]) {
      for (const [r, col, hh] of [[13, '#f6eede', 0.62], [9, '#d3c6a9', 0.48], [5, '#f6eede', 0.68]] as const) {
        for (const [ctx, fill] of [[p.c, col], [p.h, gray(hh)]] as const) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.arc(cx, 225, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  },
  // Loft apartment: sliding doors from floor to ceiling in slim dark frames, plaster in between.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#f0eeea', WALL);
    glass(p, 22, 18, 212, 226);
    frame(p, 22, 18, 212, 226, '#3b4045', 5, 0.4, true);
    for (const x of [90, 160]) rect(p, x, 18, 5, 226, '#3b4045', 0.4, true);
    rect(p, 0, 0, CELL, 8, '#d9d6d0', 0.6);
  },
  // Plant-room louvres: slanted metal blades.
  (p) => {
    rect(p, 0, 0, CELL, CELL, '#5d656c', WALL, true);
    for (let y = 0; y < CELL; y += 12.8) {
      const g = p.h.createLinearGradient(0, y, 0, y + 12.8);
      g.addColorStop(0, gray(0.7));
      g.addColorStop(0.7, gray(0.45));
      g.addColorStop(1, gray(0.2));
      p.h.fillStyle = g;
      p.h.fillRect(0, y, CELL, 12.8);
      p.c.fillStyle = '#8b949b';
      p.c.fillRect(0, y, CELL, 6);
      p.c.fillStyle = '#23282c';
      p.c.fillRect(0, y + 10, CELL, 2.8);
    }
    for (const x of [0, 128]) rect(p, x, 0, 5, CELL, '#a1a9b0', 0.74, true);
  },
  // Coursed stone: big blocks with deep joints.
  (p) => blocks(p, 4, 2, [218, 209, 193], 3, 0.16),
];

/** Box blur of one channel of a SIZE × SIZE cell (wrapping, so bays and floors still tile). */
function blur(src: Float32Array, radius: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const n = radius * 2 + 1;
  const wrap = SIZE - 1;
  for (let y = 0; y < SIZE; y++) {
    const row = y * SIZE;
    let s = 0;
    for (let k = -radius; k <= radius; k++) s += src[row + (k & wrap)]!;
    for (let x = 0; x < SIZE; x++) {
      tmp[row + x] = s / n;
      s += src[row + ((x + radius + 1) & wrap)]! - src[row + ((x - radius) & wrap)]!;
    }
  }
  for (let x = 0; x < SIZE; x++) {
    let s = 0;
    for (let k = -radius; k <= radius; k++) s += tmp[(k & wrap) * SIZE + x]!;
    for (let y = 0; y < SIZE; y++) {
      out[y * SIZE + x] = s / n;
      s += tmp[((y + radius + 1) & wrap) * SIZE + x]! - tmp[((y - radius) & wrap) * SIZE + x]!;
    }
  }
  return out;
}

export interface FacadeAtlas {
  /** One layer per style. RGB: colour with baked occlusion (on glass: just the occlusion). Alpha: glass. */
  map: THREE.DataArrayTexture;
  /**
   * One layer per style. RG: tangent-space normal from the relief (frames and sills stand out, glass sits back).
   * B: metal. A: where plain wall is that gets a scanned texture, its baked occlusion (0 elsewhere).
   */
  normalMap: THREE.DataArrayTexture;
}

/**
 * Build the facade textures. Every style is painted several times: in colour, as a glass and a metal mask, and
 * as a relief height map. The relief becomes a normal map and also darkens the colour in corners and window
 * reveals (baked ambient occlusion), so walls read as built things with depth rather than pictures.
 */
export function createFacadeAtlas(anisotropy = 8): FacadeAtlas {
  const make = (): Ctx => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = SIZE;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.scale(SCALE, SCALE);
    return ctx;
  };
  const c = make();
  const m = make();
  const k = make();
  const h = make();
  const px = SIZE * SIZE;
  const colorData = new Uint8Array(px * 4 * FACADE_STYLES);
  const normalData = new Uint8Array(px * 4 * FACADE_STYLES);
  const rng = new Random(777);
  const height = new Float32Array(px);
  const flat = new Float32Array(px);
  const wrap = SIZE - 1;

  PAINTERS.forEach((paint, layer) => {
    for (const x of [m, k]) {
      x.clearRect(0, 0, CELL, CELL);
      x.fillStyle = '#ffffff';
    }
    h.fillStyle = gray(WALL);
    h.fillRect(0, 0, CELL, CELL);
    paint({ c, m, k, h, rng });
    const cd = c.getImageData(0, 0, SIZE, SIZE).data;
    const md = m.getImageData(0, 0, SIZE, SIZE).data;
    const kd = k.getImageData(0, 0, SIZE, SIZE).data;
    const hd = h.getImageData(0, 0, SIZE, SIZE).data;
    const scanned = (WALL_SCAN[layer] ?? -1) >= 0;
    const isWall = (p: number): boolean => scanned && md[p * 4 + 3]! <= 128 && kd[p * 4 + 3]! <= 128 && hd[p * 4]! < 139;
    for (let p = 0; p < px; p++) {
      height[p] = hd[p * 4]! / 255;
      // The scan brings its own small relief: flatten the painted bricks there, but keep deep joints and recesses.
      flat[p] = layer === FacadeStyle.Brick && isWall(p) ? WALL : height[p]!;
    }
    // Baked occlusion: darker where the surroundings stand higher (reveals, under ledges, mortar).
    const around = blur(height, 12);
    const aroundFlat = blur(flat, 12);
    const base = layer * px * 4;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const p = y * SIZE + x;
        // Rows are stored bottom-up, so v runs up the wall.
        const o = base + ((SIZE - 1 - y) * SIZE + x) * 4;
        const isGlass = md[p * 4 + 3]! > 128;
        const ao = 1 - Math.min(0.55, Math.max(0, around[p]! - height[p]!) * (isGlass ? 2.2 : 2.4));
        const grain = isGlass ? 1 : 0.94 + rng.next() * 0.08;
        for (let i = 0; i < 3; i++) colorData[o + i] = Math.min(255, cd[p * 4 + i]! * ao * grain);
        colorData[o + 3] = isGlass ? 255 : 0;

        const dx = (height[y * SIZE + ((x + 1) & wrap)]! - height[y * SIZE + ((x - 1) & wrap)]!) * 7;
        const dy = (height[((y + 1) & wrap) * SIZE + x]! - height[((y - 1) & wrap) * SIZE + x]!) * 7;
        const inv = 1 / Math.hypot(dx, dy, 1);
        normalData[o] = (-dx * inv * 0.5 + 0.5) * 255;
        normalData[o + 1] = (dy * inv * 0.5 + 0.5) * 255;
        normalData[o + 2] = kd[p * 4 + 3]!;
        normalData[o + 3] = isWall(p) ? Math.max(0.06, 1 - Math.min(0.55, Math.max(0, aroundFlat[p]! - flat[p]!) * 2.4)) * 255 : 0;
      }
    }
  });

  const texture = (data: Uint8Array, srgb: boolean): THREE.DataArrayTexture => {
    const t = new THREE.DataArrayTexture(data, SIZE, SIZE, FACADE_STYLES);
    t.format = THREE.RGBAFormat;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  return { map: texture(colorData, true), normalMap: texture(normalData, false) };
}
