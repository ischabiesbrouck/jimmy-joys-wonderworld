import type { Random } from '../../core/Random';
import type { Pedestrian } from './Pedestrian';

/** What crowd add-ons (transit riders, games, dogs) may ask of the pedestrian system. */
export interface CrowdHost {
  readonly people: readonly Pedestrian[];
  readonly rng: Random;
  /** Add a person standing at (x, z) (they pop in); null if the crowd is full. */
  spawnPerson(x: number, z: number, kind?: 'child' | 'adult'): Pedestrian | null;
  /** Free a person from benches and chats before giving them a new job. */
  release(p: Pedestrian): void;
  /** Let a person pick their next destination. */
  finished(p: Pedestrian): void;
  say(p: Pedestrian, text: string, seconds: number): void;
  groundY(x: number, z: number): number;
}
