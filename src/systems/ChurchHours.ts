import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { COMMUNITIES, SECONDS_PER_HOUR, type Service, clockText, partAt, serviceAt, servicesOf } from '../config/churchHours';
import { CHURCHES, type ChurchId } from '../config/churches';
import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { Random } from '../core/Random';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { type NpcLook, NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { SidewalkNav, walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { ChurchService, habitLook } from '../interiors/ChurchService';
import { LANDMARK_ENTRANCES } from '../interiors/Entrances';
import { el } from '../ui/dom';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';
import type { Interiors } from './Interiors';
import type { Pedestrians } from './Pedestrians';
import type { Traffic } from './Traffic';

/** Where someone is between services: about town, on the way to church, inside, or on the way back. */
type Where = 'town' | 'going' | 'inside' | 'back';

interface Walker {
  p: Pedestrian;
  church: ChurchId;
  /** Place in the community (monks and sisters), or −1: a churchgoer on the way to Mass. */
  index: number;
  where: Where;
  /** The service they last set off for. */
  service: string;
  /** Seconds until they stroll on, come out of church, … */
  wait: number;
}

/** A service going on in one of the churches. */
interface Live {
  service: Service;
  t: number;
  over: boolean;
}

const SEEN = 170;
/** Beyond this from every church nobody needs to walk. */
const AWAKE = 420;
const SPEED = 1.45;
const GOERS = 8;
/** The community is home (in bed, or up before dawn) between these hours. */
const NIGHT_FROM = 22;
const NIGHT_TO = 5;
const GREETINGS: readonly StringKey[] = ['monkHello1', 'monkHello2', 'monkHello3'];

/**
 * Life around the five churches. At the old hours of prayer the bells ring
 * and monks and sisters come walking from all over town to pray together;
 * in between they are about town. Every church also has Mass every day,
 * with people coming in off the street. Inside, ChurchService shows the
 * service itself; during Mass the explorer can take a seat in a pew and
 * watch, and that's all.
 */
export class ChurchHours implements GameSystem, CrowdContext {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly interiors: Interiors;
  private readonly pedestrians: Pedestrians;
  private readonly nav: SidewalkNav;
  private readonly rng = new Random(0xc0ff);
  private readonly renderer = new NpcRenderer(48, 34);
  private readonly bubbles = new SpeechBubbles();
  private readonly walkers: Walker[] = [];
  private readonly live = new Map<ChurchId, Live>();
  private readonly doors = new Map<ChurchId, { x: number; y: number; z: number }>();
  private readonly obstacles: THREE.Vector3[] = [];
  /** Bell strokes still to come. */
  private readonly strokes: Array<{ at: number; church: ChurchId }> = [];
  private readonly rung = new Map<ChurchId, string>();
  private hall: ChurchService | null = null;
  private hallKey: string | null = null;
  private barrier: Collider | null = null;
  private usher = 0;
  private time = 0;
  private lastHour = -1;
  private awake = false;
  private ids = 90000;
  private told = 0;
  private stayed = 0;
  private sleepLook: { visible: boolean } = { visible: true };
  private readonly card: HTMLDivElement;
  private shown = '';

  constructor(engine: Engine, world: WorldGenerator, player: Player, parts: { atmosphere: Atmosphere; interiors: Interiors; pedestrians: Pedestrians; traffic: Traffic }) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.atmosphere = parts.atmosphere;
    this.interiors = parts.interiors;
    this.pedestrians = parts.pedestrians;
    this.nav = new SidewalkNav(world.map.layout);
    engine.scene.add(this.renderer.group, this.bubbles.group);
    parts.traffic.addObstacles(() => this.obstacles);
    for (const e of LANDMARK_ENTRANCES) if (e.key.startsWith('church:')) this.doors.set(e.key.slice(7) as ChurchId, { x: e.x, y: e.y, z: e.z - 1.2 });
    this.bubbles.onSay = (id, text) => {
      const p = this.walkers.find((w) => w.p.id === id)?.p;
      if (!p) return;
      p.speakTimer = 1.4;
      engine.events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.5, z: p.pos.z, kid: false, text: text.length > 4 ? '👋😊' : text, id });
    };
    this.card = el('div', 'service-card', engine.uiRoot);
    this.card.hidden = true;
    this.card.setAttribute('role', 'status');
    this.card.innerHTML = '<small></small><b></b><p></p>';
    this.interiors.mass = () => this.attending;
    this.interiors.doorNote = (key) => {
      const l = key.startsWith('church:') ? this.live.get(key.slice(7) as ChurchId) : undefined;
      return l && !l.over ? engine.i18n.t(l.service.kind === 'mass' ? 'massNow' : 'prayNow') : null;
    };
    if (import.meta.env.DEV) engine.debug.set('church', () => `${this.walkers.filter((w) => w.where !== 'inside').length} on foot, ${[...this.live].map(([c, l]) => `${c} ${l.service.id} ${l.t.toFixed(0)}`).join(', ')}`);
  }

  /** You are in a church where Mass is being said. */
  get attending(): boolean {
    const l = this.hallKey ? this.live.get(this.hallKey as ChurchId) : undefined;
    return l !== undefined && !l.over && l.service.kind === 'mass';
  }

  /** During Mass: no waving, phoning, playing. (Before anything else reads the keys.) */
  hush(): void {
    if (!this.attending || !this.engine.states.is('playing')) return;
    const s = this.engine.input.snapshot;
    const tried = s.wavePressed || s.dancePressed || s.phonePressed || s.backpackPressed || s.saberPressed || s.jetpackPressed || s.rollPressed || s.webPressed || s.trickPressed;
    s.wavePressed = s.dancePressed = s.phonePressed = s.backpackPressed = s.saberPressed = s.jetpackPressed = s.rollPressed = false;
    s.webPressed = s.webHeld = s.trickPressed = s.heroPressed = s.sledPressed = false;
    if (tried && this.time > this.told) {
      this.told = this.time + 6;
      this.engine.events.emit('ui:toast', { icon: 'seat', text: 'massOnlySit' });
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const hour = this.atmosphere.hour;
    this.clocks(dt, hour);
    this.inside(dt);
    this.outside(dt, hour);
    this.bellsRing(hour);
    this.lastHour = hour;
  }

  dispose(): void {
    this.leaveHall();
    this.renderer.dispose();
    this.bubbles.dispose();
    this.card.remove();
  }

  // ---- what is on, and since when ------------------------------------------------------------------

  /** A service goes on even when the clock is stopped, and ends when it's done. */
  private clocks(dt: number, hour: number): void {
    for (const { id } of CHURCHES) {
      const s = serviceAt(id, hour);
      const l = this.live.get(id);
      if (!s) {
        this.live.delete(id);
        continue;
      }
      const t = (hour - s.start) * SECONDS_PER_HOUR;
      if (l?.service.id !== s.id) this.live.set(id, { service: s, t, over: false });
      else {
        l.t = Math.max(l.t + dt, t);
        if (l.t >= s.length * SECONDS_PER_HOUR) l.over = true;
      }
    }
  }

  // ---- in the church ------------------------------------------------------------------------------------

  private inside(dt: number): void {
    const hall = this.interiors.hall;
    const id = hall?.key.startsWith('church:') ? (hall.key.slice(7) as ChurchId) : null;
    if (id !== this.hallKey) {
      this.leaveHall();
      this.hallKey = id;
    }
    if (!hall || !id || !hall.content.sanctuary) return this.caption(null);
    const l = this.live.get(id);
    const now = l && !l.over ? l : null;
    if (this.hall && this.hall.service.id !== now?.service.id) {
      if (!this.hall.over) {
        this.hall.end();
        this.fence(false);
        this.engine.events.emit('church:service', { on: false });
      }
      if (this.hall.empty || now) {
        this.hall.dispose();
        this.hall = null;
      }
    }
    if (now && !this.hall) {
      const s = hall.content.sanctuary;
      const late = now.t > 12;
      this.hall = new ChurchService(this.engine.events, hall, s, now.service, COMMUNITIES[id], CHURCHES.findIndex((c) => c.id === id) + 5);
      this.engine.scene.add(this.hall.group);
      hall.people.blocked = (x, z) => Math.hypot(this.player.renderPosition.x - hall.origin.x - x, this.player.renderPosition.z - hall.origin.z - z) < 0.9;
      if (now.service.kind === 'mass') {
        hall.people.setHold(true);
        hall.people.gather(18, late);
      } else {
        const c = COMMUNITIES[id];
        for (let i = 0; i < c.brothers + c.sisters; i++) if (late) this.hall.enter(i, true);
      }
      this.arrivals = late ? [] : this.queue(id);
      this.engine.events.emit('church:service', { on: true });
      this.stayed = 0;
    }
    if (!this.hall) return this.caption(null);
    if (now) {
      for (const a of this.arrivals) if (!a.done && now.t >= a.at) {
        a.done = true;
        this.hall.enter(a.index, false);
      }
    }
    this.hall.update(dt, now ? now.t : this.hall.service.length * SECONDS_PER_HOUR);
    if (!now) return this.caption(null);
    this.caption(now);
    if (now.service.kind === 'mass') {
      this.keepOut(dt, hall.origin, hall.content.sanctuary.front);
      if (this.player.actions.seat) this.stayed += dt;
      if (partAt('mass', now.t).id === 'recession' && this.stayed > 40) {
        this.stayed = -1e9;
        this.engine.events.emit('church:mass', { id });
      }
    } else if (now.t > 8) hall.people.setHold(false);
  }

  /** The monks come in one after the other while the bells still ring. */
  private arrivals: Array<{ index: number; at: number; done: boolean }> = [];

  private queue(id: ChurchId): typeof this.arrivals {
    const c = COMMUNITIES[id];
    if (this.live.get(id)?.service.kind !== 'prayer') return [];
    return Array.from({ length: c.brothers + c.sisters }, (_, i) => ({ index: i, at: Math.floor(i / 2) * 1.7 + (i % 2) * 0.3, done: false }));
  }

  /** Nobody but the priest and the servers goes near the altar during Mass. */
  private keepOut(dt: number, origin: THREE.Vector3, front: number): void {
    const p = this.player.renderPosition;
    const z = origin.z + front - 0.35;
    if (p.z > z + 0.5) {
      this.usher = 0;
      if (!this.barrier) this.fence(true, origin, z);
      return;
    }
    // Too far forward when it begins: back to the pews.
    if (this.usher === 0) this.player.walkTo(origin.x, z + 1.6, 6);
    this.usher += dt;
    if (this.usher > 6.2) {
      this.player.teleport(new THREE.Vector3(origin.x, origin.y + PLAYER.halfHeight + PLAYER.radius + 0.05, z + 1.6), Math.PI);
      this.usher = 0;
    }
  }

  private fence(on: boolean, origin?: THREE.Vector3, z = 0): void {
    if (this.barrier) this.engine.physics.removeCollider(this.barrier);
    this.barrier = on && origin ? this.engine.physics.addStaticBox({ x: origin.x, y: origin.y + 2, z: z - 0.1 }, { x: 40, y: 3, z: 0.1 }) : null;
  }

  private leaveHall(): void {
    if (this.hall) {
      this.hall.dispose();
      this.hall = null;
      this.engine.events.emit('church:service', { on: false });
    }
    this.fence(false);
    this.usher = 0;
    this.arrivals = [];
  }

  /** What is happening now, in one line. */
  private caption(l: Live | null): void {
    const part = l ? partAt(l.service.kind, l.t) : null;
    const key = l && part ? `${l.service.id}/${part.id}/${this.player.actions.seat ? 1 : 0}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.card.hidden = !key;
    this.engine.uiRoot.classList.toggle('has-service-card', key !== '');
    if (!l || !part) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    (this.card.children[0] as HTMLElement).textContent = t(l.service.name);
    (this.card.children[1] as HTMLElement).textContent = t(part.title);
    (this.card.children[2] as HTMLElement).textContent = l.service.kind === 'mass' && !this.player.actions.seat ? `${t(part.text)} ${t('massSitHint')}` : t(part.text);
  }

  // ---- out in the streets ----------------------------------------------------------------------------------

  private outside(dt: number, hour: number): void {
    const f = this.world.focusPosition;
    let nearest = Infinity;
    for (const d of this.doors.values()) nearest = Math.min(nearest, Math.hypot(d.x - f.x, d.z - f.z));
    const jumped = this.lastHour >= 0 && Math.abs(hour - this.lastHour) > 0.3 && Math.abs(hour - this.lastHour) < 23.5;
    this.obstacles.length = 0;
    if (nearest > AWAKE) {
      this.awake = false;
      this.draw(dt, false);
      return;
    }
    if (!this.awake || jumped) this.settle(hour);
    this.awake = true;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i]!;
      this.think(w, dt, hour);
      if (w.where !== 'inside') {
        w.p.update(dt, this);
        if (w.p.appear > 0.5 && Math.hypot(w.p.pos.x - f.x, w.p.pos.z - f.z) < 90) this.obstacles.push(w.p.pos);
        if (w.p.gone) {
          if (w.index < 0) {
            this.bubbles.release(w.p.id);
            this.walkers.splice(i, 1);
          } else this.goInside(w);
        }
      }
    }
    this.churchgoers(hour, f);
    this.greet(f);
    this.draw(dt, !this.player.indoors);
  }

  private draw(dt: number, visible: boolean): void {
    if (visible !== this.sleepLook.visible) {
      this.sleepLook.visible = visible;
      this.renderer.group.visible = visible;
      this.bubbles.group.visible = visible;
    }
    if (!visible) return;
    const f = this.world.focusPosition;
    this.renderer.begin();
    for (const { p, where } of this.walkers) if (where !== 'inside' && Math.hypot(p.pos.x - f.x, p.pos.z - f.z) < SEEN) this.renderer.add(p.pos, p.heading, p.look, p.pose);
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => {
      const w = this.walkers.find((q) => q.p.id === id);
      return w && w.where !== 'inside' ? (this.renderer.headTop(w.p.pos, w.p.look, w.p.pose.sit, out), true) : false;
    });
  }

  /** Everybody where they'd be at this hour (after sleeping, travelling or turning the clock). */
  private settle(hour: number): void {
    for (const w of this.walkers) this.bubbles.release(w.p.id);
    this.walkers.length = 0;
    for (const { id } of CHURCHES) {
      const c = COMMUNITIES[id];
      for (let i = 0; i < c.brothers + c.sisters; i++) {
        const w: Walker = { p: this.person(habitLook(c, i >= c.brothers, new Random(i * 97 + c.robe))), church: id, index: i, where: 'inside', service: '', wait: 0 };
        this.walkers.push(w);
        const s = this.live.get(id);
        if ((s && !s.over && s.service.kind === 'prayer') || hour >= NIGHT_FROM || hour < NIGHT_TO) {
          w.service = s?.service.id ?? '';
          continue;
        }
        this.placeInTown(w);
      }
    }
  }

  private person(look: NpcLook): Pedestrian {
    const p = new Pedestrian(this.ids++, look, SPEED);
    p.umbrella = true;
    return p;
  }

  /** Somewhere on the pavement around the church. */
  private somewhere(church: ChurchId, near = 45, far = 135): { x: number; z: number } | null {
    const d = this.doors.get(church);
    if (!d) return null;
    for (let i = 0; i < 12; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(near, far);
      const q = this.nav.ringPoint(d.x + Math.sin(a) * r, d.z + Math.cos(a) * r);
      if (q && !this.world.city.isInsideSolid(q.x, this.groundY(q.x, q.z) + 1, q.z)) return { x: q.x, z: q.z };
    }
    return null;
  }

  private placeInTown(w: Walker): void {
    const at = this.somewhere(w.church) ?? this.doors.get(w.church);
    if (!at) return;
    const p = w.p;
    p.pos.set(at.x, this.groundY(at.x, at.z), at.z);
    p.heading = this.rng.range(0, Math.PI * 2);
    p.appear = 0;
    p.gone = false;
    w.where = 'town';
    this.stand(w);
  }

  private stand(w: Walker): void {
    const p = w.p;
    p.state = 'look';
    p.timer = 1e9;
    p.pray = this.rng.chance(0.35) ? 1 : 0;
    p.target = { kind: 'look', x: p.pos.x, y: p.pos.y, z: p.pos.z, facing: this.rng.range(0, Math.PI * 2) };
    w.wait = this.rng.range(6, 24);
  }

  private walkTo(w: Walker, x: number, z: number, facing = 0): boolean {
    const path = this.nav.route(w.p.pos.x, w.p.pos.z, x, z);
    if (!path) return false;
    w.p.setRoute(path, { kind: 'look', x, y: 0, z, facing });
    return true;
  }

  /** How long the walk to church takes from here (hours of the game's day). */
  private lead(w: Walker): number {
    const d = this.doors.get(w.church)!;
    return ((Math.abs(w.p.pos.x - d.x) + Math.abs(w.p.pos.z - d.z)) / w.p.walkSpeed + 26) / SECONDS_PER_HOUR;
  }

  private think(w: Walker, dt: number, hour: number): void {
    if (w.index < 0) return;
    const l = this.live.get(w.church);
    w.wait -= dt;
    if (w.where === 'inside') {
      // Here for a service that is on, or about to begin.
      const mine = servicesOf(w.church).find((s) => s.id === w.service);
      const praying = (l !== undefined && !l.over && l.service.kind === 'prayer') || (mine !== undefined && hour < mine.start && hour > mine.start - 1.5);
      if (praying || hour >= NIGHT_FROM || hour < NIGHT_TO) {
        w.wait = 1 + w.index * 2.2;
        return;
      }
      if (w.wait > 0) return;
      if (hour < 6.6) this.placeInTown(w); // Up before dawn, and about town already.
      else this.comeOut(w);
      return;
    }
    const next = servicesOf(w.church).find((s) => s.kind === 'prayer' && s.start + s.length > hour);
    if (w.where !== 'going' && next && hour > next.start - this.lead(w) && w.service !== next.id && !(l?.over && l.service.id === next.id)) {
      const d = this.doors.get(w.church)!;
      if (this.walkTo(w, d.x + (w.index % 2 ? 0.5 : -0.5), d.z + 1.4, Math.PI)) {
        w.where = 'going';
        w.service = next.id;
        w.p.pray = 0;
        if (this.rng.chance(0.4)) this.bubbles.say(w.p.id, '🔔', 2);
      }
      return;
    }
    // Held up on the way (a car, a detour): find the way again, or let it go when it's nearly over.
    if (w.where === 'going' && w.p.state === 'look' && w.wait <= 0) {
      w.wait = 3;
      const d = this.doors.get(w.church)!;
      const set = servicesOf(w.church).find((s) => s.id === w.service);
      if ((set && hour > set.start + set.length * 0.6) || !this.walkTo(w, d.x, d.z + 1.4, Math.PI)) {
        w.where = 'town';
        this.stand(w);
      }
      return;
    }
    // In between: a stroll through the neighbourhood.
    if (w.where === 'town' && w.wait <= 0 && w.p.state !== 'walk') {
      const to = this.somewhere(w.church);
      w.p.pray = 0;
      if (!to || !this.walkTo(w, to.x, to.z)) this.stand(w);
      else w.where = 'back';
    }
  }

  private goInside(w: Walker): void {
    w.where = 'inside';
    w.p.gone = false;
    w.wait = 4;
  }

  private comeOut(w: Walker): void {
    const d = this.doors.get(w.church)!;
    w.p.pos.set(d.x + this.rng.range(-0.6, 0.6), d.y, d.z + 0.4);
    w.p.heading = 0;
    w.p.appear = 0;
    w.p.gone = false;
    w.where = 'back';
    const to = this.somewhere(w.church);
    if (!to || !this.walkTo(w, to.x, to.z)) this.stand(w);
  }

  /** People from the neighbourhood on their way to Mass, and home again. */
  private churchgoers(hour: number, f: THREE.Vector3): void {
    for (const { id } of CHURCHES) {
      const d = this.doors.get(id);
      if (!d || Math.hypot(d.x - f.x, d.z - f.z) > 230) continue;
      const mass = servicesOf(id).find((s) => s.kind === 'mass')!;
      const mine = this.walkers.filter((w) => w.index < 0 && w.church === id);
      const before = hour > mass.start - 1.3 && hour < mass.start - 0.45;
      if (before && mine.length < GOERS && this.rng.chance(0.03)) {
        const at = this.somewhere(id, 50, 110);
        if (!at || Math.hypot(at.x - f.x, at.z - f.z) < 25) continue;
        const w: Walker = { p: this.person(randomLook(this.rng)), church: id, index: -1, where: 'going', service: 'mass', wait: 0 };
        w.p.pos.set(at.x, this.groundY(at.x, at.z), at.z);
        if (this.walkTo(w, d.x + this.rng.range(-0.7, 0.7), d.z + 1.4, Math.PI)) this.walkers.push(w);
      }
      const after = hour > mass.start + mass.length && hour < mass.start + mass.length + 0.35;
      if (after && mine.length < GOERS && this.rng.chance(0.03)) {
        const to = this.somewhere(id, 60, 130);
        const w: Walker = { p: this.person(randomLook(this.rng)), church: id, index: -1, where: 'back', service: 'home', wait: 0 };
        w.p.pos.set(d.x + this.rng.range(-0.7, 0.7), d.y, d.z + 0.4);
        if (to && this.walkTo(w, to.x, to.z)) this.walkers.push(w);
      }
    }
  }

  /** A friendly word when you come across a monk or a sister. */
  private greet(f: THREE.Vector3): void {
    if (this.player.driving || this.player.indoors) return;
    for (const w of this.walkers) {
      const p = w.p;
      const near = w.where !== 'inside' && Math.hypot(p.pos.x - f.x, p.pos.z - f.z) < 4.5 && Math.abs(p.pos.y - f.y) < 3;
      p.lookAt = near ? { x: f.x, z: f.z } : null;
      if (!near || w.index < 0 || p.waveCooldown > 0) continue;
      p.waveCooldown = 45;
      p.face = { x: f.x, z: f.z };
      p.waveTimer = 1.5;
      this.bubbles.say(p.id, this.engine.i18n.t(this.rng.pick(GREETINGS as StringKey[])), 2.8);
    }
  }

  // ---- CrowdContext ----------------------------------------------------------------------------------------------

  get hazards(): readonly Hazard[] {
    return this.pedestrians.hazards;
  }

  groundY(x: number, z: number): number {
    const y = walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
    // Up the steps to the church door.
    for (const d of this.doors.values()) if (Math.abs(x - d.x) < 6 && z < d.z + 4 && z > d.z - 2) return Math.max(y, y + (d.y - y) * THREE.MathUtils.clamp((d.z + 3 - z) / 1.6, 0, 1));
    return y;
  }

  arrive(p: Pedestrian): void {
    const w = this.walkers.find((q) => q.p === p);
    if (!w) return;
    if (w.where === 'going' || (w.index < 0 && w.where === 'back')) {
      // Through the church door, or round the corner and home.
      p.state = 'enter';
      return;
    }
    w.where = 'town';
    this.stand(w);
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    const w = this.walkers.find((q) => q.p === p);
    if (!w || !p.target || !this.walkTo(w, p.target.x, p.target.z, p.target.facing)) p.state = 'look';
  }

  // ---- bells ---------------------------------------------------------------------------------------------------------

  /** Ten strokes a quarter of an hour ahead, loud enough for the streets around. */
  private bellsRing(hour: number): void {
    const f = this.world.focusPosition;
    const here = this.hallKey;
    for (const { id } of CHURCHES) {
      const s = servicesOf(id).find((q) => hour >= q.start - 0.24 && hour < q.start);
      if (!s || this.rung.get(id) === s.id) {
        if (!s) this.rung.delete(id);
        continue;
      }
      this.rung.set(id, s.id);
      const d = this.doors.get(id)!;
      const near = here === id || (!this.player.indoors && Math.hypot(d.x - f.x, d.z - f.z) < 150);
      if (!near) continue;
      for (let i = 0; i < 10; i++) this.strokes.push({ at: this.time + i * 1.7, church: id });
      this.strokes.sort((a, b) => a.at - b.at);
      if (here === id || Math.hypot(d.x - f.x, d.z - f.z) < 90) this.engine.events.emit('ui:toast', { icon: 'bell', text: s.kind === 'mass' ? 'bellsMass' : 'bellsPrayer' });
    }
    while (this.strokes[0] && this.strokes[0].at <= this.time) {
      const { church } = this.strokes.shift()!;
      const d = this.doors.get(church)!;
      const p = this.player.renderPosition;
      // (A big bell carries far: it sounds from the right side, but never from further than a street away.)
      const away = Math.hypot(d.x - p.x, d.z - p.z) || 1;
      const k = Math.min(1, 16 / away);
      this.engine.events.emit('bell:ring', here === church ? { x: p.x, y: p.y + 10, z: p.z + 5 } : { x: p.x + (d.x - p.x) * k, y: p.y + 6, z: p.z + (d.z - p.z) * k });
    }
  }
}

/** "Every day Mass at 10:00. The Franciscans pray here at 7:00, …" for the church's guide. */
export function hoursText(church: ChurchId, t: (key: StringKey) => string): string {
  const list = servicesOf(church);
  const mass = list.find((s) => s.kind === 'mass')!;
  const prayers = list.filter((s) => s.kind === 'prayer').map((s) => clockText(s.start));
  const last = prayers.pop() ?? '';
  return `${t('hoursMass')} ${clockText(mass.start)}. ${t(COMMUNITIES[church].name)} ${t('hoursPray')} ${prayers.join(', ')} ${t('hoursAnd')} ${last}.`;
}
