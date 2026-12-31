import * as THREE from 'three';
import { CITY } from '../config/city';
import { RESIDENTS, TASKS, type TaskKind } from '../config/community';
import { PLACES } from '../config/places';
import { GOLDEN_EGGS, type QuestDef, type QuestId, QUESTS } from '../config/quests';
import { PLAYER } from '../config/gameplay';
import { THEMEPARK } from '../config/sites';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import { disposeItemModel, itemModel } from '../entities/ItemModels';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { el, notices } from '../ui/dom';
import type { MapGoal } from '../ui/map/MapGoals';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Money } from './Money';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
const TOWN_IDS = new Set(PLACES.filter((p) => p.kind === 'town').map((p) => p.id));
const RIDE_IDS = ['coaster', 'ferris', 'carousel', 'swing', 'drop', 'bumper'];
const TASK_KINDS: ReadonlySet<string> = new Set(Object.keys(TASKS));

/** The lost-teddy story: a sad child in a park, a teddy lying somewhere nearby. */
interface TeddyEvent {
  kid: Pedestrian;
  teddy: THREE.Object3D;
  beam: THREE.Mesh;
  stage: 'lost' | 'carried' | 'thanks';
  timer: number;
  asked: boolean;
  next: number;
}

/**
 * The quest book (📒 in the phone): eighteen things to do around the
 * island, from visiting every town and riding every fun park ride to
 * adopting a pet, saving up at the bank and bringing a lost teddy back.
 * Each one finished pops up with its sticker and pays a few coins. Two
 * quests are little adventures of their own: now and then a crying child
 * stands in a park near you, their teddy dropped somewhere close by (a
 * golden glow shows where); and five golden eggs are hidden round the fun
 * park. Progress and stickers are saved.
 */
