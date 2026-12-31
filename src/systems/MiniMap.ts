import { CITY } from '../config/city';
import { AIRPORT, THEMEPARK } from '../config/sites';
import { WORLD } from '../config/world';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import { el } from '../ui/dom';
import { drawGoalPin, GOAL_COLORS, type MapGoal, type MapGoalSource } from '../ui/map/MapGoals';
import { drawSights } from '../ui/map/MapSights';
import { CityLayout } from '../world/city/CityLayout';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { WorldMap } from './WorldMap';

/** Pixels per meter on foot, and in a car / plane / on the jetpack (more to see at speed). */
const SCALE_WALK = 0.75;
const SCALE_FAST = 0.38;
/** How far away people in trouble still get an arrow on the rim (m). */
const HELP_RANGE = 320;
/** A neighbour with a question gets a rim arrow (the nearest one, while you have no task) within this distance. */
const ASK_RANGE = 450;

/**
 * The round mini map in the bottom-right corner (compass button or O). It turns
 * with the camera, so "up" is always the way you're looking, with a little
 * N on the rim for north. It shows the streets and blocks around you, your
 * arrow in the middle, and pins for:
 * - your current task (yellow, pulsing): the golden beam's spot;
 * - people in trouble (red): 112 situations, a thief on the run, a cat on a roof;
 * - neighbours with something to ask (white).
 * Off the edge, the task (and nearby trouble) slides along the rim as an
 * arrow with the distance, so you always know which way to go. Tap the
 * mini map to open the big island map. Whether it's shown is saved.
 */
