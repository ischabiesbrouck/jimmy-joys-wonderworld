import * as THREE from 'three';
import { gaitOf, stepRate } from '../entities/npc/NpcMotion';
import type { NpcLook, NpcRenderer } from '../entities/npc/NpcRenderer';

/**
 * Development only: do the feet stay put? Walks one person through a full cycle and measures how fast the shoe that
 * is on the ground moves over it, as a share of the walking speed (0 = planted, 1 = skating), and how far the lowest
 * point of the shoes is from the ground (m).
 */
export function slide(people: NpcRenderer, look: NpcLook, stride: number, speed: number, stoop = 0): Record<string, unknown> {
  const dt = 1 / 60;
  let phase = 0;
  let z0 = 0;
  let frames = 0;
  const slips: number[] = [];
  let before: Array<[number, number]> = [];
  let on = 0;
  let lowest = 9;
  let highest = -9;
  for (let i = 0; phase < Math.PI * 2; i++) {
    frames = i;
    people.begin();
    people.add(new THREE.Vector3(0, 0, z0), 0, look, { phase, stride, sit: 0, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: 3, stoop });
    const f = (people as unknown as { foot: { mesh: THREE.InstancedMesh } }).foot.mesh.instanceMatrix.array;
    const points: Array<[number, number]> = [];
    for (const o of [0, 16]) for (const z of [-0.08, 0.155]) points.push([f[o + 5]! * -0.072 + f[o + 9]! * z + f[o + 13]!, f[o + 6]! * -0.072 + f[o + 10]! * z + f[o + 14]!]);
    if (i > 0) slips.push(Math.abs(points[on]![1] - before[on]![1]) / dt / speed);
    on = points.reduce((low, p, n) => (p[0] < points[low]![0] ? n : low), 0);
    lowest = Math.min(lowest, points[on]![0]);
    highest = Math.max(highest, points[on]![0]);
    before = points;
    phase += dt * speed * stepRate(look, phase, stride, stoop);
    z0 += speed * dt;
  }
  slips.sort((a, b) => a - b);
  const g = gaitOf(look);
  return { gait: `${g.a}+${g.b}*${g.mix.toFixed(2)}`, cyclesPerSecond: +(60 / frames).toFixed(2), median: +slips[slips.length >> 1]!.toFixed(2), p90: +slips[Math.floor(slips.length * 0.9)]!.toFixed(2), ground: [+lowest.toFixed(3), +highest.toFixed(3)] };
}
