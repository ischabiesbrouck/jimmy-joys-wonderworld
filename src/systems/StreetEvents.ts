import * as THREE from 'three';
import { serviceAt } from '../config/churchHours';
import type { ChurchId } from '../config/churches';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import { Dogs } from '../entities/npc/Dogs';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import type { CrowdContext, Hazard } from '../entities/npc/Pedestrian';
import { SidewalkNav } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { LANDMARK_ENTRANCES } from '../interiors/Entrances';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';
import type { Pedestrians } from './Pedestrians';
import { Confetti } from './street/Confetti';
import { Band, DanceParty, Groceries, Joggers, LostBalloon, RunawayDog, SnowballFight, Tour, Wedding } from './street/Happenings';
import { type Happening, type Spot, Stage } from './street/Stage';
import type { Traffic } from './Traffic';

const KINDS = ['joggers', 'tour', 'band', 'dog', 'groceries', 'wedding', 'dance', 'balloon', 'snow'] as const;
export type HappeningKind = (typeof KINDS)[number];

const FAR = 150;

/**
 * Every now and then something happens in the street where you are: a brass
 * band marches past, a dog slips its leash, a shopping bag tears, newlyweds
 * come out of a church, people start to dance. Which one, and when, is up
 * to chance; you can watch, help, or walk on.
 */
export class StreetEvents implements GameSystem, CrowdContext {
  readonly hazards: readonly Hazard[] = [];
  /** Doing something that shouldn't be disturbed (a race, a small game, the story). */
  quiet: () => boolean = () => false;
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly rng = new Random((Date.now() & 0xffffff) | 1);
  private readonly renderer = new NpcRenderer(26, 2);
  private readonly bubbles = new SpeechBubbles();
  private readonly dogs = new Dogs();
  private readonly confetti = new Confetti();
  private readonly stage: Stage;
  private readonly obstacles: THREE.Vector3[] = [];
  private readonly doors: Array<Spot & { church: ChurchId }> = [];
  private now: Happening | null = null;
  private kind: HappeningKind | null = null;
  private readonly recent: HappeningKind[] = [];
  private next = 25;

