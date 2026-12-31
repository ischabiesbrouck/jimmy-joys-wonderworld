import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { FIGURES } from '../entities/AvatarFigures';
import type { Player } from '../entities/Player';
import { OUTFITS, type OutfitId } from '../entities/Wardrobe';
import { FigurePortraits } from '../render/FigurePortraits';
import { QUALITIES } from '../render/Graphics';
import type { FreeArea, MenuStage } from '../systems/MenuStage';
import type { Quests } from '../systems/Quests';
import type { Story } from '../systems/Story';
import { el, listen } from './dom';
import { icon, type IconName } from './icons';
import { keyGroups, renderKeys } from './KeyList';
import { meter } from './Meter';

type PageId = 'main' | 'story' | 'figure' | 'together' | 'quests' | 'settings' | 'keys';

interface Page {
  root: HTMLElement;
  /** What scrolls when there is nothing else to choose. */
  scroll?: HTMLElement;
  /** Fill in what may have changed since last time. */
  refresh?: () => void;
}

/** Holding a direction: the first step at once, the next after a moment, then a steady pace (s). */
const REPEAT = { first: 0.38, next: 0.12 };

/** The closest choice in a direction, for pages laid out in rows and columns. */
function nearest(from: HTMLElement, stops: readonly HTMLElement[], x: number, y: number): HTMLElement | null {
  const mid = (e: HTMLElement): { x: number; y: number } => {
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };
  const a = mid(from);
  let best: HTMLElement | null = null;
  let score = Infinity;
  for (const s of stops) {
    if (s === from) continue;
    const b = mid(s);
    const along = y ? (b.y - a.y) * y : (b.x - a.x) * x;
    const across = Math.abs(y ? b.x - a.x : b.y - a.y);
    // (In a row, stay in the row.)
    if (along < 4 || (!y && across > 12)) continue;
    const d = along + across * 0.4;
    if (d < score) [best, score] = [s, d];
  }
  return best;
}

/**
 * The game's menu, and its title screen. On the left the choices, on the
 * right Jimmy and Joy where they are standing in the city (see MenuStage).
 * Everything works with the mouse, a finger, the arrow keys or a controller:
 * up and down choose, Enter or A opens, Esc or B goes back.
 */
export class GameMenu implements GameSystem {
  /** Rows on the settings page that other systems fill in (sound, music, volume). */
  readonly options: HTMLElement;
  /** The page for playing together, filled in by its own class. */
  readonly togetherBody: HTMLElement;
  onTogether: (() => void) | null = null;
  /** Somebody is at the door: the menu opens on that page. */
  knocking: (() => boolean) | null = null;
  quests: Quests | null = null;
  story: Story | null = null;
  coins: (() => number) | null = null;

  private readonly engine: Engine;
  private readonly player: Player;
  private readonly stage: MenuStage;
  private readonly root: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly logo: HTMLElement;
  private readonly hints: HTMLElement;
  private readonly play: HTMLButtonElement;
  private readonly pages = new Map<PageId, Page>();
  private readonly cleanups: Array<() => void> = [];
  private page: PageId = 'main';
  /** The choice that is lit up on the current page. */
  private current: HTMLElement | null = null;
  /** The item on the main page that opened the page you're on. */
  private opener: HTMLElement | null = null;
  private held = { x: 0, y: 0, wait: 0 };
  private runHeld = false;
  private shownHints = '';
  private readonly portraits: FigurePortraits;
  /** The outfits on the player page, and the ones whose picture still has to be taken (one per frame). */
  private readonly wardrobe: Array<{ id: OutfitId; b: HTMLButtonElement; picture: HTMLCanvasElement; of: string }> = [];

