import * as THREE from 'three';
import { type GameDef, type GameId, MINIGAMES, better, starsFor } from '../config/minigames';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import type { VehicleManager } from '../entities/vehicles/VehicleManager';
import type { MapGoal } from '../ui/map/MapGoals';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { AlpsLife } from './AlpsLife';
import { type Cast, looks } from './play/Cast';
import { BellTune, Memory } from './play/games/BoardGames';
import { ConeSlalom, Parkour, RingFlight, SledSlalom } from './play/games/CourseGames';
import { BalloonPop, CoinHunt, FruitCatch, Penalties } from './play/games/FieldGames';
import { type Kit, type SmallGame, clear } from './play/games/Kit';
import { PlayCard, clock } from './play/PlayCard';

const MAKE: Record<GameId, new (kit: Kit) => SmallGame> = {
  coins: CoinHunt, balloons: BalloonPop, fruit: FruitCatch, penalty: Penalties, parkour: Parkour, rings: RingFlight, cones: ConeSlalom, sled: SledSlalom, bells: BellTune, memory: Memory,
};
/** Coins per star, and for every star you hadn't earned before. */
const PER_STAR = 4;
const NEW_STAR = 8;

export interface GameResult {
  id: GameId;
  score: number;
  stars: number;
  /** Stopped before the end. */
  quit: boolean;
}

export interface GameRow {
  def: GameDef;
  stars: number;
  best: string | null;
}

interface Run {
  def: GameDef;
  game: SmallGame;
  /** Counting down (s left); 0: playing. */
  count: number;
  onDone: ((r: GameResult) => void) | null;
}

/**
 * Ten small games. Most are on the field next to the race track, two in the
 * mountains and one at the library. Somebody stands by each of them: ask, and
 * off you go. Up to three stars, coins for every star, and your best score is kept.
 */
