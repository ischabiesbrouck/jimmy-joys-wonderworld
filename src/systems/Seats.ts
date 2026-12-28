import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { Player } from '../entities/Player';
import type { Poi } from '../world/city/Poi';
import type { WorldGenerator } from '../world/WorldGenerator';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;

/**
 * Sitting down: near any bench in town, "E Sit down" puts the explorer on
 * it (a great way to get your breath back, stamina refills three times as
 * fast). Push the stick or jump to get up again.
 */
export class Seats implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private benches: Poi[] = [];
  private scan = 0;
  private near: Poi | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const p = this.player;
    const prompts = this.engine.prompts;
    if (p.driving || p.indoors || p.actions.riding || p.actions.seat || p.actions.tumble > 0) {
      prompts.set('seat', null);
      return;
    }
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.3;
      this.benches = this.world.city.poisNear(p.renderPosition.x, p.renderPosition.z, 8).filter((q) => q.kind === 'bench');
    }
    this.near = null;
    let best = 1.6;
    const feetY = p.renderPosition.y - CENTER_OFFSET;
    for (const b of this.benches) {
      const d = Math.hypot(b.x - p.renderPosition.x, b.z - p.renderPosition.z);
      if (d < best && Math.abs(b.y - feetY) < 0.8) {
        best = d;
        this.near = b;
      }
    }
    prompts.set('seat', this.near ? this.engine.i18n.t('sitDown') : null, 'hand');
    if (this.near && this.engine.input.snapshot.interactPressed && prompts.isTop('seat')) {
      // The bench POI stands just in front of the seat: sit back onto it.
      const b = this.near;
      p.sit({ x: b.x - Math.sin(b.facing) * 0.3, y: b.y, z: b.z - Math.cos(b.facing) * 0.3, facing: b.facing });
      prompts.set('seat', null);
    }
  }
}
