import { CIRCUIT } from '../config/circuit';
import { AIRPORT, SITES, THEMEPARK } from '../config/sites';
import { smoothstep } from '../core/MathUtils';

/** 0..1: how much (x, z) is inside a city/town (flat street level) or the airport zone. */
export function urbanWeight(x: number, z: number): number {
  let w = 0;
  for (const site of SITES) {
    const d = Math.hypot(x - site.x, z - site.z);
    const r = site.radius + 45;
    if (d < r + site.blend) w = Math.max(w, 1 - smoothstep(r, r + site.blend, d));
  }
  for (const a of [AIRPORT.zone, THEMEPARK.zone, CIRCUIT.zone]) {
    const dx = Math.max(a.x0 - x, 0, x - a.x1);
    const dz = Math.max(a.z0 - z, 0, z - a.z1);
    if (dx < a.blend && dz < a.blend) w = Math.max(w, 1 - smoothstep(0, a.blend, Math.hypot(dx, dz)));
  }
  return w;
}