export class Minigames implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly cast: Cast;
  private readonly kit: Kit;
  private readonly card: PlayCard;
  private readonly best = new Map<GameId, number>();
  private run: Run | null = null;
  private guiding: GameDef | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player, vehicles: VehicleManager, cameraRig: CameraRig, cast: Cast, alps: AlpsLife) {
    this.engine = engine;
    this.player = player;
    this.cast = cast;
    this.card = new PlayCard(engine.uiRoot);
    const group = new THREE.Group();
    group.name = 'Minigame';
    engine.scene.add(group);
    this.kit = {
      engine, world, player, vehicles, cameraRig, cast, alps, group,
      t: (key) => engine.i18n.t(key),
      sound: (kind, note) => engine.events.emit('play:sound', { kind, note }),
      shout: (text) => this.card.shout(text),
      put: (x, y, z, facing) => {
        player.halt();
        if (player.sled.on) player.setSledding(false);
        player.teleport(new THREE.Vector3(x, y + 0.75, z), facing);
        cameraRig.yaw = facing + Math.PI;
      },
    };
    for (const def of MINIGAMES) {
      cast.add({
        id: `game:${def.id}`, name: def.name, emoji: def.emoji, x: def.x, z: def.z, facing: def.facing, prompt: 'gamePlay',
        look: looks(def.look), talk: () => this.offer(def),
      });
    }
  }

  get active(): boolean {
    return this.run !== null;
  }

  list(): GameRow[] {
    return MINIGAMES.map((def) => {
      const b = this.best.get(def.id);
      return { def, stars: b === undefined ? 0 : starsFor(def, b), best: b === undefined ? null : this.score(def, b) };
    });
  }

  get stars(): number {
    return this.list().reduce((n, r) => n + r.stars, 0);
  }

  /** Show the way to a game on the maps. */
  guide(id: GameId): void {
    this.guiding = MINIGAMES.find((g) => g.id === id) ?? null;
  }

  goals(): MapGoal[] {
    if (this.run) return [];
    return MINIGAMES.map((g) => ({ x: g.x, z: g.z, kind: g === this.guiding ? 'task' : 'game', emoji: g.emoji }));
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ best: Object.fromEntries(this.best) }),
      apply: (data) => {
        const d = data as { best?: Record<string, unknown> } | null;
        for (const g of MINIGAMES) {
          const n = d?.best?.[g.id];
          if (typeof n === 'number' && Number.isFinite(n) && n >= 0) this.best.set(g.id, n);
        }
      },
    };
  }

  // ---- asking for a game -------------------------------------------------------------------------------

  private score(def: GameDef, n: number): string {
    return def.timed ? clock(n, true) : `${n} ${this.kit.t(def.id === 'memory' ? 'playTurns' : def.id === 'penalty' ? 'playGoals' : def.id === 'bells' ? 'playNotes' : 'playPointsWord')}`;
  }

  private offer(def: GameDef): void {
    const { t } = this.kit;
    const b = this.best.get(def.id);
    const record = b === undefined ? '' : ` ${t('playRecord')} ${this.score(def, b)}${'⭐'.repeat(starsFor(def, b))}.`;
    this.cast.ask(`game:${def.id}`, `${t(def.how)}${record}`, [
      { label: t('playStart'), pick: () => this.begin(def.id) },
      { label: t('notNow'), pick: () => this.cast.close() },
    ]);
  }

  begin(id: GameId, onDone: ((r: GameResult) => void) | null = null): void {
    if (this.run) return;
    const def = MINIGAMES.find((g) => g.id === id)!;
    this.cast.close();
    if (this.guiding === def) this.guiding = null;
    // (Things in your hands and on your back stay out of the way.)
    if (id !== 'rings' && this.player.jetpack.equipped) this.player.jetpack.toggle();
    this.player.packedAway = true;
    const game = new MAKE[id](this.kit);
    this.run = { def, game, count: game.atOnce ? 0 : 3, onDone };
    if (!game.window && !game.atOnce) {
      this.card.shout('3');
      this.kit.sound('tick');
    }
  }

  // ---- per frame -----------------------------------------------------------------------------------------

  /** Before anything moves (main calls this first): stand still while counting down or looking at a board. */
  hold(): void {
    const r = this.run;
    if (!r) return;
    const s = this.engine.input.snapshot;
    if (r.count > 0 || r.game.window || this.cast.talking) {
      s.moveX = s.moveY = 0;
      s.jumpHeld = r.def.id === 'cones';
      s.jumpPressed = s.rollPressed = false;
      s.interactPressed = false;
    } else r.game.hold?.(s);
    // No glider, phone or lightsaber halfway through a game.
    s.sledPressed = s.saberPressed = s.phonePressed = s.dancePressed = s.backpackPressed = s.mapPressed = false;
    s.jetpackPressed = false;
  }

  update(dt: number): void {
    const p = this.player.renderPosition;
    if (this.guiding && Math.hypot(p.x - this.guiding.x, p.z - this.guiding.z) < 10) this.guiding = null;
    const r = this.run;
    if (!r || dt <= 0) return;
    if (r.count > 0) {
      const before = Math.ceil(r.count);
      r.count -= dt;
      const now = Math.ceil(r.count);
      if (now < before) {
        this.card.shout(now > 0 ? String(now) : this.kit.t('playGo'));
        this.kit.sound(now > 0 ? 'tick' : 'go');
      }
      this.show(r);
      return;
    }
    // (Time stands still while you're asked whether you want to stop.)
    if (!this.cast.talking) r.game.update(dt);
    if (r.game.result !== null) {
      this.finish(r, r.game.result);
      return;
    }
    if (r.game.away()) {
      this.stop(true);
      return;
    }
    this.show(r);
    if (r.game.usesKey || r.game.window) return;
    this.engine.prompts.set('race', this.kit.t('playStop'), 'pause');
    if (!this.engine.input.snapshot.interactPressed || !this.engine.prompts.isTop('race')) return;
    this.cast.ask({ emoji: r.def.emoji, name: r.def.name }, this.kit.t('playStopAsk'), [
      { label: this.kit.t('playOn'), pick: () => this.cast.close() },
      { label: this.kit.t('playStop'), pick: () => {
        this.cast.close();
        this.stop(true);
      } },
    ]);
  }

  dispose(): void {
    this.stop(true);
    this.card.dispose();
    this.kit.group.removeFromParent();
  }

  private show(r: Run): void {
    const cells = r.game.cells();
    if (cells.length) this.card.show(cells);
  }

  private stop(quit: boolean, score = 0): void {
    const r = this.run;
    if (!r) return;
    this.run = null;
    this.player.packedAway = false;
    this.engine.prompts.set('race', null);
    this.card.hide();
    r.game.end();
    clear(this.kit.group);
    if (quit) r.onDone?.({ id: r.def.id, score: 0, stars: 0, quit: true });
    else r.onDone?.({ id: r.def.id, score, stars: starsFor(r.def, score), quit: false });
  }

  private finish(r: Run, raw: number): void {
    const { t } = this.kit;
    const { def } = r;
    const score = def.timed ? Math.round(raw * 10) / 10 : raw;
    const stars = starsFor(def, score);
    const old = this.best.get(def.id);
    const had = old === undefined ? 0 : starsFor(def, old);
    const record = old === undefined || better(def, score, old);
    if (record) this.best.set(def.id, score);
    const coins = stars * PER_STAR + Math.max(0, stars - had) * NEW_STAR;
    this.kit.sound(stars > 0 ? 'win' : 'go');
    this.stop(false, score);
    if (coins > 0) this.engine.events.emit('money:reward', { amount: coins, reason: 'moneyGame' });
    this.engine.events.emit('game:done', { id: def.id, stars, total: this.stars });
    void this.engine.save.saveAll();
    if (stars > 0 && !this.player.driving) this.player.cheer();
    if (r.onDone) return;
    const next = def.stars[stars];
    const text = [
      `${stars > 0 ? '⭐'.repeat(stars) : t('playNoStar')} ${this.score(def, score)}${record && old !== undefined ? ` (${t('raceNewRecord')})` : ''}.`,
      coins > 0 ? `+${coins} 🪙` : '',
      next === undefined ? t('playAllStars') : `${t('playNextStar')} ${this.score(def, next)}.`,
    ].filter(Boolean).join(' ');
    this.cast.ask({ emoji: def.emoji, name: def.name }, text, [
      { label: t('raceAgain'), pick: () => this.begin(def.id) },
      { label: t('raceReady'), pick: () => this.cast.close() },
    ]);
  }
}
