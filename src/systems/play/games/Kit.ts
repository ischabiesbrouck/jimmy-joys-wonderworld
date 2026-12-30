import * as THREE from 'three';
import type { CameraRig } from '../../../core/CameraRig';
import type { Engine } from '../../../core/Engine';
import type { StringKey } from '../../../core/I18n';
import type { InputSnapshot } from '../../../core/Input';
import type { Player } from '../../../entities/Player';
import type { VehicleManager } from '../../../entities/vehicles/VehicleManager';
import type { WorldGenerator } from '../../../world/WorldGenerator';
import type { AlpsLife } from '../../AlpsLife';
import type { Cast } from '../Cast';
import type { Cell } from '../PlayCard';

export type Sound = 'tick' | 'go' | 'good' | 'bad' | 'win' | 'note';

/** What a small game has to work with. */
export interface Kit {
  engine: Engine;
  world: WorldGenerator;
  player: Player;
  cameraRig: CameraRig;
  vehicles: VehicleManager;
  alps: AlpsLife;
  cast: Cast;
  /** Everything a game puts in the world goes in here; it's emptied afterwards. */
  group: THREE.Group;
  t: (key: StringKey) => string;
  sound(kind: Sound, note?: number): void;
  shout(text: string): void;
  /** Puts you on your feet somewhere, looking that way. */
  put(x: number, y: number, z: number, facing: number): void;
}

export interface SmallGame {
  /** The score, as soon as the game is over. */
  readonly result: number | null;
  /** Off we go without counting down. */
  readonly atOnce?: boolean;
  /** Uses E itself, so there's no "stop" on that key. */
  readonly usesKey?: boolean;
  /** Played in a window: you stand still. */
  readonly window?: boolean;
  /** Before anything moves: what the player's own input may still do. */
  hold?(input: InputSnapshot): void;
  update(dt: number): void;
  cells(): Cell[];
  /** Wandered off? */
  away(): boolean;
  end(): void;
}

/** A plain material that belongs to one game (thrown away with it). */
export const paint = (color: number, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });

export function mesh(group: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  group.add(o);
  return o;
}

/** Empty a group and throw away what was in it. */
export function clear(group: THREE.Object3D): void {
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
  });
  group.clear();
}

/** A gate you go through in one direction: two posts, `half` metres either side of the middle. */
export interface Gate {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  half: number;
  posts: THREE.Object3D[];
}

/** Follows someone through a row of gates, one after the other. */
export class GateRun {
  next = 0;
  missed = 0;
  private along = -99;
  private readonly gates: readonly Gate[];

  constructor(gates: readonly Gate[]) {
    this.gates = gates;
  }

  get done(): boolean {
    return this.next >= this.gates.length;
  }

  /** What happened since the last time: through it, past it, or nothing. */
  step(x: number, z: number): 'through' | 'past' | null {
    const g = this.gates[this.next];
    if (!g) return null;
    const along = (x - g.x) * g.dx + (z - g.z) * g.dz;
    const side = Math.abs((x - g.x) * g.dz - (z - g.z) * g.dx);
    const crossed = this.along < 0 && this.along > -14 && along >= 0 && side < 24;
    this.along = along;
    if (!crossed) return null;
    this.next++;
    this.along = -99;
    if (side < g.half) return 'through';
    this.missed++;
    return 'past';
  }
}
