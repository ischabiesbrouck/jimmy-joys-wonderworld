import { CAR_MODELS, type CarModelId, DEALER_COLORS } from '../config/dealer';
import type { JobId } from '../config/jobs';
import type { GameId } from '../config/minigames';
import type { I18n, StringKey } from '../core/I18n';
import { el, iconButton } from './dom';
import { icon, type IconName } from './icons';

/** Everything you can tap on the home screen: apps, and people you can call. */
export type Contact = 'dealer' | 'myCar' | 'taxi' | 'emergency' | 'garage' | 'bank' | 'quests' | 'community' | 'jobs' | 'map' | 'together' | 'buddy' | 'games' | 'stories' | 'settings';
export type Service = 'police' | 'fire' | 'ambulance' | 'mechanic';

export interface PhoneCallbacks {
  /** Tapped something on the home screen. */
  call(contact: Contact): void;
  /** 112: which service is needed. */
  emergency(service: Service): void;
  /** Chose a car and a color at the dealer. */
  order(model: CarModelId, color: number): void;
  /** Looking at this car: stand it on the glass, where `hole` leaves the page open (null: nothing there). */
  look(car: { model: CarModelId; color: number } | null, hole: HTMLElement | null): void;
  /** Took a job (null: stop working). */
  job(id: JobId | null): void;
  /** Back to the home screen. */
  home(): void;
  close(): void;
}

export interface HomeInfo {
  day: number;
  weather: { icon: IconName; text: StringKey };
  coins: number;
  /** The car you own, by name. */
  car: string | null;
  /** What the apps have to tell. */
  quests: string | null;
  working: boolean;
  friendWaiting: boolean;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Each app has its own colour, so you find it back without reading. */
const APPS: ReadonlyArray<{ id: Contact; icon: IconName; name: StringKey; color: string }> = [
  // Things to do.
  { id: 'stories', icon: 'book', name: 'phoneStories', color: '#1f6f78' },
  { id: 'quests', icon: 'star', name: 'phoneQuests', color: '#a8701a' },
  { id: 'games', icon: 'gamepad', name: 'phoneGames', color: '#b5431f' },
  { id: 'jobs', icon: 'briefcase', name: 'phoneJobs', color: '#6d4a33' },
  // People and places.
  { id: 'map', icon: 'map', name: 'map', color: '#2f5f8a' },
  { id: 'community', icon: 'home', name: 'phoneCommunity', color: '#3c7a4b' },
  { id: 'together', icon: 'people', name: 'phoneTogether', color: '#6f4f93' },
  { id: 'buddy', icon: 'smile', name: 'phoneBuddy', color: '#8a3f5c' },
  // Yours.
  { id: 'bank', icon: 'coin', name: 'contactBank', color: '#23506b' },
  { id: 'dealer', icon: 'car', name: 'phoneCars', color: '#97371a' },
  { id: 'myCar', icon: 'lock', name: 'contactMyCar', color: '#4d5a60' },
  { id: 'settings', icon: 'gear', name: 'phoneSettings', color: '#4a4640' },
];

/**
 * What's on the screen of your phone. The page lies on the glass of the 3D
 * phone (see PhoneStage), which shines through where a page is left open:
 * your picture on the home screen, the car at the dealer's. This is purely
 * the screen; the phone system decides what happens.
 */
export class PhonePanel {
  readonly root: HTMLDivElement;
  /** The page on the glass: placed by the stage. */
  readonly face: HTMLDivElement;
  private readonly screen: HTMLDivElement;
  private readonly bar: HTMLButtonElement;
  private readonly i18n: I18n;
  private readonly cb: PhoneCallbacks;
  private model: CarModelId = 'sedan';
  private color: number = DEALER_COLORS[0] ?? 0xd8322a;
  private atHome = true;

  constructor(parent: HTMLElement, i18n: I18n, cb: PhoneCallbacks) {
    this.i18n = i18n;
    this.cb = cb;
    this.root = el('div', 'phone', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', i18n.t('phone'));
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) cb.close();
    });
    this.root.addEventListener('keydown', (e) => this.arrows(e));
    this.face = el('div', 'phone__face', this.root);
    this.screen = el('div', 'phone__screen', this.face);
    this.bar = el('button', 'phone__bar', this.face);
    this.bar.type = 'button';
    this.bar.addEventListener('click', () => (this.atHome ? cb.close() : cb.home()));
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  hide(): void {
    this.root.hidden = true;
  }

  private t(key: StringKey): string {
    return this.i18n.t(key);
  }

  // ---- building blocks -----------------------------------------------------------------------

  private frame(kind: string, atHome = false): void {
    this.cb.look(null, null);
    this.root.hidden = false;
    this.atHome = atHome;
    this.bar.setAttribute('aria-label', this.t(atHome ? 'mapClose' : 'phoneHome'));
    this.screen.className = `phone__screen phone__screen--${kind}`;
    this.screen.replaceChildren();
  }

