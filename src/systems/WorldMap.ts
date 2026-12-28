import * as THREE from 'three';
import { CITY } from '../config/city';
import { PLAYER } from '../config/gameplay';
import { PLACES, type Place } from '../config/places';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import { el, iconButton } from '../ui/dom';
import { icon } from '../ui/icons';
import type { LoadingScreen } from '../ui/LoadingScreen';
import { MapBaker } from '../ui/map/MapBaker';
import { GOAL_COLORS, type MapGoal } from '../ui/map/MapGoals';
import { type MapMarker, MapView } from '../ui/map/MapView';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Interiors } from './Interiors';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;

/**
 * The island map (M, or the map button): the whole world with towns,
 * roads and the airport, the explorer's arrow, and every named place.
 * Walking near a place discovers it; discovered places can be travelled
 * to in a flash (a loading card covers the trip). The game pauses while
 * the map is open.
 */
export class WorldMap implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly loading: LoadingScreen;
  private readonly interiors: Interiors;
  /** The baked island picture (shared with the mini map). */
  readonly baker: MapBaker;
  /** Tasks and people in trouble, drawn on the map too (set by main). */
  goals: (() => MapGoal[]) | null = null;
  private readonly view: MapView;
  private readonly root: HTMLDivElement;
  private readonly travelBox: HTMLDivElement;
  private readonly travelLabel: HTMLSpanElement;
  private readonly travelButton: HTMLButtonElement;
  private readonly visited = new Set<string>(['wonder']);
  private readonly markers: MapMarker[];
  private scan = 0;
  private time = 0;

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig, loading: LoadingScreen, interiors: Interiors) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cameraRig = cameraRig;
    this.loading = loading;
    this.interiors = interiors;
    const t = engine.i18n.t.bind(engine.i18n);
    this.baker = new MapBaker(world.map);
    this.markers = PLACES.map((place) => ({ place, visited: false }));
    this.view = new MapView(this.baker, world.map.layout, world.map.roads, engine.i18n, (p) => this.pick(p), () => this.refreshMarkers());

    this.root = el('div', 'world-map', engine.uiRoot);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    const bar = el('div', 'world-map__bar', this.root);
    bar.innerHTML = `${icon('map')}<span></span><span class="spacer"></span>`;
    (bar.children[1] as HTMLElement).textContent = t('mapTitle');
    const zoom = (name: 'minus' | 'plus', label: StringKey, factor: number): void => {
      iconButton('map-btn map-btn--icon', name, t(label), false, bar).addEventListener('click', () => this.view.zoom(factor));
    };
    zoom('minus', 'churchZoomOut', 1 / 1.4);
    zoom('plus', 'churchZoomIn', 1.4);
    iconButton('map-btn', 'pin', t('youAreHere'), true, bar).addEventListener('click', () => this.centerOnPlayer());
    const close = iconButton('map-btn', 'close', t('mapClose'), true, bar);
    close.addEventListener('click', () => this.close());

    const stage = el('div', 'world-map__stage', this.root);
    stage.appendChild(this.view.canvas);
    this.travelBox = el('div', 'world-map__travel', stage);
    this.travelBox.hidden = true;
    this.travelLabel = el('span', '', this.travelBox);
    this.travelButton = el('button', 'map-btn map-btn--primary', this.travelBox);
    this.travelButton.addEventListener('click', () => {
      if (this.view.selected) void this.travel(this.view.selected);
    });

    const legend = el('div', 'world-map__legend', this.root);
    const dot = (kind: keyof typeof GOAL_COLORS): string => `<span><i style="background:${GOAL_COLORS[kind].fill};box-shadow:inset 0 0 0 2px ${GOAL_COLORS[kind].ring}"></i></span>`;
    legend.innerHTML = `<span><i style="background:#ffd23f"></i></span><span><i style="background:#f2701d"></i></span><span><i style="background:#8a94a6"></i></span>${dot('task')}${dot('help')}${dot('ask')}${dot('friend')}`;
    const labels = [t('youAreHere'), t('visited'), t('notVisited'), t('mapGoalTask'), t('mapGoalHelp'), t('mapGoalAsk'), t('mapGoalFriend')];
    legend.querySelectorAll('span').forEach((s, i) => s.append(labels[i] ?? ''));
    this.refreshMarkers();
  }

  /** Ids of the places you've visited. */
  get visitedIds(): ReadonlySet<string> {
    return this.visited;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ visited: [...this.visited] }),
      apply: (data) => {
        const list = (data as { visited?: unknown } | null)?.visited;
        if (!Array.isArray(list)) return;
        for (const id of list) if (typeof id === 'string' && PLACES.some((p) => p.id === id)) this.visited.add(id);
        this.refreshMarkers();
      },
    };
  }

  update(dt: number): void {
    const input = this.engine.input.snapshot;
    this.time += 1 / 60;
    if (this.isOpen && !this.engine.states.is('map')) this.root.hidden = true; // closed with Esc
    if (this.isOpen) {
      this.baker.step(12);
      if (input.mapPressed) this.close();
      else this.view.draw(this.refreshMarkers(), this.playerSpot(), this.time, this.goals?.() ?? []);
      return;
    }
    // Bake quietly in the background so the map is ready when it's first opened.
    if (!this.baker.done) this.baker.step(2.5);
    if (!this.engine.states.is('playing')) return;
    if (input.mapPressed) {
      this.open();
      return;
    }
    this.scan -= dt;
    if (this.scan <= 0 && !this.interiors.isInside) {
      this.scan = 0.5;
      this.discover();
    }
  }

  dispose(): void {
    this.root.remove();
  }

  open(): void {
    if (this.loading.active) return;
    this.engine.input.releasePointer();
    this.engine.states.transition('map');
    this.root.hidden = false;
    this.view.selected = null;
    this.travelBox.hidden = true;
    this.view.scale = 0.28;
    this.centerOnPlayer();
  }

  close(): void {
    this.root.hidden = true;
    if (this.engine.states.is('map')) this.engine.states.transition('playing');
  }

  private centerOnPlayer(): void {
    const p = this.playerSpot();
    this.view.cx = p.x;
    this.view.cz = p.z;
  }

  /** Where the explorer is (outside the building if indoors, the vehicle if driving). */
  playerSpot(): { x: number; z: number; facing: number } {
    const o = this.player.saveOverride;
    if (o) return { x: o.x, z: o.z, facing: o.facing };
    const v = this.player.driving;
    const p = this.world.focusPosition;
    return { x: p.x, z: p.z, facing: v ? v.facing : this.player.facing };
  }

  private refreshMarkers(): MapMarker[] {
    // (You always know the way home.)
    for (const m of this.markers) m.visited = this.visited.has(m.place.id) || m.place.kind === 'home';
    return this.markers;
  }

  private discover(): void {
    const p = this.world.focusPosition;
    for (const place of PLACES) {
      if (this.visited.has(place.id)) continue;
      if (Math.hypot(p.x - place.x, p.z - place.z) > place.radius) continue;
      this.visited.add(place.id);
      this.engine.events.emit('map:discovered', { id: place.id });
      this.engine.events.emit('ui:toast', { icon: 'map', text: 'discovered' });
    }
  }

  private pick(place: Place | null): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.travelBox.hidden = place === null;
    if (!place) return;
    const known = this.visited.has(place.id);
    this.travelLabel.textContent = t(place.name);
    const blocked = this.player.driving !== null;
    this.travelButton.disabled = !known || blocked;
    this.travelButton.innerHTML = known ? `${icon(place.icon)}${blocked ? t('getOut') : t('travelTo')}` : t('notVisited');
    this.travelButton.classList.toggle('map-btn--primary', known && !blocked);
  }

  private async travel(place: Place): Promise<void> {
    if (!this.visited.has(place.id) || this.player.driving) return;
    this.root.hidden = true;
    await this.loading.run(this.engine.i18n.t(place.name), place.icon, async () => {
      this.interiors.leaveNow();
      await this.world.preload(place.x, place.z);
      const kind = this.world.map.layout.groundAt(place.x, place.z);
      const ground = kind === 'sidewalk' || kind === 'paved' ? CITY.groundY + CITY.curbHeight : Math.max(this.world.heightAt(place.x, place.z), this.world.waterLevel);
      this.player.teleport(new THREE.Vector3(place.x, ground + CENTER_OFFSET + 0.3, place.z), this.player.facing);
      this.cameraRig.setTarget(this.player, true);
    }, 1500);
  }
}
