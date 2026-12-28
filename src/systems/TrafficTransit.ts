import type { CityLayout } from '../world/city/CityLayout';
import { busStopsOf } from '../world/city/Streets';
import type { RoadNode } from '../world/roads/RoadNetwork';

export type TransitKind = 'bus' | 'taxi';

/** A bus or taxi standing at the curb with its doors open (pedestrians react to this). */
export interface TransitStop {
  kind: TransitKind;
  /** Unique per stop event. */
  id: number;
  /** Where people step on/off: the curb beside the (front) door. */
  x: number;
  y: number;
  z: number;
  /** Yaw pointing from the curb into the vehicle. */
  facing: number;
  /** Seconds the doors stay open. */
  dwell: number;
}

export interface StopOnEdge {
  /** Distance along the edge where the bus's front door lines up with the shelter. */
  t: number;
  id: number;
}

/**
 * Where buses stop: for every directed street edge (junction → junction),
 * the bus stops whose shelter sits on that edge's right-hand curb.
 * Computed once from the layout and the traffic graph.
 */
export class BusStopIndex {
  private readonly byEdge = new Map<string, StopOnEdge[]>();

  constructor(nodes: readonly RoadNode[], layout: CityLayout, doorOffset: number) {
    const stops = layout.blocks.flatMap((b) => busStopsOf(b));
    for (const a of nodes) {
      if (!a.junction) continue;
      for (const id of a.neighbors) {
        const b = nodes[id];
        if (!b || !b.junction) continue;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const dx = (b.x - a.x) / len;
        const dz = (b.z - a.z) / len;
        const list: StopOnEdge[] = [];
        stops.forEach((s, i) => {
          const t = (s.x - a.x) * dx + (s.z - a.z) * dz;
          // Right-hand side of travel is (-dz, dx) (same convention as the lane offset).
          const lateral = (s.x - a.x) * -dz + (s.z - a.z) * dx;
          if (lateral > 4 && lateral < 10 && t > 12 && t < len - 12) list.push({ t: t + doorOffset, id: i });
        });
        if (list.length > 0) this.byEdge.set(`${a.id}>${b.id}`, list.sort((p, q) => p.t - q.t));
      }
    }
  }

  /** The next stop on edge a→b beyond distance `after`, if any. */
  next(a: RoadNode, b: RoadNode, after: number): StopOnEdge | null {
    const list = this.byEdge.get(`${a.id}>${b.id}`);
    if (!list) return null;
    for (const s of list) if (s.t > after) return s;
    return null;
  }

  get count(): number {
    let n = 0;
    for (const l of this.byEdge.values()) n += l.length;
    return n;
  }
}
