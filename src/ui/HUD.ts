import { SLED } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import type { InputDevice } from '../core/Input';
import type { PromptEntry } from '../core/Prompts';
import { snowCover } from '../render/SnowCover';
import { el, iconButton, notices } from './dom';
import { icon, type IconName } from './icons';
import { keyRows, renderKeys } from './KeyList';

interface Tool {
  icon: IconName;
  label: StringKey;
  /** The key that does the same. */
  key: string;
  run: () => void;
}

/** The first few keys stay up this long; after that only the "keys" button remains. */
const FIRST_KEYS_S = 20;

/**
 * Everything that sits on the screen while you play: one bar with buttons
 * (top left), the time, weather and coins (top right), the keys (bottom
 * left; H opens them all), the action prompt, short messages and the little
 * bars for energy, jetpack fuel and the car. On a narrow screen the bar shows
 * the four most used buttons and keeps the rest behind "more".
 */
export class HUD implements GameSystem {
  private readonly engine: Engine;
  private readonly root: HTMLDivElement;
  private readonly keys: HTMLDivElement;
  private readonly keysButton: HTMLButtonElement;
  private readonly toast: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly wallet: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly jetButton: HTMLButtonElement;
  private readonly sledButton: HTMLButtonElement;
  private toastTimer = 0;
  private current: PromptEntry | null = null;
  private readonly stamina: HTMLDivElement;
  private readonly staminaFill: HTMLDivElement;
  /** Where the energy value comes from (set by main once the explorer exists). */
  /** Snow under your feet, whatever the weather (high in the mountains). */
  snowy: () => boolean = () => false;
  energy: (() => { value: number; tired: boolean }) | null = null;
  private readonly fuelBar: HTMLDivElement;
  private readonly fuelFill: HTMLDivElement;
  /** Jetpack fuel (null while the jetpack is off). */
  fuel: (() => number | null) | null = null;
  private readonly carBar: HTMLDivElement;
  private readonly carFill: HTMLDivElement;
  /** Health of the car being driven (null when not driving a car). */
  carHealth: (() => number | null) | null = null;
  private readonly cleanups: Array<() => void> = [];
  /** Which keys are listed: the first few (at the start), none, or all of them (H). */
  private listed: 'first' | 'none' | 'all' = 'first';
  private shownFor = 0;

