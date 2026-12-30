import { CITY, HIGHWAYS, ROAD } from '../../config/city';
import { ALPS, PISTE } from '../../config/alps';
import { SITES } from '../../config/sites';
import { WORLD } from '../../config/world';
import { clamp, lerp, smoothstep } from '../../core/MathUtils';
import type { CityLayout } from '../city/CityLayout';
import { urbanWeight } from '../Urban';

/** A point on a highway center line with its smoothed road height. */
export interface RoadPoint {
  x: number;
  z: number;
  h: number;
}

export interface Highway {
  id: string;
  points: RoadPoint[];
}

/** Straight city street between two grid intersections (at CITY.groundY). */
export interface Street {
  site: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Waypoint graph node for traffic: an intersection or a highway point. */
export interface RoadNode {
  id: number;
  x: number;
  z: number;
  y: number;
  /** True for city/town intersections (traffic lights live here). */
  junction: boolean;
  /** Lane offset (m) to the right of the center line for edges leaving this node. */
  lane: number;
  neighbors: number[];
}

export interface RoadInfluence {
  weight: number;
  height: number;
}

const CELL = 64;
function cellKey(cx: number, cz: number): number {
  return (cx + 1000) * 2000 + (cz + 1000);
}

/**
 * Deterministic road network: street grids of every settlement plus
 * highways between them and out to the biomes. Highway heights are the
 * terrain smoothed along the route with a grade limit (and pinned to street
 * level inside towns); the terrain is cut/filled to match. Also provides
 * the node graph used by traffic. Pure (no Three.js), shared with the worker.
 */
export class RoadNetwork {
  readonly highways: Highway[];
  readonly streets: Street[];
  readonly nodes: RoadNode[] = [];
  /** The sledge run: not a road, but shaped the same way. */
  readonly piste: RoadPoint[];
  private readonly grid = new Map<number, Array<[number, number]>>();
  private readonly nodeIds = new Map<string, number>();

  constructor(rawHeight: (x: number, z: number) => number, layout: CityLayout) {
    this.highways = HIGHWAYS.map((def) => ({ id: def.id, points: this.buildProfile(def.points, rawHeight) }));
    this.piste = this.buildProfile(PISTE, rawHeight, 0.72, 3, [ALPS.summit.h - 0.5, ALPS.village.h + 1]);
    this.streets = SITES.flatMap((_, s) => this.buildStreets(s, layout));
    this.highways.forEach((hw, h) => {
      for (let i = 0; i + 1 < hw.points.length; i++) this.index(h, i);
    });
    this.buildGraph();
  }

