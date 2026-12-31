import * as THREE from 'three';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import { randomLook } from '../entities/npc/CrowdPlanner';
import type { Player } from '../entities/Player';
import type { Vehicle } from '../entities/vehicles/Vehicle';
import type { VehicleManager } from '../entities/vehicles/VehicleManager';
import type { LoadingScreen } from '../ui/LoadingScreen';
import { el, notices } from '../ui/dom';
import type { MapGoal } from '../ui/map/MapGoals';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { AlpsLife } from './AlpsLife';
import type { Atmosphere } from './Atmosphere';
import type { Interiors } from './Interiors';
import type { Minigames } from './Minigames';
import type { Money } from './Money';
import { Beam, type Cell, PlayCard, clock } from './play/PlayCard';
import type { Cast } from './play/Cast';
import type { Racing } from './Racing';
import { SCRIPTS } from './story/Scripts';
import { type Dog, makeProp } from './story/StoryProps';
import type { Pick, PropId, Script, ScriptId, Spot, Stage, StoryNode } from './story/StoryTypes';

/** Further than this and you're offered a lift (m). */
const FAR = 260;
/** Coins for an ending you had already seen. */
const AGAIN = 4;
/** What a mistake at the wheel does to the load (percent). */
const JOLT: Record<string, number> = { bump: 20, road: 5, speed: 3 };
/** Where the load stands on each car (y, z). */
const BED: Record<string, readonly [number, number]> = { jeep: [0.98, -1.45], van: [2.02, -0.3], sedan: [1.5, -0.2], hatchback: [1.5, -0.3] };
const PARTY = 8;

/** Everything there is to remember about a story you're in. */
interface State {
  node: string;
  flags: string[];
  people: Record<string, { x: number; z: number; f: number; along: boolean }>;
  props: Partial<Record<PropId, { x: number; z: number; f: number }>>;
  /** Is the bell away from its tower? */
  silent: boolean;
  chapter: StringKey | null;
}

/** What is only there while a step is going on. */
interface Live {
  id: string;
  node: StoryNode;
  begun: boolean;
  time: number;
  /** Asked whether you want a lift. */
  offered: boolean;
  things: Array<{ root: THREE.Object3D; x: number; y: number; z: number; found: boolean }>;
  car: Vehicle | null;
  load: THREE.Object3D | null;
  care: number;
  left: number;
  wait: number;
}

export interface StoryRow {
  script: Script;
  state: 'new' | 'active' | 'paused' | 'done';
  chapter: StringKey | null;
  task: StringKey | null;
  found: number;
}

const copy = (s: State): State => JSON.parse(JSON.stringify(s)) as State;

/**
 * Stories with choices: "The bell that went missing" in six chapters, and
 * five short missions. A story is a table of steps (see `story/`); this
 * class walks through it: puts people and things in the world, shows what
 * to do and where, and remembers what you chose. What you choose decides
 * how it ends, and you can go back to a choice to see what else might happen.
 */
