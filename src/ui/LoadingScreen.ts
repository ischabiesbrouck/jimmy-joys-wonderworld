import * as THREE from 'three';
import type { Engine } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { el } from './dom';
import { type IconName, icon } from './icons';

const TIPS: StringKey[] = [
  'tipMap', 'tipGlide', 'tipBus', 'tipWave', 'tipBuildings', 'tipDayNight',
  'tipThemePark', 'tipLibrary', 'tipDance', 'tipMoney', 'tipPortals', 'tipHome', 'tipWeb', 'tipSled',
];
/** How long the iris takes to close (or open). */
const IRIS_MS = 480;

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

/**
 * A friendly full-screen "getting there" card for going into buildings and
 * travelling on the map. A circle closes in on the explorer (like the end of
 * a cartoon), the card shows the place, how far along we are and a tip, then
 * the circle opens again around the explorer in the new place. The game is held still
 * while it shows, so nothing happens unseen.
 */
export class LoadingScreen {
  /** Where the explorer is (world), so the circle closes and opens on them. */
  focus: (() => THREE.Vector3) | null = null;
  private readonly engine: Engine;
  private readonly root: HTMLDivElement;
  private readonly iconHolder: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly tip: HTMLParagraphElement;
  private busy = false;
  private tipIndex = Math.floor(Math.random() * TIPS.length);
  private readonly v = new THREE.Vector3();

  constructor(engine: Engine) {
    this.engine = engine;
    this.root = el('div', 'transit-screen', engine.uiRoot);
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    const card = el('div', 'transit-screen__card', this.root);
    this.iconHolder = el('div', 'transit-screen__icon', card);
    this.title = el('div', 'transit-screen__title', card);
    const track = el('div', 'transit-screen__track', card);
    this.bar = el('div', 'transit-screen__bar', track);
    this.tip = el('p', 'transit-screen__tip', card);
  }

  get active(): boolean {
    return this.busy;
  }

  /** Center the circle on the explorer's spot on screen (or the middle). */
  private aim(): void {
    let x = 50;
    let y = 55;
    const p = this.focus?.();
    if (p) {
      this.v.copy(p).project(this.engine.camera);
      if (this.v.z < 1 && Math.abs(this.v.x) < 1.2 && Math.abs(this.v.y) < 1.2) {
        x = (this.v.x * 0.5 + 0.5) * 100;
        y = (-this.v.y * 0.5 + 0.5) * 100;
      }
    }
    this.root.style.setProperty('--ix', `${x.toFixed(1)}%`);
    this.root.style.setProperty('--iy', `${y.toFixed(1)}%`);
  }

  private progress(p: number, ms: number): void {
    const ease = `${ms}ms cubic-bezier(.3,.7,.4,1)`;
    this.bar.style.transition = ms > 0 ? `width ${ease}` : 'none';
    this.bar.style.width = `${p}%`;
  }

  /**
   * Show the card, run `work` once the screen is fully covered, keep it up
   * for at least `minMs`, then open back into the game.
   */
  async run(title: string, iconName: IconName, work: () => Promise<void> | void, minMs = 1300): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const engine = this.engine;
    const t = engine.i18n.t.bind(engine.i18n);
    this.iconHolder.innerHTML = icon(iconName);
    this.title.textContent = title;
    this.tip.textContent = t(TIPS[this.tipIndex++ % TIPS.length] ?? 'tipMap');
    this.progress(0, 0);
    this.aim();
    this.root.hidden = false;
    this.root.classList.remove('is-visible', 'is-card');
    void this.root.offsetWidth;
    this.root.classList.add('is-visible');
    engine.input.releasePointer();
    const wasPlaying = engine.states.is('playing');
    engine.states.transition('loading');
    const started = performance.now();
    await wait(IRIS_MS);
    this.root.classList.add('is-card');
    this.progress(92, minMs);
    try {
      await work();
    } catch (err) {
      console.error('[LoadingScreen] work failed', err);
    }
    const left = minMs - (performance.now() - started);
    if (left > 0) await wait(left);
    this.progress(100, 200);
    await wait(240);
    if (wasPlaying || engine.states.is('loading')) engine.states.transition('playing');
    // Let one frame draw the new place, then open the circle around the explorer there.
    await wait(50);
    this.aim();
    this.root.classList.remove('is-card');
    await wait(160);
    this.root.classList.remove('is-visible');
    await wait(IRIS_MS);
    this.root.hidden = true;
    this.busy = false;
  }

  dispose(): void {
    this.root.remove();
  }
}
