import { CITY } from '../../config/city';
import type { Place } from '../../config/places';
import { AIRPORT, THEMEPARK } from '../../config/sites';
import { WORLD } from '../../config/world';
import type { I18n } from '../../core/I18n';
import { CityLayout } from '../../world/city/CityLayout';
import type { RoadNetwork } from '../../world/roads/RoadNetwork';
import type { MapBaker } from './MapBaker';
import { drawGoalPin, type MapGoal } from './MapGoals';
import { drawSights } from './MapSights';

export interface MapMarker {
  place: Place;
  visited: boolean;
}

const MIN_SCALE = 0.06;
const MAX_SCALE = 2.5;

/**
 * Draws the island map on a 2D canvas: the baked terrain, town blocks,
 * streets, highways and the airport, then place markers (bright when
 * visited, faded when not) and the explorer's arrow. Drag to pan, wheel or
 * buttons to zoom, click a marker to pick it.
 */
export class MapView {
  readonly canvas = document.createElement('canvas');
  /** Map center (world meters) and zoom (pixels per meter). */
  cx = 0;
  cz = 0;
  scale = 0.25;
  selected: Place | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly baker: MapBaker;
  private readonly layout: CityLayout;
  private readonly roads: RoadNetwork;
  private readonly i18n: I18n;
  private dragging = false;
  private moved = 0;
  private last = { x: 0, y: 0 };

