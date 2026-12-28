import * as THREE from 'three';
import { CAMERA, PHYSICS } from '../config/gameplay';
import { Graphics, QUALITIES, type Quality } from '../render/Graphics';
import { listen } from '../ui/dom';
import { AssetRegistry } from './AssetRegistry';
import { EventBus } from './EventBus';
import { I18n } from './I18n';
import { Input, type InputSnapshot } from './Input';
import { Physics } from './Physics';
import { Prompts } from './Prompts';
import { SaveSystem } from './SaveSystem';
import { StateMachine } from './StateMachine';

/**
 * Anything the engine ticks. Call order per rendered frame:
 *   frameStart (once) → fixedUpdate (0..n times at 60 Hz) → update (once, with interpolation alpha).
 * While paused only `update` runs, with dt = 0.
 */
export interface GameSystem {
  frameStart?(dt: number): void;
  fixedUpdate?(dt: number): void;
  update?(dt: number, alpha: number): void;
  dispose?(): void;
}

export type EngineState = 'loading' | 'playing' | 'paused' | 'map';

/** Esc can fire both pointer-lock loss and a keydown; ignore toggles closer together than this. */
const PAUSE_DEBOUNCE_MS = 250;

/**
 * Owns every long-lived service (renderer, physics, input, save, assets, events).
 * This is the only place global game state lives; systems get it by reference.
 */
export class Engine {
  readonly events = new EventBus();
  /** The shared "E …" action prompt (vehicles, rides, doors, benches). */
  readonly prompts = new Prompts(this.events);
  readonly assets = new AssetRegistry();
  readonly i18n = new I18n();
  readonly scene = new THREE.Scene();
  /** Dev-only status lines shown by the HUD overlay (name → text provider). */
  readonly debug = new Map<string, () => string>();
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly graphics: Graphics;
  readonly physics: Physics;
  readonly input: Input;
  readonly save: SaveSystem;
  readonly states: StateMachine<EngineState, Engine>;
  readonly uiRoot: HTMLElement;

  private readonly container: HTMLElement;
  private readonly systems: GameSystem[] = [];
  private readonly cleanups: Array<() => void> = [];
  /** The city goes on behind the menu (the title screen), without anyone at the controls. */
  liveMenu = false;
  /** What was pressed this frame while the menu is open (the game itself sees nothing of it). */
  menuInput: InputSnapshot | null = null;
  /** Real seconds since the last frame, also while the game stands still. */
  frameTime = 0;
  /** Esc in the menu: go back one page (true), or leave the menu (false). */
  onBack: (() => boolean) | null = null;
  private accumulator = 0;
  private lastTime = 0;
  private rafId = 0;
  private lastPauseChange = -Infinity;

  static async create(container: HTMLElement, uiRoot: HTMLElement): Promise<Engine> {
    const physics = await Physics.create(PHYSICS.gravity, PHYSICS.fixedDt);
    const engine = new Engine(container, uiRoot, physics);
    await engine.save.init();
    return engine;
  }