  constructor(engine: Engine, player: Player, stage: MenuStage) {
    this.engine = engine;
    this.player = player;
    this.stage = stage;
    this.portraits = new FigurePortraits(engine.renderer, engine.assets);
    const t = engine.i18n.t.bind(engine.i18n);

    this.root = el('div', 'menu', engine.uiRoot);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', t('gameTitle'));
    el('div', 'menu__edge', this.root);
    this.panel = el('div', 'menu__panel', this.root);
    const logo = el('img', 'menu__logo', this.panel);
    logo.src = `${import.meta.env.BASE_URL}art/logo.svg`;
    logo.alt = t('gameTitle');
    logo.draggable = false;
    this.logo = logo;

    // The choices.
    const main = el('nav', 'menu__page menu__page--main', this.panel);
    const list = el('div', 'menu__list', main);
    const item = (name: IconName, label: StringKey, run: () => void): HTMLButtonElement => {
      const b = el('button', 'menu__item', list);
      b.type = 'button';
      b.dataset.stop = '';
      b.innerHTML = icon(name);
      el('span', '', b).textContent = t(label);
      b.addEventListener('click', run);
      return b;
    };
    this.play = item('play', 'resume', () => engine.setPaused(false));
    item('book', 'menuStory', () => this.open('story'));
    item('people', 'together', () => this.open('together'));
    item('smile', 'menuFigure', () => this.open('figure'));
    item('star', 'menuQuests', () => this.open('quests'));
    item('map', 'map', () => {
      engine.setPaused(false);
      engine.input.mapRequested = true;
    });
    item('gear', 'menuSettings', () => this.open('settings'));
    const keysItem = item('gamepad', 'menuKeys', () => this.open('keys'));
    const facts = el('p', 'menu__facts', main);
    this.pages.set('main', {
      root: main,
      refresh: () => {
        keysItem.hidden = engine.input.device === 'touch';
        facts.innerHTML = `<span>${icon('coin')}<b></b></span><span>${icon('star')}<b></b></span><span>${t('menuSaved')}</span>`;
        const [coins, stars] = facts.querySelectorAll('b');
        if (coins) coins.textContent = `${this.coins?.() ?? 0}`;
        if (stars) stars.textContent = `${this.quests?.stickers ?? 0} / ${this.quests?.list().length ?? 0}`;
      },
    });

    this.togetherBody = this.sub('together', 'together', true, () => this.onTogether?.());
    this.storyPage();
    this.figurePage();
    this.questPage();
    this.options = this.settingsPage();
    this.keysPage();

    this.hints = el('div', 'menu__hints', this.root);
    this.hints.setAttribute('aria-hidden', 'true');

    engine.onBack = () => {
      if (this.page === 'main') return false;
      this.open('main');
      return true;
    };
    this.cleanups.push(
      // The lit-up choice is the one with the focus; a mouse gives it by pointing.
      listen<FocusEvent>(this.root, 'focusin', (e) => this.light((e.target as HTMLElement).closest<HTMLElement>('[data-stop]'))),
      listen<PointerEvent>(this.root, 'pointerover', (e) => {
        const stop = e.pointerType === 'mouse' ? (e.target as HTMLElement).closest<HTMLElement>('[data-stop]') : null;
        if (stop && stop !== this.current) this.focus(stop, true);
      }),
      engine.events.on('player:figure', () => stage.swap()),
      engine.events.on('input:device', () => {
        if (!this.root.hidden) this.pages.get(this.page)?.refresh?.();
      }),
      engine.events.on('state:changed', ({ from, to }) => {
        const paused = to === 'paused';
        this.root.hidden = !paused;
        engine.uiRoot.classList.toggle('is-menu', paused);
        engine.input.tabMoves = paused;
        if (!paused) {
          if (from === 'paused') stage.close();
          return;
        }
        (this.play.querySelector('span') as HTMLElement).textContent = t(engine.liveMenu ? 'resume' : 'menuContinue');
        this.opener = null;
        this.held = { x: 0, y: 0, wait: 0 };
        this.runHeld = true;
        this.open('main');
        if (this.knocking?.()) this.open('together');
        stage.open(engine.liveMenu);
      }),
    );
  }

  /** Straight to playing together (from the phone). */
  showTogether(): void {
    this.engine.setPaused(true);
    if (!this.root.hidden) this.open('together');
  }

  /** After a page changed under your hands: stay on a choice that still exists. */
  refocus(): void {
    if (this.root.hidden || this.page !== 'together' || this.current?.isConnected) return;
    const stop = this.togetherBody.querySelector<HTMLElement>('[data-stop]') ?? this.stops()[0];
    if (stop) this.focus(stop, false);
  }

  /** The title screen: the menu over a city that goes about its day. Resolves once there is something to see. */
  async title(): Promise<void> {
    this.engine.liveMenu = true;
    this.engine.setPaused(true);
    const end = performance.now() + 4000;
    while (performance.now() < end && !this.stage.ready) await new Promise((r) => setTimeout(r, 60));
  }

  update(): void {
    const { engine } = this;
    if (engine.states.is('paused')) this.navigate(engine.frameTime);
    this.stage.update(engine.frameTime, engine.liveMenu, this.freeArea());
    if (this.page === 'figure' && !this.root.hidden) this.drawWardrobe();
  }

  dispose(): void {
    this.cleanups.forEach((off) => off());
    this.engine.onBack = null;
    this.stage.dispose();
    this.root.remove();
  }