  constructor(engine: Engine) {
    this.engine = engine;
    const t = engine.i18n.t.bind(engine.i18n);
    const input = engine.input;
    this.root = el('div', 'hud', engine.uiRoot);

    const bar = el('div', 'toolbar', this.root);
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', t('buttons'));
    const group = (extra: boolean, tools: Tool[]): HTMLButtonElement[] => {
      const box = el('div', `toolbar__group${extra ? ' is-extra' : ''}`, bar);
      return tools.map((tool) => {
        const b = iconButton('tool', tool.icon, t(tool.label), false, box);
        b.title = `${t(tool.label)} (${tool.key})`;
        el('span', 'tool__key', b).textContent = tool.key;
        b.addEventListener('click', () => {
          tool.run();
          // Give the keyboard back to the game (Space would press the button again).
          b.blur();
        });
        return b;
      });
    };
    group(false, [
      { icon: 'pause', label: 'pause', key: 'P', run: () => engine.events.emit('ui:pauseToggle', {}) },
      { icon: 'map', label: 'map', key: 'M', run: () => (input.mapRequested = true) },
      { icon: 'backpack', label: 'backpack', key: 'I', run: () => (input.backpackRequested = true) },
      { icon: 'phone', label: 'phone', key: 'F', run: () => (input.phoneRequested = true) },
    ]);
    const [compass, eye] = group(true, [
      { icon: 'compass', label: 'miniMap', key: 'O', run: () => (input.compassRequested = true) },
      { icon: 'look', label: 'firstPerson', key: 'C', run: () => (input.cameraRequested = true) },
    ]) as [HTMLButtonElement, HTMLButtonElement];
    const [, , jet, sled] = group(true, [
      { icon: 'wave', label: 'wave', key: 'Q', run: () => (input.waveRequested = true) },
      { icon: 'dance', label: 'dance', key: 'B', run: () => (input.danceRequested = true) },
      { icon: 'jetpack', label: 'jetpack', key: 'J', run: () => (input.jetpackRequested = true) },
      { icon: 'sled', label: 'sledShort', key: 'slee', run: () => (input.sledRequested = true) },
    ]) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    this.jetButton = jet;
    this.sledButton = sled;
    sled.hidden = true;
    for (const b of [compass, eye, jet, sled]) b.setAttribute('aria-pressed', 'false');
    const more = iconButton('tool tool--more', 'more', t('moreButtons'), false, bar);
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      const open = bar.classList.toggle('is-open');
      more.setAttribute('aria-expanded', String(open));
    });

    // Web powers on touch screens: hold the web to swing, tap the star for a trick (shown while the powers are on).
    const web = iconButton('round-btn hud__web', 'web', t('webSwing'), false, this.root);
    web.hidden = true;
    const hold = (on: boolean) => (e: Event): void => {
      e.preventDefault();
      input.webTouch = on;
    };
    web.addEventListener('pointerdown', hold(true));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) web.addEventListener(ev, hold(false));
    const trick = iconButton('round-btn hud__trick', 'star', t('webTrick'), false, this.root);
    trick.hidden = true;
    trick.addEventListener('click', () => (input.trickRequested = true));
    // The star also does lightsaber tricks while the saber is on.
    let heroOn = false;
    let saberOn = false;

    // Energy bar (shows while you're using up or getting back your puff).
    this.stamina = el('div', 'stamina', this.root);
    this.stamina.setAttribute('aria-label', t('stamina'));
    this.staminaFill = el('div', 'stamina__fill', this.stamina);
    this.stamina.insertAdjacentHTML('beforeend', icon('run'));
    // Jetpack fuel gauge (just above the energy bar, while the jetpack is on).
    this.fuelBar = el('div', 'stamina stamina--fuel', this.root);
    this.fuelBar.setAttribute('aria-label', t('jetpack'));
    this.fuelFill = el('div', 'stamina__fill', this.fuelBar);
    this.fuelBar.insertAdjacentHTML('beforeend', icon('jetpack'));
    // Car health (while driving): green, orange, red.
    this.carBar = el('div', 'stamina stamina--car', this.root);
    this.carBar.setAttribute('aria-label', t('carHealth'));
    this.carFill = el('div', 'stamina__fill', this.carBar);
    this.carBar.insertAdjacentHTML('beforeend', icon('car'));

    this.keys = el('div', 'keys', this.root);
    this.keysButton = iconButton('keys-btn', 'keyboard', t('allKeys'), true, this.root);
    this.keysButton.insertAdjacentHTML('beforeend', '<kbd>H</kbd>');
    this.keysButton.addEventListener('click', () => {
      this.list('all');
      this.keysButton.blur();
    });

    this.toast = el('div', 'toast', notices(engine.uiRoot));
    this.toast.setAttribute('role', 'status');

    // "E Get in" prompt near vehicles (bottom center).
    this.prompt = el('div', 'action-prompt', this.root);
    this.prompt.hidden = true;

    // Time, weather and coins (top right); "+5" / "−3" pops up when the coins change.
    const info = el('div', 'hud__info', this.root);
    this.status = el('div', 'hud__status', info);
    this.status.setAttribute('aria-live', 'off');
    this.wallet = el('div', 'hud__wallet', info);
    this.wallet.setAttribute('aria-label', t('moneyWallet'));
    this.wallet.innerHTML = `${icon('coin')}<b>0</b>`;

    this.cleanups.push(
      engine.events.on('hero:powers', ({ on }) => {
        heroOn = on;
        web.hidden = !on;
        engine.uiRoot.classList.toggle('has-web', on);
        trick.hidden = !heroOn && !saberOn;
      }),
      engine.events.on('saber:toggle', ({ on }) => {
        saberOn = on;
        trick.hidden = !heroOn && !saberOn;
      }),
      engine.events.on('ui:miniMap', ({ shown }) => compass.setAttribute('aria-pressed', String(shown))),
      engine.events.on('camera:mode', ({ firstPerson }) => eye.setAttribute('aria-pressed', String(firstPerson))),
      engine.events.on('player:sled', ({ on }) => sled.setAttribute('aria-pressed', String(on))),
      engine.events.on('graphics:quality', ({ quality }) => this.showToast('picture', `${t('graphics')}: ${t(`quality_${quality}` as StringKey)}`)),
      engine.events.on('ui:toast', ({ icon: name, text }) => this.showToast(name, t(text))),
      engine.events.on('action:prompt', ({ prompt }) => {
        this.current = prompt;
        this.renderPrompt();
      }),
      engine.events.on('atmosphere:status', ({ clock, weather, night, cycle, snow }) => {
        const weatherIcon: IconName = snow && weather === 'rain' ? 'snow' : weather === 'clear' ? (night ? 'moon' : 'sun') : (weather as IconName);
        this.status.innerHTML = `${icon(weatherIcon)}<span class="${cycle ? '' : 'is-paused'}">${clock}</span>`;
      }),
      engine.events.on('input:device', ({ device }) => this.deviceChanged(device)),
      engine.events.on('money:changed', ({ wallet, delta }) => {
        (this.wallet.querySelector('b') as HTMLElement).textContent = `${wallet}`;
        if (delta === 0) return;
        const pop = el('span', `hud__pop ${delta > 0 ? 'is-in' : 'is-out'}`, this.wallet);
        pop.textContent = delta > 0 ? `+${delta}` : `−${-delta}`;
        window.setTimeout(() => pop.remove(), 1400);
      }),
      engine.events.on('money:short', () => this.showToast('coin', t('moneyShort'))),
      engine.events.on('state:changed', ({ to }) => {
        this.root.classList.toggle('is-hidden', to !== 'playing');
        this.toast.classList.toggle('is-hidden', to !== 'playing');
      }),
    );
    this.deviceChanged(input.device);
  }

  /** The one action prompt that matters right now (see core/Prompts). */
  private renderPrompt(): void {
    const engine = this.engine;
    const p = this.current;
    this.prompt.hidden = p === null || (engine.input.device === 'touch' && !p.hint);
    if (!p) return;
    const key = engine.input.device === 'gamepad' ? 'Y' : 'E';
    this.prompt.innerHTML = `${p.hint ? icon(p.icon) : `<kbd>${key}</kbd>`}<span></span>`;
    const span = this.prompt.querySelector('span');
    if (span) span.textContent = p.text;
  }

  private showToast(name: IconName, text: string): void {
    this.toast.innerHTML = `${icon(name)}<span></span>`;
    const span = this.toast.querySelector('span');
    if (span) span.textContent = text;
    this.toast.classList.add('is-visible');
    window.clearTimeout(this.toastTimer);
    // Longer messages stay a little longer.
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('is-visible'), 1600 + text.length * 35);
  }

  update(dt: number): void {
    if (this.engine.input.snapshot.hintsPressed) this.list(this.listed === 'all' ? 'none' : 'all');
    this.shownFor += dt;
    if (this.listed === 'first' && this.shownFor > FIRST_KEYS_S) this.list('none');
    const e = this.energy?.();
    if (e) {
      this.stamina.classList.toggle('is-visible', e.value < 0.98 || e.tired);
      this.stamina.classList.toggle('is-tired', e.tired);
      this.staminaFill.style.width = `${Math.round(e.value * 100)}%`;
    }
    const fuel = this.fuel?.() ?? null;
    this.fuelBar.classList.toggle('is-visible', fuel !== null);
    this.fuelBar.classList.toggle('is-tired', fuel !== null && fuel < 0.2);
    if (fuel !== null) this.fuelFill.style.width = `${Math.round(fuel * 100)}%`;
    this.jetButton.setAttribute('aria-pressed', String(fuel !== null));
    this.sledButton.hidden = snowCover.value < SLED.minSnow && !this.snowy() && this.sledButton.getAttribute('aria-pressed') !== 'true';
    const car = this.carHealth?.() ?? null;
    this.carBar.classList.toggle('is-visible', car !== null);
    if (car !== null) {
      this.carFill.style.width = `${Math.max(3, Math.round(car * 100))}%`;
      this.carBar.classList.toggle('is-worn', car <= 0.6 && car > 0.35);
      this.carBar.classList.toggle('is-tired', car <= 0.35);
    }
  }

  dispose(): void {
    this.cleanups.forEach((off) => off());
    this.root.remove();
    this.toast.remove();
  }

  private deviceChanged(device: InputDevice): void {
    this.root.classList.toggle('is-touch', device === 'touch');
    this.root.classList.toggle('is-keyboard', device === 'keyboard');
    this.renderKeyList();
    this.renderPrompt();
  }

  private list(what: 'first' | 'none' | 'all'): void {
    this.listed = what;
    this.renderKeyList();
  }

  private renderKeyList(): void {
    const device = this.engine.input.device;
    const rows = this.listed === 'none' ? [] : keyRows(device, this.listed === 'all');
    this.keys.hidden = rows.length === 0;
    this.keys.classList.toggle('keys--all', this.listed === 'all');
    this.keysButton.hidden = device !== 'keyboard' || rows.length > 0;
    renderKeys(this.keys, rows, this.engine.i18n);
  }
}
