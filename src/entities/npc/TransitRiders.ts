import type { TransitStop } from '../../systems/TrafficTransit';
import type { Poi } from '../../world/city/Poi';
import type { CrowdHost } from './CrowdHost';
import type { Pedestrian } from './Pedestrian';

/**
 * People and public transport: when a bus opens its doors, everyone
 * waiting at that stop hurries over and climbs aboard, and a few passengers
 * step off. A taxi pulling over picks up someone nearby, or drops off a
 * passenger who then goes about their day.
 */
export function handleTransitStop(stop: TransitStop, host: CrowdHost): void {
  const door: Poi = { kind: 'door', x: stop.x, y: stop.y, z: stop.z, facing: stop.facing };
  const near = (p: Pedestrian, r: number): boolean => Math.hypot(p.pos.x - stop.x, p.pos.z - stop.z) < r;
  const free = (p: Pedestrian): boolean => p.appear >= 1 && !p.busy && p.state !== 'play' && p.state !== 'enter';

  let boarding = 0;
  if (stop.kind === 'bus') {
    for (const p of host.people) {
      const waiting = p.target?.kind === 'busstop' && (p.state === 'wait' || p.state === 'walk') && near(p, 18);
      if (!waiting || !free(p)) continue;
      board(p, door, host);
      boarding++;
    }
  } else if (host.rng.chance(0.6)) {
    const rider = host.people.find((p) => free(p) && near(p, 14) && p.look.scale > 0.8 && !p.dog);
    if (rider) {
      board(rider, door, host);
      host.say(rider, '🚕', 1.8);
      boarding++;
    }
  }

  // Passengers getting off (a couple for buses, one for a taxi that nobody hailed).
  const off = stop.kind === 'bus' ? host.rng.int(0, 3) : boarding === 0 ? 1 : 0;
  for (let i = 0; i < off; i++) {
    const back = 0.6 + i * 0.7;
    const x = stop.x - Math.sin(stop.facing) * back + Math.cos(stop.facing) * (i - 1) * 0.6;
    const z = stop.z - Math.cos(stop.facing) * back - Math.sin(stop.facing) * (i - 1) * 0.6;
    const p = host.spawnPerson(x, z, stop.kind === 'taxi' ? 'adult' : undefined);
    if (p) p.heading = stop.facing + Math.PI;
  }
}

/** Walk (briskly) to the door, then step in and vanish. */
function board(p: Pedestrian, door: Poi, host: CrowdHost): void {
  host.release(p);
  p.setRoute([{ x: door.x, z: door.z, crossing: false }], door);
  p.jog = true;
}
