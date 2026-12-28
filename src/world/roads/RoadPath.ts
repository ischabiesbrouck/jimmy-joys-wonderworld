import type { RoadNode } from './RoadNetwork';

/** A spot on a directed road edge a→b: distance along it and how far to its right it lies. */
export interface EdgeSpot {
  a: RoadNode;
  b: RoadNode;
  length: number;
  /** Distance along a→b. */
  t: number;
  /** Signed distance to the right of travel (same convention as the traffic lane offset). */
  lateral: number;
}

/**
 * The directed road edge whose right-hand curb is closest to (x, z): the
 * point must lie `minLateral`..`maxLateral` to the right of travel and at
 * least `margin` from either end. City streets are preferred over highways.
 */
export function nearestEdge(nodes: readonly RoadNode[], x: number, z: number, minLateral: number, maxLateral: number, margin: number): EdgeSpot | null {
  let best: EdgeSpot | null = null;
  let bestScore = Infinity;
  for (const a of nodes) {
    if (Math.abs(a.x - x) > 260 || Math.abs(a.z - z) > 260) continue;
    for (const id of a.neighbors) {
      const b = nodes[id];
      if (!b) continue;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < margin * 2 + 1) continue;
      const dx = (b.x - a.x) / length;
      const dz = (b.z - a.z) / length;
      const t = (x - a.x) * dx + (z - a.z) * dz;
      const lateral = (x - a.x) * -dz + (z - a.z) * dx;
      if (t < margin || t > length - margin || lateral < minLateral || lateral > maxLateral) continue;
      const score = Math.abs(lateral - (minLateral + maxLateral) / 2) + (a.junction && b.junction ? 0 : 6);
      if (score < bestScore) {
        bestScore = score;
        best = { a, b, length, t, lateral };
      }
    }
  }
  return best;
}

/** The node nearest to (x, z). */
export function nearestNode(nodes: readonly RoadNode[], x: number, z: number, filter: (n: RoadNode) => boolean = () => true): RoadNode | null {
  let best: RoadNode | null = null;
  let bestD = Infinity;
  for (const n of nodes) {
    if (!filter(n)) continue;
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

/** Shortest route of node ids from `from` to `to` (A*), both included; null if unreachable. */
export function findPath(nodes: readonly RoadNode[], from: RoadNode, to: RoadNode): number[] | null {
  const g = new Map<number, number>([[from.id, 0]]);
  const came = new Map<number, number>();
  const open: Array<{ id: number; f: number }> = [{ id: from.id, f: 0 }];
  const closed = new Set<number>();
  const h = (n: RoadNode): number => Math.hypot(n.x - to.x, n.z - to.z);
  while (open.length > 0) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if ((open[i]?.f ?? Infinity) < (open[k]?.f ?? Infinity)) k = i;
    const { id } = open.splice(k, 1)[0] as { id: number; f: number };
    if (id === to.id) {
      const path = [id];
      for (let c = came.get(id); c !== undefined; c = came.get(c)) path.unshift(c);
      return path;
    }
    if (closed.has(id)) continue;
    closed.add(id);
    const node = nodes[id];
    if (!node) continue;
    for (const nid of node.neighbors) {
      const n = nodes[nid];
      if (!n || closed.has(nid)) continue;
      const cost = (g.get(id) ?? 0) + Math.hypot(n.x - node.x, n.z - node.z);
      if (cost < (g.get(nid) ?? Infinity)) {
        g.set(nid, cost);
        came.set(nid, id);
        open.push({ id: nid, f: cost + h(n) });
      }
    }
    if (closed.size > 6000) break;
  }
  return null;
}
