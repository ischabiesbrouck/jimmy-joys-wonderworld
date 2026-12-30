import * as THREE from 'three';
import { CIRCUIT, START_S, TRACK, inCircuit, onTrack, trackAt } from '../config/circuit';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { clamp, dampFactor } from '../core/MathUtils';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer, type NpcLook, type NpcPose } from '../entities/npc/NpcRenderer';
import type { Player } from '../entities/Player';
import type { Vehicle } from '../entities/vehicles/Vehicle';
import type { VehicleManager } from '../entities/vehicles/VehicleManager';
import { type VehicleModel, buildSportsCar } from '../entities/vehicles/VehicleModels';
import { STAND, STANDS, gridPlace } from '../world/city/Circuit';
import { G } from '../world/city/LandmarkKit';
import type { WorldGenerator } from '../world/WorldGenerator';
import { type Cast, looks } from './play/Cast';
import { type Cell, PlayCard, clock } from './play/PlayCard';

export type RaceLevel = 'easy' | 'normal' | 'fast';
export type RaceMode = 'race' | 'trial';

export interface RaceResult {
  mode: RaceMode;
  level: RaceLevel;
  place: number;
  of: number;
  time: number;
  best: number;
  /** You stopped before the end. */
  quit: boolean;
}

const LEVELS: Record<RaceLevel, { name: StringKey; top: number; grip: number; prize: readonly number[] }> = {
  easy: { name: 'raceEasy', top: 25, grip: 11, prize: [20, 12, 8, 5, 5] },
  normal: { name: 'raceNormal', top: 30.5, grip: 17, prize: [35, 20, 12, 6, 5] },
  fast: { name: 'raceFast', top: 34, grip: 25, prize: [60, 35, 20, 8, 5] },
};
const RACE_LAPS = 2;
const TRIAL_LAPS = 3;
const TRIAL_PRIZE = 8;
const RECORD_PRIZE = 20;
/** Your racing car. */
const TUNE = { maxSpeed: 34, accel: 13, turnRate: 1.55, brake: 20 };
/** The others: name, colour, how good (share of the level's speed) and where on the road they like to drive. */
const DRIVERS = [
  { name: 'raceNoor', paint: 0x2c62a8, skill: 1, bias: -0.4 },
  { name: 'raceBram', paint: 0xe0a72c, skill: 0.965, bias: 1.2 },
  { name: 'raceLila', paint: 0x6b4a8a, skill: 0.94, bias: -1.5 },
  { name: 'raceSem', paint: 0x3c7a4b, skill: 0.91, bias: 0.5 },
] as const satisfies ReadonlyArray<{ name: StringKey; paint: number; skill: number; bias: number }>;
/** The others are out practising when you come within this distance. */
const AWAKE = 340;
const ROAD_Y = G + 0.04;
const LIGHTS = 5;

interface Rival {
  name: StringKey;
  skill: number;
  bias: number;
  model: VehicleModel;
  /** Metres since the start line (negative on the grid). */
  total: number;
  right: number;
  aim: number;
  speed: number;
  x: number;
  z: number;
  facing: number;
  done: number | null;
}

interface Run {
  mode: RaceMode;
  level: RaceLevel;
  laps: number;
  car: Vehicle;
  /** Counting down (s left), racing, or over. */
  phase: 'count' | 'go' | 'over';
  count: number;
  time: number;
  total: number;
  last: number;
  lapStart: number;
  best: number;
  place: number;
  wrong: number;
  lost: number;
  field: Rival[];
  onDone: ((r: RaceResult) => void) | null;
}

/**
 * Racing on the track south of town. The marshal at the desk lends you a
 * car for a time trial or a race against four others; the lights over the
 * line count down and off you go. Nobody gets hurt and nothing breaks:
 * cars that touch push each other aside. Best times are kept.
 */
