import type { RigidBody } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import type { CrowdHost } from '../entities/npc/CrowdHost';
import { CrowdPlay } from '../entities/npc/CrowdPlay';
import { CrowdReactions } from '../entities/npc/CrowdReactions';
import { CrowdSocial } from '../entities/npc/CrowdSocial';
import { CrowdGestures } from '../entities/npc/Gestures';
import { crowdDensity, pickDestination, randomLook, stayTime } from '../entities/npc/CrowdPlanner';
import { Dogs } from '../entities/npc/Dogs';
import { handleTransitStop } from '../entities/npc/TransitRiders';
import type { NpcLook } from '../entities/npc/NpcRenderer';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian, skies } from '../entities/npc/Pedestrian';
import { SidewalkNav, walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { Poi } from '../world/city/Poi';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';
import type { Traffic } from './Traffic';

const MAX_PEOPLE = 64;
const SPAWN_MIN = 35;
const SPAWN_MAX = 130;
const DESPAWN = 170;
const POI_RADIUS = 190;
const COLLIDERS = 8;

/**
 * Town life: pedestrians who stroll the sidewalks to shops, benches, parks,
 * bus stops and sights, follow a daily rhythm (commute, lunch, home in the
 * evening), chat in little groups and wave at the explorer. Kids play catch
 * and tag, some people walk their dogs, and people ride the buses and taxis
 * (getting on and off at the curb). They always step aside for vehicles,
 * and traffic always stops for them.
 */
export class Pedestrians implements GameSystem, CrowdContext, CrowdHost {
  readonly hazards: Hazard[] = [];
  readonly rng = new Random(0x9ed5);
  readonly people: Pedestrian[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly traffic: Traffic;
  private readonly atmosphere: Atmosphere;
  private readonly nav: SidewalkNav;
  /** People, a few extra (bus passengers getting off) and the cyclists riding in traffic. */
  private readonly renderer = new NpcRenderer(MAX_PEOPLE + 20);
  private readonly bubbles = new SpeechBubbles();
  private readonly social: CrowdSocial;
  private readonly play = new CrowdPlay();
  private readonly reactions: CrowdReactions;
  private readonly gestures: CrowdGestures;
  private readonly dogs = new Dogs();
  private readonly byId = new Map<number, Pedestrian>();
  private readonly benches = new Map<Poi, Pedestrian>();
  private readonly bodies: RigidBody[] = [];
  private readonly obstacles: THREE.Vector3[] = [];
  private readonly lastFocus = new THREE.Vector3();
  private readonly drawLook: NpcLook = randomLook(new Random(1));
  private pois: Poi[] = [];
  private poiTimer = 0;
  private spawnTimer = 0;
  private nextId = 1;

  constructor(engine: Engine, world: WorldGenerator, player: Player, traffic: Traffic, atmosphere: Atmosphere) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.traffic = traffic;
    this.atmosphere = atmosphere;
    this.nav = new SidewalkNav(world.map.layout);
    this.social = new CrowdSocial(engine.i18n, this.bubbles, this.rng);
    this.gestures = new CrowdGestures(engine.i18n, this);
    this.reactions = new CrowdReactions(engine.events, this, () => player.driving !== null);
    this.bubbles.onSay = (id, text) => {
      const p = this.byId.get(id);
      if (p) p.speakTimer = 1.4;
      if (p) engine.events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.5 * p.look.scale, z: p.pos.z, kid: p.look.scale < 0.8, text, id });
    };
    engine.scene.add(this.renderer.group, this.bubbles.group, this.play.group, this.dogs.group);
    traffic.addObstacles(() => this.obstacles);
    traffic.onTransitStop = (stop) => {
      if (Math.hypot(stop.x - this.world.focusPosition.x, stop.z - this.world.focusPosition.z) < 160) handleTransitStop(stop, this);
    };

    const { R, world: physics } = engine.physics;
    for (let i = 0; i < COLLIDERS; i++) {
      const body = physics.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -600, i * 5));
      physics.createCollider(R.ColliderDesc.capsule(0.5, 0.28), body);
      this.bodies.push(body);
    }
    if (import.meta.env.DEV) {
      engine.debug.set('npc', () => `${this.people.length} people · ${this.pois.length} places · ${this.social.groupCount} chats · ${this.play.count} games · ${this.dogs.count} dogs`);
    }
  }

  // ---- CrowdHost -------------------------------------------------------------

  spawnPerson(x: number, z: number, kind?: 'child' | 'adult'): Pedestrian | null {
    if (this.people.length >= MAX_PEOPLE + 8) return null;
    let look = randomLook(this.rng);
    for (let i = 0; i < 8 && kind && (look.scale < 0.8) !== (kind === 'child'); i++) look = randomLook(this.rng);
    const p = new Pedestrian(this.nextId++, look, look.scale < 0.8 ? this.rng.range(1.05, 1.25) : this.rng.range(1.2, 1.5));
    p.umbrella = this.rng.chance(look.scale < 0.8 ? 0.65 : 0.88);
    p.pos.set(x, this.groundY(x, z), z);
    p.heading = this.rng.range(0, Math.PI * 2);
    this.people.push(p);
    this.byId.set(p.id, p);
    this.finished(p);
    return p;
  }

  /** A random dog out for a walk (sounds). */
  randomDog(): { x: number; y: number; z: number; size: number } | null {
    return this.dogs.randomDog();
  }

  /** How many people are within `radius` of a point (town hubbub). */
  crowdNear(x: number, z: number, radius: number): number {
    let n = 0;
    for (const p of this.people) if (Math.abs(p.pos.x - x) < radius && Math.abs(p.pos.z - z) < radius) n++;
    return n;
  }

  /**
   * Somebody close by who says something of their own accord: a word back in a chat, a cheer in a game, a hum or a
   * mumble on the way. Their mouth moves along. Null when nobody feels like it.
   */
  someoneTalks(x: number, z: number, radius: number): { x: number; y: number; z: number; kid: boolean; id: number; text: string } | null {
    const near = this.people.filter((p) => p.appear > 0.9 && p.speakTimer <= 0 && p.state !== 'fallen' && p.state !== 'enter' && Math.hypot(p.pos.x - x, p.pos.z - z) < radius);
    if (near.length === 0) return null;
    // Those in company talk most.
    const company = near.filter((p) => p.state === 'chat' || p.state === 'play');
    const p = this.rng.pick(company.length > 0 && this.rng.chance(0.75) ? company : near);
    const kid = p.look.scale < 0.8;
    const text = p.state === 'chat' ? '💬' : p.state === 'play' ? this.rng.pick(['🎉', '😆', '🎉', '💬']) : this.rng.pick(kid ? ['🎵', '💬', '😆'] : ['🎵', '…', '💬', '…']);
    p.speakTimer = text === '…' ? 0.8 : 1.6;
    return { x: p.pos.x, y: p.pos.y + 1.5 * p.look.scale, z: p.pos.z, kid, id: p.id, text };
  }

  /** Hand a present to whoever is nearest (the backpack's "Give"). */
  receiveGift(at: THREE.Vector3, emoji: string): boolean {
    return this.reactions.receive(at, emoji);
  }

  release(p: Pedestrian): void {
    this.releaseBench(p);
    p.leaveGroup();
  }

  say(p: Pedestrian, text: string, seconds: number): void {
    this.bubbles.say(p.id, text, seconds);
  }

  // ---- CrowdContext --------------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    const t = p.target;
    if (!t) return this.finished(p);
    switch (t.kind) {
      case 'door':
      case 'lobby':
        p.state = 'enter';
        return;
      case 'bench': {
        const holder = this.benches.get(t);
        if (holder && holder !== p) return this.finished(p);
        this.benches.set(t, p);
        p.state = 'sit';
        // The POI stands just in front of the seat; sit back onto it.
        p.pos.x = t.x - Math.sin(t.facing) * 0.25;
        p.pos.z = t.z - Math.cos(t.facing) * 0.25;
        break;
      }
      case 'busstop': {
        // In the evening, downtown folk ride the bus home (they fade out while you aren't close by).
        const late = this.atmosphere.hour >= 19 || this.atmosphere.hour < 6;
        if (late && p.pos.distanceTo(this.world.focusPosition) > 25) {
          p.state = 'enter';
          return;
        }
        p.state = 'wait';
        break;
      }
      case 'park':
        p.state = 'wait';
        // Some park visitors go for a jog to another spot in the park.
        if (t.kind === 'park' && p.look.scale > 0.8 && this.rng.chance(0.3)) {
          p.jog = true;
          if (this.goTo(p, this.nearbyOfKind(p, 'park'))) return;
          p.jog = false;
        }
        break;
      case 'shop':
        p.state = 'browse';
        break;
      default:
        p.state = 'look';
        if (this.rng.chance(0.4)) p.photoTimer = 2.6;
    }
    p.timer = stayTime(t.kind, this.rng);
  }

  finished(p: Pedestrian): void {
    this.releaseBench(p);
    p.jog = false;
    const next = pickDestination(this.pois, p.pos.x, p.pos.z, this.atmosphere.hour, this.raining, new Set(this.benches.keys()), this.rng);
    if (!this.goTo(p, next)) {
      p.state = 'wait';
      p.timer = this.rng.range(3, 6);
    }
  }

  reroute(p: Pedestrian): void {
    if (!this.goTo(p, p.target)) this.finished(p);
  }

  // ---- GameSystem -------------------------------------------------------------

  fixedUpdate(): void {
    // The nearest people are solid, so the explorer (and vehicles) bump into them gently.
    const focus = this.world.focusPosition;
    const near = this.people
      .filter((p) => p.appear > 0.5 && p.pos.distanceToSquared(focus) < 30 * 30)
      .sort((a, b) => a.pos.distanceToSquared(focus) - b.pos.distanceToSquared(focus));
    this.bodies.forEach((body, i) => {
      const p = near[i];
      body.setNextKinematicTranslation(p ? { x: p.pos.x, y: p.pos.y + 0.8 * p.look.scale, z: p.pos.z } : { x: 0, y: -600, z: i * 5 });
    });
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const focus = this.world.focusPosition;
    const w = this.atmosphere.weather.current;
    skies.wet = w.rain + w.hail > 0.3;
    this.poiTimer -= dt;
    if (this.poiTimer <= 0) {
      this.poiTimer = 2;
      this.pois = this.world.city.poisNear(focus.x, focus.z, POI_RADIUS);
    }
    this.collectHazards(dt, focus);
    this.spawnAndCull(dt, focus);
    this.separate();
    // People glance at the explorer walking by.
    const me = this.player.renderPosition;
    const seen = !this.player.driving && !this.player.actions.riding;
    let nearest: Pedestrian | null = null;
    let nearestD = 6;
    for (const p of this.people) {
      const near = seen && Math.abs(p.pos.x - me.x) < 7 && Math.abs(p.pos.z - me.z) < 7;
      p.lookAt = near ? { x: me.x, z: me.z } : null;
      p.update(dt, this);
      const d = Math.hypot(p.pos.x - me.x, p.pos.z - me.z);
      if (near && p.appear > 0.8 && d < nearestD) {
        nearestD = d;
        nearest = p;
      }
    }
    // …and the explorer looks back at the nearest one (at their face).
    this.player.hasLookTarget = nearest !== null;
    if (nearest) this.player.lookTarget.set(nearest.pos.x, nearest.pos.y + 1.45 * nearest.look.scale, nearest.pos.z);
    this.social.update(dt, this.people, this.player, this.atmosphere.hour, this.atmosphere.weather.wetSky ? 'rain' : this.atmosphere.weather.falling ? 'snow' : 'dry', (p) => this.finished(p));
    this.play.update(dt, this);
    this.reactions.update(dt);
    this.gestures.update(dt);
    this.dogs.update(dt, (x, z) => this.groundY(x, z), this.rng);
    this.bubbles.update(dt, (id, out) => {
      const p = this.byId.get(id);
      return p ? (this.renderer.headTop(p.pos, p.look, p.pose.sit, out), true) : false;
    });
    this.draw();
  }

  dispose(): void {
    this.renderer.dispose();
    this.bubbles.dispose();
    this.play.dispose();
    this.reactions.dispose();
    this.dogs.dispose();
    for (const b of this.bodies) this.engine.physics.world.removeRigidBody(b);
  }

  // ---- internals ----------------------------------------------------------------

  private get raining(): boolean {
    return this.atmosphere.weather.wetSky;
  }

  private goTo(p: Pedestrian, poi: Poi | null): boolean {
    if (!poi) return false;
    const spot = this.slotFor(p, poi);
    const route = this.nav.route(p.pos.x, p.pos.z, spot.x, spot.z);
    if (!route) return false;
    p.setRoute(route, poi);
    return true;
  }

  /**
   * Where at a place this person stands: the first one right at it, the next
   * ones side by side (alternating left and right, 0.9 m apart), then a row
   * further back, so a crowd at a shop window or a sight doesn't pile up on
   * one spot. Benches and doors have exactly one spot.
   */
  private slotFor(p: Pedestrian, poi: Poi): { x: number; z: number } {
    if (poi.kind === 'bench' || poi.kind === 'door' || poi.kind === 'lobby') return poi;
    let k = 0;
    for (const q of this.people) if (q !== p && q.target === poi && q.state !== 'enter') k++;
    if (k === 0) return poi;
    const row = Math.floor(k / 7);
    const i = k % 7;
    const side = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * Math.ceil(i / 2) * 0.9;
    const back = row * 1.1 + (i === 0 ? 0 : 0.15 * Math.ceil(i / 2));
    const rx = Math.cos(poi.facing);
    const rz = -Math.sin(poi.facing);
    const fx = Math.sin(poi.facing);
    const fz = Math.cos(poi.facing);
    return { x: poi.x + rx * side - fx * back, z: poi.z + rz * side - fz * back };
  }

  private nearbyOfKind(p: Pedestrian, kind: Poi['kind']): Poi | null {
    const options = this.pois.filter((q) => q.kind === kind && q !== p.target && Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 60);
    return options.length > 0 ? this.rng.pick(options) : null;
  }

  private releaseBench(p: Pedestrian): void {
    if (p.target && this.benches.get(p.target) === p) this.benches.delete(p.target);
  }

  /** Traffic cars and the explorer's own vehicle, as positions + velocities. */
  private collectHazards(dt: number, focus: THREE.Vector3): void {
    this.hazards.length = 0;
    this.traffic.forEachCar((pos, heading, speed) => {
      if (speed > 0.5) this.hazards.push({ x: pos.x, y: pos.y, z: pos.z, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed });
    });
    if (this.player.driving) {
      const k = 1 / Math.max(dt, 1e-3);
      this.hazards.push({ x: focus.x, y: focus.y - 1, z: focus.z, vx: (focus.x - this.lastFocus.x) * k, vz: (focus.z - this.lastFocus.z) * k });
    }
    this.lastFocus.copy(focus);
  }

  private spawnAndCull(dt: number, focus: THREE.Vector3): void {
    const target = Math.round(MAX_PEOPLE * crowdDensity(this.atmosphere.hour, this.atmosphere.weather.falling));
    for (let i = this.people.length - 1; i >= 0; i--) {
      const p = this.people[i] as Pedestrian;
      const d = Math.hypot(p.pos.x - focus.x, p.pos.z - focus.z);
      const surplus = this.people.length > target + 3 && d > 70 && p.state !== 'chat' && p.state !== 'play';
      if (p.gone || d > DESPAWN || surplus) this.remove(i);
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0 || this.people.length >= target || this.pois.length === 0) return;
    this.spawnTimer = 0.2;
    // While the town is still filling up (arriving, loading a save) people may pop in closer.
    const minDist = this.people.length < target / 2 ? 12 : SPAWN_MIN;
    for (let attempt = 0; attempt < 6; attempt++) {
      const poi = this.pois[this.rng.int(0, this.pois.length - 1)] as Poi;
      const d = Math.hypot(poi.x - focus.x, poi.z - focus.z);
      // Homes and offices let people out nearby; elsewhere they arrive from out of sight.
      const fromDoor = (poi.kind === 'door' || poi.kind === 'lobby') && d > 12 && d < SPAWN_MAX;
      if (!fromDoor && (d < minDist || d > SPAWN_MAX)) continue;
      // Kids at play in parks and on the plaza during the day.
      const daytime = this.atmosphere.hour > 8.5 && this.atmosphere.hour < 19.5 && !this.raining;
      if ((poi.kind === 'park' || poi.kind === 'fountain') && daytime && !fromDoor && this.rng.chance(0.35)) {
        this.play.start(poi, this);
        return;
      }
      const start = fromDoor ? poi : this.nav.ringPoint(poi.x + this.rng.range(-25, 25), poi.z + this.rng.range(-25, 25));
      if (!start) continue;
      const p = this.spawnPerson(start.x, start.z);
      if (!p) return;
      // Some people are already busy somewhere (on a bench, at a shop window) when they come into view.
      const settled = !fromDoor && poi.kind !== 'door' && poi.kind !== 'lobby' && !this.benches.has(poi) && this.rng.chance(0.4);
      if (settled) {
        const at = this.slotFor(p, poi);
        p.pos.set(at.x, this.groundY(at.x, at.z), at.z);
        p.heading = poi.facing;
        p.target = poi;
        this.arrive(p);
      } else if (p.look.scale > 0.85 && this.rng.chance(0.14)) {
        this.dogs.adopt(p, this.rng);
      }
      return;
    }
  }

  private remove(i: number): void {
    const p = this.people[i] as Pedestrian;
    this.releaseBench(p);
    this.social.forget(p);
    this.play.forget(p);
    this.dogs.forget(p);
    this.bubbles.release(p.id);
    this.byId.delete(p.id);
    this.people.splice(i, 1);
  }

  /** Walkers ease around each other instead of overlapping. */
  private separate(): void {
    for (const p of this.people) p.push.set(0, 0);
    for (let i = 0; i < this.people.length; i++) {
      const a = this.people[i] as Pedestrian;
      for (let j = i + 1; j < this.people.length; j++) {
        const b = this.people[j] as Pedestrian;
        const dx = a.pos.x - b.pos.x;
        const dz = a.pos.z - b.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.9 * 0.9 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const f = ((0.9 - d) / 0.9) * 1.6;
        a.push.x += (dx / d) * f;
        a.push.y += (dz / d) * f;
        b.push.x -= (dx / d) * f;
        b.push.y -= (dz / d) * f;
      }
    }
  }

  private draw(): void {
    const focus = this.world.focusPosition;
    this.obstacles.length = 0;
    this.renderer.begin();
    for (const p of this.people) {
      if (p.pos.distanceToSquared(focus) < 100 * 100) this.obstacles.push(p.pos);
      Object.assign(this.drawLook, p.look);
      // Pop in/out with a little ease (appearing from a door, going inside).
      const a = Math.min(1, Math.max(0, p.appear));
      this.drawLook.scale = p.look.scale * (a < 1 ? 1 - (1 - a) ** 3 : 1);
      if (this.drawLook.scale < 0.02) continue;
      this.renderer.add(p.pos, p.heading, this.drawLook, p.pose);
    }
    // Cyclists in traffic (Traffic moves the bikes; we draw who's pedalling).
    this.traffic.forEachBike((pos, heading, rider) => {
      if (pos.distanceToSquared(focus) < 160 * 160) this.renderer.add(pos, heading, rider.look, rider.pose);
    });
    this.renderer.commit();
  }
}
