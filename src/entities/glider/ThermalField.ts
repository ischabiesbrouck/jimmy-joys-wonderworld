/** One column of rising warm air. */
export interface Thermal {
  x: number;
  z: number;
  radius: number;
  /** Peak climb rate (m/s) in the core. */
  strength: number;
  /** Stable id (for visuals). */
  id: number;
}

const CELL = 240;
/** Thermals weaken toward cloud base (m above the ground). */
const TOP = 230;

function hash(a: number, b: number, salt: number): number {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(b ^ salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministic thermals scattered over the world (about one every other
 * 240 m cell), plus ridge lift where the wind hits rising ground. Only
 * active by day; rain damps them. Pure functions of position, so the
 * glider and the sparkle visuals always agree.
 */
export class ThermalField {
  /** 0..1, set from time of day and weather. */
  activity = 1;

  /** The thermal in cell (cx, cz), if that cell has one. */
  cell(cx: number, cz: number): Thermal | null {
    if (hash(cx, cz, 11) > 0.5) return null;
    return {
      x: (cx + 0.15 + hash(cx, cz, 23) * 0.7) * CELL,
      z: (cz + 0.15 + hash(cx, cz, 37) * 0.7) * CELL,
      radius: 20 + hash(cx, cz, 41) * 16,
      strength: 3.2 + hash(cx, cz, 53) * 2.6,
      id: ((cx + 1000) * 4096 + (cz + 1000)) >>> 0,
    };
  }

  /** Thermals within `radius` of (x, z). */
  near(x: number, z: number, radius: number, out: Thermal[] = []): Thermal[] {
    out.length = 0;
    const c0x = Math.floor((x - radius) / CELL);
    const c1x = Math.floor((x + radius) / CELL);
    const c0z = Math.floor((z - radius) / CELL);
    const c1z = Math.floor((z + radius) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const t = this.cell(cx, cz);
        if (t && Math.hypot(t.x - x, t.z - z) < radius + t.radius) out.push(t);
      }
    }
    return out;
  }

  /** Climb rate (m/s) from thermals at a point `agl` meters above the ground. */
  lift(x: number, z: number, agl: number): number {
    if (this.activity <= 0) return 0;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const t = this.cell(cx + dx, cz + dz);
        if (!t) continue;
        const d = Math.hypot(t.x - x, t.z - z) / t.radius;
        if (d > 2) continue;
        best = Math.max(best, t.strength * Math.exp(-d * d * 1.6));
      }
    }
    const fade = agl > TOP ? Math.max(0, 1 - (agl - TOP) / 60) : 1;
    return best * fade * this.activity;
  }
}
