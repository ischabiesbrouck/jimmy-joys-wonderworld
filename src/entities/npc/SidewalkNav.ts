import { CITY } from '../../config/city';
import type { CityBlock, CityLayout } from '../../world/city/CityLayout';

/** Walking lane: middle of the sidewalk, between the street trees and the lamp posts. */
export const RING = 32.5;
const MAX_EXPANSIONS = 600;

/** A corner of a block's sidewalk ring. */
interface Corner {
  block: CityBlock;
  cx: -1 | 1;
  cz: -1 | 1;
  x: number;
  z: number;
}

export interface Waypoint {
  x: number;
  z: number;
  /** True when this leg crosses a street (walkers check for cars first). */
  crossing: boolean;
}

/**
 * Pedestrian routing: every block has a sidewalk ring with four corners;
 * corners link along the ring and across streets (crosswalks next to
 * junctions). Routes are A* over that implicit graph, so it needs no
 * precomputation and works in every town.
 */
export class SidewalkNav {
  private readonly layout: CityLayout;

  constructor(layout: CityLayout) {
    this.layout = layout;
  }

  /** Closest point on the walking ring of the block under (x, z), or null outside towns. */
  ringPoint(x: number, z: number): { block: CityBlock; x: number; z: number } | null {
    const block = this.layout.nearestBlock(x, z);
    if (!block) return null;
    let lx = Math.max(-RING, Math.min(RING, x - block.x));
    let lz = Math.max(-RING, Math.min(RING, z - block.z));
    // Inside the ring: push out to the nearest edge.
    if (Math.abs(lx) < RING && Math.abs(lz) < RING) {
      if (RING - Math.abs(lx) < RING - Math.abs(lz)) lx = Math.sign(lx || 1) * RING;
      else lz = Math.sign(lz || 1) * RING;
    }
    return { block, x: block.x + lx, z: block.z + lz };
  }

  /**
   * Waypoints from (x, z) to the target, via sidewalks and crosswalks.
   * The last waypoint is the target itself. Null if there is no route.
   */
  route(x: number, z: number, tx: number, tz: number): Waypoint[] | null {
    const start = this.ringPoint(x, z);
    const goal = this.ringPoint(tx, tz);
    if (!start || !goal || start.block.site !== goal.block.site) return null;
    const out: Waypoint[] = [];
    const push = (px: number, pz: number, crossing = false): void => {
      const last = out[out.length - 1];
      if (!last || Math.hypot(last.x - px, last.z - pz) > 0.3) out.push({ x: px, z: pz, crossing });
    };
    push(start.x, start.z);

    const sameEdge = start.block === goal.block && this.sharesEdge(start, goal);
    if (!sameEdge) {
      const corners = this.search(start, goal);
      if (!corners) return null;
      let prev: Corner | null = null;
      for (const c of corners) {
        push(c.x, c.z, prev !== null && prev.block !== c.block);
        prev = c;
      }
    }
    push(goal.x, goal.z);
    push(tx, tz);
    return out;
  }

  /** Corners on the ring edge that (px, pz) lies on (two, or one if it sits on a corner). */
  private edgeCorners(p: { block: CityBlock; x: number; z: number }): Corner[] {
    const lx = p.x - p.block.x;
    const lz = p.z - p.block.z;
    const out: Corner[] = [];
    if (Math.abs(Math.abs(lx) - RING) < 0.01) {
      const cx = lx > 0 ? 1 : -1;
      out.push(this.corner(p.block, cx, -1), this.corner(p.block, cx, 1));
    }
    if (Math.abs(Math.abs(lz) - RING) < 0.01) {
      const cz = lz > 0 ? 1 : -1;
      out.push(this.corner(p.block, -1, cz), this.corner(p.block, 1, cz));
    }
    return out;
  }

