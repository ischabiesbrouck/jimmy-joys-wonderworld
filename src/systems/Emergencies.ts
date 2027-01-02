import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS } from '../config/city';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { dampAngle, dampFactor, wrapAngle } from '../core/MathUtils';
import { Random } from '../core/Random';
import { SoftPoints } from '../effects/SoftPoints';
import { buildBrokenCar, buildBurningBin, buildCat, buildCatTree, buildCone, buildFallenBike, buildLoot } from '../entities/emergency/IncidentProps';
import type { Vehicle } from '../entities/vehicles/Vehicle';
import type { VehicleManager } from '../entities/vehicles/VehicleManager';
import { inUniform, randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { MapGoal } from '../ui/map/MapGoals';
import { type EmergencyModel, type ServiceKind, buildEmergencyVehicle } from '../entities/vehicles/EmergencyModels';
import { PAINT_COLORS } from '../entities/vehicles/VehicleModels';
import { HOSPITAL_LAYOUT, POLICE_LAYOUT } from '../world/city/ServiceBuildings';
import type { RoadNode } from '../world/roads/RoadNetwork';
import { type EdgeSpot, findPath, nearestEdge, nearestNode } from '../world/roads/RoadPath';
import type { WorldGenerator } from '../world/WorldGenerator';
import { communityLevels } from './CommunityLevels';
import type { Traffic } from './Traffic';

export type { ServiceKind } from '../entities/vehicles/EmergencyModels';
export type IncidentKind = 'cat' | 'smoke' | 'fall' | 'lost' | 'breakdown' | 'explorer' | 'visit' | 'snatch' | 'robbery' | 'repair';

const SERVICE: Record<IncidentKind, ServiceKind> = {
  cat: 'fire', smoke: 'fire', fall: 'ambulance', lost: 'police', breakdown: 'police', explorer: 'ambulance', visit: 'police',
  snatch: 'police', robbery: 'police', repair: 'mechanic',
};
const UNIFORM: Record<ServiceKind, [number, number, number]> = {
  police: [0x1f3f8f, 0x1c2a44, 0x14203a],
  fire: [0x30343a, 0x30343a, 0xf2c230],
  ambulance: [0xf2d22a, 0x2f8f5b, 0x2b1d14],
  mechanic: [0xff8a1f, 0x2a3a5a, 0x3a2a1c],
};
const STATIONS: Record<ServiceKind, { block: keyof typeof LANDMARK_BLOCKS }> = {
  police: { block: 'policeStation' },
  fire: { block: 'fireStation' },
  ambulance: { block: 'hospital' },
  mechanic: { block: 'garage' },
};
/** Thieves: dark clothes, a cap and a little eye mask (drawn as glasses). Cartoon baddies, never armed. */
const THIEF: [number, number, number] = [0x2b2b36, 0x1c1c24, 0x18181c];
const isTheft = (k: IncidentKind): boolean => k === 'snatch' || k === 'robbery';
/** Map pins for situations that need someone. */
const INCIDENT_EMOJI: Record<IncidentKind, string> = {
  cat: '🐱', smoke: '🔥', fall: '🩹', lost: '🧒', breakdown: '🚗', explorer: '🩹', visit: '👮', snatch: '🏃', robbery: '🏃', repair: '🔧',
};
/** Lane offsets (m right of the center line): driving, and parked half on the curb. */
const LANE = 3;
const PARKED = 5.6;
/** Scenes happen on the sidewalk, this far right of the street's center line. */
const SIDEWALK = 8.2;
const SPEED = 14;
const PARTICLES = 220;

interface Actor {
  p: Pedestrian;
  /** What to do on arriving where they walked to. */
  onArrive: (() => void) | null;
  /** Hold still, lie down, or work with the hands while there. */
  pose: 'wait' | 'look' | 'fallen' | 'work';
  /** Not drawn (still inside a building). */
  hidden?: boolean;
}

interface Unit {
  kind: ServiceKind;
  em: EmergencyModel;
  path: RoadNode[];
  /** Current segment path[i] → path[i + 1] and distance along it. */
  i: number;
  t: number;
  speed: number;
  curb: number;
  /** Where to stop on the last segment (null: drive to its end). */
  stopT: number | null;
  pos: THREE.Vector3;
  heading: number;
  render: THREE.Vector3;
  renderHeading: number;
  /** Body roll and pitch (smoothed), and last frame's speed. */
  roll?: number;
  pitch?: number;
  lastSpeed?: number;
  phase: 'driving' | 'parked' | 'leaving';
  crew: Actor[];
  lights: boolean;
  siren: boolean;
  /** Fire engine ladder raise 0..1, and where it points (truck-local yaw, elevation, extension). */
  ladder: number;
  ladderAim: { yaw: number; elev: number; extend: number };
  /** The situation it was sent to (null once that's cleared up). */
  incident: Incident | null;
  /** Seconds until it drives off (everyone's back in), or -1. */
  departIn: number;
}

interface Incident {
  kind: IncidentKind;
  service: ServiceKind;
  spot: EdgeSpot | null;
  /** The scene (on the sidewalk) and the street directions there. */
  at: THREE.Vector3;
  dir: THREE.Vector2;
  right: THREE.Vector2;
  phase: 'waiting' | 'coming' | 'working' | 'done';
  called: boolean;
  noticed: number;
  age: number;
  step: number;
  t: number;
  actors: Actor[];
  group: THREE.Group;
  unit: Unit | null;
  /** Kind-specific bits. */
  victim?: Actor;
  helper?: Actor;
  parent?: Actor;
  cat?: THREE.Group;
  perch?: THREE.Vector3;
  catFrom?: THREE.Vector3;
  flames?: THREE.Group;
  fire?: number;
  hazards?: THREE.MeshStandardMaterial;
  car?: THREE.Group;
  cones?: THREE.Group[];
  meow?: number;
  smoke?: number;
  /** Seconds until a bystander calls (the explorer's tumble). */
  autoCall?: number;
  /** Thefts: the thief, what they took (and who holds it), and how far along the street they ran. */
  thief?: Actor;
  loot?: THREE.Group;
  holder?: Actor | null;
  crime?: 'waiting' | 'sneak' | 'run' | 'hide' | 'stopped' | 'caught';
  crimeT?: number;
  along?: number;
  /** Roadside help: the car to fix. */
  vehicle?: Vehicle;
  /** The explorer stopped the thief by bumping into them. */
  bumped?: boolean;
  /** A web hero is lowering the cat to its child (seconds into it). */
  heroCat?: number;
  /** Thefts: who it is (one of the town's known robbers). */
  robber?: { id: string; name: string };
  /** The explorer stopped the thief and is deciding what happens (seconds left before a bystander calls the police). */
  awaitChoice?: number;
  /** Forgiven or made amends: seconds until the thief walks off (with the victim, after making amends). */
  departAfter?: number;
  departTogether?: boolean;
  /** The thief got away with it (nobody stopped them): the owner is left sad until someone helps. */
  escaped?: boolean;
  comforted?: boolean;
  victimLeaveAfter?: number;
}

/**
 * Police, fire brigade and ambulance. Every now and then something happens
 * near the explorer in town: a cat stuck in a tree, a rubbish bin on fire,
 * someone who fell off their bike, a lost child, a car that broke down. A
 * bystander asks for help; call 112 on your phone (F), or after a while
 * someone else does. The right service comes from its station with lights
 * and siren, parks by the scene, and the crew walk over and sort it out:
 * the ladder goes up for the cat, the hose puts the fire out, paramedics
 * patch people up, and an officer brings the lost child back to their
 * parent. Nobody is ever really hurt. If the explorer takes a tumble after
 * bumping into a car, an ambulance comes to check on them too, and if you
 * call when nothing is going on, a crew drops by to say hello.
 */
export class Emergencies implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  /** The explorer's cars (for roadside help); set by main. */
  vehicles: VehicleManager | null = null;
  /** Which of the town's robbers does the next theft (null: nobody is out stealing); set by the Community system. */
  robberFor: (() => { id: string; name: string; index: number } | null) | null = null;
  /** You stopped a thief: the Community system lets you choose (police, forgive, make amends). */
  onThiefStopped: ((ref: object, robber: { id: string; name: string }) => void) | null = null;
  /** A known robber got away (no one stopped them): the owner is left without their things. */
  onThiefEscaped: ((ref: object, robber: { id: string; name: string }) => void) | null = null;
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly nodes: readonly RoadNode[];
  private readonly rng = new Random(0x112);
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(40);
  private readonly bubbles = new SpeechBubbles();
  private readonly particles = new SoftPoints(PARTICLES);
  private readonly life = new Float32Array(PARTICLES);
  private readonly vel = new Float32Array(PARTICLES * 3);
  private readonly pos = new Float32Array(PARTICLES * 3);
  private readonly kind = new Uint8Array(PARTICLES);
  private next = 0;
  private readonly incidents: Incident[] = [];
  private readonly units: Unit[] = [];
  private readonly actors = new Map<Pedestrian, Actor>();
  private readonly offs: Array<() => void>;
  private readonly buffer = new THREE.Vector2();
  private spawnTimer = 45;
  private tumbleCooldown = 0;
  private ids = 50000;
  private time = 0;

  constructor(engine: Engine, world: WorldGenerator, player: Player, traffic: Traffic) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.nodes = world.map.roads.nodes;
    this.group.name = 'Emergencies';
    this.group.add(this.renderer.group, this.bubbles.group, this.particles.points);
    engine.scene.add(this.group);
    this.bubbles.onSay = (id, text) => {
      const a = [...this.actors.values()].find((x) => x.p.id === id);
      if (a) engine.events.emit('npc:say', { x: a.p.pos.x, y: a.p.pos.y + 1.5 * a.p.look.scale, z: a.p.pos.z, kid: a.p.look.scale < 0.8, text, id });
    };
    // Cars stop behind emergency vehicles on the move.
    traffic.addObstacles(() => this.units.filter((u) => u.phase !== 'parked').map((u) => u.pos));
    this.offs = [
      engine.events.on('player:tumble', ({ position }) => {
        if (this.tumbleCooldown > 0 || this.incidents.some((i) => i.kind === 'explorer')) return;
        this.tumbleCooldown = 90;
        this.createExplorer(new THREE.Vector3(position.x, position.y, position.z));
      }),
    ];
    this.parkFleet();
    if (import.meta.env.DEV) engine.debug.set('emergency', () => (this.incidents.length ? `112: ${this.incidents.map((i) => `${i.kind}/${i.phase}`).join(' ')}` : ''));
  }

  /** Units with their siren on (for the sound system). */
  sirens(): Array<{ x: number; y: number; z: number; kind: ServiceKind }> {
    return this.units.filter((u) => u.siren).map((u) => ({ x: u.render.x, y: u.render.y + 2, z: u.render.z, kind: u.kind }));
  }

  /** For the maps: situations where someone could use you (not the ones already being sorted out). */
  goals(): MapGoal[] {
    const out: MapGoal[] = [];
    for (const i of this.incidents) {
      if (i.phase === 'done' || i.kind === 'explorer' || i.kind === 'visit' || i.kind === 'repair') continue;
      if (isTheft(i.kind)) {
        // A thief on the run (stop them!), or an owner left sad after they got away.
        if (i.crime === 'run' && i.thief) out.push({ x: i.thief.p.pos.x, z: i.thief.p.pos.z, kind: 'help', emoji: '🏃' });
        else if (i.escaped && !i.comforted && i.victim) out.push({ x: i.victim.p.pos.x, z: i.victim.p.pos.z, kind: 'help', emoji: '😢' });
        continue;
      }
      if (i.phase === 'waiting') out.push({ x: i.at.x, z: i.at.z, kind: 'help', emoji: INCIDENT_EMOJI[i.kind] });
    }
    return out;
  }

  /** Where water is spraying right now (fire hoses). */
  hoses(): THREE.Vector3[] {
    return this.incidents.filter((i) => i.kind === 'smoke' && i.step === 1).map((i) => i.at);
  }

  /**
   * The explorer called 112 for `service`: send it to the nearest situation
   * that needs it, or (nothing going on) to say hello. Returns which.
   */
  call(service: ServiceKind): 'dispatched' | 'coming' | 'visit' | 'unreachable' | 'fine' | 'nocar' {
    if (service === 'mechanic') return this.callMechanic();
    const p = this.player.renderPosition;
    const open = this.incidents
      .filter((i) => i.service === service && i.phase !== 'done' && i.at.distanceTo(p) < 220 && i.crime !== 'waiting' && i.crime !== 'sneak')
      .sort((a, b) => a.at.distanceTo(p) - b.at.distanceTo(p))[0];
    if (open) {
      if (open.phase !== 'waiting') return 'coming';
      this.dispatch(open, true);
      return 'dispatched';
    }
    return this.createVisit(service) ? 'visit' : 'unreachable';
  }

  /** Roadside help (the garage contact): send the orange van to the explorer's damaged car. */
  private callMechanic(): 'dispatched' | 'coming' | 'fine' | 'nocar' | 'unreachable' {
    const car = this.vehicles?.carNeedingHelp() ?? null;
    if (!car) return 'nocar';
    if (car.health >= 0.99) return 'fine';
    if (this.incidents.some((i) => i.kind === 'repair' && i.vehicle === car && i.phase !== 'done')) return 'coming';
    const c = car.renderPosition;
    const spot = nearestEdge(this.nodes, c.x, c.z, -2, 30, 6);
    if (!spot) return 'unreachable';
    const f = this.frame(spot);
    const inc = this.blank('repair', spot, new THREE.Vector3(c.x, this.groundY(c.x, c.z), c.z), f.dir, f.right);
    inc.vehicle = car;
    inc.called = true;
    this.incidents.push(inc);
    this.dispatch(inc, true);
    return 'dispatched';
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    this.tumbleCooldown -= dt;
    const p = this.player.renderPosition;
    this.maybeSpawn(dt, p);
    for (let i = this.incidents.length - 1; i >= 0; i--) {
      const inc = this.incidents[i] as Incident;
      inc.age += dt;
      if (isTheft(inc.kind)) this.crime(inc, p, dt);
      if (inc.departAfter !== undefined && inc.thief) {
        inc.departAfter -= dt;
        if (inc.departAfter <= 0) {
          inc.departAfter = undefined;
          const t = inc.thief.p.pos;
          const away = { x: t.x - inc.dir.x * 30, z: t.z - inc.dir.y * 30 };
          this.leave(inc.thief, away.x, away.z);
          if (inc.victim && inc.departTogether) this.leave(inc.victim, away.x + inc.right.x * 1.2, away.z + inc.right.y * 1.2);
        }
      }
      if (inc.victimLeaveAfter !== undefined && inc.victim) {
        inc.victimLeaveAfter -= dt;
        if (inc.victimLeaveAfter <= 0) {
          inc.victimLeaveAfter = undefined;
          const v = inc.victim.p.pos;
          this.leave(inc.victim, v.x + inc.dir.x * 25, v.z + inc.dir.y * 25);
        }
      }
      this.notice(inc, p, dt);
      if (inc.phase === 'working') this.work(inc, dt);
      // Settled without a crew (forgiven, made right, or the thief got away): the clock runs for tidying up.
      else if (inc.phase === 'done' && !inc.unit) inc.t += dt;
      this.animateScene(inc, dt);
      const far = inc.at.distanceTo(p) > 280;
      if (far || (inc.phase === 'done' && inc.t > 25 && inc.at.distanceTo(p) > 40) || inc.age > 600) this.removeIncident(i);
    }
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i] as Unit;
      this.drive(u, dt);
      if (u.render.distanceTo(p) > 380 || (u.phase === 'leaving' && u.i >= u.path.length - 1)) this.removeUnit(i);
    }
    // People.
    for (const a of [...this.actors.values()]) {
      a.p.update(dt, this);
      if (a.pose === 'work' && a.p.state !== 'walk') a.p.photoTimer = 0.5;
      if (a.p.gone) this.dropActor(a);
    }
    this.bubbles.update(dt, (id, out) => {
      const a = [...this.actors.values()].find((x) => x.p.id === id);
      return a ? (this.renderer.headTop(a.p.pos, a.p.look, a.p.pose.sit, out), true) : false;
    });
    this.renderer.begin();
    for (const a of this.actors.values()) if (!a.hidden) this.renderer.add(a.p.pos, a.p.heading, a.p.look, a.p.pose);
    this.renderer.commit();
    this.updateParticles(dt);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    for (let i = this.incidents.length - 1; i >= 0; i--) this.removeIncident(i);
    for (let i = this.units.length - 1; i >= 0; i--) this.removeUnit(i);
    this.renderer.dispose();
    this.bubbles.dispose();
    this.particles.dispose();
    this.group.removeFromParent();
  }

  /** Vehicles waiting at their stations: patrol cars, ambulances under the canopy, a fire engine. */
  private parkFleet(): void {
    const at = (block: keyof typeof LANDMARK_BLOCKS, dx: number, dz: number): THREE.Vector3 => {
      const [i, j] = LANDMARK_BLOCKS[block];
      return new THREE.Vector3(i * CITY.pitch + dx, CITY.groundY + CITY.curbHeight, j * CITY.pitch + dz);
    };
    const place: Array<[ServiceKind, THREE.Vector3]> = [
      ...POLICE_LAYOUT.bays.map((b): [ServiceKind, THREE.Vector3] => ['police', at('policeStation', b.dx, b.dz)]),
      ...HOSPITAL_LAYOUT.bays.map((b): [ServiceKind, THREE.Vector3] => ['ambulance', at('hospital', b.dx, b.dz)]),
      ['fire', at('fireStation', -16 + 2 + 8.5 + 3, 17)],
    ];
    for (const [kind, pos] of place) {
      const em = buildEmergencyVehicle(this.engine.assets, kind);
      em.model.root.position.copy(pos);
      em.model.root.rotation.y = 0;
      this.group.add(em.model.root);
    }
  }

  // ---- CrowdContext ---------------------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    const a = this.actors.get(p);
    if (!a) return;
    p.state = a.pose === 'fallen' ? 'fallen' : a.pose === 'work' ? 'look' : 'wait';
    p.timer = 1e9;
    const next = a.onArrive;
    a.onArrive = null;
    next?.();
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    const t = p.target;
    if (t) p.setRoute([{ x: t.x, z: t.z, crossing: false }], t);
  }

  // ---- people ------------------------------------------------------------------------

  private spawnActor(x: number, z: number, opts: { child?: boolean; uniform?: [number, number, number]; facing?: number; pose?: Actor['pose'] } = {}): Actor {
    let look = randomLook(this.rng);
    for (let i = 0; i < 12 && (look.scale < 0.8) !== (opts.child === true); i++) look = randomLook(this.rng);
    if (opts.uniform) inUniform(look, ...opts.uniform);
    const p = new Pedestrian(this.ids++, look, opts.child ? 1.2 : 1.45);
    p.pos.set(x, this.groundY(x, z), z);
    p.heading = opts.facing ?? 0;
    p.state = opts.pose === 'fallen' ? 'fallen' : 'wait';
    p.timer = 1e9;
    p.target = { kind: 'look', x, y: p.pos.y, z, facing: p.heading };
    const a: Actor = { p, onArrive: null, pose: opts.pose ?? 'wait' };
    this.actors.set(p, a);
    return a;
  }

  private walk(a: Actor, x: number, z: number, facing: number, pose: Actor['pose'], then: (() => void) | null = null): void {
    a.pose = pose;
    a.onArrive = then;
    a.p.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: this.groundY(x, z), z, facing });
  }

  private say(a: Actor | undefined, text: string, seconds = 2.4): void {
    if (a) this.bubbles.say(a.p.id, text, seconds);
  }

  /**
   * A known robber nobody stopped: now and then they get away with it (the
   * bag or the money is gone), and the owner stands there, sad. Someone
   * can still help them (the Community system: comfort, help, explain).
   */
  private maybeEscape(inc: Incident): boolean {
    const thief = inc.thief;
    if (!isTheft(inc.kind) || !inc.robber || !thief || !inc.victim || !this.onThiefEscaped || !this.rng.chance(0.4)) return false;
    const t = thief.p.pos;
    thief.hidden = false;
    thief.p.jog = true;
    this.leave(thief, t.x + inc.dir.x * 45, t.z + inc.dir.y * 45);
    inc.holder = thief;
    inc.escaped = true;
    inc.autoCall = undefined;
    inc.phase = 'done';
    inc.t = 0;
    this.say(inc.victim, '😢👜', 4);
    this.engine.events.emit('ui:toast', { icon: 'help', text: 'thiefEscaped' });
    this.onThiefEscaped(inc, inc.robber);
    return true;
  }

  /** Where the sad owner stands after a thief got away (null: gone, or already helped). */
  victimAt(ref: object): THREE.Vector3 | null {
    const inc = this.incidents.find((i) => i === ref);
    if (!inc || !inc.escaped || inc.comforted || !inc.victim || inc.victim.p.gone) return null;
    return inc.victim.p.pos;
  }

  /** You helped the owner (and they forgave): a smile, and off they go. */
  comfortVictim(ref: object): void {
    const inc = this.incidents.find((i) => i === ref);
    const v = inc?.victim;
    if (!inc || !v) return;
    inc.comforted = true;
    v.p.waveTimer = 2;
    this.say(v, '🙂🕊️', 3);
    this.engine.events.emit('npc:gift', { x: v.p.pos.x, y: v.p.pos.y + 1.4, z: v.p.pos.z });
    inc.victimLeaveAfter = 5;
  }

  /** Walk off (to a point) and fade out. */
  private leave(a: Actor, x: number, z: number): void {
    a.onArrive = () => {
      a.p.state = 'enter';
      a.p.target = { kind: 'door', x: a.p.pos.x, y: a.p.pos.y, z: a.p.pos.z, facing: a.p.heading };
    };
    a.pose = 'wait';
    a.p.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: this.groundY(x, z), z, facing: a.p.heading });
  }

  private dropActor(a: Actor): void {
    this.actors.delete(a.p);
    this.bubbles.release(a.p.id);
  }

  // ---- incidents ------------------------------------------------------------------------

  private maybeSpawn(dt: number, p: THREE.Vector3): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    // A strong neighbourhood has fewer incidents; a weak one more.
    const calm = 0.55 + communityLevels.society * 0.9;
    this.spawnTimer = this.rng.range(60, 120) * calm;
    if (this.player.indoors || this.incidents.some((i) => i.kind !== 'explorer' && i.kind !== 'visit' && i.kind !== 'repair')) return;
    if (this.world.map.layout.siteAt(p.x, p.z) < 0) return;
    for (let attempt = 0; attempt < 8; attempt++) {
      const ang = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(35, 70);
      const spot = nearestEdge(this.nodes, p.x + Math.sin(ang) * r, p.z + Math.cos(ang) * r, 5, 11, 20);
      if (!spot || !spot.a.junction || !spot.b.junction) continue;
      let kind = this.rng.pick<IncidentKind>(['cat', 'smoke', 'fall', 'lost', 'breakdown', 'snatch', 'snatch', 'robbery']);
      // Thefts need someone who still steals (once everyone has changed, there are none).
      const robber = isTheft(kind) && this.robberFor ? this.robberFor() : null;
      if (isTheft(kind) && this.robberFor && !robber) kind = this.rng.pick<IncidentKind>(['cat', 'fall', 'lost']);
      const inc = this.makeIncident(kind, spot);
      if (!inc) continue;
      if (robber && inc.thief) {
        inc.robber = { id: robber.id, name: robber.name };
        // Each robber always looks the same, so you recognise them.
        const look = inc.thief.p.look;
        look.hair.setHex([0x3a2a1a, 0xffd23f, 0xd8322a, 0x1c1c1c][robber.index % 4] ?? 0x3a2a1a);
        look.skin.setHex([0xf2c9a0, 0xc8946a, 0x8a5a3a, 0xe8b890][robber.index % 4] ?? 0xf2c9a0);
        look.hairStyle = [6, 2, 4, 1][robber.index % 4] ?? 6;
        look.accent = new THREE.Color(0x18181c);
        look.beard = look.freckles = look.lips = false;
        look.stubble = robber.index % 2 ? 0 : 2;
        look.age = 0;
      }
      this.incidents.push(inc);
      return;
    }
  }

  /** Street frame at an edge spot: the sidewalk point, direction of travel and the right-hand side. */
  private frame(spot: EdgeSpot, lateral = SIDEWALK, along = 0): { at: THREE.Vector3; dir: THREE.Vector2; right: THREE.Vector2 } {
    const dir = new THREE.Vector2(spot.b.x - spot.a.x, spot.b.z - spot.a.z).normalize();
    const right = new THREE.Vector2(-dir.y, dir.x);
    const x = spot.a.x + dir.x * (spot.t + along) + right.x * lateral;
    const z = spot.a.z + dir.y * (spot.t + along) + right.y * lateral;
    return { at: new THREE.Vector3(x, this.groundY(x, z), z), dir, right };
  }

  private blank(kind: IncidentKind, spot: EdgeSpot | null, at: THREE.Vector3, dir: THREE.Vector2, right: THREE.Vector2): Incident {
    const group = new THREE.Group();
    this.group.add(group);
    return { kind, service: SERVICE[kind], spot, at, dir, right, phase: 'waiting', called: false, noticed: -1, age: 0, step: 0, t: 0, actors: [], group, unit: null };
  }

  private makeIncident(kind: IncidentKind, spot: EdgeSpot): Incident | null {
    const { at, dir, right } = this.frame(spot);
    if (this.world.city.isInsideSolid(at.x, at.y + 1, at.z) || at.y < this.world.waterLevel + 0.5) return null;
    const inc = this.blank(kind, spot, at, dir, right);
    const a = this.engine.assets;
    const face = (from: THREE.Vector3, to: THREE.Vector3): number => Math.atan2(to.x - from.x, to.z - from.z);
    const off = (along: number, side: number): THREE.Vector3 => {
      const x = at.x + dir.x * along + right.x * side;
      const z = at.z + dir.y * along + right.y * side;
      return new THREE.Vector3(x, this.groundY(x, z), z);
    };
    switch (kind) {
      case 'cat': {
        const { tree, perch } = buildCatTree(a);
        tree.position.copy(off(0, 0.6));
        tree.rotation.y = Math.atan2(right.x, right.y);
        inc.group.add(tree);
        tree.updateMatrixWorld(true);
        inc.perch = perch.clone().applyMatrix4(tree.matrixWorld);
        inc.cat = buildCat(a);
        inc.cat.position.copy(inc.perch);
        inc.group.add(inc.cat);
        const kidAt = off(-2.2, -0.6);
        inc.victim = this.spawnActor(kidAt.x, kidAt.z, { child: true, facing: face(kidAt, inc.perch) });
        inc.meow = 1;
        break;
      }
      case 'smoke': {
        const { bin, flames } = buildBurningBin(a);
        bin.position.copy(off(0, 0.4));
        bin.rotation.y = Math.atan2(-right.x, -right.y);
        inc.group.add(bin);
        inc.flames = flames;
        inc.fire = 1;
        inc.smoke = 0;
        const by = off(-5, -0.5);
        inc.helper = this.spawnActor(by.x, by.z, { facing: face(by, at) });
        break;
      }
      case 'fall': {
        const bike = buildFallenBike(a, this.rng.pick(PAINT_COLORS));
        bike.position.copy(off(1.2, -0.4));
        bike.rotation.y = Math.atan2(dir.x, dir.y);
        inc.group.add(bike);
        inc.victim = this.spawnActor(at.x, at.z, { facing: Math.atan2(dir.x, dir.y), pose: 'fallen' });
        const by = off(-2.5, 0.6);
        inc.helper = this.spawnActor(by.x, by.z, { facing: face(by, at) });
        break;
      }
      case 'lost': {
        inc.victim = this.spawnActor(at.x, at.z, { child: true, facing: Math.atan2(-right.x, -right.y) });
        const far = off(this.rng.chance(0.5) ? 34 : -34, 0.3);
        inc.parent = this.spawnActor(far.x, far.z, { facing: Math.atan2(-right.x, -right.y) });
        break;
      }
      case 'breakdown': {
        const { car, hazards } = buildBrokenCar(a, this.rng.pick(PAINT_COLORS));
        // The car stands at the curb in the lane, its driver on the sidewalk beside it.
        const lane = this.frame(spot, PARKED - 0.4);
        car.position.copy(lane.at).setY(CITY.groundY + 0.03);
        car.rotation.y = Math.atan2(dir.x, dir.y);
        inc.group.add(car);
        inc.car = car;
        inc.hazards = hazards;
        inc.cones = [];
        inc.smoke = 0;
        inc.helper = this.spawnActor(at.x, at.z, { facing: Math.atan2(-right.x, -right.y) });
        break;
      }
      case 'snatch':
      case 'robbery': {
        // Room to run along this stretch of street (the thief heads for the longer end).
        const len = Math.hypot(spot.b.x - spot.a.x, spot.b.z - spot.a.z);
        const ahead = len - 8 - spot.t;
        const behind = spot.t - 8;
        if (Math.max(ahead, behind) < 22) return null;
        inc.along = ahead > behind ? Math.min(42, ahead) : -Math.min(42, behind);
        const toward = Math.sign(inc.along);
        const street = Math.atan2(-right.x, -right.y);
        if (kind === 'snatch') {
          // Someone out with their handbag; the thief sneaks up from behind them.
          inc.victim = this.spawnActor(at.x, at.z, { facing: Math.atan2(dir.x * -toward, dir.y * -toward) });
          const from = off(toward * 7, 0.5);
          inc.thief = this.spawnActor(from.x, from.z, { uniform: THIEF, facing: face(from, at) });
          inc.loot = buildLoot(a, 'bag');
          inc.holder = inc.victim;
        } else {
          // A shopkeeper in their apron by the shop; the thief comes out with a sack.
          const shop = off(0, 1.3);
          inc.victim = this.spawnActor(shop.x, shop.z, { uniform: [0xf4f4f0, 0x2e3a5a, 0x2b1d14], facing: street });
          const from = off(toward * 1.4, 1.1);
          inc.thief = this.spawnActor(from.x, from.z, { uniform: THIEF, facing: street });
          inc.thief.hidden = true; // inside the shop until the robbery
          inc.loot = buildLoot(a, 'sack');
          inc.loot.visible = false;
          inc.holder = inc.thief;
        }
        inc.thief.p.look.hairStyle = 6;
        inc.thief.p.look.glasses = true;
        const by = off(-toward * 9, -0.6);
        inc.helper = this.spawnActor(by.x, by.z, { facing: face(by, at) });
        inc.group.add(inc.loot);
        inc.crime = 'waiting';
        inc.crimeT = 0;
        inc.actors.push(inc.thief);
        break;
      }
      default:
        break;
    }
    for (const x of [inc.victim, inc.helper, inc.parent]) if (x) inc.actors.push(x);
    return inc;
  }

  /** After a tumble: a passer-by calls an ambulance to check on the explorer. */
  private createExplorer(at: THREE.Vector3): void {
    const spot = nearestEdge(this.nodes, at.x, at.z, -2, 30, 6);
    if (!spot) return;
    const f = this.frame(spot);
    const inc = this.blank('explorer', spot, at.clone(), f.dir, f.right);
    const by = new THREE.Vector3(at.x + 2.5, 0, at.z + 1.5);
    inc.helper = this.spawnActor(by.x, by.z, { facing: Math.atan2(at.x - by.x, at.z - by.z) });
    inc.actors.push(inc.helper);
    this.say(inc.helper, '😮📞', 3);
    this.incidents.push(inc);
    this.engine.events.emit('ui:toast', { icon: 'help', text: 'emergencyTumble' });
    inc.noticed = 0;
    inc.t = 0;
    inc.autoCall = 2.5;
  }

  /** Nothing going on, but you called: a crew comes by to say hello. */
  private createVisit(service: ServiceKind): boolean {
    const p = this.player.renderPosition;
    const spot = nearestEdge(this.nodes, p.x, p.z, -2, 30, 6);
    if (!spot) return false;
    const f = this.frame(spot);
    const inc = this.blank('visit', spot, p.clone(), f.dir, f.right);
    inc.service = service;
    inc.called = true;
    this.incidents.push(inc);
    this.dispatch(inc, true);
    return true;
  }

  /** The explorer stopped the thief (bumped into them, or caught them in a web): they tumble and drop it. */
  private stopThief(inc: Incident, web = false): void {
    const thief = inc.thief;
    const loot = inc.loot;
    if (!thief || !loot) return;
    inc.crime = 'stopped';
    inc.crimeT = 0;
    inc.bumped = true;
    thief.onArrive = null;
    thief.pose = web ? 'wait' : 'fallen';
    thief.p.jog = false;
    thief.p.path = [];
    thief.p.state = web ? 'wait' : 'fallen';
    thief.p.timer = 1e9;
    inc.holder = null;
    loot.position.set(thief.p.pos.x + inc.right.x * 0.7, thief.p.pos.y + 0.15, thief.p.pos.z + inc.right.y * 0.7);
    this.say(thief, web ? '😲🕸️' : '😵‍💫', 2.5);
    this.engine.events.emit('npc:gift', { x: thief.p.pos.x, y: thief.p.pos.y + 1, z: thief.p.pos.z });
    // A known robber: you decide what happens (police, forgive, make it right). Otherwise the police come.
    if (inc.robber && this.onThiefStopped && inc.phase === 'waiting') {
      inc.awaitChoice = 30;
      inc.autoCall = undefined;
      this.onThiefStopped(inc, inc.robber);
      return;
    }
    this.engine.events.emit('ui:toast', { icon: 'help', text: web ? 'heroThief' : 'thiefStopped' });
    if (inc.phase === 'waiting') this.dispatch(inc, true);
  }

  /**
   * Your decision about a thief you stopped: call the police (they take
   * them along, as before), forgive (they give it back, say sorry and go),
   * or let them make it right (they give it back to the person themselves,
   * apologise and help them).
   */
  resolveThief(ref: object, choice: 'police' | 'forgive' | 'restore'): void {
    const inc = this.incidents.find((i) => i === ref);
    const thief = inc?.thief;
    if (!inc || !thief || inc.phase !== 'waiting') return;
    inc.awaitChoice = undefined;
    if (choice === 'police') {
      this.dispatch(inc, true);
      return;
    }
    inc.crime = 'caught';
    thief.pose = 'wait';
    thief.p.state = 'wait';
    const victim = inc.victim;
    const giveBack = (): void => {
      inc.holder = victim ?? null;
      if (inc.loot && !victim) inc.loot.visible = false;
      this.say(thief, choice === 'restore' ? '🙏😔' : '😔🙏', 3);
      // Got it back and heard "sorry": the owner forgives.
      this.say(victim, choice === 'restore' ? '😮…🤝' : '🙂🕊️', 3);
      if (victim) {
        victim.p.waveTimer = 1.5;
        this.engine.events.emit('npc:gift', { x: victim.p.pos.x, y: victim.p.pos.y + 1.4, z: victim.p.pos.z });
      }
      inc.phase = 'done';
      inc.t = 0;
      // In a moment they go their way (after making amends, side by side with the person they helped).
      inc.departAfter = choice === 'restore' ? 4 : 2.2;
      inc.departTogether = choice === 'restore';
    };
    if (victim && choice === 'restore') {
      // Walk up to the person and give it back face to face.
      const v = victim.p.pos;
      const d = Math.hypot(v.x - thief.p.pos.x, v.z - thief.p.pos.z) || 1;
      const x = v.x - ((v.x - thief.p.pos.x) / d) * 1.1;
      const z = v.z - ((v.z - thief.p.pos.z) / d) * 1.1;
      inc.holder = thief;
      this.walk(thief, x, z, Math.atan2(v.x - x, v.z - z), 'wait', giveBack);
      victim.p.face = { x, z };
    } else giveBack();
  }

  /**
   * What a web hero could sort out near `p`: a thief on the run, a cat up a
   * tree or a bin on fire (as long as the crew isn't already on it).
   */
  heroTargets(p: THREE.Vector3, range: number): Array<{ kind: 'thief' | 'cat' | 'fire'; pos: THREE.Vector3; ref: object }> {
    const out: Array<{ kind: 'thief' | 'cat' | 'fire'; pos: THREE.Vector3; ref: object }> = [];
    for (const inc of this.incidents) {
      if (inc.kind === 'snatch' || inc.kind === 'robbery') {
        const t = inc.thief;
        if (t && !t.hidden && (inc.crime === 'run' || inc.crime === 'hide' || inc.crime === 'sneak') && t.p.pos.distanceTo(p) < range) out.push({ kind: 'thief', pos: t.p.pos.clone().setY(t.p.pos.y + 0.9), ref: inc });
      } else if (inc.kind === 'cat' && inc.cat && inc.perch && inc.meow && !inc.unit && inc.phase !== 'done') {
        if (inc.perch.distanceTo(p) < range) out.push({ kind: 'cat', pos: inc.perch.clone(), ref: inc });
      } else if (inc.kind === 'smoke' && (inc.fire ?? 0) > 0.2 && !inc.unit && inc.phase !== 'done') {
        if (inc.at.distanceTo(p) < range) out.push({ kind: 'fire', pos: inc.at.clone().setY(inc.at.y + 0.6), ref: inc });
      }
    }
    return out;
  }

  /** The web hero helps: webs the thief, lowers the cat to its child on a web line, or smothers the fire. */
  heroHelp(ref: object): boolean {
    const inc = this.incidents.find((i) => i === ref);
    if (!inc) return false;
    if (!isTheft(inc.kind)) this.engine.events.emit('community:incident', { kind: inc.kind, outcome: 'helped' });
    if (inc.kind === 'snatch' || inc.kind === 'robbery') {
      if (inc.crime === 'stopped' || inc.crime === 'caught') return false;
      this.stopThief(inc, true);
      return true;
    }
    if (inc.kind === 'cat' && inc.cat && inc.perch && !inc.unit) {
      inc.meow = 0;
      inc.heroCat = 0;
      inc.catFrom = inc.cat.position.clone();
      inc.phase = 'done';
      inc.t = 0;
      return true;
    }
    if (inc.kind === 'smoke' && !inc.unit) {
      inc.fire = 0;
      inc.phase = 'done';
      inc.t = 0;
      this.say(inc.helper, '👏😮', 3);
      this.engine.events.emit('npc:gift', { x: inc.at.x, y: inc.at.y + 1.5, z: inc.at.z });
      return true;
    }
    return false;
  }

  /**
   * Thefts: once the explorer is near, the thief grabs a handbag (or comes
   * running out of a shop with a sack) and runs off down the street, then
   * hides, puffing. Bump into them on foot to stop them; either way the police
   * come, the thief gives it back and rides along in the patrol car.
   */
  private crime(inc: Incident, p: THREE.Vector3, dt: number): void {
    const thief = inc.thief;
    const loot = inc.loot;
    if (!thief || !loot || !inc.spot) return;
    inc.crimeT = (inc.crimeT ?? 0) + dt;
    const spot = inc.spot;
    const run = (): void => {
      inc.crime = 'run';
      inc.crimeT = 0;
      inc.holder = thief;
      thief.hidden = false;
      loot.visible = true;
      thief.p.jog = true;
      // A little toward the buildings, clear of the street trees by the curb.
      const end = this.frame(spot, SIDEWALK + 0.9, inc.along ?? 0).at;
      const facing = Math.atan2(-inc.right.x, -inc.right.y);
      this.walk(thief, end.x, end.z, facing, 'wait', () => {
        inc.crime = 'hide';
        thief.p.jog = false;
        this.say(thief, '😅💨', 3);
      });
      this.say(thief, '😈', 2);
      this.say(inc.victim, inc.kind === 'snatch' ? '😱👜❗' : '😱💰❗', 3);
      if (inc.victim) inc.victim.p.waveTimer = 2;
      this.say(inc.helper, '😮📞', 3);
      this.engine.events.emit('ui:toast', { icon: 'help', text: inc.kind === 'snatch' ? 'thiefSnatch' : 'thiefRobbery' });
      inc.noticed = 0;
      inc.autoCall = 12;
    };
    switch (inc.crime) {
      case 'waiting':
        if (p.distanceTo(inc.at) < 40 && !this.player.indoors) {
          if (inc.kind === 'robbery' || !inc.victim) run();
          else {
            inc.crime = 'sneak';
            const v = inc.victim.p.pos;
            const toward = Math.sign(inc.along ?? 1);
            this.walk(thief, v.x + inc.dir.x * toward * 0.7, v.z + inc.dir.y * toward * 0.7, Math.atan2(v.x - thief.p.pos.x, v.z - thief.p.pos.z), 'wait', run);
          }
        }
        break;
      case 'run':
      case 'hide': {
        // Bump into the thief (on foot) to stop them: they tumble and drop it.
        const d = Math.hypot(p.x - thief.p.pos.x, p.z - thief.p.pos.z);
        if (d < 1.3 && Math.abs(p.y - 0.9 - thief.p.pos.y) < 1.6 && !this.player.driving && !this.player.indoors) this.stopThief(inc);
        break;
      }
      case 'stopped':
        if (inc.crimeT > 1.8) {
          inc.crime = 'caught';
          thief.pose = 'wait';
          thief.p.state = 'wait';
          this.say(thief, '🙌😓', 3);
        }
        break;
      default:
        break;
    }
    // The bag or sack is held in the hand of whoever has it.
    const h = inc.holder;
    if (h) {
      const s = h.p.look.scale;
      const hd = h.p.heading;
      loot.position.set(h.p.pos.x - Math.cos(hd) * 0.34 * s, h.p.pos.y + 0.78 * s, h.p.pos.z + Math.sin(hd) * 0.34 * s);
      loot.rotation.y = hd;
      loot.visible = !h.hidden && h.p.appear > 0.2;
    }
  }

  /** Bystanders ask for help once you're close; after a while someone calls anyway. */
  private notice(inc: Incident, p: THREE.Vector3, dt: number): void {
    // You stopped the thief but walked off without deciding: a bystander calls the police.
    if (inc.awaitChoice !== undefined && inc.phase === 'waiting') {
      inc.awaitChoice -= dt;
      if (inc.awaitChoice <= 0) {
        inc.awaitChoice = undefined;
        this.dispatch(inc, false);
      }
      return;
    }
    if (inc.autoCall !== undefined && inc.phase === 'waiting') {
      inc.autoCall -= dt;
      if (inc.autoCall <= 0) {
        // You were right there and didn't call: someone else had to.
        if (inc.at.distanceTo(p) < 45 && !inc.bumped && !this.player.indoors) this.engine.events.emit('community:incident', { kind: inc.kind, outcome: 'ignored' });
        // Sometimes a known robber is long gone before anyone could stop them.
        if (this.maybeEscape(inc)) return;
        this.dispatch(inc, false);
        if (isTheft(inc.kind)) this.engine.events.emit('ui:toast', { icon: 'help', text: 'emergencyCalledBy' });
      }
    }
    if (isTheft(inc.kind) && (inc.crime === 'waiting' || inc.crime === 'sneak')) return;
    if (inc.phase !== 'waiting' || inc.kind === 'explorer' || inc.kind === 'visit' || inc.kind === 'repair') return;
    const d = inc.at.distanceTo(p);
    if (inc.noticed < 0 && d < 45 && !this.player.indoors) {
      inc.noticed = 0;
      const texts: Partial<Record<IncidentKind, StringKey>> = { cat: 'incidentCat', smoke: 'incidentSmoke', fall: 'incidentFall', lost: 'incidentLost', breakdown: 'incidentBreakdown' };
      const text = texts[inc.kind];
      if (text) this.engine.events.emit('ui:toast', { icon: 'help', text });
    }
    if (inc.noticed >= 0) inc.noticed += dt;
    const asker = inc.helper ?? inc.victim;
    if (inc.noticed >= 0 && Math.floor(inc.noticed / 4) !== Math.floor((inc.noticed - dt) / 4)) {
      const lines: Record<string, string[]> = {
        cat: ['😿', '🐱⬆️', '📞🚒?'], smoke: ['🔥😮', '📞🚒?', '💨'], fall: ['🤕', '📞🚑?', '😣'], lost: ['😢', 'Mama?', '👮?'], breakdown: ['🚗💨😕', '📞👮?', '🔧?'],
        snatch: ['👜😢', '📞🚓!', '👉🏃'], robbery: ['💰😠', '📞🚓!', '👉🏃'],
      };
      this.say(asker, this.rng.pick(lines[inc.kind] ?? ['📞?']));
    }
    if ((inc.noticed > 30 || inc.age > 90) && d < 200) {
      this.say(asker, '📞', 3);
      if (inc.noticed > 30 && d < 60) this.engine.events.emit('community:incident', { kind: inc.kind, outcome: 'ignored' });
      if (this.maybeEscape(inc)) return;
      this.dispatch(inc, false);
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'emergencyCalledBy' });
    }
  }

  private removeIncident(i: number): void {
    const inc = this.incidents[i] as Incident;
    for (const a of inc.actors) this.dropActor(a);
    if (inc.unit && inc.unit.phase === 'parked') this.depart(inc.unit);
    if (inc.unit) inc.unit.incident = null;
    inc.group.removeFromParent();
    inc.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.incidents.splice(i, 1);
  }

  // ---- dispatch and driving ------------------------------------------------------------------

  private dispatch(inc: Incident, byPlayer: boolean): void {
    if (inc.phase !== 'waiting' || !inc.spot) return;
    inc.phase = 'coming';
    inc.called = byPlayer;
    if (byPlayer && inc.kind !== 'repair' && inc.kind !== 'visit' && inc.kind !== 'explorer') this.engine.events.emit('community:incident', { kind: inc.kind, outcome: 'called' });
    const spot = inc.spot;
    // From the station if it's near, otherwise from a few streets away (out of sight).
    const [bi, bj] = LANDMARK_BLOCKS[STATIONS[inc.service].block];
    const sx = bi * CITY.pitch;
    const sz = bj * CITY.pitch + CITY.pitch / 2;
    const target = spot.a;
    let start = nearestNode(this.nodes, sx, sz, (n) => n.junction);
    let path = start ? findPath(this.nodes, start, target) : null;
    const length = (pts: number[] | null): number => {
      if (!pts) return Infinity;
      let s = 0;
      for (let k = 1; k < pts.length; k++) {
        const a = this.nodes[pts[k - 1] ?? 0];
        const b = this.nodes[pts[k] ?? 0];
        if (a && b) s += Math.hypot(b.x - a.x, b.z - a.z);
      }
      return s;
    };
    if (length(path) > 520) {
      const near = this.nodes.filter((n) => n.junction && n.neighbors.length > 0 && Math.hypot(n.x - target.x, n.z - target.z) > 160 && Math.hypot(n.x - target.x, n.z - target.z) < 300);
      start = near.length > 0 ? this.rng.pick(near) : null;
      path = start ? findPath(this.nodes, start, target) : null;
    }
    if (!path) path = [target.id];
    const route = [...path.map((id) => this.nodes[id]).filter((n): n is RoadNode => !!n), spot.b];
    const em = buildEmergencyVehicle(this.engine.assets, inc.service);
    this.group.add(em.model.root);
    // Thefts: stop where the thief is now (down the street); roadside help: behind the car.
    const edgeLen = Math.hypot(spot.b.x - spot.a.x, spot.b.z - spot.a.z);
    let along = 0;
    const who = inc.thief?.p.pos;
    if (isTheft(inc.kind) && who) along = (who.x - spot.a.x) * inc.dir.x + (who.z - spot.a.z) * inc.dir.y - spot.t;
    if (inc.kind === 'repair' && inc.vehicle) {
      const c = inc.vehicle.renderPosition;
      along = (c.x - spot.a.x) * inc.dir.x + (c.z - spot.a.z) * inc.dir.y - spot.t;
    }
    const back = inc.kind === 'breakdown' ? 11 : inc.kind === 'repair' ? 8 : inc.kind === 'cat' ? 6 : 5;
    const unit: Unit = {
      kind: inc.service, em, path: route, i: 0, t: 0, speed: SPEED * 0.6, curb: 0,
      stopT: Math.min(edgeLen - 1, Math.max(4, spot.t + along - back)),
      pos: new THREE.Vector3(), heading: 0, render: new THREE.Vector3(), renderHeading: 0,
      phase: 'driving', crew: [], lights: true, siren: inc.kind !== 'visit' && inc.kind !== 'repair', ladder: 0, ladderAim: { yaw: 0, elev: 0, extend: 0 }, incident: inc, departIn: -1,
    };
    if (route.length < 2) unit.path = [spot.a, spot.b];
    this.place(unit);
    unit.render.copy(unit.pos);
    unit.renderHeading = unit.heading;
    this.units.push(unit);
    inc.unit = unit;
  }

  /** Position on the right-hand lane of the current segment (plus the pull toward the curb). */
  private place(u: Unit): void {
    const a = u.path[u.i];
    const b = u.path[u.i + 1] ?? a;
    if (!a || !b) return;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const k = Math.min(1, u.t / len);
    const lane = LANE + u.curb;
    u.pos.set(a.x + (b.x - a.x) * k - dz * lane, a.y + (b.y - a.y) * k + 0.03, a.z + (b.z - a.z) * k + dx * lane);
    u.heading = Math.atan2(dx, dz);
  }

  private drive(u: Unit, dt: number): void {
    if (u.departIn >= 0) {
      u.departIn -= dt;
      if (u.departIn < 0) this.depart(u);
    }
    const a = u.path[u.i];
    const b = u.path[u.i + 1];
    if (u.phase !== 'parked' && a && b) {
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const last = u.i >= u.path.length - 2;
      let target = u.phase === 'leaving' ? SPEED * 0.8 : SPEED;
      let curbTarget = 0;
      if (last && u.stopT !== null) {
        const remaining = u.stopT - u.t;
        target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, remaining)) + 0.2);
        if (remaining < 30) curbTarget = PARKED - LANE;
        if (remaining < 0.3) this.park(u);
      } else {
        // Slow down for turns.
        const c = u.path[u.i + 2];
        if (c) {
          const turn = Math.abs(Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)) % (Math.PI * 2);
          if (turn > 0.4 && turn < Math.PI * 2 - 0.4) target = Math.min(target, 6 + (len - u.t) * 0.5);
        }
      }
      u.curb += (curbTarget - u.curb) * dampFactor(1.5, dt);
      u.speed += Math.max(-8 * dt, Math.min(4 * dt, target - u.speed));
      // (park() above may just have stopped us.)
      if ((u.phase as Unit['phase']) !== 'parked') {
        u.t += u.speed * dt;
        if (u.t >= len) {
          if (last) {
            u.t = len;
            if (u.phase === 'leaving') u.i++;
            else this.park(u);
          } else {
            u.t -= len;
            u.i++;
          }
        }
      }
      this.place(u);
    }
    const k = dampFactor(8, dt);
    u.render.lerp(u.pos, k);
    const before = u.renderHeading;
    u.renderHeading = dampAngle(u.renderHeading, u.heading, 8, dt);
    // Suspension: lean out of turns, nose down when braking hard (they do brake hard), squat when racing off.
    const yawRate = dt > 0 ? wrapAngle(u.renderHeading - before) / dt : 0;
    const accel = dt > 0 ? (u.speed - (u.lastSpeed ?? u.speed)) / dt : 0;
    u.lastSpeed = u.speed;
    u.roll = (u.roll ?? 0) + (Math.max(-0.08, Math.min(0.08, yawRate * u.speed * 0.012)) - (u.roll ?? 0)) * dampFactor(5, dt);
    u.pitch = (u.pitch ?? 0) + (Math.max(-0.04, Math.min(0.05, -accel * 0.008)) - (u.pitch ?? 0)) * dampFactor(4, dt);
    const root = u.em.model.root;
    root.position.copy(u.render);
    root.rotation.set(u.pitch, u.renderHeading, u.roll, 'YXZ');
    // Front wheels steer into the turn (toward where the truck is heading next).
    const steer = Math.max(-0.5, Math.min(0.5, wrapAngle(u.heading - u.renderHeading) * 2.2));
    for (const w of u.em.model.wheels) w.rotation.x += (u.phase === 'parked' ? 0 : u.speed * dt) / u.em.model.wheelRadius;
    for (const p of u.em.model.frontPivots) p.rotation.y += (steer - p.rotation.y) * dampFactor(10, dt);
    // Beacons: alternate quickly while on a call.
    u.em.beacons.forEach((m, i) => {
      const on = u.lights && Math.floor(this.time * 6 + i) % 2 === 0;
      m.emissiveIntensity = on ? 4 : 0.15;
    });
    // The fire engine's ladder.
    if (u.em.ladder) {
      const s = u.ladder * u.ladder * (3 - 2 * u.ladder);
      u.em.ladder.pivot.rotation.set(-u.ladderAim.elev * s, u.ladderAim.yaw * Math.min(1, s * 2), 0, 'YXZ');
      u.em.ladder.slide.position.z = u.ladderAim.extend * Math.max(0, s * 2 - 1);
    }
  }

  private park(u: Unit): void {
    if (u.phase === 'parked') return;
    u.phase = 'parked';
    u.speed = 0;
    u.siren = false;
    const inc = u.incident;
    if (!inc) {
      this.depart(u);
      return;
    }
    // The crew steps out on the curb side.
    const n = u.kind === 'police' ? (inc.kind === 'lost' || inc.kind === 'visit' ? 1 : 1) : 2;
    const rx = -Math.cos(u.heading);
    const rz = Math.sin(u.heading);
    for (let k = 0; k < n; k++) {
      const x = u.pos.x - rx * 1.7 + Math.sin(u.heading) * (k * 1.2 - 0.6);
      const z = u.pos.z - rz * 1.7 + Math.cos(u.heading) * (k * 1.2 - 0.6);
      const crew = this.spawnActor(x, z, { uniform: UNIFORM[u.kind], facing: Math.atan2(-rx, -rz) });
      crew.p.appear = 0;
      u.crew.push(crew);
    }
    inc.phase = 'working';
    inc.step = 0;
    inc.t = 0;
    this.begin(inc);
  }

  /** Drive away (lights off) to a junction a few streets on, then disappear. */
  private depart(u: Unit): void {
    u.phase = 'leaving';
    u.lights = false;
    u.siren = false;
    const from = u.path[u.i + 1] ?? u.path[u.i];
    if (!from) return;
    const choices = this.nodes.filter((n) => n.junction && Math.hypot(n.x - from.x, n.z - from.z) > 220 && Math.hypot(n.x - from.x, n.z - from.z) < 360);
    const goal = choices.length > 0 ? this.rng.pick(choices) : null;
    const ahead = goal ? findPath(this.nodes, from, goal) : null;
    const rest = (ahead ?? [from.id]).map((id) => this.nodes[id]).filter((n): n is RoadNode => !!n);
    u.path = [...u.path.slice(0, u.i + 1), ...rest];
    u.stopT = null;
    u.curb = PARKED - LANE;
  }

  private removeUnit(i: number): void {
    const u = this.units[i] as Unit;
    for (const c of u.crew) this.dropActor(c);
    u.em.model.root.removeFromParent();
    u.em.model.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    u.em.beacons.forEach((m) => m.dispose());
    if (u.incident?.unit === u) u.incident.unit = null;
    this.units.splice(i, 1);
  }

  // ---- what the crews do --------------------------------------------------------------------

  /** First moves once the crew is out. */
  private begin(inc: Incident): void {
    const u = inc.unit;
    if (!u) return;
    const [c1, c2] = u.crew;
    const off = (along: number, side: number): [number, number] => [inc.at.x + inc.dir.x * along + inc.right.x * side, inc.at.z + inc.dir.y * along + inc.right.y * side];
    const look = (x: number, z: number, at: THREE.Vector3): number => Math.atan2(at.x - x, at.z - z);
    const done = (): void => {
      inc.step = Math.max(inc.step, 1);
      inc.t = 0;
    };
    switch (inc.kind) {
      case 'cat': {
        // Aim the ladder from its pivot to the cat (in the truck's own frame).
        const pivot = new THREE.Vector3();
        u.em.ladder?.pivot.getWorldPosition(pivot);
        u.em.model.root.updateMatrixWorld(true);
        u.em.ladder?.pivot.getWorldPosition(pivot);
        const perch = inc.perch ?? inc.at;
        const local = perch.clone().sub(pivot).applyAxisAngle(new THREE.Vector3(0, 1, 0), -u.renderHeading);
        const flat = Math.hypot(local.x, local.z);
        u.ladderAim = { yaw: Math.atan2(local.x, local.z), elev: Math.atan2(local.y, flat), extend: Math.max(0, Math.min(5.5, local.length() - 5.6)) };
        const [x1, z1] = off(-1.5, -1.2);
        const [x2, z2] = off(1.2, -1.4);
        if (c1) this.walk(c1, x1, z1, look(x1, z1, perch), 'work', done);
        if (c2) this.walk(c2, x2, z2, look(x2, z2, perch), 'look');
        break;
      }
      case 'smoke': {
        const [x1, z1] = off(-3.6, -0.3);
        const [x2, z2] = off(-3.2, 0.9);
        if (c1) this.walk(c1, x1, z1, look(x1, z1, inc.at), 'work', done);
        if (c2) this.walk(c2, x2, z2, look(x2, z2, inc.at), 'work');
        break;
      }
      case 'fall': {
        const v = inc.victim?.p.pos ?? inc.at;
        const [x1, z1] = [v.x + inc.right.x * 0.9, v.z + inc.right.y * 0.9];
        const [x2, z2] = [v.x - inc.right.x * 0.9 + inc.dir.x * 0.4, v.z - inc.right.y * 0.9 + inc.dir.y * 0.4];
        if (c1) this.walk(c1, x1, z1, look(x1, z1, v), 'work', done);
        if (c2) this.walk(c2, x2, z2, look(x2, z2, v), 'work');
        this.say(inc.victim, '🤕');
        break;
      }
      case 'lost': {
        const kid = inc.victim?.p.pos ?? inc.at;
        if (c1) this.walk(c1, kid.x - inc.right.x * 0.9, kid.z - inc.right.y * 0.9, look(kid.x - inc.right.x * 0.9, kid.z - inc.right.y * 0.9, kid), 'wait', done);
        break;
      }
      case 'breakdown': {
        const car = inc.car?.position ?? inc.at;
        const [x1, z1] = [car.x - inc.dir.x * 3.2, car.z - inc.dir.y * 3.2];
        if (c1) this.walk(c1, x1, z1, Math.atan2(inc.dir.x, inc.dir.y), 'work', done);
        break;
      }
      case 'explorer':
      case 'visit': {
        const p = this.player.renderPosition;
        if (c1) this.walk(c1, p.x + 1.2, p.z + 1.2, look(p.x + 1.2, p.z + 1.2, p), 'wait', done);
        break;
      }
      case 'snatch':
      case 'robbery': {
        const t = inc.thief?.p.pos ?? inc.at;
        const [x1, z1] = [t.x - inc.right.x * 1.1, t.z - inc.right.y * 1.1];
        if (c1) this.walk(c1, x1, z1, look(x1, z1, t), 'wait', done);
        break;
      }
      case 'repair': {
        const car = inc.vehicle;
        if (!car) break;
        const c = car.renderPosition;
        const f = car.forward();
        const hz = car.spec.half.z;
        const hx = car.spec.half.x;
        // One at the bonnet, one at the side by the wheel.
        const [x1, z1] = [c.x + f.x * (hz + 0.7), c.z + f.z * (hz + 0.7)];
        const [x2, z2] = [c.x + f.z * (hx + 0.7) + f.x * 1.2, c.z - f.x * (hx + 0.7) + f.z * 1.2];
        if (c1) this.walk(c1, x1, z1, look(x1, z1, c), 'work', done);
        if (c2) this.walk(c2, x2, z2, look(x2, z2, c), 'work');
        break;
      }
    }
  }

  /** The job, step by step (step 0 = walking over; `done` above moves to step 1). */
  private work(inc: Incident, dt: number): void {
    const u = inc.unit;
    if (!u) return;
    inc.t += dt;
    const [c1, c2] = u.crew;
    const next = (): void => {
      inc.step++;
      inc.t = 0;
    };
    switch (inc.kind) {
      case 'cat':
        if (inc.step === 1) {
          u.ladder = Math.min(1, inc.t / 5);
          if (inc.t > 5.2) {
            next();
            inc.catFrom = inc.perch?.clone();
            this.say(c1, '🐱👍');
          }
        } else if (inc.step === 2 && inc.cat) {
          // The cat climbs down the ladder, then hops to the kid.
          const base = new THREE.Vector3();
          u.em.ladder?.pivot.getWorldPosition(base);
          const from = inc.catFrom ?? inc.at;
          const kid = inc.victim?.p.pos ?? inc.at;
          if (inc.t < 5) inc.cat.position.lerpVectors(from, base, inc.t / 5);
          else {
            const k = Math.min(1, (inc.t - 5) / 1.5);
            inc.cat.position.lerpVectors(base, kid.clone().add(new THREE.Vector3(inc.dir.x * 0.6, 0, inc.dir.y * 0.6)), k);
            inc.cat.position.y += Math.sin(k * Math.PI) * 1.2;
          }
          inc.cat.rotation.y = Math.atan2(base.x - from.x, base.z - from.z);
          if (inc.t > 6.6) {
            next();
            inc.meow = 0;
            this.say(inc.victim, '😻❤️', 3);
            if (inc.victim) this.engine.events.emit('npc:gift', { x: inc.victim.p.pos.x, y: inc.victim.p.pos.y + 1.2, z: inc.victim.p.pos.z });
          }
        } else if (inc.step === 3) {
          u.ladder = Math.max(0, 1 - inc.t / 4);
          if (inc.t > 4.2) this.finish(inc);
        }
        break;
      case 'smoke':
        if (inc.step === 1) {
          // Spray water from the nozzle at the bin.
          for (const c of [c1, c2]) if (c && this.time % 0.05 < dt) this.spray(c.p.pos, inc.at);
          inc.fire = Math.max(0, (inc.fire ?? 1) - dt / 6);
          if (inc.t > 7) {
            next();
            this.say(inc.helper, '👏😊', 3);
            this.say(c1, '💧👍');
          }
        } else if (inc.step === 2 && inc.t > 2.5) this.finish(inc);
        break;
      case 'fall':
        if (inc.step === 1) {
          if (Math.floor(inc.t / 2.5) !== Math.floor((inc.t - dt) / 2.5)) this.say(c1, this.rng.pick(['🩹', '😊', '👍']));
          if (inc.t > 7 && inc.victim) {
            next();
            inc.victim.pose = 'wait';
            inc.victim.p.state = 'wait';
            this.say(inc.victim, '😊👍', 3);
          }
        } else if (inc.step === 2 && inc.t > 2.5) {
          // Sometimes they ride along to the hospital for a check-up, otherwise they wave and go.
          const v = inc.victim;
          if (v && this.rng.chance(0.4)) {
            const back = u.pos.clone().add(new THREE.Vector3(-Math.sin(u.heading) * 2.8, 0, -Math.cos(u.heading) * 2.8));
            this.leave(v, back.x, back.z);
          } else if (v) {
            v.p.waveTimer = 1.5;
            this.leave(v, inc.at.x - inc.dir.x * 25, inc.at.z - inc.dir.y * 25);
          }
          this.finish(inc);
        }
        break;
      case 'lost':
        if (inc.step === 1 && inc.parent && inc.victim && c1) {
          this.say(c1, '👮🙂');
          this.say(inc.victim, '😢');
          next();
          // Walk the child over to the parent.
          const par = inc.parent.p.pos;
          const side = new THREE.Vector2(par.x - inc.at.x, par.z - inc.at.z).normalize();
          this.walk(c1, par.x - side.x * 2.2 - inc.right.x * 0.8, par.z - side.y * 2.2 - inc.right.y * 0.8, Math.atan2(side.x, side.y), 'wait');
          this.walk(inc.victim, par.x - side.x * 1.2, par.z - side.y * 1.2, Math.atan2(side.x, side.y), 'wait', () => {
            inc.step = 3;
            inc.t = 0;
          });
          this.say(inc.parent, '❓👀', 3);
        } else if (inc.step === 3 && inc.t > 0.2 && inc.t - dt <= 0.2 && inc.parent && inc.victim) {
          this.say(inc.parent, '😭❤️', 3);
          this.say(inc.victim, '😊', 3);
          this.engine.events.emit('npc:gift', { x: inc.parent.p.pos.x, y: inc.parent.p.pos.y + 1.4, z: inc.parent.p.pos.z });
        } else if (inc.step === 3 && inc.t > 3.5 && inc.parent && inc.victim) {
          this.say(c1, '👍');
          const away = new THREE.Vector3(inc.parent.p.pos.x + inc.right.x * 1, 0, inc.parent.p.pos.z + inc.right.y * 1);
          this.leave(inc.parent, away.x + inc.dir.x * 20, away.z + inc.dir.y * 20);
          this.leave(inc.victim, away.x + inc.dir.x * 20.8, away.z + inc.dir.y * 20.8);
          this.finish(inc);
        }
        break;
      case 'breakdown':
        if (inc.step === 1 && inc.car && inc.cones) {
          // Cones behind the car, one by one; then a chat with the driver.
          const want = Math.min(2, Math.floor(inc.t / 1.5) + 1);
          while (inc.cones.length < want) {
            const cone = buildCone(this.engine.assets);
            const back = 4 + inc.cones.length * 3.5;
            cone.position.set(inc.car.position.x - inc.dir.x * back, CITY.groundY + 0.03, inc.car.position.z - inc.dir.y * back);
            inc.group.add(cone);
            inc.cones.push(cone);
          }
          if (inc.t > 3.5 && c1) {
            next();
            this.walk(c1, inc.at.x - inc.dir.x * 1.2, inc.at.z - inc.dir.y * 1.2, Math.atan2(inc.dir.x, inc.dir.y), 'wait');
          }
        } else if (inc.step === 2) {
          if (Math.floor(inc.t / 2.4) !== Math.floor((inc.t - dt) / 2.4)) this.say(this.rng.chance(0.5) ? c1 : inc.helper, this.rng.pick(['🔧', '🚗', '👍', '😊', '🛞']));
          if (inc.t > 8 && inc.helper && inc.car) {
            next();
            // Fixed! The driver gets in and drives off.
            this.say(inc.helper, '🎉🚗', 2);
            inc.helper.p.state = 'enter';
            inc.helper.p.target = { kind: 'door', x: inc.helper.p.pos.x, y: inc.helper.p.pos.y, z: inc.helper.p.pos.z, facing: Math.atan2(inc.right.x * -1, inc.right.y * -1) };
          }
        } else if (inc.step === 3 && inc.car) {
          const speed = Math.min(9, inc.t * 3);
          if (inc.t > 1.5) {
            inc.car.position.x += inc.dir.x * speed * dt;
            inc.car.position.z += inc.dir.y * speed * dt;
          }
          if (inc.t > 9) {
            inc.car.visible = false;
            for (const c of inc.cones ?? []) c.removeFromParent();
            this.finish(inc);
          }
        }
        break;
      case 'explorer':
      case 'visit': {
        const p = this.player.renderPosition;
        if (inc.step === 1 && c1) {
          next();
          c1.p.face = { x: p.x, z: p.z };
          if (inc.kind === 'explorer') {
            this.say(c1, '🩹😊', 3);
            this.engine.events.emit('ui:toast', { icon: 'help', text: 'emergencyExplorerOk' });
            this.engine.events.emit('item:used', { id: 'plaster', action: 'gift' });
          } else {
            c1.p.waveTimer = 2;
            this.say(c1, '👋😊', 3);
            this.engine.events.emit('ui:toast', { icon: 'help', text: inc.service === 'police' ? 'visitPolice' : inc.service === 'fire' ? 'visitFire' : 'visitAmbulance' });
          }
        } else if (inc.step === 2 && inc.t > 4) this.finish(inc);
        break;
      }
      case 'snatch':
      case 'robbery':
        this.workTheft(inc, u, dt);
        break;
      case 'repair': {
        const car = inc.vehicle;
        if (inc.step !== 1 || !car) break;
        // Drove off before they were done: never mind.
        if (car.renderPosition.distanceTo(inc.at) > 8) {
          this.say(c1, '🤷', 2);
          this.finish(inc);
          break;
        }
        if (Math.floor(inc.t / 0.8) !== Math.floor((inc.t - dt) / 0.8)) {
          const c = car.renderPosition;
          this.engine.events.emit('garage:clink', { x: c.x, y: c.y, z: c.z });
        }
        if (Math.floor(inc.t / 2.2) !== Math.floor((inc.t - dt) / 2.2)) this.say(this.rng.chance(0.5) ? c1 : c2, this.rng.pick(['🔧', '🛞', '🔩', '🧰']));
        if (inc.t > 7) {
          this.vehicles?.repair(car);
          this.engine.events.emit('ui:toast', { icon: 'car', text: 'garageRepaired' });
          this.say(c1, '👍😊', 3);
          this.finish(inc);
        }
        break;
      }
    }
  }

  /** Police and a thief: catch them, hand back what they took, and give them a ride to the station. */
  private workTheft(inc: Incident, u: Unit, dt: number): void {
    const c1 = u.crew[0];
    const thief = inc.thief;
    const victim = inc.victim;
    if (!c1 || !thief) return;
    switch (inc.step) {
      case 1: {
        // Still running? Wait for them to stop, then walk over.
        if (inc.crime === 'run' || inc.crime === 'stopped') return;
        const d = Math.hypot(c1.p.pos.x - thief.p.pos.x, c1.p.pos.z - thief.p.pos.z);
        if (d > 2.4) {
          if (c1.p.state !== 'walk') {
            const t = thief.p.pos;
            this.walk(c1, t.x - inc.right.x * 1.1, t.z - inc.right.y * 1.1, Math.atan2(inc.right.x, inc.right.y), 'wait');
          }
          return;
        }
        c1.p.face = { x: thief.p.pos.x, z: thief.p.pos.z };
        thief.p.face = { x: c1.p.pos.x, z: c1.p.pos.z };
        thief.pose = 'wait';
        thief.p.state = 'wait';
        thief.hidden = false;
        inc.crime = 'caught';
        this.say(c1, '👮✋', 2.5);
        this.say(thief, '😳🙌', 2.5);
        inc.step = 2;
        inc.t = 0;
        break;
      }
      case 2:
        if (inc.t < 2.4) return;
        // The officer takes it back; the thief gets in the back of the patrol car.
        inc.holder = c1;
        if (inc.loot) inc.loot.visible = true;
        {
          const rx = -Math.cos(u.heading);
          const rz = Math.sin(u.heading);
          const x = u.pos.x - rx * 1.6 - Math.sin(u.heading) * 1.2;
          const z = u.pos.z - rz * 1.6 - Math.cos(u.heading) * 1.2;
          this.walk(thief, x, z, Math.atan2(rx, rz), 'wait', () => {
            thief.p.state = 'enter';
            thief.p.target = { kind: 'door', x: thief.p.pos.x, y: thief.p.pos.y, z: thief.p.pos.z, facing: Math.atan2(rx, rz) };
          });
          this.say(thief, '😔', 2);
        }
        inc.step = 3;
        inc.t = 0;
        if (victim) {
          const c = c1.p.pos;
          const dx = victim.p.pos.x - c.x;
          const dz = victim.p.pos.z - c.z;
          const dd = Math.hypot(dx, dz) || 1;
          const [x, z] = [c.x + (dx / dd) * 1.1, c.z + (dz / dd) * 1.1];
          victim.p.jog = true;
          this.walk(victim, x, z, Math.atan2(c.x - x, c.z - z), 'wait', () => {
            victim.p.jog = false;
            inc.step = 4;
            inc.t = 0;
          });
        } else inc.step = 4;
        break;
      case 3:
        // The owner comes over (don't wait forever).
        if (inc.t > 30) {
          inc.step = 4;
          inc.t = 0;
        }
        break;
      case 4:
        if (inc.t - dt <= 0.3 && inc.t > 0.3) {
          inc.holder = victim ?? null;
          if (inc.loot && !victim) inc.loot.visible = false;
          this.say(c1, '😊👜', 2.5);
          this.say(victim, '😊❤️', 3);
          if (victim) this.engine.events.emit('npc:gift', { x: victim.p.pos.x, y: victim.p.pos.y + 1.4, z: victim.p.pos.z });
          this.engine.events.emit('ui:toast', { icon: 'help', text: 'thiefCaught' });
          // A reward for helping (more if you stopped the thief yourself).
          this.engine.events.emit('money:reward', { amount: inc.bumped ? 20 : inc.called ? 10 : 0, reason: 'moneyRewardThief' });
        } else if (inc.t > 3.5) {
          if (victim) {
            victim.p.waveTimer = 1.5;
            this.leave(victim, victim.p.pos.x - inc.dir.x * 25, victim.p.pos.z - inc.dir.y * 25);
          }
          this.finish(inc);
        }
        break;
      default:
        break;
    }
  }

  /** Job done: the crew walks back, gets in, and the vehicle leaves. */
  private finish(inc: Incident): void {
    inc.phase = 'done';
    inc.t = 0;
    // You called for help and it came: a small thank-you (thieves have their own reward).
    if (inc.called && ['cat', 'smoke', 'fall', 'lost', 'breakdown'].includes(inc.kind)) {
      this.engine.events.emit('money:reward', { amount: 5, reason: 'moneyRewardHelp' });
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'moneyThanks' });
    }
    const u = inc.unit;
    if (!u) return;
    let back = u.crew.length;
    const rx = -Math.cos(u.heading);
    const rz = Math.sin(u.heading);
    u.crew.forEach((c, k) => {
      const x = u.pos.x - rx * 1.6 + Math.sin(u.heading) * (k * 1.2 - 0.6);
      const z = u.pos.z - rz * 1.6 + Math.cos(u.heading) * (k * 1.2 - 0.6);
      this.walk(c, x, z, Math.atan2(rx, rz), 'wait', () => {
        c.p.state = 'enter';
        c.p.target = { kind: 'door', x: c.p.pos.x, y: c.p.pos.y, z: c.p.pos.z, facing: Math.atan2(rx, rz) };
        back--;
        if (back <= 0) u.departIn = 1.2;
      });
    });
    // Whatever happens, they drive off within a while.
    u.departIn = 15;
  }

  // ---- scene animation: meowing cat, flames and smoke, hazard lights ------------------------------

  private animateScene(inc: Incident, dt: number): void {
    // The web hero lowers the cat on a line, it hops into its child's arms.
    if (inc.heroCat !== undefined && inc.heroCat >= 0 && inc.cat) {
      inc.heroCat += dt;
      const from = inc.catFrom ?? inc.at;
      const kid = inc.victim?.p.pos ?? inc.at;
      const to = kid.clone().add(new THREE.Vector3(inc.dir.x * 0.6, 0, inc.dir.y * 0.6));
      const k = Math.min(1, inc.heroCat / 2.2);
      inc.cat.position.lerpVectors(from, to, k * k * (3 - 2 * k));
      inc.cat.position.y += Math.sin(k * Math.PI) * 0.6;
      if (k >= 1) {
        inc.heroCat = -1;
        this.say(inc.victim, '😻❤️', 3);
        if (inc.victim) {
          inc.victim.p.waveTimer = 2;
          this.engine.events.emit('npc:gift', { x: inc.victim.p.pos.x, y: inc.victim.p.pos.y + 1.2, z: inc.victim.p.pos.z });
        }
      }
    }
    if (inc.kind === 'cat' && inc.meow && inc.cat && inc.perch) {
      inc.meow -= dt;
      inc.cat.rotation.y += Math.sin(this.time * 1.3) * dt * 0.5;
      if (inc.meow <= 0) {
        inc.meow = this.rng.range(2.5, 4.5);
        this.engine.events.emit('emergency:meow', { x: inc.perch.x, y: inc.perch.y, z: inc.perch.z });
      }
    }
    if (inc.kind === 'smoke' && inc.flames) {
      const f = inc.fire ?? 0;
      inc.flames.visible = f > 0.02;
      inc.flames.children.forEach((c, k) => {
        const s = f * (0.85 + Math.sin(this.time * (13 + k * 5)) * 0.12 + Math.random() * 0.08);
        c.scale.set(0.8 + 0.2 * s, Math.max(0.001, s), 0.8 + 0.2 * s);
      });
      inc.smoke = (inc.smoke ?? 0) - dt;
      if (inc.smoke <= 0 && (f > 0.02 || inc.step === 2)) {
        inc.smoke = 0.12;
        this.puff(inc.at, f > 0.02 ? 0x55585e : 0xe8eef2);
      }
    }
    if (inc.kind === 'breakdown' && inc.hazards && inc.car) {
      const on = inc.step < 3 && Math.floor(this.time * 2) % 2 === 0;
      inc.hazards.emissiveIntensity = on ? 3 : 0;
      inc.smoke = (inc.smoke ?? 0) - dt;
      if (inc.smoke <= 0 && inc.step < 2) {
        inc.smoke = 0.35;
        const front = inc.car.position.clone().add(new THREE.Vector3(inc.dir.x * 1.6, 1.1, inc.dir.y * 1.6));
        this.puff(front, 0xf4f4f4, 0.4);
      }
    }
  }

  // ---- particles (smoke, steam, water) ---------------------------------------------------------------

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, kind: number): void {
    const i = this.next;
    this.next = (this.next + 1) % PARTICLES;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = 1;
    this.kind[i] = kind;
    this.particles.color(i, new THREE.Color(color));
  }

  private puff(at: THREE.Vector3, color: number, scale = 1): void {
    this.emit(at.x + (Math.random() - 0.5) * 0.3, at.y + 1.3, at.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4, 1.1 * scale + Math.random() * 0.5, (Math.random() - 0.5) * 0.4, color, 0);
  }

  private spray(from: THREE.Vector3, to: THREE.Vector3): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const t = 0.6;
    this.emit(from.x + (dx / d) * 0.5, from.y + 1.2, from.z + (dz / d) * 0.5, dx / t + (Math.random() - 0.5), 3.2 + Math.random() * 0.6, dz / t + (Math.random() - 0.5), 0x9fd8ff, 1);
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < PARTICLES; i++) {
      const l = (this.life[i] ?? 0) - dt / (this.kind[i] === 1 ? 0.9 : 3.5);
      this.life[i] = Math.max(0, l);
      if (l <= 0) {
        this.particles.hide(i);
        continue;
      }
      const water = this.kind[i] === 1;
      const v = i * 3;
      if (water) this.vel[v + 1] = (this.vel[v + 1] ?? 0) - 9 * dt;
      for (let k = 0; k < 3; k++) this.pos[v + k] = (this.pos[v + k] ?? 0) + (this.vel[v + k] ?? 0) * dt;
      const age = 1 - l;
      this.particles.set(i, this.pos[v] ?? 0, this.pos[v + 1] ?? 0, this.pos[v + 2] ?? 0, water ? 0.18 : 0.5 + age * 2.2, water ? 0.8 : 0.55 * l);
    }
    this.particles.commit(this.engine.camera, this.engine.renderer.getDrawingBufferSize(this.buffer).y);
  }
}