  /** An app: its name with a way back, and room for its page. */
  private app(clock: string, title: StringKey, kind = 'app'): HTMLElement {
    this.frame(kind);
    const head = el('div', 'phone__head', this.screen);
    const back = iconButton('phone__back', 'back', this.t('phoneHome'), false, head);
    back.addEventListener('click', () => this.cb.home());
    el('h2', '', head).textContent = this.t(title);
    el('span', 'phone__clock', head).textContent = clock;
    const body = kind === 'app' ? el('div', 'phone__body', this.screen) : this.screen;
    this.focus(back);
    return body;
  }

  private focus(b: HTMLElement | null): void {
    b?.focus({ preventScroll: true });
  }

  /** Arrow keys go from one button to the next. */
  private arrows(e: KeyboardEvent): void {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const now = document.activeElement as HTMLElement;
    if (now.getAttribute('role') === 'slider' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      now.dispatchEvent(new CustomEvent('menu:step', { detail: step }));
      e.preventDefault();
      return;
    }
    const all = [...this.face.querySelectorAll<HTMLElement>('button:not(:disabled), [role="slider"]')];
    const i = all.indexOf(now);
    all[(i + step + all.length) % all.length]?.focus();
    e.preventDefault();
  }

  private coins(amount: number | string): string {
    return `${icon('coin')}<b>${amount}</b>`;
  }

  private hangUp(parent: HTMLElement): void {
    const b = iconButton('phone__hangup', 'hangUp', this.t('phoneHangUp'), false, parent);
    b.addEventListener('click', () => this.cb.close());
    this.focus(b);
  }

  // ---- the pages -----------------------------------------------------------------------------

  /** Home: your picture, the time and the weather, your apps, and who you can call. */
  showHome(clock: string, info: HomeInfo): void {
    this.frame('home', true);
    el('div', 'phone__photo', this.screen);
    const sheet = el('div', 'phone__sheet', this.screen);
    const now = el('div', 'phone__now', sheet);
    now.innerHTML = `<div><strong></strong><span></span></div><div><span class="phone__fact">${icon(info.weather.icon)}<b></b></span><span class="phone__fact">${this.coins(info.coins)}</span></div>`;
    (now.querySelector('strong') as HTMLElement).textContent = clock;
    (now.querySelector('strong + span') as HTMLElement).textContent = `${this.t('moneyDay')} ${info.day}`;
    (now.querySelector('.phone__fact b') as HTMLElement).textContent = this.t(info.weather.text);

    const grid = el('div', 'phone__apps', sheet);
    for (const app of APPS) {
      const b = el('button', 'phone__app', grid);
      b.type = 'button';
      b.innerHTML = `<i style="background:${app.color}">${icon(app.id === 'myCar' ? 'car' : app.icon)}</i><span></span>`;
      (b.querySelector('span') as HTMLElement).textContent = this.t(app.name);
      const news = app.id === 'quests' ? info.quests : app.id === 'jobs' && info.working ? this.t('phoneBusy') : app.id === 'together' && info.friendWaiting ? '1' : null;
      if (news) el('em', '', b.querySelector('i') as HTMLElement).textContent = news;
      if (app.id === 'myCar') {
        b.disabled = info.car === null;
        if (info.car) b.title = info.car;
      }
      b.addEventListener('click', () => this.cb.call(app.id));
    }

    const dock = el('div', 'phone__dock', sheet);
    for (const [id, name] of [['emergency', '112'], ['taxi', this.t('contactTaxi')], ['garage', this.t('contactGarage')]] as const) {
      const b = el('button', `phone__call${id === 'emergency' ? ' is-urgent' : ''}`, dock);
      b.type = 'button';
      b.innerHTML = `${icon('call')}<span></span>`;
      (b.querySelector('span') as HTMLElement).textContent = name;
      if (id === 'emergency') b.setAttribute('aria-label', this.t('contact112'));
      b.addEventListener('click', () => this.cb.call(id));
    }
    this.focus(grid.querySelector('button'));
  }

  /** The same settings as in the menu. */
  showSettings(clock: string, fill: (body: HTMLElement) => void): void {
    const body = this.app(clock, 'phoneSettings');
    body.classList.add('phone__settings');
    fill(body);
  }