  /** How much a highway flattens the terrain at (x, z). Town streets need none (towns are flat). */
  influence(x: number, z: number): RoadInfluence {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let bestD = Infinity;
    let bestH = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.grid.get(cellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (const [h, i] of list) {
          const pts = this.highways[h]?.points;
          const a = pts?.[i];
          const b = pts?.[i + 1];
          if (!a || !b) continue;
          const vx = b.x - a.x;
          const vz = b.z - a.z;
          const len2 = vx * vx + vz * vz || 1;
          const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / len2, 0, 1);
          const d = Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
          if (d < bestD) {
            bestD = d;
            bestH = lerp(a.h, b.h, t);
          }
        }
      }
    }
    if (bestD === Infinity) return { weight: 0, height: 0 };
    return { weight: 1 - smoothstep(ROAD.flattenCore, ROAD.flattenCore + ROAD.flattenBlend, bestD), height: bestH };
  }

  /** How much of (x, z) is the sledge run, and how high it lies there. */
  onPiste(x: number, z: number): RoadInfluence {
    let bestD = Infinity;
    let height = 0;
    for (let i = 0; i + 1 < this.piste.length; i++) {
      const a = this.piste[i]!;
      const b = this.piste[i + 1]!;
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const t = clamp(((x - a.x) * vx + (z - a.z) * vz) / (vx * vx + vz * vz || 1), 0, 1);
      const d = Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
      if (d < bestD) {
        bestD = d;
        height = lerp(a.h, b.h, t);
      }
    }
    return { weight: 1 - smoothstep(8, 22, bestD), height };
  }

  /** Nearest graph node to (x, z) (linear scan; used rarely). */
  nearestNode(x: number, z: number): RoadNode | undefined {
    let best: RoadNode | undefined;
    let bestD = Infinity;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  /** Resample control points and derive a smooth, drivable height profile. */
  private buildProfile(control: ReadonlyArray<readonly [number, number]>, rawHeight: (x: number, z: number) => number, maxGrade: number = ROAD.maxGrade, passes = 6, ends?: readonly [number, number]): RoadPoint[] {
    const pts: RoadPoint[] = [];
    for (let c = 0; c + 1 < control.length; c++) {
      const [ax, az] = control[c] as readonly [number, number];
      const [bx, bz] = control[c + 1] as readonly [number, number];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / ROAD.sampleStep));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        pts.push({ x: lerp(ax, bx, t), z: lerp(az, bz, t), h: 0 });
      }
    }
    const [lx, lz] = control[control.length - 1] as readonly [number, number];
    pts.push({ x: lx, z: lz, h: 0 });
    for (const p of pts) p.h = rawHeight(p.x, p.z);

    // Smooth, keep above water, and pin to street level wherever the road is inside a town.
    const minH = WORLD.waterLevel + ROAD.minHeightAboveWater;
    const urban = pts.map((p) => urbanWeight(p.x, p.z));
    let h = pts.map((p) => Math.max(p.h, minH));
    for (let pass = 0; pass < passes; pass++) {
      h = h.map((_, i) => {
        let sum = 0;
        let n = 0;
        for (let k = -6; k <= 6; k++) {
          const v = h[i + k];
          if (v !== undefined) {
            sum += v;
            n++;
          }
        }
        return sum / n;
      });
      h = h.map((v, i) => lerp(v, CITY.groundY, smoothstep(0.3, 0.9, urban[i] ?? 0)));
    }
    if (ends) {
      // Meet the ground at both ends, easing toward it over the first and last stretch.
      const n = h.length - 1;
      const [first, last] = [ends[0] - h[0]!, ends[1] - h[n]!];
      h = h.map((v, i) => v + first * Math.max(0, 1 - i / (n * 0.2)) ** 1.5 + last * Math.max(0, 1 - (n - i) / (n * 0.45)) ** 1.2);
    }
    const maxRise = maxGrade * ROAD.sampleStep;
    for (let i = 1; i < h.length; i++) h[i] = clamp(h[i] ?? 0, (h[i - 1] ?? 0) - maxRise, (h[i - 1] ?? 0) + maxRise);
    for (let i = h.length - 2; i >= 0; i--) h[i] = clamp(h[i] ?? 0, (h[i + 1] ?? 0) - maxRise, (h[i + 1] ?? 0) + maxRise);
    pts.forEach((p, i) => (p.h = Math.max(h[i] ?? p.h, minH)));
    return pts;
  }

  private buildStreets(s: number, layout: CityLayout): Street[] {
    const site = SITES[s];
    if (!site) return [];
    const streets: Street[] = [];
    const n = Math.ceil(site.radius / CITY.pitch);
    const half = CITY.pitch / 2;
    for (let line = -n - 1; line <= n; line++) {
      const pos = line * CITY.pitch + half;
      for (const vertical of [true, false]) {
        let runStart: number | null = null;
        for (let k = -n; k <= n + 1; k++) {
          const exists =
            k <= n &&
            (vertical
              ? layout.exists(s, line, k) || layout.exists(s, line + 1, k)
              : layout.exists(s, k, line) || layout.exists(s, k, line + 1));
          if (exists && runStart === null) runStart = k;
          if (!exists && runStart !== null) {
            const a = runStart * CITY.pitch - half;
            const b = (k - 1) * CITY.pitch + half;
            streets.push(
              vertical
                ? { site: s, ax: site.x + pos, az: site.z + a, bx: site.x + pos, bz: site.z + b }
                : { site: s, ax: site.x + a, az: site.z + pos, bx: site.x + b, bz: site.z + pos },
            );
            runStart = null;
          }
        }
      }
    }
    return streets;
  }

  private index(h: number, i: number): void {
    const pts = this.highways[h]?.points;
    const a = pts?.[i];
    const b = pts?.[i + 1];
    if (!a || !b) return;
    const reach = ROAD.flattenCore + ROAD.flattenBlend;
    for (let cz = Math.floor((Math.min(a.z, b.z) - reach) / CELL); cz <= Math.floor((Math.max(a.z, b.z) + reach) / CELL); cz++) {
      for (let cx = Math.floor((Math.min(a.x, b.x) - reach) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + reach) / CELL); cx++) {
        const key = cellKey(cx, cz);
        const list = this.grid.get(key) ?? [];
        list.push([h, i]);
        this.grid.set(key, list);
      }
    }
  }

  private node(x: number, z: number, y: number, junction: boolean, lane: number): number {
    const key = `${Math.round(x)},${Math.round(z)}`;
    let id = this.nodeIds.get(key);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodes.push({ id, x, z, y, junction, lane, neighbors: [] });
      this.nodeIds.set(key, id);
    }
    return id;
  }

  private link(a: number, b: number): void {
    const na = this.nodes[a];
    const nb = this.nodes[b];
    if (!na || !nb || a === b) return;
    if (!na.neighbors.includes(b)) na.neighbors.push(b);
    if (!nb.neighbors.includes(a)) nb.neighbors.push(a);
  }

  private buildGraph(): void {
    for (const s of this.streets) {
      const steps = Math.round(Math.hypot(s.bx - s.ax, s.bz - s.az) / CITY.pitch);
      let prev = this.node(s.ax, s.az, CITY.groundY, true, 3);
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const next = this.node(lerp(s.ax, s.bx, t), lerp(s.az, s.bz, t), CITY.groundY, true, 3);
        this.link(prev, next);
        prev = next;
      }
    }
    for (const hw of this.highways) {
      let prev = -1;
      hw.points.forEach((p, i) => {
        if (i % 2 !== 0 && i !== hw.points.length - 1) return;
        const id = this.node(p.x, p.z, p.h + 0.04, false, 2.5);
        if (prev >= 0) this.link(prev, id);
        prev = id;
      });
    }
    // Join highway ends to the nearest intersection of the town they enter.
    for (const n of this.nodes) {
      if (n.junction || n.neighbors.length > 1) continue;
      let best = -1;
      let bestD = 30 * 30;
      for (const m of this.nodes) {
        if (!m.junction) continue;
        const d = (m.x - n.x) ** 2 + (m.z - n.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = m.id;
        }
      }
      if (best >= 0) this.link(n.id, best);
    }
  }
}
