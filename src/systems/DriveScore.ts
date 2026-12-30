import { CITY } from '../config/city';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import type { RoadNode } from '../world/roads/RoadNetwork';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Traffic } from './Traffic';

/** One point per this many metres (times how long it has been going well). */
const METRES = 25;
/** Every so many metres without a fault the points count once more, up to four times. */
const STREAK = 250;
const BEST = 4;
/** Coins for every hundred points. */
const COINS = 5;
const PENALTY = 5;
const LIMIT = { town: 50, road: 80 } as const;
/** How long the card tells what you did (s). */
const NOTE_S = 2.6;

export const RANKS: ReadonlyArray<{ from: number; name: StringKey }> = [
  { from: 0, name: 'driveRank0' },
  { from: 150, name: 'driveRank1' },
  { from: 500, name: 'driveRank2' },
  { from: 1200, name: 'driveRank3' },
  { from: 3000, name: 'driveRank4' },
];

export type DriveFault = 'speed' | 'red' | 'bump' | 'road' | 'side';
const FAULT: Record<DriveFault, StringKey> = { speed: 'driveSpeed', red: 'driveRed', bump: 'driveBump', road: 'driveRoad', side: 'driveSide' };

/**
 * Points for driving tidily: keep to the speed on the sign, stay on the
 * right-hand side of the road, wait for red lights and don't bump into
 * anything. The longer it goes well the more each metre is worth. A fault costs
 * a few points and you start building up again; a hundred points are worth coins.
 */
export class DriveScore implements GameSystem {
  points = 0;
  /** On the race track none of this counts. */
  free: (() => boolean) | null = null;
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly traffic: Traffic;
  private readonly nodes: readonly RoadNode[];
  private readonly card: HTMLElement;
  private readonly speedText: HTMLElement;
  private readonly sign: HTMLElement;
  private readonly score: HTMLElement;
  private readonly note: HTMLElement;
  private noteFor = 0;
  /** Metres since the last fault, and since the last point. */
  private streak = 0;
  private metres = 0;
  /** How long something has been going wrong (s). */
  private readonly wrong: Record<'speed' | 'road' | 'side', number> = { speed: 0, road: 0, side: 0 };
  private pause = 0;
  private look = 0;
  private edge: { a: RoadNode; b: RoadNode; left: number; lateral: number } | null = null;
  private waited = 0;
  private praised: RoadNode | null = null;
  private shown = '';
  private readonly off: () => void;