  /** The bank app: what's in your wallet and on your account, and the latest ins and outs. */
  showBank(clock: string, wallet: number, bank: number, lines: Array<{ text: string; amount: number; when: string }>): void {
    const body = this.app(clock, 'contactBank');
    const box = el('div', 'phone__balance', body);
    box.innerHTML = `<div><small>${this.t('moneyBank')}</small><span>${this.coins(bank)}</span></div><div><small>${this.t('moneyWallet')}</small><span>${this.coins(wallet)}</span></div>`;
    el('p', 'phone__note', body).textContent = this.t('bankTip');
    const list = el('div', 'phone__list', body);
    if (lines.length === 0) el('p', 'phone__note', list).textContent = this.t('bankNoHistory');
    for (const l of lines) {
      const row = el('div', 'phone__row', list);
      row.innerHTML = '<span><b></b><small></small></span><em></em>';
      (row.querySelector('b') as HTMLElement).textContent = l.text;
      (row.querySelector('small') as HTMLElement).textContent = l.when;
      const em = row.querySelector('em') as HTMLElement;
      em.textContent = `${l.amount > 0 ? '+' : '−'}${Math.abs(l.amount)}`;
      em.className = l.amount > 0 ? 'is-in' : 'is-out';
    }
  }

  /** The quest book: how far you are, first what's still to do, then what's done. */
  showQuests(clock: string, stickers: number, rows: Array<{ sticker: string; title: string; progress: number; goal: number; reward: number; done: boolean }>): void {
    const body = this.app(clock, 'phoneQuests');
    const total = el('div', 'phone__total', body);
    total.innerHTML = `<b>${stickers} / ${rows.length}</b><span class="phone__track"><i style="width:${Math.round((stickers / Math.max(1, rows.length)) * 100)}%"></i></span>`;
    const list = el('div', 'phone__list', body);
    for (const r of [...rows].sort((a, b) => Number(a.done) - Number(b.done) || b.progress / b.goal - a.progress / a.goal)) {
      const row = el('div', `phone__row${r.done ? ' is-done' : ''}`, list);
      row.innerHTML = `<i class="phone__sticker">${r.done ? '' : icon('star')}</i><span><b></b>${r.goal > 1 && !r.done ? '<span class="phone__track"><i></i></span>' : ''}</span><em></em>`;
      if (r.done) (row.querySelector('.phone__sticker') as HTMLElement).textContent = r.sticker;
      (row.querySelector('b') as HTMLElement).textContent = r.title;
      const bar = row.querySelector<HTMLElement>('.phone__track i');
      if (bar) bar.style.width = `${Math.round((r.progress / r.goal) * 100)}%`;
      (row.querySelector('em') as HTMLElement).innerHTML = r.done ? icon('check') : r.progress > 0 && r.goal > 1 ? `${r.progress}/${r.goal}` : this.coins(r.reward);
    }
  }

  /** Vacancies: what you'd be doing and what it pays; or the job you're on, with a way out. */
  showJobs(clock: string, rows: Array<{ id: JobId; emoji: string; title: string; about: string; pay: number; shifts: number; active: boolean }>): void {
    const body = this.app(clock, 'contactJobs');
    const busy = rows.find((r) => r.active);
    el('p', 'phone__note', body).textContent = this.t(busy ? 'jobsBusy' : 'jobsIntro');
    const list = el('div', 'phone__list', body);
    for (const r of rows) {
      const row = el('div', `phone__job${r.active ? ' is-active' : ''}`, list);
      row.innerHTML = `<i>${r.emoji}</i><span><b></b><small></small></span><em>${this.coins(r.pay)}</em>`;
      (row.querySelector('span b') as HTMLElement).textContent = r.title;
      (row.querySelector('small') as HTMLElement).textContent = r.about + (r.shifts > 0 ? ` ${this.t('jobsDone')}: ${r.shifts}×.` : '');
      if (busy && !r.active) continue;
      const b = el('button', 'map-btn' + (r.active ? '' : ' map-btn--primary'), row);
      b.type = 'button';
      b.textContent = this.t(r.active ? 'jobQuit' : 'jobTake');
      b.addEventListener('click', () => this.cb.job(r.active ? null : r.id));
    }
  }

  /** The story and the missions. */
  showStories(clock: string, rows: Array<{ emoji: string; title: string; about: string; found: number; of: number; label: string; go: () => void }>): void {
    const list = el('div', 'phone__list', this.app(clock, 'phoneStories'));
    for (const r of rows) {
      const row = el('div', 'phone__job', list);
      row.innerHTML = `<i>${r.emoji}</i><span><b></b><small></small></span><em>${r.found} / ${r.of}</em>`;
      (row.querySelector('span b') as HTMLElement).textContent = r.title;
      (row.querySelector('small') as HTMLElement).textContent = r.about;
      const b = el('button', 'map-btn', row);
      b.type = 'button';
      b.textContent = r.label;
      b.addEventListener('click', r.go);
    }
  }