export class Racing implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly vehicles: VehicleManager;
  private readonly cameraRig: CameraRig;
  private readonly cast: Cast;
  private readonly card: PlayCard;
  private readonly group = new THREE.Group();
  private readonly lamps: THREE.MeshStandardMaterial[] = [];
  private rivals: Rival[] = [];
  private readonly crowd = new NpcRenderer(52);
  private readonly fans: Array<{ pos: THREE.Vector3; look: NpcLook; pose: NpcPose; keen: number }> = [];
  private run: Run | null = null;
  private best: number | null = null;
  readonly wins: Record<RaceLevel, number> = { easy: 0, normal: 0, fast: 0 };
  private cheer = 0;
  private touch = 0;
  private profileFor = '';
  private profile: number[] = [];
  private readonly rng = new Random(0xace);

  constructor(engine: Engine, world: WorldGenerator, player: Player, vehicles: VehicleManager, cameraRig: CameraRig, cast: Cast) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.vehicles = vehicles;
    this.cameraRig = cameraRig;
    this.cast = cast;
    this.card = new PlayCard(engine.uiRoot);
    this.group.name = 'Racing';
    const line = trackAt(START_S);
    const lamp = new THREE.SphereGeometry(0.34, 18, 12);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.05, LIGHTS * 1.15 + 0.4), new THREE.MeshStandardMaterial({ color: 0x1d2023, roughness: 0.7 }));
    back.position.set(line.x - 0.1, G + 5.55, line.z);
    this.group.add(back);
    for (let k = 0; k < LIGHTS; k++) {
      const material = new THREE.MeshStandardMaterial({ color: 0x2a1512, roughness: 0.35, emissive: 0x000000 });
      const ball = new THREE.Mesh(lamp, material);
      ball.scale.x = 0.6;
      ball.position.set(line.x - 0.26, G + 5.55, line.z + (k - (LIGHTS - 1) / 2) * 1.15);
      this.lamps.push(material);
      this.group.add(ball);
    }
    engine.scene.add(this.group, this.crowd.group);
    this.fillStands();
    const d = CIRCUIT.desk;
    cast.add({
      id: 'marshal', name: 'raceMarshal', emoji: '🏁', x: d.x, z: d.z - 0.2, facing: 0, prompt: 'castTalk',
      look: looks({ skin: 0xe0ac69, top: 0xc4342c, bottom: 0x2a2d33, hair: 0x5a3825, hairStyle: 6, longSleeves: true }),
      talk: () => this.greet(),
    });
  }

  get active(): boolean {
    return this.run !== null;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ best: this.best, wins: { ...this.wins } }),
      apply: (data) => {
        const d = data as { best?: unknown; wins?: Partial<Record<RaceLevel, unknown>> } | null;
        if (typeof d?.best === 'number' && d.best > 5) this.best = d.best;
        for (const k of Object.keys(this.wins) as RaceLevel[]) {
          const n = d?.wins?.[k];
          if (typeof n === 'number' && n > 0) this.wins[k] = Math.floor(n);
        }
      },
    };
  }

  // ---- at the desk ----------------------------------------------------------------------------------

  private greet(): void {
    const t = this.t;
    const record = this.best ? ` ${t('raceRecord')} ${clock(this.best, true)}.` : '';
    this.cast.ask('marshal', `${t('raceHello')}${record}`, [
      { label: t('raceAgainst'), pick: () => this.pickLevel() },
      { label: t('raceTrial'), pick: () => this.begin('trial', 'normal') },
      { label: t('notNow'), pick: () => this.cast.close() },
    ]);
  }

  private pickLevel(): void {
    const t = this.t;
    this.cast.ask('marshal', t('raceWhichLevel'), [
      ...(Object.keys(LEVELS) as RaceLevel[]).map((id) => ({
        label: `${t(LEVELS[id].name)} (${LEVELS[id].prize[0]} 🪙)${this.wins[id] ? ' 🏆' : ''}`,
        pick: () => this.begin('race', id),
      })),
      { label: t('chatBack'), pick: () => this.greet() },
    ]);
  }

  /** Put you on the grid. `only`: just this driver against you. */
  begin(mode: RaceMode, level: RaceLevel, o: { only?: StringKey; laps?: number; onDone?: (r: RaceResult) => void } = {}): void {
    if (this.run) return;
    this.cast.close();
    if (this.player.sled.on) this.player.setSledding(false);
    if (this.player.jetpack.equipped) this.player.jetpack.toggle();
    this.wake();
    const field = mode === 'trial' ? [] : this.rivals.filter((r) => !o.only || r.name === o.only);
    // (Everyone starts ahead of you: catching up is more fun than being caught.)
    field.forEach((r, k) => this.toGrid(r, field.length - 1 - k));
    for (const r of this.rivals) r.model.root.visible = field.includes(r);
    const place = gridPlace(field.length);
    const car = this.vehicles.loan('sports', 0xc4342c, new THREE.Vector3(place.x, ROAD_Y, place.z), place.facing, TUNE);
    this.vehicles.takeSeat(car);
    this.cameraRig.setTarget(car, true);
    this.cameraRig.yaw = place.facing + Math.PI;
    const at = onTrack(place.x, place.z)!;
    const total = this.gap(at.s, START_S);
    this.run = {
      mode, level, car, field, laps: o.laps ?? (mode === 'trial' ? TRIAL_LAPS : RACE_LAPS), phase: 'count', count: LIGHTS + 0.6, time: 0, total, last: total, lapStart: 0, best: Infinity,
      place: field.length + 1, wrong: 0, lost: 0, onDone: o.onDone ?? null,
    };
    this.engine.events.emit('race:start', { mode });
  }

  /** From b to a along the lap, the short way (metres). */
  private gap(a: number, b: number): number {
    const L = TRACK.length;
    return ((((a - b + L / 2) % L) + L) % L) - L / 2;
  }

  // ---- per frame --------------------------------------------------------------------------------------

  /** Holds the car on the grid until the lights go out. */
  frameStart(): void {
    const r = this.run;
    if (!r || r.phase === 'go') return;
    const s = this.engine.input.snapshot;
    s.moveX = 0;
    s.moveY = r.phase === 'over' && r.car.speed > 1 ? -0.6 : 0;
    s.jumpHeld = r.phase === 'count';
  }

  update(dt: number): void {
    const p = this.player.renderPosition;
    const near = inCircuit(p.x, p.z, AWAKE) && !this.player.indoors;
    this.group.visible = this.crowd.group.visible = near;
    if (!near && !this.run) {
      if (this.rivals.length > 0) this.sleep();
      return;
    }
    if (dt <= 0) return;
    this.wake();
    if (this.run) this.race(this.run, dt);
    for (const r of this.rivals) if (r.model.root.visible) this.drive(r, dt);
    this.stands(dt);
    this.touch -= dt;
  }

  dispose(): void {
    this.sleep();
    this.card.dispose();
    this.crowd.dispose();
    this.group.removeFromParent();
  }

  private race(r: Run, dt: number): void {
    const { car } = r;
    const t = this.t;
    if (this.player.driving !== car) {
      // (Got out some other way, such as travelling with the map.)
      this.stop(true);
      return;
    }
    car.health = 1;
    if (r.phase === 'count') {
      const before = Math.ceil(r.count - 0.6);
      r.count -= dt;
      const now = Math.ceil(r.count - 0.6);
      this.light(clamp(LIGHTS - now, 0, LIGHTS), false);
      if (now < before && now >= 0) this.beep('tick');
      if (r.count <= 0) {
        r.phase = 'go';
        this.light(LIGHTS, true);
        this.beep('go');
        this.card.shout(t('raceGo'));
      }
      this.show(r);
      return;
    }
    r.time += dt;
    if (r.phase === 'over') return;
    if (r.time > 3) this.light(0, false);

    const p = car.renderPosition;
    const at = onTrack(p.x, p.z);
    const L = TRACK.length;
    if (at) {
      const step = this.gap(at.s, (((r.last + START_S) % L) + L) % L);
      // (Cutting across the grass to another part of the lap doesn't count.)
      if (Math.abs(step) < 30) {
        r.last += step;
        if (r.last > r.total) {
          const lap = Math.floor(r.total / L);
          r.total = r.last;
          if (Math.floor(r.total / L) > lap && lap >= 0) this.lapDone(r);
        }
        r.lost = at.away > CIRCUIT.wall + 1 ? r.lost + dt : 0;
      } else r.lost += dt;
      const dir = trackAt(at.s);
      const along = Math.cos(car.facing - dir.facing) * car.speed;
      r.wrong = along < -3 ? r.wrong + dt : 0;
    } else r.lost += dt;
    if (this.run !== r || (r.phase as Run['phase']) === 'over') return;
    if (r.wrong > 1.4) {
      this.card.shout(t('raceWrongWay'));
      r.wrong = -1.5;
    }
    if (r.lost > 4) this.back(r);
    r.place = 1 + r.field.filter((o) => o.done !== null || o.total > r.total).length;
    this.bumping(r);
    this.show(r);

    this.engine.prompts.set('race', t('raceMenu'), 'pause');
    if (this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('race')) {
      this.cast.ask({ emoji: '🏁', name: 'placeCircuit' }, t('raceStopAsk'), [
        { label: t('raceContinue'), pick: () => this.cast.close() },
        { label: t('raceBack'), pick: () => {
          this.cast.close();
          if (this.run) this.back(this.run);
        } },
        { label: t('raceStop'), pick: () => this.stop(true) },
      ]);
    }
  }

  private lapDone(r: Run): void {
    const lap = r.time - r.lapStart;
    r.lapStart = r.time;
    r.best = Math.min(r.best, lap);
    this.cheer = 4;
    if (r.total >= r.laps * TRACK.length) {
      this.finish(r);
      return;
    }
    const left = r.laps - Math.floor(r.total / TRACK.length);
    this.card.shout(left === 1 ? this.t('raceLastLap') : clock(lap, true));
    this.beep('good');
  }

  private finish(r: Run): void {
    const t = this.t;
    r.phase = 'over';
    r.place = 1 + r.field.filter((o) => o.done !== null).length;
    this.engine.prompts.set('race', null);
    this.cheer = 9;
    this.beep('win');
    const record = this.best === null || r.best < this.best;
    let coins: number;
    if (r.mode === 'race') {
      coins = LEVELS[r.level].prize[r.place - 1] ?? 5;
      if (r.place === 1) this.wins[r.level]++;
    } else coins = TRIAL_PRIZE + (record && this.best !== null ? RECORD_PRIZE : 0);
    if (record) this.best = r.best;
    this.engine.events.emit('money:reward', { amount: coins, reason: 'moneyRace' });
    this.engine.events.emit('race:done', { mode: r.mode, place: r.place, of: r.field.length + 1 });
    void this.engine.save.saveAll();
    const head = r.mode === 'race' ? t('racePlace').replace('{n}', String(r.place)).replace('{of}', String(r.field.length + 1)) : t('raceTrialDone');
    this.card.shout(r.mode === 'race' ? `${r.place} / ${r.field.length + 1}` : clock(r.time, true));
    const text = `${head} ${t('raceTime')} ${clock(r.time, true)}. ${t('raceBestLap')} ${clock(r.best, true)}${record ? ` (${t('raceNewRecord')})` : ''}. +${coins} 🪙`;
    const again = r.onDone === null;
    window.setTimeout(() => {
      if (this.run !== r) return;
      this.cast.ask({ emoji: r.place === 1 ? '🏆' : '🏁', name: 'placeCircuit' }, text, [
        ...(again ? [{ label: t('raceAgain'), pick: () => {
          this.stop(false);
          this.begin(r.mode, r.level);
        } }] : []),
        { label: t('raceReady'), pick: () => this.stop(false) },
      ], () => this.stop(false));
    }, 1600);
  }

  /** The race is over for you: the car goes back and you stand at the desk. */
  private stop(quit: boolean): void {
    const r = this.run;
    if (!r) return;
    this.run = null;
    this.cast.close();
    this.card.hide();
    this.light(0, false);
    this.engine.prompts.set('race', null);
    const travelled = this.player.driving !== r.car;
    this.vehicles.giveUp(r.car);
    if (!travelled) {
      const d = CIRCUIT.desk;
      this.player.halt();
      this.player.teleport(new THREE.Vector3(d.x + 0.4, G + 0.8, d.z + 2.4), Math.PI);
      this.cameraRig.setTarget(this.player, true);
      this.cameraRig.yaw = 0;
    }
    for (const o of this.rivals) {
      o.model.root.visible = true;
      o.done = null;
    }
    r.onDone?.({ mode: r.mode, level: r.level, place: r.place, of: r.field.length + 1, time: r.time, best: r.best, quit });
  }

  /** Put the car back in the middle of the track, where you left it. */
  private back(r: Run): void {
    const p = trackAt(r.last + START_S);
    r.car.place({ x: p.x, y: ROAD_Y, z: p.z }, p.facing);
    this.cameraRig.yaw = p.facing + Math.PI;
    r.lost = r.wrong = 0;
  }

  private show(r: Run): void {
    const t = this.t;
    const lap = clamp(Math.floor(r.total / TRACK.length) + 1, 1, r.laps);
    const cells: Cell[] = [];
    if (r.mode === 'race') cells.push([t('racePosition'), `${r.place} / ${r.field.length + 1}`]);
    cells.push([t('raceLap'), `${lap} / ${r.laps}`], [t('raceTime'), clock(r.time, true)]);
    const best = Math.min(r.best, this.best ?? Infinity);
    if (r.mode === 'trial') cells.push([t('raceThisLap'), clock(r.time - r.lapStart, true)]);
    if (Number.isFinite(best)) cells.push([t('raceBest'), clock(best, true)]);
    this.card.show(cells);
  }

  private light(on: number, green: boolean): void {
    this.lamps.forEach((m, k) => {
      const lit = k < on;
      m.color.setHex(lit ? (green ? 0x49c46a : 0xe0412f) : 0x2a1512);
      m.emissive.setHex(lit ? (green ? 0x2fbf57 : 0xe0301c) : 0x000000);
    });
  }

  private beep(kind: 'tick' | 'go' | 'good' | 'win'): void {
    this.engine.events.emit('play:sound', { kind });
  }

  // ---- the others -----------------------------------------------------------------------------------------

  private wake(): void {
    if (this.rivals.length > 0) return;
    this.rivals = DRIVERS.map((d, k): Rival => {
      const model = buildSportsCar(this.engine.assets, d.paint, { driver: 11 + k * 7 });
      this.engine.scene.add(model.root);
      return { ...d, model, total: 120 + k * 260, right: d.bias, aim: d.bias, speed: 12, x: 0, z: 0, facing: 0, done: null };
    });
  }

  private sleep(): void {
    for (const r of this.rivals) {
      r.model.root.removeFromParent();
      r.model.root.traverse((n) => {
        if (n instanceof THREE.Mesh) n.geometry.dispose();
      });
    }
    this.rivals = [];
  }

  private toGrid(r: Rival, k: number): void {
    const p = gridPlace(k);
    const at = onTrack(p.x, p.z)!;
    r.total = this.gap(at.s, START_S);
    r.right = r.aim = at.right;
    r.speed = 0;
    r.done = null;
  }

  /** How fast each part of the lap can be driven, braking in time for what comes. */
  private speeds(level: RaceLevel): number[] {
    if (this.profileFor === level) return this.profile;
    this.profileFor = level;
    const { top, grip } = LEVELS[level];
    const n = TRACK.points.length;
    const v = TRACK.points.map((p) => Math.min(top, Math.sqrt(grip / Math.max(1e-4, Math.abs(p.bend)))));
    for (let i = n * 2; i > 0; i--) {
      const [a, b] = [(i - 1) % n, i % n];
      v[a] = Math.min(v[a]!, Math.sqrt(v[b]! ** 2 + 2 * 11 * 2));
    }
    return (this.profile = v);
  }

  private drive(r: Rival, dt: number): void {
    const run = this.run && this.run.field.includes(r) ? this.run : null;
    const L = TRACK.length;
    if (!run || run.phase !== 'count') {
      const v = this.speeds(run?.level ?? 'easy');
      const s = (((r.total + START_S) % L) + L) % L;
      const i = Math.floor((s / L) * v.length);
      let want = v[i % v.length]! * r.skill * (run && r.done === null ? 1 : 0.62);
      // Whoever is far ahead of you takes it a little easier, whoever is behind tries harder.
      if (run && run.phase === 'go') want *= 1 + clamp((run.total - r.total) / 260, -0.11, 0.07);
      const ahead = trackAt(s + 14).bend;
      // Cut the corner: a bend to the left is driven on the left.
      r.aim = clamp(-ahead * 150, -3.4, 3.4) + r.bias;
      for (const o of this.others(r)) {
        const g = this.gap(o.s, s);
        const side = o.right - r.right;
        if (g < -1 || g > 20 || o.speed > r.speed + 3) continue;
        if (Math.abs(side) < 2.7) {
          // Go past on the side with the most room.
          r.aim = o.right + (o.right > 0 ? -3.2 : 3.2);
          if (g < 7.5 && Math.abs(side) < 2.1) want = Math.min(want, Math.max(0, o.speed - 0.5));
        }
      }
      r.aim = clamp(r.aim, -5, 5);
      r.speed += clamp(want - r.speed, -13 * dt, 10.5 * dt);
      const before = r.total;
      r.total += r.speed * dt;
      if (run && r.done === null && r.total >= run.laps * L && before < run.laps * L) r.done = run.time;
      r.right += clamp((r.aim - r.right) * dampFactor(1.6, dt), -4.5 * dt, 4.5 * dt);
    }
    const p = trackAt(r.total + START_S, r.right);
    const moved = Math.hypot(p.x - r.x, p.z - r.z);
    const heading = moved > 0.02 && moved < 3 ? Math.atan2(p.x - r.x, p.z - r.z) : p.facing;
    r.facing = p.facing + clamp(Math.atan2(Math.sin(heading - p.facing), Math.cos(heading - p.facing)), -0.35, 0.35);
    [r.x, r.z] = [p.x, p.z];
    const root = r.model.root;
    root.position.set(p.x, ROAD_Y, p.z);
    root.rotation.set(0, r.facing, clamp(p.bend * r.speed * r.speed * 0.004, -0.05, 0.05), 'YXZ');
    const spin = (r.speed * dt) / r.model.wheelRadius;
    for (const w of r.model.wheels) w.rotation.x += spin;
    for (const f of r.model.frontPivots) f.rotation.y = clamp(p.bend * 5, -0.4, 0.4);
  }

  /** Everything else on the track that this driver has to mind. */
  private *others(me: Rival): Generator<{ s: number; right: number; speed: number }> {
    for (const o of this.rivals) if (o !== me && o.model.root.visible) yield { s: o.total + START_S, right: o.right, speed: o.speed };
    const q = this.player.renderPosition;
    const at = onTrack(q.x, q.z);
    if (at && at.away < CIRCUIT.half + 1) yield { s: at.s, right: at.right, speed: this.player.driving ? Math.max(0, this.player.driving.speed) : 0 };
  }

  /** Touching: the others give way, and you both lose a little speed. */
  private bumping(r: Run): void {
    const { car } = r;
    const p = car.renderPosition;
    const f = car.forward();
    for (const o of r.field) {
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      const along = dx * f.x + dz * f.z;
      const side = dx * f.z - dz * f.x;
      if (Math.abs(along) > 4.3 || Math.abs(side) > 1.95) continue;
      const at = onTrack(p.x, p.z);
      if (at) o.right += clamp(o.right - at.right || 1, -1, 1) * 0.12;
      if (this.touch > 0) continue;
      this.touch = 0.7;
      if (along > 0) {
        car.speed *= 0.88;
        o.speed += 1.5;
      } else o.speed *= 0.86;
      this.engine.events.emit('vehicle:bump', { x: (p.x + o.x) / 2, y: p.y + 0.3, z: (p.z + o.z) / 2, strength: 3.5 });
    }
  }

  // ---- the stands -------------------------------------------------------------------------------------------

  private fillStands(): void {
    for (const [x0, x1] of STANDS) {
      for (let k = 0; k < 26; k++) {
        const row = this.rng.int(0, STAND.rows - 1);
        const places = Math.floor((x1 - x0 - 0.8) / 0.9);
        const x = x0 + 0.66 + this.rng.int(0, places - 1) * 0.9;
        const pos = new THREE.Vector3(x, G + 0.5 + row * STAND.rise, STAND.z + row * STAND.step + 0.95);
        if (this.fans.some((f) => f.pos.distanceTo(pos) < 0.8)) continue;
        this.fans.push({ pos, look: randomLook(this.rng), keen: this.rng.next(), pose: { phase: 0, stride: 0, sit: 1, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: this.rng.range(0, 40), clap: 0, headYaw: 0 } });
      }
    }
  }

  private stands(dt: number): void {
    this.cheer = Math.max(0, this.cheer - dt);
    const eye = this.engine.camera.position;
    this.crowd.begin();
    if (Math.hypot(eye.x - 560, eye.z - 910) < 190) {
      const cars = this.rivals.filter((r) => r.model.root.visible).map((r) => ({ x: r.x, z: r.z }));
      if (this.run) cars.push(this.run.car.renderPosition);
      for (const f of this.fans) {
        // They watch the nearest car go by and clap for the ones that come past.
        let [d, yaw] = [70, 0];
        for (const c of cars) {
          const q = Math.hypot(c.x - f.pos.x, c.z - f.pos.z);
          if (q < d) [d, yaw] = [q, Math.atan2(c.x - f.pos.x, f.pos.z - c.z)];
        }
        const glad = this.cheer > f.keen * 1.5 || (d < 26 && f.keen > 0.55);
        const { pose } = f;
        pose.time += dt;
        pose.headYaw! += (clamp(-yaw, -1.1, 1.1) - pose.headYaw!) * dampFactor(6, dt);
        pose.clap! += ((glad && f.keen > 0.3 ? 1 : 0) - pose.clap!) * dampFactor(6, dt);
        pose.wave += ((glad && f.keen <= 0.3 ? 1 : 0) - pose.wave) * dampFactor(6, dt);
        pose.mouth = glad ? 0.5 + 0.4 * Math.sin(pose.time * 8) : 0;
        this.crowd.add(f.pos, Math.PI, f.look, pose);
      }
    }
    this.crowd.commit();
  }

  private readonly t = (key: StringKey): string => this.engine.i18n.t(key);
}