  constructor(engine: Engine, world: WorldGenerator, player: Player, traffic: Traffic) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.traffic = traffic;
    this.nodes = world.map.roads.nodes;
    this.card = el('div', 'drive', engine.uiRoot);
    this.card.hidden = true;
    this.speedText = el('span', 'drive__speed', this.card);
    this.sign = el('span', 'drive__sign', this.card);
    this.score = el('span', 'drive__points', this.card);
    this.note = el('span', 'drive__note', this.card);
    this.note.setAttribute('role', 'status');
    this.off = engine.events.on('vehicle:bump', ({ strength }) => {
      if (this.counts && strength > 4) this.fault('bump');
    });
  }

  get rank(): StringKey {
    return [...RANKS].reverse().find((r) => this.points >= r.from)!.name;
  }

  /** Points still to go to the next rank (null: there is none higher). */
  get toNext(): number | null {
    const next = RANKS.find((r) => r.from > this.points);
    return next ? next.from - this.points : null;
  }

  /** How many times each metre counts at the moment. */
  private get times(): number {
    return Math.min(BEST, 1 + Math.floor(this.streak / STREAK));
  }

  private get counts(): boolean {
    return this.player.driving?.spec.kind === 'car' && !this.free?.();
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ points: this.points }),
      apply: (data) => {
        const n = (data as { points?: unknown } | null)?.points;
        if (typeof n === 'number' && Number.isFinite(n) && n > 0) this.points = Math.floor(n);
      },
    };
  }

  update(dt: number): void {
    const car = this.player.driving;
    const show = car?.spec.kind === 'car' && !this.free?.();
    this.card.hidden = !show;
    if (!show || !car) {
      this.streak = this.metres = 0;
      this.edge = null;
      return;
    }
    if (dt <= 0) return;
    const p = car.renderPosition;
    const speed = Math.abs(car.speed);
    const kmh = speed * 3.6;
    const town = this.world.map.layout.siteAt(p.x, p.z) >= 0;
    const limit = town ? LIMIT.town : LIMIT.road;

    const last = this.edge;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.1;
      this.edge = this.findEdge(p.x, p.z, car.facing);
      this.lights(last, speed);
    }
    this.pause = Math.max(0, this.pause - dt);
    const onRoad = this.world.isRoad(p.x, p.z);
    this.wrong.speed = kmh > limit * 1.12 ? this.wrong.speed + dt : 0;
    this.wrong.road = !onRoad && speed > 3 ? this.wrong.road + dt : 0;
    this.wrong.side = onRoad && speed > 3 && this.edge && this.edge.lateral < -1 && this.edge.left > CITY.roadWidth ? this.wrong.side + dt : 0;
    if (this.wrong.speed > 1.5) this.fault('speed');
    else if (this.wrong.road > 1.2) this.fault('road');
    else if (this.wrong.side > 3) this.fault('side');

    const tidy = this.pause <= 0 && onRoad && car.speed > 2 && this.wrong.speed === 0 && this.wrong.side < 1;
    if (tidy) {
      this.streak += speed * dt;
      this.metres += speed * dt * this.times;
      if (this.metres >= METRES) {
        this.metres -= METRES;
        this.add(1);
      }
    }
    // Waiting for a red light.
    const e = this.edge;
    if (e && speed < 0.4 && e.left < 24 && e.lateral > 0 && this.praised !== e.b && this.traffic.lightFor(e.b, e.a) === 'red') {
      this.waited += dt;
      if (this.waited > 1.2) {
        this.praised = e.b;
        this.add(3);
        this.tell('driveWaited', true);
        this.engine.events.emit('drive:tidy', { kind: 'waited' });
      }
    } else this.waited = 0;

    this.noteFor -= dt;
    this.draw(Math.round(kmh), limit);
  }

  dispose(): void {
    this.off();
    this.card.remove();
  }

  private add(n: number): void {
    const before = this.points;
    this.points += n;
    if (Math.floor(this.points / 100) > Math.floor(before / 100)) {
      this.engine.events.emit('money:reward', { amount: COINS, reason: 'moneyTidy' });
      this.engine.events.emit('drive:points', { points: this.points });
      void this.engine.save.saveAll();
    }
    const now = RANKS.find((r) => r.from > before && r.from <= this.points);
    if (now) {
      this.tell(now.name, true);
      this.engine.events.emit('drive:tidy', { kind: 'rank' });
    }
  }

  private fault(kind: DriveFault): void {
    if (this.pause > 0) return;
    this.pause = 3;
    this.wrong.speed = this.wrong.road = this.wrong.side = 0;
    this.streak = this.metres = 0;
    // (Never below a hundred you already had: those coins are yours.)
    const floor = Math.floor(this.points / 100) * 100;
    if (kind !== 'side' && kind !== 'road') this.points = Math.max(floor, this.points - PENALTY);
    this.tell(FAULT[kind], false);
    this.engine.events.emit('drive:tidy', { kind });
  }

  private tell(key: StringKey, good: boolean): void {
    this.note.textContent = this.engine.i18n.t(key);
    this.card.classList.toggle('is-good', good);
    this.card.classList.toggle('is-fault', !good);
    this.noteFor = NOTE_S;
  }

  private draw(kmh: number, limit: number): void {
    const note = this.noteFor > 0;
    this.card.classList.toggle('has-note', note);
    const text = `${kmh}|${limit}|${this.points}|${this.times}`;
    if (text === this.shown) return;
    this.shown = text;
    this.speedText.innerHTML = `<b>${kmh}</b> km/u`;
    if (this.engine.i18n.lang === 'en') this.speedText.innerHTML = `<b>${kmh}</b> km/h`;
    this.sign.textContent = String(limit);
    this.score.innerHTML = `${icon('star')}<b>${this.points}</b><em>×${this.times}</em>`;
  }

  /** Drove past a red light? (From this side of the crossing to on it.) */
  private lights(last: DriveScore['edge'], speed: number): void {
    if (!last || last.left > 16) return;
    const line = CITY.roadWidth / 2;
    const now = this.edge;
    const left = now && now.a === last.a && now.b === last.b ? now.left : 0;
    if (last.left > line && left <= line && speed > 2 && last.b.junction && this.traffic.lightFor(last.b, last.a) === 'red') this.fault('red');
    if (last.left > line && left <= line) this.praised = null;
  }

  /** The piece of road you're driving along, in the direction you're going. */
  private findEdge(x: number, z: number, facing: number): DriveScore['edge'] {
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    let best: DriveScore['edge'] = null;
    let bestOff = 9;
    for (const a of this.nodes) {
      if (Math.abs(a.x - x) > 200 || Math.abs(a.z - z) > 200) continue;
      for (const id of a.neighbors) {
        const b = this.nodes[id];
        if (!b) continue;
        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const dx = (b.x - a.x) / length;
        const dz = (b.z - a.z) / length;
        if (dx * fx + dz * fz < 0.75) continue;
        const t = (x - a.x) * dx + (z - a.z) * dz;
        if (t < 0 || t > length) continue;
        const lateral = (x - a.x) * -dz + (z - a.z) * dx;
        if (Math.abs(lateral) < bestOff) {
          bestOff = Math.abs(lateral);
          best = { a, b, left: length - t, lateral };
        }
      }
    }
    return best;
  }
}