  /** The small games: your stars and best scores, and the way there. */
  showGames(clock: string, rows: Array<{ id: GameId; emoji: string; title: string; about: string; stars: number }>, go: (id: GameId) => void): void {
    const body = this.app(clock, 'phoneGames');
    const all = rows.reduce((n, r) => n + r.stars, 0);
    const total = el('div', 'phone__total', body);
    total.innerHTML = `<b>${all} / ${rows.length * 3}</b><span class="phone__track"><i style="width:${Math.round((all / (rows.length * 3)) * 100)}%"></i></span>`;
    const list = el('div', 'phone__list', body);
    for (const r of rows) {
      const row = el('div', 'phone__job', list);
      const stars = [0, 1, 2].map((k) => `<span class="phone__star${k < r.stars ? ' is-on' : ''}">${icon('star')}</span>`).join('');
      row.innerHTML = `<i>${r.emoji}</i><span><b></b><small></small></span><em role="img" aria-label="${r.stars} / 3">${stars}</em>`;
      (row.querySelector('span b') as HTMLElement).textContent = r.title;
      (row.querySelector('small') as HTMLElement).textContent = r.about;
      const b = el('button', 'map-btn', row);
      b.type = 'button';
      b.textContent = this.t('gameWay');
      b.setAttribute('aria-label', `${this.t('gameWay')}: ${r.title}`);
      b.addEventListener('click', () => go(r.id));
    }
  }

  /** Ringing… */
  showCalling(emoji: string, name: string): void {
    this.frame('call');
    const c = el('div', 'phone__calling', this.screen);
    c.innerHTML = `<i>${emoji}</i><b></b><span></span>`;
    (c.querySelector('b') as HTMLElement).textContent = name;
    (c.querySelector('span') as HTMLElement).textContent = this.t('phoneCalling');
    this.hangUp(this.screen);
  }

  /** The dealer's shop: the car itself on the glass, its colours, and what it can do. */
  showDealer(clock: string): void {
    this.app(clock, 'phoneCars', 'shop');
    const hole = el('div', 'phone__hole', this.screen);
    const body = el('div', 'phone__body', this.screen);
    const name = el('div', 'phone__carname', body);
    const swatches = el('div', 'phone__swatches', body);
    const cars = el('div', 'phone__cars', body);
    const order = el('button', 'map-btn map-btn--primary phone__order', body);
    order.type = 'button';
    order.addEventListener('click', () => this.cb.order(this.model, this.color));
    const render = (): void => {
      const def = CAR_MODELS.find((m) => m.id === this.model) ?? CAR_MODELS[0]!;
      const bar = (label: StringKey, part: number): string => `<span>${this.t(label)}<i class="phone__track"><i style="width:${Math.round(part * 100)}%"></i></i></span>`;
      name.innerHTML = `<b>${this.t(def.name)}</b>${bar('phoneSpeed', def.maxSpeed / 32)}${bar('phoneOffroad', def.offroad)}`;
      order.innerHTML = `${this.t('phoneBuy')} ${this.coins(def.price)}`;
      cars.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === def.id)));
      swatches.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.color) === this.color)));
      this.cb.look({ model: def.id, color: this.color }, hole);
    };
    for (const c of DEALER_COLORS) {
      const b = el('button', 'phone__swatch', swatches);
      b.type = 'button';
      b.dataset.color = String(c);
      b.style.background = hex(c);
      b.setAttribute('aria-label', hex(c));
      b.addEventListener('click', () => {
        this.color = c;
        render();
      });
    }
    for (const def of CAR_MODELS) {
      const b = el('button', 'phone__pick', cars);
      b.type = 'button';
      b.dataset.id = def.id;
      b.textContent = this.t(def.name);
      b.addEventListener('click', () => {
        this.model = def.id;
        render();
      });
    }
    render();
  }

  /** 112 picks up: which help is needed? Three big buttons. */
  showEmergency(): void {
    this.frame('call');
    el('p', 'phone__ask', this.screen).textContent = this.t('call112Ask');
    const list = el('div', 'phone__services', this.screen);
    for (const [service, emoji, name] of [['police', '🚓', 'servicePolice'], ['fire', '🚒', 'serviceFire'], ['ambulance', '🚑', 'serviceAmbulance']] as const) {
      const b = el('button', 'phone__service', list);
      b.type = 'button';
      b.innerHTML = `<i>${emoji}</i><b></b>`;
      (b.querySelector('b') as HTMLElement).textContent = this.t(name);
      b.addEventListener('click', () => this.cb.emergency(service));
    }
    this.hangUp(this.screen);
    this.focus(list.querySelector('button'));
  }

  /** A short message (thanks for ordering, you can't call while driving…). */
  showMessage(emoji: string, text: string): void {
    this.frame('call');
    const c = el('div', 'phone__calling', this.screen);
    c.innerHTML = `<i>${emoji}</i><p></p>`;
    (c.querySelector('p') as HTMLElement).textContent = text;
  }
}
