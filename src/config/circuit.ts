/**
 * The race track, south of Wonder City: a flat field with one lap of asphalt
 * and the paddock along its south side. Pure data and maths (the terrain
 * worker colours the ground with it).
 */
export const CIRCUIT = {
  zone: { x0: 296, x1: 806, z0: 612, z1: 1064, blend: 70 },
  /** Asphalt from the middle to the edge (m). */
  half: 6.5,
  /** The wall stands this far from the middle. */
  wall: 13,
  /** The paddock: where you drive in from the road, park and look for the marshal. */
  paddock: { x0: 296, x1: 748, z0: 924, z1: 956 },
  /** Lanes between the paddock and the track (x0, x1). */
  lanes: [[432, 446], [664, 678]] as ReadonlyArray<readonly [number, number]>,
  /** The marshal's desk in the paddock. */
  desk: { x: 556, z: 930 },
  gate: { x: 300, z: 940 },
  /** Start and finish: this far along the lap from the first control point. */
  points: [
    [400, 896], [480, 898], [570, 898], [660, 897], [728, 888], [764, 856], [766, 812], [734, 780], [682, 772], [640, 748], [642, 712], [690, 690], [724, 664], [700, 636], [630, 632],
    [556, 640], [512, 672], [494, 722], [462, 764], [418, 756], [398, 712], [386, 662], [352, 646], [330, 680], [326, 750], [328, 820], [346, 872],
  ] as ReadonlyArray<readonly [number, number]>,
} as const;

/** A point in the middle of the track. */
export interface TrackPoint {
  x: number;
  z: number;
  /** Direction of travel (unit). */
  dx: number;
  dz: number;
  /** Metres from the start of the lap. */
  s: number;
  /** How sharply it bends (1 / radius; positive: to the left). */
  bend: number;
}

const STEP = 2;
const CELL = 16;

/** The lap as points two metres apart (Catmull-Rom through the control points). */
function sampleTrack(): { points: TrackPoint[]; length: number } {
  const c = CIRCUIT.points;
  const n = c.length;
  const fine: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [c[(i + n - 1) % n]!, c[i]!, c[(i + 1) % n]!, c[(i + 2) % n]!];
    for (let k = 0; k < 24; k++) {
      const t = k / 24;
      const f = (a: number, b: number, d: number, e: number): number => 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
      fine.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  const at: number[] = [0];
  for (let i = 0; i < fine.length; i++) {
    const [a, b] = [fine[i]!, fine[(i + 1) % fine.length]!];
    at.push(at[i]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = at[at.length - 1]!;
  const count = Math.round(length / STEP);
  const points: TrackPoint[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / count) * length;
    while (at[j + 1]! < s) j++;
    const [a, b] = [fine[j]!, fine[(j + 1) % fine.length]!];
    const t = (s - at[j]!) / (at[j + 1]! - at[j]! || 1);
    points.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: 0, dz: 1, s, bend: 0 });
  }
  points.forEach((p, i) => {
    const [a, b] = [points[(i + count - 1) % count]!, points[(i + 1) % count]!];
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.dx = (b.x - a.x) / d;
    p.dz = (b.z - a.z) / d;
  });
  points.forEach((p, i) => {
    const [a, b] = [points[(i + count - 3) % count]!, points[(i + 3) % count]!];
    p.bend = (a.dz * b.dx - a.dx * b.dz) / (6 * STEP);
  });
  return { points, length };
}

export const TRACK = sampleTrack();

const grid = new Map<number, number[]>();
const key = (cx: number, cz: number): number => cx * 4096 + cz;
TRACK.points.forEach((p, i) => {
  const k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
  const list = grid.get(k);
  if (list) list.push(i);
  else grid.set(k, [i]);
});

/** The nearest point of the track within about 16 m: how far along, and how far to the right of the middle. */
export function onTrack(x: number, z: number): { index: number; s: number; right: number; away: number } | null {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  let best = -1;
  let bestD = Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const k of grid.get(key(cx + i, cz + j)) ?? []) {
        const p = TRACK.points[k]!;
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < bestD) [best, bestD] = [k, d];
      }
    }
  }
  if (best < 0) return null;
  const p = TRACK.points[best]!;
  const right = (x - p.x) * -p.dz + (z - p.z) * p.dx;
  const along = (x - p.x) * p.dx + (z - p.z) * p.dz;
  return { index: best, s: (p.s + along + TRACK.length) % TRACK.length, right, away: Math.sqrt(bestD) };
}

/** The middle of the track `s` metres into the lap (wraps round), `right` metres to the right. */
export function trackAt(s: number, right = 0): { x: number; z: number; facing: number; bend: number } {
  const n = TRACK.points.length;
  const f = ((((s / TRACK.length) * n) % n) + n) % n;
  const i = Math.floor(f);
  const t = f - i;
  const a = TRACK.points[i]!;
  const b = TRACK.points[(i + 1) % n]!;
  const dx = a.dx + (b.dx - a.dx) * t;
  const dz = a.dz + (b.dz - a.dz) * t;
  return { x: a.x + (b.x - a.x) * t - dz * right, z: a.z + (b.z - a.z) * t + dx * right, facing: Math.atan2(dx, dz), bend: a.bend + (b.bend - a.bend) * t };
}

/** Start and finish line, in metres along the lap. */
export const START_S = onTrack(556, 898)!.s;

const inRect = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** Asphalt: the track, the paddock and the lanes between them. */
export function circuitGround(x: number, z: number): 'street' | 'grass' {
  if (inRect(CIRCUIT.paddock, x, z)) return 'street';
  if (z > 896 && z <= CIRCUIT.paddock.z0 && CIRCUIT.lanes.some(([a, b]) => x >= a && x <= b)) return 'street';
  const t = onTrack(x, z);
  return t && t.away <= CIRCUIT.half + 0.3 ? 'street' : 'grass';
}

export const inCircuit = (x: number, z: number, margin = 0): boolean =>
  x >= CIRCUIT.zone.x0 - margin && x <= CIRCUIT.zone.x1 + margin && z >= CIRCUIT.zone.z0 - margin && z <= CIRCUIT.zone.z1 + margin;