  private sharesEdge(a: { block: CityBlock; x: number; z: number }, b: { block: CityBlock; x: number; z: number }): boolean {
    const onX = (p: { x: number; block: CityBlock }): number => Math.abs(Math.abs(p.x - p.block.x) - RING) < 0.01 ? Math.sign(p.x - p.block.x) : 0;
    const onZ = (p: { z: number; block: CityBlock }): number => Math.abs(Math.abs(p.z - p.block.z) - RING) < 0.01 ? Math.sign(p.z - p.block.z) : 0;
    return (onX(a) !== 0 && onX(a) === onX(b)) || (onZ(a) !== 0 && onZ(a) === onZ(b));
  }

  private corner(block: CityBlock, cx: -1 | 1, cz: -1 | 1): Corner {
    return { block, cx, cz, x: block.x + cx * RING, z: block.z + cz * RING };
  }

  private key(c: Corner): string {
    return `${c.block.i},${c.block.j},${c.cx},${c.cz}`;
  }

  private neighbors(c: Corner): Corner[] {
    const { block, cx, cz } = c;
    const out = [this.corner(block, (-cx) as -1 | 1, cz), this.corner(block, cx, (-cz) as -1 | 1)];
    const across = (i: number, j: number, ncx: -1 | 1, ncz: -1 | 1): void => {
      const other = this.layout.block(block.site, i, j);
      if (other) out.push(this.corner(other, ncx, ncz));
    };
    across(block.i + cx, block.j, (-cx) as -1 | 1, cz);
    across(block.i, block.j + cz, cx, (-cz) as -1 | 1);
    return out;
  }

  /** A* from the start's edge corners to the goal's edge corners; returns the corner chain. */
  private search(start: { block: CityBlock; x: number; z: number }, goal: { block: CityBlock; x: number; z: number }): Corner[] | null {
    const goals = new Map(this.edgeCorners(goal).map((c) => [this.key(c), c]));
    const g = new Map<string, number>();
    const parent = new Map<string, Corner | null>();
    const open: Array<{ c: Corner; f: number }> = [];
    const h = (c: Corner): number => Math.hypot(c.x - goal.x, c.z - goal.z);
    for (const c of this.edgeCorners(start)) {
      const cost = Math.hypot(c.x - start.x, c.z - start.z);
      const k = this.key(c);
      if ((g.get(k) ?? Infinity) <= cost) continue;
      g.set(k, cost);
      parent.set(k, null);
      open.push({ c, f: cost + h(c) });
    }
    let best: { c: Corner; cost: number } | null = null;
    for (let n = 0; n < MAX_EXPANSIONS && open.length > 0; n++) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if ((open[i] as { f: number }).f < (open[bi] as { f: number }).f) bi = i;
      const { c, f } = open.splice(bi, 1)[0] as { c: Corner; f: number };
      if (best && f >= best.cost) break;
      const k = this.key(c);
      const gc = g.get(k) ?? Infinity;
      if (goals.has(k)) {
        const total = gc + Math.hypot(c.x - goal.x, c.z - goal.z);
        if (!best || total < best.cost) best = { c, cost: total };
      }
      for (const nb of this.neighbors(c)) {
        const nk = this.key(nb);
        // Crosswalks cost a little extra so walkers prefer staying on their side.
        const step = Math.hypot(nb.x - c.x, nb.z - c.z) * (nb.block === c.block ? 1 : 1.3);
        if (gc + step >= (g.get(nk) ?? Infinity)) continue;
        g.set(nk, gc + step);
        parent.set(nk, c);
        open.push({ c: nb, f: gc + step + h(nb) });
      }
    }
    if (!best) return null;
    const chain: Corner[] = [];
    for (let c: Corner | null | undefined = best.c; c; c = parent.get(this.key(c))) chain.push(c);
    return chain.reverse();
  }
}

/** Ground height a pedestrian stands on: sidewalks and plazas are raised by the curb. */
export function walkY(layout: CityLayout, x: number, z: number, terrain: number): number {
  const kind = layout.groundAt(x, z);
  if (kind === 'sidewalk' || kind === 'paved') return CITY.groundY + CITY.curbHeight;
  if (kind === 'street') return CITY.groundY;
  return terrain;
}