export class Story implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cast: Cast;
  private readonly alps: AlpsLife;
  private readonly vehicles: VehicleManager;
  private readonly cameraRig: CameraRig;
  private readonly racing: Racing;
  private readonly games: Minigames;
  private readonly money: Money;
  private readonly atmosphere: Atmosphere;
  private readonly interiors: Interiors;
  private readonly loading: LoadingScreen;

  private active: ScriptId | null = null;
  private readonly states = new Map<ScriptId, State>();
  private readonly marks = new Map<ScriptId, Record<string, State>>();
  private readonly ends = new Map<ScriptId, Set<string>>();
  private live: Live | null = null;

  private readonly group = new THREE.Group();
  private readonly beam: Beam;
  private readonly card: PlayCard;
  private readonly todo: HTMLButtonElement;
  private todoText = '';
  private readonly props = new Map<PropId, { root: THREE.Object3D; dog: Dog | null }>();
  private party: Array<{ id: string; next: number }> = [];
  private partyAt: Spot | null = null;
  private readonly rng = new Random(0x5702);
  private readonly offs: Array<() => void>;
  private readonly stage: Stage;

  constructor(engine: Engine, world: WorldGenerator, player: Player, o: { cast: Cast; alps: AlpsLife; vehicles: VehicleManager; cameraRig: CameraRig; racing: Racing; games: Minigames; money: Money; atmosphere: Atmosphere; interiors: Interiors; loading: LoadingScreen }) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cast = o.cast;
    this.alps = o.alps;
    this.vehicles = o.vehicles;
    this.cameraRig = o.cameraRig;
    this.racing = o.racing;
    this.games = o.games;
    this.money = o.money;
    this.atmosphere = o.atmosphere;
    this.interiors = o.interiors;
    this.loading = o.loading;
    this.group.name = 'Story';
    engine.scene.add(this.group);
    this.beam = new Beam(this.group);
    this.card = new PlayCard(engine.uiRoot);
    this.todo = el('button', 'story-card', notices(engine.uiRoot));
    this.todo.type = 'button';
    this.todo.hidden = true;
    this.todo.innerHTML = '<span class="story-card__emoji"></span><span class="story-card__text"><small></small><b></b></span><em></em>';
    this.todo.addEventListener('click', () => this.offerLift(true));
    this.offs = [
      engine.events.on('drive:tidy', ({ kind }) => {
        const l = this.live;
        if (l?.car && l.load && this.player.driving === l.car) l.care = Math.max(0, l.care - (JOLT[kind] ?? 0));
      }),
    ];
    this.stage = this.makeStage();
    for (const s of SCRIPTS) this.givers(s);
  }

  // ---- for the menu, the phone and the maps -----------------------------------------------------------------

  list(): StoryRow[] {
    return SCRIPTS.map((script) => {
      const s = this.states.get(script.id);
      const found = this.ends.get(script.id)?.size ?? 0;
      return {
        script, found, chapter: s?.chapter ?? null, task: s ? script.nodes[s.node]!.task : null,
        state: s ? (this.active === script.id ? 'active' : 'paused') : found ? 'done' : 'new',
      };
    });
  }

  seen(id: ScriptId, ending: string): boolean {
    return this.ends.get(id)?.has(ending) ?? false;
  }

  /** In the middle of a talk, a drive or a feast: not the moment for something else in the street. */
  get engaged(): boolean {
    return this.cast.talking || this.party.length > 0 || (this.active !== null && this.live?.node.kind === 'drive');
  }

  get playing(): boolean {
    return this.active !== null;
  }

  /** From the menu or the phone: go to whoever needs you, or go on where you were. */
  async open(id: ScriptId): Promise<void> {
    if (this.player.driving && !this.player.driving.look) return;
    const script = this.script(id);
    if (this.states.has(id)) {
      this.resume(id);
      this.offerLift(true);
      return;
    }
    if (this.active) this.pause();
    await this.travel(script.at, script.title);
    this.offer(script);
  }

  /** Put the story you're in away for now (it stays where it is). */
  pause(): void {
    if (!this.active) return;
    this.clearLive();
    this.clearWorld();
    this.active = null;
    this.todo.hidden = true;
    this.givers(null);
  }

  goals(): MapGoal[] {
    if (this.racing.active || this.games.active) return [];
    if (!this.active) {
      return SCRIPTS.filter((s) => !this.cast.get(`giver:${s.id}`)?.hidden).map((s) => ({ x: s.at.x, z: s.at.z, kind: 'ask', emoji: s.emoji }));
    }
    const l = this.live;
    if (!l) return [];
    const at = this.target();
    const out: MapGoal[] = at ? [{ x: at.x, z: at.z, kind: 'task', emoji: this.emoji(l) }] : [];
    for (const t of l.things) if (!t.found && (t.x !== at?.x || t.z !== at.z)) out.push({ x: t.x, z: t.z, kind: 'ask', emoji: this.emoji(l) });
    return out;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({
        active: this.active,
        states: Object.fromEntries(this.states),
        marks: Object.fromEntries(this.marks),
        ends: Object.fromEntries([...this.ends].map(([k, v]) => [k, [...v]])),
      }),
      apply: (data) => {
        const d = data as { active?: unknown; states?: Record<string, State>; marks?: Record<string, Record<string, State>>; ends?: Record<string, string[]> } | null;
        const good = (script: Script, s: State | undefined): s is State => !!s && typeof s.node === 'string' && s.node in script.nodes && Array.isArray(s.flags) && typeof s.people === 'object' && typeof s.props === 'object';
        for (const script of SCRIPTS) {
          const s = d?.states?.[script.id];
          if (good(script, s)) this.states.set(script.id, s);
          const marks = Object.entries(d?.marks?.[script.id] ?? {}).filter(([, m]) => good(script, m));
          if (marks.length) this.marks.set(script.id, Object.fromEntries(marks));
          const ends = (d?.ends?.[script.id] ?? []).filter((e) => script.endings.some((q) => q.id === e));
          if (ends.length) this.ends.set(script.id, new Set(ends));
        }
        const id = SCRIPTS.find((s) => s.id === d?.active)?.id;
        if (id && this.states.has(id)) this.resume(id);
      },
    };
  }

  // ---- starting ----------------------------------------------------------------------------------------------

  private script(id: ScriptId): Script {
    return SCRIPTS.find((s) => s.id === id)!;
  }

  /** The people who have something to ask stand there as long as you're not in a story. (null: all of them) */
  private givers(only: Script | null): void {
    for (const s of only ? [only] : SCRIPTS) {
      const id = `giver:${s.id}`;
      const who = s.people[s.giver]!;
      if (!this.cast.get(id)) this.cast.add({ id, name: who.name, emoji: who.emoji, look: who.look, x: s.at.x, z: s.at.z, facing: s.at.facing ?? 0, prompt: 'castTalk', talk: () => this.offer(s) });
      this.cast.get(id)!.hidden = this.active !== null;
    }
  }

  private offer(s: Script): void {
    if (this.states.has(s.id)) {
      this.resume(s.id);
      return;
    }
    const { t } = this;
    this.cast.ask(`giver:${s.id}`, t(s.intro), [
      { label: t('storyYes'), pick: () => {
        this.cast.close();
        this.begin(s.id, null);
      } },
      { label: t('notNow'), pick: () => this.cast.close() },
    ]);
  }

  /** Start at the beginning, or from an earlier choice. */
  private begin(id: ScriptId, from: State | null): void {
    this.pause();
    const script = this.script(id);
    const at = script.at;
    this.active = id;
    this.states.set(id, from ? copy(from) : { node: script.first, flags: [], people: { [script.giver]: { x: at.x, z: at.z, f: at.facing ?? 0, along: false } }, props: {}, silent: false, chapter: null });
    this.givers(null);
    this.dress();
    this.go(this.state!.node);
  }

  private resume(id: ScriptId): void {
    if (this.active === id && this.live) return;
    this.pause();
    this.active = id;
    this.givers(null);
    this.dress();
    const s = this.state!;
    const n = this.script(id).nodes[s.node]!;
    // (A race or a game doesn't start by itself: back to whoever asked.)
    this.go(n.kind === 'race' || n.kind === 'game' ? n.back : s.node, false);
  }

  private get state(): State | null {
    return this.active ? this.states.get(this.active) ?? null : null;
  }

  // ---- steps ---------------------------------------------------------------------------------------------------

  private go(id: string, fresh = true): void {
    const s = this.state;
    if (!s || !this.active) return;
    this.clearLive();
    const node = this.script(this.active).nodes[id];
    if (!node) {
      console.error(`[Story] no step "${id}" in ${this.active}`);
      return;
    }
    s.node = id;
    if (node.chapter) {
      if (fresh && s.chapter !== node.chapter) this.card.shout(this.t(node.chapter));
      s.chapter = node.chapter;
    }
    if (fresh) {
      if (node.mark) this.marks.set(this.active, { ...this.marks.get(this.active), [id]: copy(s) });
      node.enter?.(this.stage);
    }
    this.live = { id, node, begun: false, time: 0, offered: false, things: [], car: null, load: null, care: 100, left: node.kind === 'drive' ? node.seconds ?? 0 : 0, wait: 0 };
    if (fresh) void this.engine.save.saveAll();
  }

  private start(l: Live): void {
    l.begun = true;
    const n = l.node;
    if (n.kind === 'talk') {
      const a = this.cast.get(this.id(n.who));
      if (a) {
        a.role.prompt = 'castTalk';
        a.role.talk = () => this.talk(l);
      }
    } else if (n.kind === 'find') {
      for (const p of n.spots) {
        const { root } = makeProp(this.engine, n.what);
        const y = this.cast.groundY(p.x, p.z);
        root.position.set(p.x, y, p.z);
        root.rotation.y = p.facing ?? (p.x * 3.7) % 6.28;
        this.group.add(root);
        l.things.push({ root, x: p.x, y, z: p.z, found: false });
      }
    } else if (n.kind === 'race') {
      this.racing.begin('race', 'easy', { only: n.only, onDone: (r) => this.live === l && this.go(r.quit ? n.back : n.to(r.place === 1)) });
    } else if (n.kind === 'game') {
      this.games.begin(n.id, (r) => this.live === l && this.go(r.quit ? n.back : n.to(r.stars)));
    } else if (n.kind === 'end') l.wait = 2.4;
  }

  private talk(l: Live): void {
    const n = l.node;
    if (n.kind !== 'talk') return;
    const who = this.script(this.active!).people[n.who]!;
    const { t } = this;
    const picks = n.picks.filter((p) => (p.when?.(this.stage) ?? true) && (p.coins === undefined || p.coins >= 0 || this.money.canAfford(-p.coins)));
    const here = this.cast.get(this.id(n.who));
    this.cast.ask(here ? this.id(n.who) : who, t(typeof n.text === 'string' ? n.text : n.text(this.stage)), picks.map((p) => ({ label: t(p.label), pick: () => this.choose(l, p) })));
    l.wait = 2.5;
  }

  private choose(l: Live, p: Pick): void {
    this.cast.close();
    if (this.live !== l) return;
    if (p.coins !== undefined) {
      if (p.coins < 0 && !this.money.spend(-p.coins, 'moneyStory')) return;
      if (p.coins > 0) this.money.earn(p.coins, 'moneyStory');
    }
    if (p.flag) this.stage.flag(p.flag);
    this.go(p.to);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.beam.update(dt);
    this.animate(dt);
    const l = this.live;
    const away = this.racing.active || this.games.active || this.loading.active;
    if (!l || away) {
      this.todo.hidden = true;
      this.beam.hide();
      if (l && !l.car) this.card.hide();
      return;
    }
    l.time += dt;
    if (!l.begun) {
      // (A moment to breathe after the last window.)
      if (l.time < 0.25 || this.player.indoors) return;
      this.start(l);
    }
    this.run(l, dt);
    if (this.live !== l) return;
    const at = this.target();
    if (at && !this.player.indoors) this.beam.show(at.x, this.cast.groundY(at.x, at.z), at.z);
    else this.beam.hide();
    this.show(l, at);
    if (!l.offered && l.time > 0.6 && !this.cast.talking) {
      l.offered = true;
      this.offerLift(false);
    }
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.pause();
    this.card.dispose();
    this.beam.dispose();
    this.todo.remove();
    this.group.removeFromParent();
  }

  private run(l: Live, dt: number): void {
    const n = l.node;
    const p = this.player.renderPosition;
    if (this.cast.talking) return;
    l.wait -= dt;
    switch (n.kind) {
      case 'talk':
        // They start talking to you; walked away from it, they try again.
        if (n.now && l.wait <= 0 && !this.player.busy) this.talk(l);
        break;
      case 'go':
        if (Math.hypot(p.x - n.spot.x, p.z - n.spot.z) < n.radius) this.go(n.to);
        break;
      case 'find':
        for (const t of l.things) {
          if (t.found || this.player.driving || Math.hypot(p.x - t.x, p.z - t.z) > 1.7 || Math.abs(p.y - 0.7 - t.y) > 2) continue;
          t.found = true;
          t.root.visible = false;
          this.engine.events.emit('play:sound', { kind: 'good' });
        }
        this.card.show([[this.t('storyFound'), `${l.things.filter((t) => t.found).length} / ${l.things.length}`]]);
        if (l.things.every((t) => t.found)) this.go(n.to);
        break;
      case 'drive':
        this.drive(l, n, dt);
        break;
      case 'end':
        if (l.wait <= 0) this.finish(l, n.id);
        break;
    }
  }

  private drive(l: Live, n: StoryNode & { kind: 'drive' }, dt: number): void {
    const p = this.player.renderPosition;
    if (!l.car) {
      if (Math.hypot(p.x - n.from.x, p.z - n.from.z) > 90 || !this.world.isPhysicsReady(n.from.x, n.from.z)) return;
      l.car = this.vehicles.loan(n.car, n.paint, new THREE.Vector3(n.from.x, this.cast.groundY(n.from.x, n.from.z) + 0.1, n.from.z), n.from.facing ?? 0);
      if (n.cargo) {
        l.load = makeProp(this.engine, n.cargo).root;
        const [y, z] = BED[n.car] ?? [1.5, 0];
        l.load.position.set(0, y, z);
        l.car.model.root.add(l.load);
      }
    }
    const inIt = this.player.driving === l.car;
    if (inIt && n.seconds) l.left -= dt;
    const left = Math.hypot(l.car.renderPosition.x - n.spot.x, l.car.renderPosition.z - n.spot.z);
    const cells: Cell[] = [[this.t('storyToGo'), left > 950 ? `${(left / 1000).toFixed(1)} km` : `${Math.round(left / 10) * 10} m`]];
    if (n.cargo) cells.push([this.t(n.cargo === 'bell' ? 'storyBell' : 'storyCake'), `${Math.round(l.care)}%`, l.care < 60]);
    if (n.seconds) cells.push([this.t('playTime'), clock(Math.max(0, l.left)), l.left < 20]);
    if (inIt) this.card.show(cells);
    else this.card.hide();
    if (!inIt || left > n.radius || Math.abs(l.car.speed) > 3) return;
    const to = n.to({ care: l.care, inTime: !n.seconds || l.left > 0 });
    this.player.halt();
    this.go(to);
  }

  private finish(l: Live, id: string): void {
    const script = this.script(this.active!);
    const end = script.endings.find((e) => e.id === id)!;
    const found = this.ends.get(script.id) ?? new Set<string>();
    const first = !found.has(id);
    found.add(id);
    this.ends.set(script.id, found);
    // (Below zero: what you had taken goes back.)
    const coins = end.coins < 0 || first ? end.coins : AGAIN;
    if (coins < 0) this.money.spend(-coins, 'moneyStory');
    else this.money.earn(coins, 'moneyStory');
    this.engine.events.emit('play:sound', { kind: 'win' });
    this.engine.events.emit('story:end', { script: script.id, ending: id, found: found.size, of: script.endings.length, missions: SCRIPTS.filter((s) => s.id !== 'clock' && this.ends.has(s.id)).length });
    if (!this.player.driving) this.player.cheer();
    // The story is over, whatever happens to this window.
    this.states.delete(script.id);
    void this.engine.save.saveAll();
    l.wait = 1e9;
    this.ending(script, end, coins);
  }

  private ending(script: Script, end: Script['endings'][number], coins: number): void {
    const { t } = this;
    const found = this.ends.get(script.id)!.size;
    const marks = Object.entries(this.marks.get(script.id) ?? {});
    const over = (): void => {
      // (Not when you've just gone back to an earlier choice.)
      if (this.active === script.id && !this.states.has(script.id)) this.over();
    };
    const text = `${t(end.text)} ${coins < 0 ? '' : '+'}${coins} 🪙 ${t('storyEnds')} ${found} / ${script.endings.length}.`;
    this.cast.ask({ emoji: end.emoji, name: end.title }, text, [
      ...(marks.length && found < script.endings.length ? [{ label: t('storyOther'), pick: () => {
        const list = marks.map(([node, state]) => ({ label: t(script.nodes[node]!.task), pick: () => {
          this.states.set(script.id, state);
          this.cast.close();
          this.begin(script.id, state);
        } }));
        this.cast.ask({ emoji: script.emoji, name: script.title }, t('storyFrom'), [...list, { label: t('raceReady'), pick: () => this.cast.close() }], over);
      } }] : []),
      { label: t('raceReady'), pick: () => this.cast.close() },
    ], over);
  }

  /** The curtain falls: everyone goes home (the party goes on until you leave). */
  private over(): void {
    const [party, at] = [this.party, this.partyAt];
    this.party = [];
    this.pause();
    [this.party, this.partyAt] = [party, at];
  }

  // ---- getting there ----------------------------------------------------------------------------------------------

  /** Where to go now. */
  private target(): { x: number; z: number } | null {
    const l = this.live;
    if (!l) return null;
    const n = l.node;
    const p = this.player.renderPosition;
    if (n.kind === 'talk') {
      if (n.now) return null;
      const a = this.cast.get(this.id(n.who));
      return a && !a.follow ? { x: a.person.pos.x, z: a.person.pos.z } : null;
    }
    if (n.kind === 'go') return n.spot;
    if (n.kind === 'drive') return !l.car ? n.from : this.player.driving === l.car ? n.spot : { x: l.car.renderPosition.x, z: l.car.renderPosition.z };
    if (n.kind !== 'find') return null;
    const left = l.things.filter((t) => !t.found);
    left.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return left[0] ?? n.spots[0] ?? null;
  }

  private distance(at: { x: number; z: number } | null): number {
    const p = this.player.renderPosition;
    return at ? Math.hypot(at.x - p.x, at.z - p.z) : 0;
  }

  /** A long way? Then you may skip it. */
  private offerLift(asked: boolean): void {
    const at = this.target();
    const l = this.live;
    if (!at || !l || this.player.driving || this.cast.talking || this.distance(at) < (asked ? 40 : FAR)) return;
    const { t } = this;
    this.cast.ask({ emoji: '🧭', name: 'storyWay' }, `${t(l.node.task)}. ${t('storyLift')}`, [
      { label: t('storyLiftYes'), pick: () => {
        this.cast.close();
        const n = l.node;
        const a = n.kind === 'talk' ? this.cast.get(this.id(n.who)) : null;
        void this.travel({ ...at, facing: a?.role.facing ?? (n.kind === 'drive' ? (n.from.facing ?? 0) + Math.PI / 2 : 0) }, l.node.task);
      } },
      { label: t('storyLiftNo'), pick: () => this.cast.close() },
    ]);
  }

  /** In a wink to just in front of a spot, looking at it. */
  private async travel(at: Spot, title: StringKey): Promise<void> {
    if (this.player.driving) {
      this.engine.events.emit('ui:toast', { icon: 'car', text: 'storyOut' });
      return;
    }
    const f = at.facing ?? 0;
    const [x, z] = [at.x + Math.sin(f) * 2.3, at.z + Math.cos(f) * 2.3];
    await this.loading.run(this.t(title), 'book', async () => {
      this.interiors.leaveNow();
      if (this.player.sled.on) this.player.setSledding(false);
      await this.world.preload(x, z);
      this.player.halt();
      this.player.teleport(new THREE.Vector3(x, this.cast.groundY(x, z) + 1, z), f + Math.PI);
      this.cameraRig.setTarget(this.player, true);
      this.cameraRig.yaw = f + 0.5;
    }, 900);
  }

  // ---- the world ----------------------------------------------------------------------------------------------------

  private readonly t = (key: StringKey): string => this.engine.i18n.t(key);

  private id(person: string): string {
    return `story:${person}`;
  }

  private emoji(l: Live): string {
    const n = l.node;
    if (n.kind === 'talk') return this.script(this.active!).people[n.who]!.emoji;
    if (n.kind === 'go' || n.kind === 'drive') return n.emoji;
    return n.kind === 'find' ? '🔎' : this.script(this.active!).emoji;
  }

  private makeStage(): Stage {
    const people = (): State['people'] => this.state!.people;
    return {
      put: (id, spot) => {
        people()[id] = { x: spot.x, z: spot.z, f: spot.facing ?? 0, along: false };
        this.place(id);
      },
      walk: (id, spot) => {
        people()[id] = { x: spot.x, z: spot.z, f: spot.facing ?? 0, along: false };
        if (this.cast.get(this.id(id))) this.cast.send(this.id(id), spot.x, spot.z, spot.facing ?? 0);
        else this.place(id);
      },
      follow: (id, on) => {
        const p = people()[id];
        if (!p) return;
        p.along = on;
        const a = this.cast.get(this.id(id));
        if (a) a.follow = on;
      },
      gone: (id) => {
        delete people()[id];
        this.cast.remove(this.id(id));
      },
      prop: (id, spot) => {
        const s = this.state!;
        if (spot) s.props[id] = { x: spot.x, z: spot.z, f: spot.facing ?? 0 };
        else delete s.props[id];
        this.placeProp(id);
      },
      has: (flag) => this.state?.flags.includes(flag) ?? false,
      flag: (flag, on = true) => {
        const s = this.state!;
        s.flags = s.flags.filter((f) => f !== flag);
        if (on) s.flags.push(flag);
      },
      say: (id, text) => this.cast.say(this.id(id), text),
      bell: (hangs) => {
        this.state!.silent = !hangs;
        this.alps.bellHangs = hangs;
      },
      ring: (seconds) => this.alps.ring(seconds),
      hour: (hour) => {
        this.atmosphere.hour = hour;
      },
      crowd: (around) => this.invite(around),
    };
  }

  /** Put everyone and everything where they were. */
  private dress(): void {
    const s = this.state!;
    for (const id of Object.keys(s.people)) this.place(id);
    for (const id of Object.keys(s.props)) this.placeProp(id as PropId);
    this.alps.bellHangs = !s.silent;
  }

  private place(id: string): void {
    const at = this.state!.people[id]!;
    const who = this.script(this.active!).people[id]!;
    const a = this.cast.add({ id: this.id(id), name: who.name, emoji: who.emoji, look: who.look, x: at.x, z: at.z, facing: at.f, prompt: null, talk: null });
    a.follow = at.along;
  }

  private placeProp(id: PropId): void {
    this.props.get(id)?.root.removeFromParent();
    this.props.delete(id);
    const at = this.state?.props[id];
    if (!at) return;
    const p = makeProp(this.engine, id);
    p.root.position.set(at.x, this.cast.groundY(at.x, at.z), at.z);
    p.root.rotation.y = at.f;
    this.group.add(p.root);
    this.props.set(id, p);
  }

  private invite(around: Spot | null): void {
    for (const p of this.party) this.cast.remove(p.id);
    this.party = [];
    this.partyAt = around;
    if (!around) return;
    for (let k = 0; k < PARTY; k++) {
      const a = (k / PARTY) * Math.PI * 2;
      const r = 4.6 + (k % 2) * 1.2;
      const [x, z] = [around.x + Math.sin(a) * r, around.z + Math.cos(a) * r];
      const id = `party:${k}`;
      this.cast.add({ id, name: 'storyGuest', emoji: '🎉', look: randomLook(this.rng), x, z, facing: a + Math.PI, prompt: null, talk: null });
      this.party.push({ id, next: this.rng.range(0, 2) });
    }
  }

  /** The guests dance and wave; the dog trots along behind you. */
  private animate(dt: number): void {
    const p = this.player.renderPosition;
    for (const g of this.party) {
      g.next -= dt;
      const a = this.cast.get(g.id);
      if (!a || g.next > 0) continue;
      g.next = this.rng.range(3, 7);
      if (this.rng.chance(0.7)) a.person.danceTimer = g.next;
      else {
        this.cast.wave(g.id);
        this.cast.say(g.id, this.rng.pick(['🎉', '🔔', '🎶', '😄', '🥳']), 1.8);
      }
    }
    if (this.party.length && !this.active && this.partyAt && this.distance(this.partyAt) > 90) this.invite(null);
    const dog = this.props.get('dog');
    if (!dog?.dog) return;
    const { root } = dog;
    const time = performance.now() / 1000;
    let speed = 0;
    if (this.stage.has('dogAlong') && !this.player.driving) {
      const [dx, dz] = [p.x - root.position.x, p.z - root.position.z];
      const d = Math.hypot(dx, dz);
      if (d > 40) root.position.set(p.x - 2, p.y, p.z);
      else if (d > 1.8) {
        speed = Math.min(8, (d - 1.5) * 3);
        root.position.x += (dx / d) * speed * dt;
        root.position.z += (dz / d) * speed * dt;
        root.rotation.y = Math.atan2(dx, dz);
      }
      root.position.y = this.cast.groundY(root.position.x, root.position.z);
    }
    dog.dog.legs.forEach((leg, k) => (leg.rotation.x = Math.sin(time * 13 + (k % 3 ? Math.PI : 0)) * Math.min(0.7, speed * 0.2)));
    dog.dog.tail.rotation.y = Math.sin(time * (speed || this.distance(root.position) < 6 ? 14 : 4)) * 0.5;
  }

  private clearLive(): void {
    const l = this.live;
    this.live = null;
    if (!l) return;
    for (const t of l.things) t.root.removeFromParent();
    if (l.node.kind === 'talk') {
      const a = this.cast.get(this.id(l.node.who));
      if (a) a.role.prompt = a.role.talk = null;
    }
    this.card.hide();
    this.beam.hide();
    if (!l.car) return;
    const mine = this.player.driving === l.car;
    this.vehicles.giveUp(l.car);
    if (mine) this.cameraRig.setTarget(this.player, true);
  }

  private clearWorld(): void {
    const s = this.state;
    for (const id of Object.keys(this.script(this.active!).people)) this.cast.remove(this.id(id));
    for (const p of this.props.values()) p.root.removeFromParent();
    this.props.clear();
    this.invite(null);
    this.alps.bellHangs = true;
    if (s && this.live) void this.engine.save.saveAll();
  }

  private show(l: Live, at: { x: number; z: number } | null): void {
    const s = this.state;
    const n = l.node;
    const hide = !s || this.player.indoors || n.kind === 'end' || (n.kind === 'talk' && n.now === true);
    this.todo.hidden = hide;
    if (hide || !s) return;
    const d = this.distance(at);
    const far = d > 950 ? `${(d / 1000).toFixed(1)} km` : d > 12 ? `${Math.round(d / 10) * 10} m` : '';
    const inIt = n.kind === 'drive' && this.player.driving === l.car;
    // (There, but still rolling: say that you have to stop.)
    const task = this.t(n.kind !== 'drive' ? n.task : !inIt ? 'storyGetIn' : d < n.radius ? 'storyStop' : n.task);
    const text = `${l.id}|${task}|${far}`;
    if (text === this.todoText) return;
    this.todoText = text;
    const q = (sel: string): HTMLElement => this.todo.querySelector(sel) as HTMLElement;
    q('.story-card__emoji').textContent = this.emoji(l);
    q('small').textContent = this.t(s.chapter ?? this.script(this.active!).title);
    q('b').textContent = task;
    q('em').textContent = far;
  }
}