  constructor(baker: MapBaker, layout: CityLayout, roads: RoadNetwork, i18n: I18n, onPick: (place: Place | null) => void, markers: () => MapMarker[]) {
    this.baker = baker;
    this.layout = layout;
    this.roads = roads;
    this.i18n = i18n;
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.moved = 0;
      this.last = { x: e.clientX, y: e.clientY };
      c.setPointerCapture(e.pointerId);
      c.parentElement?.classList.add('is-dragging');
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.last.x;
      const dy = e.clientY - this.last.y;
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.cx -= dx / this.scale;
      this.cz -= dy / this.scale;
      this.last = { x: e.clientX, y: e.clientY };
    });
    c.addEventListener('pointerup', (e) => {
      this.dragging = false;
      c.parentElement?.classList.remove('is-dragging');
      if (this.moved > 8) return;
      // A tap: pick the nearest marker under the finger.
      const rect = c.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      let best: Place | null = null;
      let bestD = 30;
      for (const m of markers()) {
        const [px, py] = this.toScreen(m.place.x, m.place.z, rect.width, rect.height);
        const d = Math.hypot(px - sx, py - sy);
        if (d < bestD) {
          bestD = d;
          best = m.place;
        }
      }
      this.selected = best;
      onPick(best);
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2);
    }, { passive: false });
  }

  zoom(factor: number): void {
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
  }

  private toScreen(x: number, z: number, w: number, h: number): [number, number] {
    return [w / 2 + (x - this.cx) * this.scale, h / 2 + (z - this.cz) * this.scale];
  }

  draw(markers: MapMarker[], player: { x: number; z: number; facing: number }, time: number, goals: MapGoal[] = []): void {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#3b7fc4';
    ctx.fillRect(0, 0, w, h);

    // World-space layers.
    const s = this.scale;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (w / 2 - this.cx * s), dpr * (h / 2 - this.cz * s));
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.baker.canvas, -WORLD.halfSize, -WORLD.halfSize, WORLD.halfSize * 2, WORLD.halfSize * 2);
    const half = (CITY.pitch - CITY.roadWidth) / 2;
    for (const b of this.layout.blocks) {
      ctx.fillStyle = CityLayout.isGreen(b) ? '#8fcf6f' : b.kind === 'landmark' ? '#f2d9a8' : '#d9d4ca';
      ctx.fillRect(b.x - half, b.z - half, half * 2, half * 2);
    }
    const px = 1 / s;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(CITY.roadWidth, 2.5 * px);
    ctx.beginPath();
    for (const st of this.roads.streets) {
      ctx.moveTo(st.ax, st.az);
      ctx.lineTo(st.bx, st.bz);
    }
    ctx.stroke();
    ctx.strokeStyle = '#ffcf4a';
    ctx.lineWidth = Math.max(12, 4 * px);
    for (const hw of this.roads.highways) {
      ctx.beginPath();
      hw.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();
    }
    drawSights(ctx, px);
    const r = AIRPORT.runway;
    ctx.fillStyle = '#5a6068';
    ctx.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
    const t = AIRPORT.terminal;
    ctx.fillStyle = '#9fc8e8';
    ctx.fillRect(t.x0, t.z0, t.x1 - t.x0, t.z1 - t.z0);
    // The theme park: a green field with its coaster loop drawn in red.
    const tp = THEMEPARK.zone;
    ctx.fillStyle = '#b8e08a';
    ctx.fillRect(tp.x0, tp.z0, tp.x1 - tp.x0, tp.z1 - tp.z0);
    ctx.strokeStyle = '#d8322a';
    ctx.lineWidth = Math.max(3, 2 * px);
    ctx.beginPath();
    ctx.ellipse((tp.x0 + tp.x1) / 2 - 20, tp.z0 + 55, 95, 35, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Screen-space: markers, labels, the explorer.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const m of markers) {
      const [mx, my] = this.toScreen(m.place.x, m.place.z, w, h);
      if (mx < -40 || my < -40 || mx > w + 40 || my > h + 40) continue;
      const home = m.place.kind === 'home';
      const big = m.place.kind === 'town' || home;
      const sel = this.selected === m.place;
      const rad = (home ? 15 : big ? 13 : 11) + (sel ? 4 : 0);
      ctx.globalAlpha = m.visited ? 1 : 0.55;
      // Home glows gold (with a soft pulse); towns orange, places blue.
      if (home) {
        ctx.fillStyle = 'rgba(255,210,63,0.35)';
        ctx.beginPath();
        ctx.arc(mx, my, rad + 6 + Math.sin(time * 3) * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = home ? '#ffd23f' : m.visited ? (big ? '#f2701d' : '#2f6fd6') : '#8a94a6';
      ctx.strokeStyle = home ? '#c8463c' : '#ffffff';
      ctx.lineWidth = sel ? 4 : 3;
      ctx.beginPath();
      ctx.arc(mx, my, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // The place's own little picture.
      if (m.place.emoji) {
        ctx.textBaseline = 'middle';
        ctx.font = `${Math.round(rad * 1.25)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
        ctx.fillText(m.place.emoji, mx, my + 1);
        ctx.textBaseline = 'bottom';
      }
      if (big || s > 0.35 || sel) {
        ctx.font = `800 ${big ? 17 : 14}px system-ui, "Segoe UI", sans-serif`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(20,30,50,0.85)';
        const label = this.i18n.t(m.place.name);
        ctx.strokeText(label, mx, my - rad - 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, mx, my - rad - 3);
      }
    }
    ctx.globalAlpha = 1;
    // Tasks and people who need you (the task on top).
    const order = { game: 0, ask: 0, help: 1, friend: 2, task: 3 };
    for (const g of [...goals].sort((a, b) => order[a.kind] - order[b.kind])) {
      const [gx, gy] = this.toScreen(g.x, g.z, w, h);
      if (gx < -20 || gy < -20 || gx > w + 20 || gy > h + 20) continue;
      drawGoalPin(ctx, gx, gy, g, g.kind === 'ask' ? 10 : 13, time);
    }
    const [ex, ey] = this.toScreen(player.x, player.z, w, h);
    const pulse = 16 + Math.sin(time * 4) * 3;
    ctx.fillStyle = 'rgba(255,210,63,0.35)';
    ctx.beginPath();
    ctx.arc(ex, ey, pulse, 0, Math.PI * 2);
    ctx.fill();
    // Arrow along the facing (yaw 0 = +Z = down on the map).
    const a = Math.atan2(Math.cos(player.facing), Math.sin(player.facing));
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(a);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#1d2a44';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-9, -9);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