export class MiniMap implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly worldMap: WorldMap;
  private readonly sources: MapGoalSource[] = [];
  private readonly layer: HTMLDivElement;
  private readonly frame: HTMLButtonElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly offs: Array<() => void>;
  private shown = false;
  private scale = SCALE_WALK;
  private time = 0;
  private since = 1;

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig, worldMap: WorldMap) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cameraRig = cameraRig;
    this.worldMap = worldMap;
    const t = engine.i18n.t.bind(engine.i18n);
    this.layer = el('div', 'mini-map-layer', engine.uiRoot);
    this.frame = el('button', 'mini-map', this.layer);
    this.frame.setAttribute('aria-label', t('mapTitle'));
    this.frame.addEventListener('click', () => (engine.input.mapRequested = true));
    this.canvas = el('canvas', 'mini-map__canvas', this.frame);
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    this.offs = [
      engine.events.on('state:changed', ({ to }) => this.layer.classList.toggle('is-hidden', to !== 'playing')),
      engine.events.on('input:device', ({ device }) => this.layer.classList.toggle('is-touch', device === 'touch')),
    ];
    this.layer.classList.toggle('is-touch', engine.input.device === 'touch');
    this.apply();
  }

  /** A system with tasks or trouble to point at. */
  addSource(source: MapGoalSource): void {
    this.sources.push(source);
  }

  /** Everything every source knows about right now. */
  goals(): MapGoal[] {
    return this.sources.flatMap((s) => s());
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ shown: this.shown }),
      apply: (data) => {
        const d = data as { shown?: unknown } | null;
        if (typeof d?.shown === 'boolean') {
          this.shown = d.shown;
          this.apply();
        }
      },
    };
  }

  update(dt: number): void {
    if (this.engine.input.snapshot.compassPressed && this.engine.states.is('playing')) {
      this.shown = !this.shown;
      this.apply();
      void this.engine.save.saveAll();
    }
    if (!this.shown || !this.engine.states.is('playing')) return;
    this.time += dt;
    const fast = this.player.driving !== null || this.player.jetpack.equipped;
    const target = fast ? SCALE_FAST : SCALE_WALK;
    this.scale += (target - this.scale) * Math.min(1, dt * 2.5);
    // About 30 pictures a second is plenty for a little map.
    this.since += dt;
    if (this.since < 1 / 30) return;
    this.since = 0;
    this.draw();
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.layer.remove();
  }

  private apply(): void {
    this.frame.hidden = !this.shown;
    // (The other cards make room for it on a touch screen.)
    this.engine.uiRoot.classList.toggle('has-mini-map', this.shown);
    this.engine.events.emit('ui:miniMap', { shown: this.shown });
    if (this.shown) {
      this.since = 1;
      this.draw();
    }
  }

  private draw(): void {
    const c = this.canvas;
    const size = c.clientWidth;
    if (size === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    if (c.width !== px || c.height !== px) c.width = c.height = px;
    const ctx = this.ctx;
    const R = size / 2;
    const s = this.scale;
    const me = this.worldMap.playerSpot();
    const yaw = this.cameraRig.yaw;
    const view = R / s + CITY.pitch;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(R, R, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#3b7fc4';
    ctx.fillRect(0, 0, size, size);

    // World layers, turned so the camera's view points up.
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(yaw);
    ctx.scale(s, s);
    ctx.translate(-me.x, -me.z);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.worldMap.baker.canvas, -WORLD.halfSize, -WORLD.halfSize, WORLD.halfSize * 2, WORLD.halfSize * 2);
    const layout = this.world.map.layout;
    const half = (CITY.pitch - CITY.roadWidth) / 2;
    for (const b of layout.blocks) {
      if (Math.abs(b.x - me.x) > view || Math.abs(b.z - me.z) > view) continue;
      // A shade deeper than the big map, so the white streets stand out at this size.
      ctx.fillStyle = CityLayout.isGreen(b) ? '#74bd57' : b.kind === 'landmark' ? '#e3c07e' : '#bdb4a4';
      ctx.fillRect(b.x - half, b.z - half, half * 2, half * 2);
    }
    const roads = this.world.map.roads;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(CITY.roadWidth, 4 / s);
    ctx.beginPath();
    for (const st of roads.streets) {
      if (Math.max(st.ax, st.bx) < me.x - view || Math.min(st.ax, st.bx) > me.x + view) continue;
      if (Math.max(st.az, st.bz) < me.z - view || Math.min(st.az, st.bz) > me.z + view) continue;
      ctx.moveTo(st.ax, st.az);
      ctx.lineTo(st.bx, st.bz);
    }
    ctx.stroke();
    ctx.strokeStyle = '#ffcf4a';
    ctx.lineWidth = Math.max(12, 5 / s);
    for (const hw of roads.highways) {
      ctx.beginPath();
      hw.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();
    }
    drawSights(ctx, 1 / s);
    const rw = AIRPORT.runway;
    ctx.fillStyle = '#5a6068';
    ctx.fillRect(rw.x0, rw.z0, rw.x1 - rw.x0, rw.z1 - rw.z0);
    const tm = AIRPORT.terminal;
    ctx.fillStyle = '#9fc8e8';
    ctx.fillRect(tm.x0, tm.z0, tm.x1 - tm.x0, tm.z1 - tm.z0);
    const tp = THEMEPARK.zone;
    ctx.fillStyle = '#b8e08a';
    ctx.fillRect(tp.x0, tp.z0, tp.x1 - tp.x0, tp.z1 - tp.z0);
    ctx.restore();

    // Screen space: where a world point lands on the disc.
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const toDisc = (x: number, z: number): [number, number] => {
      const dx = (x - me.x) * s;
      const dz = (z - me.z) * s;
      return [R + dx * cos - dz * sin, R + dx * sin + dz * cos];
    };

    const goals = this.goals();
    const order = { game: 0, ask: 0, help: 1, friend: 2, task: 3 };
    goals.sort((a, b) => order[a.kind] - order[b.kind]);
    const hasTask = goals.some((g) => g.kind === 'task');
    let nearestAsk: MapGoal | null = null;
    let nearestAskD = ASK_RANGE;
    const rim: Array<{ g: MapGoal; d: number }> = [];
    const pin = R - 14;
    for (const g of goals) {
      const d = Math.hypot(g.x - me.x, g.z - me.z);
      const [gx, gy] = toDisc(g.x, g.z);
      if (Math.hypot(gx - R, gy - R) <= pin) {
        drawGoalPin(ctx, gx, gy, g, g.kind === 'ask' ? 10 : 12, this.time);
        continue;
      }
      if (g.kind === 'task' || g.kind === 'friend' || (g.kind === 'help' && d < HELP_RANGE)) rim.push({ g, d });
      else if (g.kind === 'ask' && !hasTask && d < nearestAskD) {
        nearestAsk = g;
        nearestAskD = d;
      }
    }
    if (nearestAsk) rim.unshift({ g: nearestAsk, d: nearestAskD });
    for (const { g, d } of rim) this.drawRimArrow(toDisc(g.x, g.z), g, d, R);

    // North on the rim.
    const nx = R + sin * (R - 11);
    const ny = R - cos * (R - 11);
    ctx.fillStyle = '#1d2a44';
    ctx.beginPath();
    ctx.arc(nx, ny, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 12px system-ui, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.engine.i18n.t('miniMapNorth'), nx, ny + 0.5);

    // You, in the middle, pointing where you face.
    const a = Math.atan2(Math.cos(me.facing), Math.sin(me.facing)) + yaw;
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(a);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#1d2a44';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }

  /** A goal beyond the edge: a pin on the rim with a point toward it, and how far it is. */
  private drawRimArrow([gx, gy]: [number, number], g: MapGoal, d: number, R: number): void {
    const ctx = this.ctx;
    const ang = Math.atan2(gy - R, gx - R);
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const r = R - 22;
    const x = R + ux * r;
    const y = R + uy * r;
    const c = GOAL_COLORS[g.kind];
    // The point, sticking out toward the goal.
    ctx.fillStyle = c.fill;
    ctx.strokeStyle = c.ring;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + ux * 19, y + uy * 19);
    ctx.lineTo(x - uy * 9, y + ux * 9);
    ctx.lineTo(x + uy * 9, y - ux * 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawGoalPin(ctx, x, y, g, g.kind === 'ask' ? 11 : 13, this.time);
    // Distance, on the inside of the pin.
    const label = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`;
    const lx = x - ux * 30;
    const ly = y - uy * 26;
    ctx.font = '800 11px system-ui, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20,30,50,0.85)';
    ctx.strokeText(label, lx, ly);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, lx, ly);
  }
}