  // ---- pages ---------------------------------------------------------------------------------

  /** A page with a way back and a title; returns the part below. */
  private sub(id: PageId, title: StringKey, scrolls: boolean, refresh?: () => void): HTMLElement {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const root = el('section', 'menu__page', this.panel);
    root.hidden = true;
    const head = el('div', 'menu__head', root);
    const back = el('button', 'menu__back', head);
    back.type = 'button';
    back.dataset.stop = '';
    back.setAttribute('aria-label', t('menuBack'));
    back.title = t('menuBack');
    back.innerHTML = icon('back');
    back.addEventListener('click', () => this.open('main'));
    el('h2', 'menu__title', head).textContent = t(title);
    const body = el('div', `menu__body${scrolls ? ' menu__body--scroll' : ''}`, root);
    this.pages.set(id, { root, scroll: scrolls ? body : undefined, refresh });
    return body;
  }

  /** Who you play as: a portrait each, the chosen one with a tick (not only a colour). */
  private figurePage(): void {
    const { engine, player } = this;
    const mark = (): void => {
      for (const { id, b } of cards) b.setAttribute('aria-pressed', String(id === player.figure));
      for (const { id, b } of this.wardrobe) {
        b.setAttribute('aria-pressed', String(id === player.outfit));
        const mine = player.owns(id);
        b.classList.toggle('is-locked', !mine);
        b.setAttribute('aria-disabled', String(!mine));
      }
    };
    const body = this.sub('figure', 'figureTitle', false, mark);
    body.classList.add('menu__body--figure');
    const row = el('div', 'menu__figures', body);
    const cards = FIGURES.map((id) => {
      const b = el('button', 'menu__figure', row);
      b.type = 'button';
      b.dataset.stop = '';
      const picture = el('img', '', b);
      picture.src = `${import.meta.env.BASE_URL}art/figures/${id}.webp`;
      picture.alt = '';
      picture.width = picture.height = 240;
      picture.draggable = false;
      const name = el('span', 'menu__name', b);
      name.innerHTML = icon('check');
      name.append(engine.i18n.t(`figure_${id}`));
      b.addEventListener('click', () => {
        player.setFigure(id);
        player.greet();
        void engine.save.saveAll();
      });
      return { id, b };
    });
    // The wardrobe: every outfit on a hanger, or rather on the one who's going to wear it.
    el('h3', 'menu__group', body).textContent = engine.i18n.t('outfits');
    const grid = el('div', 'menu__outfits', body);
    const note = el('p', 'menu__note', body);
    for (const id of OUTFITS) {
      const b = el('button', 'menu__outfit', grid);
      b.type = 'button';
      b.dataset.stop = '';
      b.insertAdjacentHTML('afterbegin', icon('lock'));
      const picture = el('canvas', '', b);
      picture.width = 220;
      picture.height = 300;
      el('span', '', b).textContent = engine.i18n.t(`outfit_${id}`);
      const tell = (): void => void (note.textContent = player.owns(id) ? '' : engine.i18n.t('outfitLocked'));
      b.addEventListener('focus', tell);
      b.addEventListener('click', () => {
        tell();
        if (!player.owns(id)) return;
        player.setOutfit(id);
        player.greet();
        void engine.save.saveAll();
      });
      this.wardrobe.push({ id, b, picture, of: '' });
    }
    this.cleanups.push(engine.events.on('player:figure', mark));
    mark();
  }

  /** Bring the pictures up to date with who you play as; a new one is taken at most once per frame. */
  private drawWardrobe(): void {
    const figure = this.player.figure;
    for (const w of this.wardrobe) {
      if (w.of === figure) continue;
      const fresh = !this.portraits.has(figure, w.id);
      const c = w.picture.getContext('2d');
      c?.clearRect(0, 0, w.picture.width, w.picture.height);
      c?.drawImage(this.portraits.get(figure, w.id), 0, 0);
      w.of = figure;
      if (fresh) return;
    }
  }