export class Quests implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  money: Money | null = null;
  /** Places you've been (from the map), to count towns visited before the quest book existed. */
  visited: (() => Iterable<string>) | null = null;
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly progress = new Map<QuestId, number>();
  private readonly done = new Set<QuestId>();
  private readonly towns = new Set<string>();
  private readonly rides = new Set<string>();
  private readonly eggs = new Set<number>();
  /** Neighbours you've helped at least once. */
  private readonly neighbours = new Set<string>();
  private readonly banner: HTMLDivElement;
  private bannerTimer = 0;
  private readonly bannerQueue: Array<[string, string, string]> = [];
  private readonly offs: Array<() => void>;
  private readonly rng = new Random(0x7edd);
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(2);
  private readonly bubbles = new SpeechBubbles();
  private teddy: TeddyEvent | null = null;
  private teddyCooldown = 40;
  private eggMeshes: THREE.Object3D[] | null = null;
  private readonly eggMaterial = new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: 0.8, roughness: 0.25, emissive: 0xffb020, emissiveIntensity: 0.45 });
  private readonly eggGeometry = new THREE.SphereGeometry(0.22, 18, 14).scale(1, 1.3, 1);
  private shown: string | null = null;
  private time = 0;
  private synced = false;

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.group.name = 'Quests';
    this.group.add(this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    this.banner = el('div', 'quest-banner', notices(engine.uiRoot));
    this.banner.hidden = true;
    const ev = engine.events;
    const add = (id: QuestId, n = 1): void => this.set(id, (this.progress.get(id) ?? 0) + n);
    this.offs = [
      ev.on('map:discovered', ({ id }) => this.town(id)),
      ev.on('park:ride', ({ ride }) => {
        if (ride === 'coaster') add('coaster');
        if (RIDE_IDS.includes(ride)) this.rides.add(ride);
        this.set('allRides', this.rides.size);
      }),
      ev.on('service:used', ({ room, ask }) => {
        if (room === 'library' && ask === 'svcBorrowAsk') add('book');
      }),
      ev.on('item:used', ({ action }) => {
        if (action === 'give') add('gift');
      }),
      ev.on('money:reward', ({ reason }) => {
        if (reason === 'moneyRewardThief') add('thief');
        if (reason === 'moneyRewardHelp') add('help');
      }),
      ev.on('money:changed', ({ bank }) => this.set('save', Math.max(this.progress.get('save') ?? 0, bank))),
      ev.on('portal:travel', () => add('portal')),
      ev.on('story:end', ({ script, found, missions }) => {
        if (script === 'clock') {
          this.set('story', 1);
          this.set('storyEnds', found);
        }
        this.set('missions', Math.max(this.progress.get('missions') ?? 0, missions));
      }),
      ev.on('game:done', ({ total }) => this.set('gameStars', Math.max(this.progress.get('gameStars') ?? 0, total))),
      ev.on('race:done', ({ mode, place }) => mode === 'race' && place === 1 && this.set('racer', 1)),
      ev.on('drive:points', ({ points }) => this.set('tidy', Math.max(this.progress.get('tidy') ?? 0, points))),
      ev.on('church:visited', ({ count }) => this.set('churches', Math.max(this.progress.get('churches') ?? 0, count))),
      ev.on('church:mass', () => add('mass')),
      ev.on('street:helped', () => add('street')),
      ev.on('flight:landed', () => add('fly')),
      ev.on('player:dance', () => add('dance')),
      ev.on('pet:adopt', () => add('pet')),
      ev.on('decor:placed', ({ count }) => this.set('decor', Math.max(this.progress.get('decor') ?? 0, count))),
      ev.on('car:delivered', () => add('car')),
      ev.on('hero:powers', ({ on }) => {
        if (on) add('hero');
      }),
      ev.on('job:done', ({ kinds }) => {
        add('job');
        this.set('allJobs', kinds);
      }),
      ev.on('hero:rescue', () => add('heroRescue')),
      ev.on('hero:land', ({ points }) => add('tricks', points)),
      ev.on('camera:mode', ({ firstPerson }) => {
        if (firstPerson) add('fp');
      }),
      ev.on('community:helped', ({ task, resident }) => {
        if (TASK_KINDS.has(task)) add(`task_${task as TaskKind}`);
        this.neighbours.add(resident);
        this.set('neighbours', this.neighbours.size);
      }),
      ev.on('community:robber', ({ choice, changed }) => {
        if (choice === 'forgive') add('forgive');
        if (choice === 'restore') add('restore');
        if (changed) add('changed');
      }),
      ev.on('community:society', ({ level }) => this.set('society80', Math.max(this.progress.get('society80') ?? 0, Math.round(level)))),
    ];
  }

  /** Every quest with its progress, for the phone's quest book. */
  list(): Array<QuestDef & { progress: number; done: boolean }> {
    return QUESTS.map((q) => ({ ...q, progress: Math.min(q.goal, this.progress.get(q.id) ?? 0), done: this.done.has(q.id) }));
  }

  /** For the maps: the lost teddy (then the child waiting for it). */
  goals(): MapGoal[] {
    const e = this.teddy;
    if (!e || e.stage === 'thanks') return [];
    if (e.stage === 'carried') return [{ x: e.kid.pos.x, z: e.kid.pos.z, kind: 'task', emoji: '🧸' }];
    return [
      { x: e.teddy.position.x, z: e.teddy.position.z, kind: e.asked ? 'task' : 'help', emoji: '🧸' },
      { x: e.kid.pos.x, z: e.kid.pos.z, kind: 'help', emoji: '😢' },
    ];
  }

  get stickers(): number {
    return this.done.size;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({
        progress: Object.fromEntries(this.progress), done: [...this.done], towns: [...this.towns], rides: [...this.rides], eggs: [...this.eggs], neighbours: [...this.neighbours],
      }),
      apply: (data) => {
        const d = data as { progress?: Record<string, unknown>; done?: unknown; towns?: unknown; rides?: unknown; eggs?: unknown; neighbours?: unknown } | null;
        if (!d) return;
        const ids = new Set(QUESTS.map((q) => q.id));
        if (d.progress && typeof d.progress === 'object') {
          for (const [id, n] of Object.entries(d.progress)) if (ids.has(id as QuestId) && typeof n === 'number') this.progress.set(id as QuestId, n);
        }
        if (Array.isArray(d.done)) for (const id of d.done) if (ids.has(id)) this.done.add(id);
        if (Array.isArray(d.towns)) for (const id of d.towns) if (typeof id === 'string' && TOWN_IDS.has(id)) this.towns.add(id);
        if (Array.isArray(d.rides)) for (const id of d.rides) if (typeof id === 'string' && RIDE_IDS.includes(id)) this.rides.add(id);
        if (Array.isArray(d.eggs)) for (const i of d.eggs) if (typeof i === 'number' && i >= 0 && i < GOLDEN_EGGS.length) this.eggs.add(i);
        if (Array.isArray(d.neighbours)) for (const id of d.neighbours) if (typeof id === 'string' && RESIDENTS.some((r) => r.id === id)) this.neighbours.add(id);
      },
    };
  }

  // ---- CrowdContext (the child in the teddy story) -------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    p.state = p === this.teddy?.kid && this.teddy.stage === 'thanks' ? 'enter' : 'wait';
    p.timer = 1e9;
    if (p.state === 'enter') p.target = { kind: 'door', x: p.pos.x, y: p.pos.y, z: p.pos.z, facing: p.heading };
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    this.arrive(p);
  }

  // ---- per frame ---------------------------------------------------------------------------------

  update(dt: number): void {
    // Towns visited before the quest book count too (once, after loading).
    if (!this.synced && this.visited) {
      this.synced = true;
      for (const id of this.visited()) this.town(id);
    }
    this.updateBanner(dt);
    if (dt <= 0) return;
    this.time += dt;
    this.updateEggs();
    this.updateTeddy(dt);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.endTeddy();
    for (const e of this.eggMeshes ?? []) e.removeFromParent();
    this.eggGeometry.dispose();
    this.eggMaterial.dispose();
    this.renderer.dispose();
    this.bubbles.dispose();
    this.group.removeFromParent();
    this.banner.remove();
  }

  // ---- progress --------------------------------------------------------------------------------

  private town(id: string): void {
    if (!TOWN_IDS.has(id)) return;
    this.towns.add(id);
    this.set('towns3', this.towns.size);
    this.set('towns7', this.towns.size);
  }

  private set(id: QuestId, value: number): void {
    const q = QUESTS.find((d) => d.id === id);
    if (!q || this.done.has(id)) return;
    this.progress.set(id, value);
    if (value < q.goal) return;
    this.done.add(id);
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.events.emit('money:reward', { amount: q.reward, reason: 'moneyQuest' });
    this.engine.events.emit('quest:done', { id });
    this.show(q.sticker, t('questDone'), `${t(q.title)} · +${q.reward} 🪙`);
  }

  // ---- the big "well done" banner ---------------------------------------------------------------

  private show(emoji: string, title: string, sub: string): void {
    this.bannerQueue.push([emoji, title, sub]);
  }

  private updateBanner(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= 1 / 60 + Math.max(0, dt - 1 / 60);
      if (this.bannerTimer <= 0.4) this.banner.classList.remove('is-in');
      if (this.bannerTimer <= 0) this.banner.hidden = true;
      return;
    }
    const next = this.bannerQueue.shift();
    if (!next) return;
    const [emoji, title, sub] = next;
    this.banner.innerHTML = '<span class="quest-banner__sticker"></span><span class="quest-banner__text"><b></b><small></small></span>';
    (this.banner.querySelector('.quest-banner__sticker') as HTMLElement).textContent = emoji;
    (this.banner.querySelector('b') as HTMLElement).textContent = title;
    (this.banner.querySelector('small') as HTMLElement).textContent = sub;
    this.banner.hidden = false;
    void this.banner.offsetWidth;
    this.banner.classList.add('is-in');
    this.bannerTimer = 3.6;
  }

  // ---- golden eggs in the fun park ---------------------------------------------------------------

  private updateEggs(): void {
    const p = this.player.renderPosition;
    const cx = (THEMEPARK.zone.x0 + THEMEPARK.zone.x1) / 2;
    const cz = (THEMEPARK.zone.z0 + THEMEPARK.zone.z1) / 2;
    const near = Math.hypot(p.x - cx, p.z - cz) < 400 && !this.player.indoors;
    if (near && !this.eggMeshes) {
      this.eggMeshes = GOLDEN_EGGS.map((e, i) => {
        const m = new THREE.Mesh(this.eggGeometry, this.eggMaterial);
        m.position.set(e.x, CITY.groundY + 0.6, e.z);
        m.castShadow = true;
        m.visible = !this.eggs.has(i);
        this.group.add(m);
        return m;
      });
    } else if (!near && this.eggMeshes) {
      for (const m of this.eggMeshes) m.removeFromParent();
      this.eggMeshes = null;
    }
    if (!this.eggMeshes) return;
    const feet = p.y - CENTER_OFFSET;
    this.eggMeshes.forEach((m, i) => {
      if (!m.visible) return;
      m.rotation.y = this.time * 1.5 + i;
      m.position.y = CITY.groundY + 0.6 + Math.sin(this.time * 2 + i) * 0.06;
      if (Math.hypot(p.x - m.position.x, p.z - m.position.z) < 1.1 && Math.abs(feet - CITY.groundY) < 2) {
        m.visible = false;
        this.eggs.add(i);
        this.engine.events.emit('money:coin', { x: m.position.x, y: m.position.y + 0.3, z: m.position.z, value: 5 });
        this.set('eggs', this.eggs.size);
        if (this.eggs.size < GOLDEN_EGGS.length) this.show('🥚', this.engine.i18n.t('eggFound'), `${this.eggs.size} / ${GOLDEN_EGGS.length}`);
      }
    });
  }

  // ---- the lost teddy ----------------------------------------------------------------------------

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('quest', text, 'hand');
  }

  /** Is (x, z) open ground (not a road, not inside anything, not water)? */
  private clear(x: number, z: number): boolean {
    const y = this.groundY(x, z);
    const city = this.world.city;
    if (y < this.world.waterLevel + 0.2 || this.world.isRoad(x, z)) return false;
    return !city.isInsideSolid(x, y + 0.3, z) && !city.isInsideSolid(x, y + 1, z) && !city.poolsNear(x, z, 6).some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + 1);
  }

  private startTeddy(): void {
    const me = this.player.renderPosition;
    const parks = this.world.city.poisNear(me.x, me.z, 150).filter((q) => q.kind === 'park' && Math.hypot(q.x - me.x, q.z - me.z) > 30);
    const poi = parks.length > 0 ? this.rng.pick(parks) : null;
    if (!poi || !this.clear(poi.x, poi.z)) return;
    // The teddy lies 15-35 m away on open ground.
    let tx = 0;
    let tz = 0;
    let found = false;
    for (let k = 0; k < 16 && !found; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(15, 35);
      tx = poi.x + Math.sin(a) * r;
      tz = poi.z + Math.cos(a) * r;
      found = this.clear(tx, tz);
    }
    if (!found) return;
    let look = randomLook(this.rng);
    for (let i = 0; i < 12 && look.scale >= 0.8; i++) look = randomLook(this.rng);
    const kid = new Pedestrian(71001, look, 1.1);
    kid.pos.set(poi.x, this.groundY(poi.x, poi.z), poi.z);
    kid.heading = this.rng.range(0, Math.PI * 2);
    kid.state = 'wait';
    kid.timer = 1e9;
    kid.appear = 0;
    kid.target = { kind: 'look', x: poi.x, y: kid.pos.y, z: poi.z, facing: kid.heading };
    const teddy = itemModel('teddy');
    teddy.scale.setScalar(2.2);
    teddy.position.set(tx, this.groundY(tx, tz) + 0.05, tz);
    teddy.rotation.set(-0.3, this.rng.range(0, 6), 0.2);
    // A soft golden glow so you can spot it from afar.
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 7, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.set(tx, teddy.position.y + 3.5, tz);
    this.group.add(teddy, beam);
    this.teddy = { kid, teddy, beam, stage: 'lost', timer: 0, asked: false, next: 1 };
  }

  private endTeddy(): void {
    const e = this.teddy;
    if (!e) return;
    e.teddy.removeFromParent();
    disposeItemModel(e.teddy);
    e.beam.removeFromParent();
    e.beam.geometry.dispose();
    (e.beam.material as THREE.Material).dispose();
    this.bubbles.release(e.kid.id);
    this.teddy = null;
    this.prompt(null);
  }

  private updateTeddy(dt: number): void {
    const p = this.player.renderPosition;
    if (!this.teddy) {
      this.teddyCooldown -= dt;
      // Only outdoors in town, on foot.
      if (this.teddyCooldown <= 0 && !this.player.indoors && !this.player.driving && this.world.map.layout.siteAt(p.x, p.z) >= 0) {
        this.teddyCooldown = 20;
        this.startTeddy();
      }
      this.renderer.begin();
      this.renderer.commit();
      return;
    }
    const e = this.teddy;
    const kid = e.kid;
    kid.update(dt, this);
    const dKid = Math.hypot(p.x - kid.pos.x, p.z - kid.pos.z);
    kid.lookAt = dKid < 10 ? { x: p.x, z: p.z } : null;
    if (Math.hypot(p.x - kid.pos.x, p.z - kid.pos.z) > 260 || this.player.indoors) {
      // You went away: the child's parents found the teddy after all.
      this.endTeddy();
      this.teddyCooldown = 90;
      return;
    }
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    e.next -= dt;
    e.beam.rotation.y += dt * 0.5;
    (e.beam.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.sin(this.time * 3) * 0.06;
    if (e.stage === 'lost') {
      e.teddy.position.y = this.groundY(e.teddy.position.x, e.teddy.position.z) + 0.05;
      if (e.next <= 0 && dKid < 45) {
        e.next = 4.5;
        this.bubbles.say(kid.id, this.rng.pick(['😢🧸?', '😭', '🧸❓']), 2.5);
      }
      // Walk over the teddy to pick it up.
      if (Math.hypot(p.x - e.teddy.position.x, p.z - e.teddy.position.z) < 1.2 && !this.player.driving) {
        e.stage = 'carried';
        e.beam.visible = false;
        e.teddy.removeFromParent();
        e.teddy.scale.setScalar(0.9);
        e.teddy.position.set(0, -0.05, 0.08);
        e.teddy.rotation.set(0, 0, 0);
        this.player.hand.add(e.teddy);
        this.engine.events.emit('ui:toast', { icon: 'hand', text: 'teddyFound' });
      }
      const near = dKid < 2.6 && !this.player.busy;
      this.prompt(near && !e.asked ? `🧸 ${t('teddyAsk')}` : null);
      if (near && !e.asked && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('quest')) {
        e.asked = true;
        kid.face = { x: p.x, z: p.z };
        kid.waveTimer = 0.6;
        this.bubbles.say(kid.id, '😭 🧸…', 3);
        this.engine.events.emit('ui:toast', { icon: 'help', text: 'teddyLost' });
      }
    } else if (e.stage === 'carried') {
      const near = dKid < 2.6 && !this.player.busy;
      this.prompt(near ? `🧸 ${t('teddyGive')}` : null);
      if (near && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('quest')) {
        e.stage = 'thanks';
        e.timer = 0;
        e.teddy.removeFromParent();
        kid.face = { x: p.x, z: p.z };
        kid.waveTimer = 2;
        kid.danceTimer = 4;
        this.bubbles.say(kid.id, '🧸😍', 3);
        this.engine.events.emit('npc:gift', { x: kid.pos.x, y: kid.pos.y + 1.2, z: kid.pos.z });
        this.prompt(null);
        this.set('teddy', (this.progress.get('teddy') ?? 0) + 1);
        // Done before: a few coins as thanks anyway.
        if (this.done.has('teddy') && (this.progress.get('teddy') ?? 0) > 1) this.engine.events.emit('money:reward', { amount: 3, reason: 'moneyQuest' });
      }
    } else {
      e.timer += dt;
      if (e.timer > 2 && e.timer - dt <= 2) this.bubbles.say(kid.id, '❤️ 👋', 2.5);
      if (e.timer > 5 && kid.state !== 'enter' && kid.state !== 'walk') {
        // Off home with the teddy, waving.
        const away = { x: kid.pos.x + Math.sin(kid.heading + Math.PI) * 10, z: kid.pos.z + Math.cos(kid.heading + Math.PI) * 10 };
        kid.setRoute([{ x: away.x, z: away.z, crossing: false }], { kind: 'look', x: away.x, y: kid.pos.y, z: away.z, facing: kid.heading });
      }
      if (kid.gone || e.timer > 16) {
        this.endTeddy();
        this.teddyCooldown = 240;
        return;
      }
    }
    this.renderer.begin();
    this.renderer.add(kid.pos, kid.heading, kid.look, kid.pose);
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => (id === kid.id ? (this.renderer.headTop(kid.pos, kid.look, kid.pose.sit, out), true) : false));
  }
}