  private constructor(container: HTMLElement, uiRoot: HTMLElement, physics: Physics) {
    this.container = container;
    this.uiRoot = uiRoot;
    this.physics = physics;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.domElement.tabIndex = 0;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
    // Tablets start on the light preset, desktops on medium (60 FPS target on integrated GPUs);
    // "high" (ambient occlusion) is one press of G away. The governor steps down if frames get slow.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.graphics = new Graphics(this.renderer, this.scene, this.camera, touch ? 'low' : 'medium');

    this.input = new Input(this.renderer.domElement, uiRoot, this.events, this.i18n);
    this.save = new SaveSystem(this.events);
    this.states = new StateMachine<EngineState, Engine>(
      this,
      {
        loading: {},
        playing: {},
        paused: { enter: (engine) => engine.input.releasePointer() },
        map: { enter: (engine) => engine.input.releasePointer() },
      },
      (from, to) => this.events.emit('state:changed', { from, to }),
    );
    this.states.transition('loading');

    this.cleanups.push(
      this.events.on('ui:pauseToggle', () => this.togglePause()),
      listen(window, 'resize', () => this.resize()),
      // Pressing Esc releases pointer lock before we see the key: treat that as "pause".
      listen(document, 'pointerlockchange', () => {
        if (!document.pointerLockElement && this.states.is('playing')) this.setPaused(true);
      }),
      listen(document, 'visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          if (this.states.is('playing')) this.setPaused(true);
          void this.save.saveAll();
        }
      }),
    );
    this.resize();
  }

  get isPlaying(): boolean {
    return this.states.is('playing');
  }

  addSystem(system: GameSystem): void {
    this.systems.push(system);
  }

  removeSystem(system: GameSystem): void {
    const index = this.systems.indexOf(system);
    if (index >= 0) this.systems.splice(index, 1);
  }

  start(): void {
    this.states.transition('playing');
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  togglePause(): void {
    if (this.states.is('loading')) return;
    // Esc on the map just closes the map (the map system notices and hides itself).
    if (this.states.is('map')) {
      this.states.transition('playing');
      return;
    }
    if (this.states.is('paused') && this.onBack?.()) return;
    this.setPaused(this.states.is('playing'));
  }

  setPaused(paused: boolean): void {
    const now = performance.now();
    if (now - this.lastPauseChange < PAUSE_DEBOUNCE_MS) return;
    const target: EngineState = paused ? 'paused' : 'playing';
    if (this.states.is(target) || this.states.is('loading')) return;
    this.lastPauseChange = now;
    this.states.transition(target);
    if (paused) return;
    this.accumulator = 0;
    this.liveMenu = false;
  }

  /** Keep the sky around the camera and the sun's shadow frustum on what the player sees. */
  followLight(focus: THREE.Vector3): void {
    this.graphics.follow(focus);
  }

  /** Cycle graphics quality (player's choice; disables automatic adjustment). */
  cycleQuality(): Quality {
    const next = QUALITIES[(QUALITIES.indexOf(this.graphics.quality) + 1) % QUALITIES.length] ?? 'high';
    this.graphics.setQuality(next, true);
    this.events.emit('graphics:quality', { quality: next, automatic: false });
    return next;
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    for (const system of [...this.systems].reverse()) system.dispose?.();
    this.systems.length = 0;
    this.cleanups.forEach((off) => off());
    this.input.dispose();
    this.save.dispose();
    this.assets.dispose();
    this.physics.dispose();
    this.events.clear();
    this.graphics.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Main loop: fixed 60 Hz simulation, variable-rate interpolated rendering. */
  private readonly frame = (now: number): void => {
    this.rafId = requestAnimationFrame(this.frame);
    // Clamp long frames (tab switches, breakpoints) so the world never "jumps".
    // (Never negative: timestamps from different clocks can arrive out of order.)
    const dt = Math.max(0, Math.min((now - this.lastTime) / 1000, 0.1));
    this.lastTime = now;
    this.frameTime = dt;

    this.input.poll(dt);
    if (this.input.snapshot.pausePressed) this.togglePause();
    if (this.input.snapshot.graphicsPressed) this.cycleQuality();
    const lowered = this.graphics.adapt(dt);
    if (lowered) this.events.emit('graphics:quality', { quality: lowered, automatic: true });

    let alpha = 1;
    const paused = this.states.is('paused');
    this.menuInput = paused ? this.input.takeForMenu() : null;
    const playing = this.states.is('playing') || (paused && this.liveMenu);
    if (playing) {
      for (const system of this.systems) system.frameStart?.(dt);
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= PHYSICS.fixedDt && steps < PHYSICS.maxSubSteps) {
        for (const system of this.systems) system.fixedUpdate?.(PHYSICS.fixedDt);
        this.physics.step();
        this.accumulator -= PHYSICS.fixedDt;
        steps++;
      }
      // Too slow to keep up: drop the backlog instead of spiralling.
      if (steps === PHYSICS.maxSubSteps) this.accumulator = Math.min(this.accumulator, PHYSICS.fixedDt);
      alpha = this.accumulator / PHYSICS.fixedDt;
      this.save.tick(dt);
    }

    this.states.update(dt);
    for (const system of this.systems) system.update?.(playing ? dt : 0, alpha);
    this.graphics.render();
  };

  private resize(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.graphics.setSize(width, height);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }
}
