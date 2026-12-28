import { CITY } from '../../config/city';
import type { Random } from '../../core/Random';
import { type BoxSpec, type Lot, type SectorBuilders, house } from './Buildings';
import type { CityBlock } from './CityLayout';
import { IN } from './LandmarkKit';
import { midrise } from './Midrises';
import type { PoiSink } from './Poi';
import { tower } from './Skyscrapers';
import type { PropSink } from './Streets';
import { townStyle } from './TownStyle';

/**
 * Fill an ordinary (non-landmark) block by district:
 * downtown towers, midtown perimeter blocks with a courtyard,
 * suburban houses facing the streets.
 */
export function buildBlock(b: SectorBuilders, block: CityBlock, rng: Random, props: PropSink, boxes: BoxSpec[], pois: PoiSink): void {
  const { x, z } = block;
  const G = CITY.groundY;
  // (Park blocks are built by Parks.buildPark.)
  if (block.kind === 'downtown') {
    // Taller toward the center; sometimes one big tower fills the block.
    const height = 50 + (1 - block.dist / CITY.downtownRadius) * 90;
    if (rng.chance(0.3)) {
      tower(b, { x0: x - IN + 4, z0: z - IN + 4, x1: x + IN - 4, z1: z + IN - 4, front: 's' }, rng, height * rng.range(0.9, 1.25), boxes, pois);
      return;
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const lot: Lot = {
        x0: sx < 0 ? x - IN : x + 0.5,
        z0: sz < 0 ? z - IN : z + 0.5,
        x1: sx < 0 ? x - 0.5 : x + IN,
        z1: sz < 0 ? z - 0.5 : z + IN,
        front: sz < 0 ? 'n' : 's',
      };
      tower(b, lot, rng, height * rng.range(0.55, 1.1), boxes, pois);
    }
    return;
  }
  if (block.kind === 'midtown') {
    // Towns are villages: low buildings round the green (Wonder City goes taller toward its center).
    const maxFloors = block.site !== 0 ? 4 : block.dist < 240 ? 10 : 7;
    const w = (2 * IN) / 3;
    for (let k = 0; k < 3; k++) {
      midrise(b, { x0: x - IN + k * w, z0: z - IN, x1: x - IN + (k + 1) * w, z1: z - IN + 20, front: 'n' }, rng, maxFloors, boxes, pois);
      midrise(b, { x0: x - IN + k * w, z0: z + IN - 20, x1: x - IN + (k + 1) * w, z1: z + IN, front: 's' }, rng, maxFloors, boxes, pois);
    }
    midrise(b, { x0: x - IN, z0: z - IN + 20, x1: x - IN + 20, z1: z + IN - 20, front: 'w' }, rng, maxFloors, boxes, pois);
    midrise(b, { x0: x + IN - 20, z0: z - IN + 20, x1: x + IN, z1: z + IN - 20, front: 'e' }, rng, maxFloors, boxes, pois);
    return;
  }
  // Suburb: houses around the block facing the streets, trees in the yards.
  const w = (2 * IN) / 4;
  for (let k = 0; k < 4; k++) {
    house(b, { x0: x - IN + k * w, z0: z - IN, x1: x - IN + (k + 1) * w, z1: z - IN + 15, front: 'n' }, rng, boxes, pois);
    house(b, { x0: x - IN + k * w, z0: z + IN - 15, x1: x - IN + (k + 1) * w, z1: z + IN, front: 's' }, rng, boxes, pois);
  }
  for (const k of [1, 2]) {
    house(b, { x0: x - IN, z0: z - IN + k * w, x1: x - IN + 15, z1: z - IN + (k + 1) * w, front: 'w' }, rng, boxes, pois);
    house(b, { x0: x + IN - 15, z0: z - IN + k * w, x1: x + IN, z1: z - IN + (k + 1) * w, front: 'e' }, rng, boxes, pois);
  }
  for (let i = 0; i < 5; i++) {
    props.add(townStyle().tree, x + rng.range(-12, 12), G, z + rng.range(-12, 12), rng.range(0, 6), rng.range(1, 1.4));
  }
}