  /** The quest book: what you're busy with first, what's done last. */
  private questPage(): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const body = this.sub('quests', 'menuQuests', true, () => {
      const rank = (q: { progress: number; done: boolean }): number => (q.done ? 2 : q.progress > 0 ? 0 : 1);
      const quests = (this.quests?.list() ?? []).sort((a, b) => rank(a) - rank(b));
      body.replaceChildren();
      for (const q of quests) {
        const row = el('div', `menu__quest${q.done ? ' is-done' : ''}`, body);
        el('span', 'menu__sticker', row).textContent = q.sticker;
        el('span', 'menu__quest-title', row).textContent = t(q.title);
        const state = el('span', 'menu__quest-state', row);
        if (q.done) {
          state.innerHTML = icon('check');
          state.setAttribute('aria-label', t('questDone'));
        } else if (q.goal > 1) state.textContent = `${q.progress} / ${q.goal}`;
        if (!q.done && q.goal > 1) el('i', 'menu__quest-bar', row).style.setProperty('--p', `${(q.progress / q.goal) * 100}%`);
      }
    });
  }

  /** The story and the missions: how far you are, and the endings you've seen. */
  private storyPage(): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const body = this.sub('story', 'menuStory', true, () => {
      body.replaceChildren();
      this.story?.list().forEach((r, i) => {
        if (i === 1) el('h3', 'menu__group', body).textContent = t('storyMissions');
        const row = el('div', `menu__story${i === 0 ? ' menu__story--main' : ''}`, body);
        el('span', 'menu__sticker', row).textContent = r.script.emoji;
        const text = el('div', '', row);
        el('b', '', text).textContent = t(r.script.title);
        const busy = r.state === 'active' || r.state === 'paused';
        el('p', '', text).textContent = busy && r.task ? `${r.chapter ? `${t(r.chapter)}. ` : ''}${t(r.task)}.` : t(r.script.about);
        const ends = el('p', 'menu__ends', text);
        for (const e of r.script.endings) {
          const seen = this.story?.seen(r.script.id, e.id) ?? false;
          const s = el('span', seen ? '' : 'is-hidden', ends);
          s.textContent = seen ? e.emoji : '?';
          s.title = seen ? t(e.title) : t('storyUnseen');
        }
        const go = el('button', 'menu__go', row);
        go.type = 'button';
        go.dataset.stop = '';
        go.textContent = t(busy ? 'storyGoOn' : r.found ? 'storyAgain' : 'storyStart');
        go.setAttribute('aria-label', `${go.textContent}: ${t(r.script.title)}`);
        go.addEventListener('click', () => {
          this.engine.setPaused(false);
          void this.story?.open(r.script.id);
        });
      });
      if (!this.story?.playing) return;
      const stop = el('button', 'menu__go menu__go--quiet', body);
      stop.type = 'button';
      stop.dataset.stop = '';
      stop.textContent = t('storyPause');
      stop.addEventListener('click', () => {
        this.story?.pause();
        this.open('story');
      });
    });
  }

  private settingsPage(): HTMLElement {
    const { engine } = this;
    const t = engine.i18n.t.bind(engine.i18n);
    const names = QUALITIES.map((q) => t(`quality_${q}` as StringKey));
    const full = document.documentElement;
    const canFill = typeof full.requestFullscreen === 'function' && document.fullscreenEnabled;
    const body = this.sub('settings', 'menuSettings', false, () => picture.show(QUALITIES.indexOf(engine.graphics.quality)));
    const options = el('div', '', body);
    const picture = meter(body, {
      icon: 'picture', label: t('graphics'), names, steps: QUALITIES.length,
      set: (i) => engine.graphics.setQuality(QUALITIES[i] ?? 'medium', true),
    });
    if (canFill) {
      const b = el('button', 'settings__row', body);
      b.type = 'button';
      b.dataset.stop = '';
      b.setAttribute('role', 'switch');
      const label = el('span', 'settings__label', b);
      label.innerHTML = icon('expand');
      label.append(t('fullscreen'));
      el('span', 'switch', b);
      const show = (): void => b.setAttribute('aria-checked', String(document.fullscreenElement !== null));
      b.addEventListener('click', () => {
        void (document.fullscreenElement ? document.exitFullscreen() : full.requestFullscreen()).catch(() => undefined);
      });
      this.cleanups.push(listen(document, 'fullscreenchange', show));
      show();
    }
    return options;
  }

  private keysPage(): void {
    const { engine } = this;
    const body = this.sub('keys', 'menuKeys', true, () => {
      body.replaceChildren();
      for (const { title, rows } of keyGroups(engine.input.device)) {
        el('h3', 'menu__group', body).textContent = engine.i18n.t(title);
        renderKeys(el('div', 'menu__keys', body), rows, engine.i18n);
      }
    });
  }

  private open(id: PageId): void {
    if (this.page === 'main' && id !== 'main') this.opener = this.current;
    this.page = id;
    for (const [other, page] of this.pages) page.root.hidden = other !== id;
    const page = this.pages.get(id) as Page;
    page.refresh?.();
    if (page.scroll) page.scroll.scrollTop = 0;
    this.root.dataset.page = id;
    // Start on something useful: where you were, the chosen player, or the first setting.
    const stops = this.stops();
    const start = id === 'main' ? (this.opener ?? this.play) : (page.root.querySelector<HTMLElement>('[aria-pressed="true"]') ?? stops[1] ?? stops[0]);
    if (start) this.focus(start, false);
  }

  // ---- choosing --------------------------------------------------------------------------------

  private stops(): HTMLElement[] {
    const root = this.pages.get(this.page)?.root;
    return root ? [...root.querySelectorAll<HTMLElement>('[data-stop]')].filter((s) => !s.hidden) : [];
  }

  private light(stop: HTMLElement | null): void {
    if (!stop) return;
    this.current?.classList.remove('is-current');
    this.current = stop;
    stop.classList.add('is-current');
  }

  private focus(stop: HTMLElement, sound: boolean): void {
    stop.focus({ preventScroll: true });
    this.light(stop);
    if (sound) this.engine.events.emit('ui:move', {});
  }

  /** Arrow keys, W-A-S-D, the stick or the D-pad; Space or A presses, B goes back. */
  private navigate(dt: number): void {
    const input = this.engine.menuInput;
    const pad = this.engine.input.device === 'gamepad';
    this.renderHints(pad);
    if (!input) return;
    const x = (pad && input.dayNightPressed ? 1 : 0) - (pad && input.wavePressed ? 1 : 0) || (Math.abs(input.moveX) > 0.5 ? Math.sign(input.moveX) : 0);
    const y = (pad && input.rollPressed ? 1 : 0) - (pad && input.backpackPressed ? 1 : 0) || (Math.abs(input.moveY) > 0.5 ? -Math.sign(input.moveY) : 0);
    const fresh = x !== this.held.x || y !== this.held.y;
    this.held.wait = fresh ? REPEAT.first : this.held.wait - dt;
    this.held.x = x;
    this.held.y = y;
    if ((x || y) && (fresh || this.held.wait <= 0)) {
      if (!fresh) this.held.wait = REPEAT.next;
      this.step(x, y);
    }
    const back = pad && input.run;
    if (back && !this.runHeld) this.engine.events.emit('ui:pauseToggle', {});
    this.runHeld = back;
    if (input.jumpPressed && !back) this.current?.click();
  }

  private step(x: number, y: number): void {
    const stops = this.stops();
    const at = this.current ? stops.indexOf(this.current) : -1;
    if (y === 0) {
      // Left and right change a setting, or go along the row.
      if (this.current?.getAttribute('role') === 'slider') {
        this.current.dispatchEvent(new CustomEvent('menu:step', { detail: x }));
        this.engine.events.emit('ui:move', {});
        return;
      }
      if (this.page !== 'figure') return;
    }
    if (this.page === 'figure' && this.current) {
      const to = nearest(this.current, stops, x, y);
      if (to) {
        this.focus(to, true);
        to.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    const scroll = this.pages.get(this.page)?.scroll;
    if (scroll && stops.length < 2) {
      scroll.scrollBy({ top: y * 72 });
      return;
    }
    const next = stops[(at + (y || x) + stops.length) % stops.length];
    if (next && next !== this.current) this.focus(next, true);
  }

  // ---- screen ------------------------------------------------------------------------------------

  /** What the menu leaves free: beside the panel, or (upright phones) between the logo and the panel. */
  private freeArea(): FreeArea {
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (this.root.hidden) return { x: 0, y: 0, width, height };
    const p = this.panel.getBoundingClientRect();
    if (p.width < width * 0.9) return { x: p.right - 40, y: 0, width: width - p.right + 40, height };
    const top = this.logo.getBoundingClientRect().bottom;
    return { x: 0, y: top, width, height: Math.max(120, p.top - top) };
  }

  /** Bottom right: which keys do what in the menu. */
  private renderHints(pad: boolean): void {
    const device = this.engine.input.device;
    const key = `${device} ${this.page}`;
    if (key === this.shownHints) return;
    this.shownHints = key;
    this.hints.hidden = device === 'touch';
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const cap = (content: string): string => `<kbd>${content}</kbd>`;
    const back = this.page === 'main' ? '' : `<span>${cap(pad ? 'B' : 'Esc')}${t('menuBack')}</span>`;
    this.hints.innerHTML =
      `<span>${cap(icon('up'))}${cap(icon('down'))}${t('menuChoose')}</span>` + `<span>${cap(pad ? 'A' : 'Enter')}${t('menuOpen')}</span>${back}`;
  }
}