  constructor(engine: Engine, world: WorldGenerator, player: Player, parts: { pedestrians: Pedestrians; traffic: Traffic; atmosphere: Atmosphere }) {
    this.engine = engine;
    this.player = player;
    this.atmosphere = parts.atmosphere;
    this.stage = new Stage({ engine, world, player, crowd: parts.pedestrians, nav: new SidewalkNav(world.map.layout), rng: this.rng, bubbles: this.bubbles, dogs: this.dogs, confetti: this.confetti });
    engine.scene.add(this.renderer.group, this.bubbles.group, this.dogs.group, this.confetti.mesh, this.stage.group);
    parts.traffic.addObstacles(() => this.obstacles);
    for (const e of LANDMARK_ENTRANCES) if (e.key.startsWith('church:')) this.doors.push({ x: e.x, z: e.z - 1.2, church: e.key.slice(7) as ChurchId });
    this.bubbles.onSay = (id, text) => {
      const p = this.stage.people.get(id);
      if (!p) return;
      p.speakTimer = 1.4;
      engine.events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.5 * p.look.scale, z: p.pos.z, kid: p.look.scale < 0.8, text, id });
    };
    if (import.meta.env.DEV) engine.debug.set('street', () => (this.now ? `${this.kind}` : `next in ${this.next.toFixed(0)} s`));
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const me = this.player.renderPosition;
    if (this.now) {
      const { at } = this.now;
      if (this.now.update(dt) || Math.hypot(at.x - me.x, at.z - me.z) > FAR || this.player.indoors) this.finish();
    } else {
      this.next -= dt;
      if (this.next <= 0) this.next = this.begin(this.choose()) ? 0 : 8;
    }
    const { people } = this.stage;
    this.obstacles.length = 0;
    this.renderer.begin();
    for (const p of people.values()) {
      p.update(dt, this);
      if (p.gone) {
        people.delete(p.id);
        this.bubbles.release(p.id);
        continue;
      }
      this.obstacles.push(p.pos);
      const grown = p.appear < 1 ? 1 - (1 - Math.max(0, p.appear)) ** 3 : 1;
      if (grown > 0.02) this.renderer.add(p.pos, p.heading, grown < 1 ? { ...p.look, scale: p.look.scale * grown } : p.look, p.pose);
    }
    this.renderer.commit();
    this.dogs.group.visible = this.dogs.count > 0;
    if (this.dogs.count > 0) this.dogs.update(dt, (x, z) => this.groundY(x, z), this.rng);
    this.confetti.update(dt);
    this.bubbles.update(dt, (id, out) => {
      const p = people.get(id);
      return p ? (this.renderer.headTop(p.pos, p.look, 0, out), true) : false;
    });
    this.offer();
  }

  dispose(): void {
    this.now?.dispose();
    this.engine.prompts.set('street', null);
    this.renderer.dispose();
    this.bubbles.dispose();
    this.dogs.dispose();
    this.confetti.dispose();
    this.stage.group.removeFromParent();
  }

  /** Start one now (true if there was room for it). */
  begin(kind: HappeningKind | null): boolean {
    if (!kind || this.now) return false;
    this.now = this.create(kind);
    if (!this.now) return false;
    this.kind = kind;
    this.recent.push(kind);
    if (this.recent.length > 4) this.recent.shift();
    return true;
  }

  // ---- CrowdContext (everyone here is moved by the happening itself) ---------------------------

  groundY(x: number, z: number): number {
    return this.stage.groundY(x, z);
  }

  arrive(): void {}
  finished(): void {}
  reroute(): void {}

  // ---- choosing ----------------------------------------------------------------------------------

  private choose(): HappeningKind | null {
    const { player, stage } = this;
    const me = player.renderPosition;
    if (!this.engine.states.is('playing') || player.indoors || this.quiet()) return null;
    if (me.y - stage.world.heightAt(me.x, me.z) > 12 || !stage.nav.ringPoint(me.x, me.z)) return null;
    const { hour, weather } = this.atmosphere;
    if (hour < 7 || hour > 21.5) return null;
    const wet = weather.wetSky;
    const foot = !player.driving;
    const fits: Record<HappeningKind, number> = {
      joggers: 1,
      tour: wet || hour < 9 || hour > 19 ? 0 : 1,
      band: wet || hour < 10 || hour > 20 ? 0 : 1,
      dog: foot ? 1.4 : 0.3,
      groceries: foot && hour > 8 && hour < 20 ? 1.4 : 0,
      wedding: !wet && hour > 10 && hour < 18 && this.church() ? 3 : 0,
      dance: wet || hour < 11 || !foot ? 0 : 1,
      balloon: wet || hour > 19.5 ? 0 : 1,
      snow: foot && weather.current.snow > 0.3 ? 3 : 0,
    };
    let total = 0;
    for (const k of KINDS) total += this.recent.includes(k) ? (fits[k] *= 0.05) : fits[k];
    let roll = this.rng.next() * total;
    for (const k of KINDS) if (fits[k] > 0 && (roll -= fits[k]) <= 0) return k;
    return null;
  }

  private create(kind: HappeningKind): Happening | null {
    const { stage } = this;
    if (kind === 'wedding') {
      const door = this.church();
      return door ? new Wedding(stage, door) : null;
    }
    if (kind === 'dance' || kind === 'snow') {
      const spot = this.square();
      return spot ? (kind === 'dance' ? new DanceParty(stage, spot) : new SnowballFight(stage, spot)) : null;
    }
    const trail = stage.trail();
    if (!trail) return null;
    switch (kind) {
      case 'joggers': return new Joggers(stage, trail);
      case 'tour': return new Tour(stage, trail);
      case 'band': return new Band(stage, trail);
      case 'dog': return new RunawayDog(stage, trail);
      case 'groceries': return new Groceries(stage, trail);
      case 'balloon': return new LostBalloon(stage, trail);
    }
  }

  /** A church close by where nothing is going on just now. */
  private church(): Spot | null {
    const me = this.player.renderPosition;
    return this.doors.find((d) => Math.hypot(d.x - me.x, d.z + 6 - me.z) < 75 && Math.hypot(d.x - me.x, d.z + 6 - me.z) > 9 && !serviceAt(d.church, this.atmosphere.hour)) ?? null;
  }

  /** An open spot near the explorer with room for a group. */
  private square(): Spot | null {
    const me = this.player.renderPosition;
    for (let i = 0; i < 40; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(11, 30);
      const at = { x: me.x + Math.sin(a) * r, z: me.z + Math.cos(a) * r };
      let free = this.stage.clear(at.x, at.z);
      for (let k = 0; k < 8 && free; k++) free = [2, 4].every((d) => this.stage.clear(at.x + Math.sin((k / 8) * Math.PI * 2) * d, at.z + Math.cos((k / 8) * Math.PI * 2) * d));
      if (free) return at;
    }
    return null;
  }

  private finish(): void {
    this.now?.dispose();
    this.now = null;
    this.kind = null;
    this.next = this.rng.range(35, 80);
  }

  /** "E": catch the dog, pick up an orange. */
  private offer(): void {
    const { now, engine } = this;
    const helps = now instanceof RunawayDog || now instanceof Groceries ? now : null;
    const text = helps && engine.states.is('playing') ? helps.prompt : null;
    engine.prompts.set('street', text, 'hand');
    if (text && engine.input.snapshot.interactPressed && engine.prompts.isTop('street')) helps!.use();
  }
}
