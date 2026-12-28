import { CAR_MODELS, type CarModelId, DEALER_COLORS } from '../config/dealer';
import type { JobId } from '../config/jobs';
import type { I18n, StringKey } from '../core/I18n';
import { el, iconButton } from './dom';
import { icon } from './icons';

export type Contact = 'dealer' | 'myCar' | 'taxi' | 'emergency' | 'garage' | 'bank' | 'quests' | 'community' | 'jobs';
export type Service = 'police' | 'fire' | 'ambulance' | 'mechanic';

export interface PhoneCallbacks {
  /** Tapped a contact on the home screen. */
  call(contact: Contact): void;
  /** 112: which service is needed. */
  emergency(service: Service): void;
  /** Chose a car and a color at the dealer. */
  order(model: CarModelId, color: number): void;
  /** Took a job (null: stop working). */
  job(id: JobId | null): void;
  close(): void;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/**
 * The explorer's phone: a home screen with contacts (the car dealer, your
 * own car once you have one, a taxi), a "calling…" screen, and the dealer's
 * catalog where you pick a car and its color. Purely the screen; the phone
 * system decides what happens.
 */
export class PhonePanel {
  readonly root: HTMLDivElement;
  private readonly screen: HTMLDivElement;
  private readonly clock: HTMLSpanElement;
  private readonly i18n: I18n;
  private readonly cb: PhoneCallbacks;
  private model: CarModelId = 'sedan';
  private color: number = DEALER_COLORS[0] ?? 0xd8322a;

  constructor(parent: HTMLElement, i18n: I18n, cb: PhoneCallbacks) {
    this.i18n = i18n;
    this.cb = cb;
    this.root = el('div', 'phone', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) cb.close();
    });
    const device = el('div', 'phone__device', this.root);
    const bar = el('div', 'phone__status', device);
    this.clock = el('span', '', bar);
    this.screen = el('div', 'phone__screen', device);
    const home = el('button', 'phone__home', device);
    home.setAttribute('aria-label', i18n.t('mapClose'));
    home.addEventListener('click', () => cb.close());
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

  /** The red button that ends the call (or closes the app). */
  private hangUp(parent: HTMLElement, label: StringKey): void {
    iconButton('phone__hangup', label === 'phoneHangUp' ? 'hangUp' : 'close', this.t(label), false, parent).addEventListener('click', () => this.cb.close());
  }

  private frame(clock: string): void {
    this.root.hidden = false;
    this.clock.textContent = clock;
    this.screen.replaceChildren();
  }

  /** Home screen: one big button per contact. */
  showHome(clock: string, ownsCar: string | null, quests?: string, community?: string, jobs?: string): void {
    this.frame(clock);
    el('div', 'phone__title', this.screen).textContent = this.t('phoneContacts');
    const list = el('div', 'phone__contacts', this.screen);
    const contact = (id: Contact, emoji: string, name: string, sub: string): void => {
      const b = el('button', 'phone__contact', list);
      b.innerHTML = `<span class="phone__avatar">${emoji}</span><span class="phone__who"><b></b><small></small></span><span class="phone__dial">${icon('call')}</span>`;
      (b.querySelector('b') as HTMLElement).textContent = name;
      (b.querySelector('small') as HTMLElement).textContent = sub;
      b.addEventListener('click', () => this.cb.call(id));
    };
    if (quests) contact('quests', '📒', this.t('contactQuests'), quests);
    if (jobs) contact('jobs', '💼', this.t('contactJobs'), jobs);
    if (community) contact('community', '🏘️', this.t('contactCommunity'), community);
    contact('emergency', '🆘', this.t('contact112'), this.t('contact112Sub'));
    contact('dealer', '🧑‍💼', this.t('contactDealer'), this.t('contactDealerSub'));
    if (ownsCar) contact('myCar', '🔑', this.t('contactMyCar'), ownsCar);
    contact('taxi', '🚕', this.t('contactTaxi'), this.t('contactTaxiSub'));
    contact('garage', '🔧', this.t('contactGarage'), this.t('contactGarageSub'));
    contact('bank', '🏦', this.t('contactBank'), this.t('contactBankSub'));
  }

  /** The bank app: what's in your wallet and on your account, and the latest ins and outs. */
  showBank(clock: string, wallet: number, bank: number, lines: Array<{ text: string; amount: number; when: string }>): void {
    this.frame(clock);
    el('div', 'phone__title', this.screen).textContent = this.t('contactBank');
    const box = el('div', 'phone__bank', this.screen);
    box.innerHTML = '<div><small></small><b></b></div><div><small></small><b></b></div>';
    const [w, b] = [...box.querySelectorAll('div')];
    (w?.querySelector('small') as HTMLElement).textContent = this.t('moneyWallet');
    (w?.querySelector('b') as HTMLElement).innerHTML = `${icon('coin')}${wallet}`;
    (b?.querySelector('small') as HTMLElement).textContent = this.t('moneyBank');
    (b?.querySelector('b') as HTMLElement).innerHTML = `${icon('coin')}${bank}`;
    const list = el('div', 'phone__statement', this.screen);
    if (lines.length === 0) el('div', 'phone__line', list).textContent = this.t('bankNoHistory');
    for (const l of lines) {
      const row = el('div', 'phone__line', list);
      row.innerHTML = '<span><b></b><small></small></span><em></em>';
      (row.querySelector('b') as HTMLElement).textContent = l.text;
      (row.querySelector('small') as HTMLElement).textContent = l.when;
      const em = row.querySelector('em') as HTMLElement;
      em.textContent = `${l.amount > 0 ? '+' : '−'}${Math.abs(l.amount)}`;
      em.className = l.amount > 0 ? 'is-in' : 'is-out';
    }
    el('div', 'phone__bubble', this.screen).textContent = this.t('bankTip');
    this.hangUp(this.screen, 'mapClose');
  }

  /** The quest book: every quest with its sticker (grey until done), progress and reward. */
  showQuests(clock: string, stickers: string, rows: Array<{ sticker: string; title: string; progress: number; goal: number; reward: number; done: boolean }>): void {
    this.frame(clock);
    el('div', 'phone__title', this.screen).textContent = this.t('contactQuests');
    el('div', 'phone__bubble', this.screen).textContent = stickers;
    const list = el('div', 'phone__quests', this.screen);
    for (const r of rows) {
      const row = el('div', `phone__quest${r.done ? ' is-done' : ''}`, list);
      row.innerHTML = '<span class="phone__sticker"></span><span class="phone__qtext"><b></b><span class="phone__qbar"><i></i></span></span><em></em>';
      (row.querySelector('.phone__sticker') as HTMLElement).textContent = r.done ? r.sticker : '❔';
      (row.querySelector('b') as HTMLElement).textContent = r.title;
      (row.querySelector('i') as HTMLElement).style.width = `${Math.round((r.progress / r.goal) * 100)}%`;
      (row.querySelector('em') as HTMLElement).innerHTML = r.done ? icon('check') : r.goal > 1 ? `${r.progress}/${r.goal}` : `${icon('coin')}${r.reward}`;
    }
    this.hangUp(this.screen, 'mapClose');
  }

  /** Vacancies: what you'd be doing and what it pays; or the job you're on, with a way out. */
  showJobs(clock: string, rows: Array<{ id: JobId; emoji: string; title: string; about: string; pay: number; shifts: number; active: boolean }>): void {
    this.frame(clock);
    el('div', 'phone__title', this.screen).textContent = this.t('contactJobs');
    const busy = rows.find((r) => r.active);
    el('div', 'phone__bubble', this.screen).textContent = this.t(busy ? 'jobsBusy' : 'jobsIntro');
    const list = el('div', 'phone__jobs', this.screen);
    for (const r of rows) {
      const row = el('div', `phone__job${r.active ? ' is-active' : ''}`, list);
      row.innerHTML = `<span class="phone__avatar">${r.emoji}</span><span class="phone__who"><b></b><small></small></span><em>${icon('coin')}${r.pay}</em>`;
      (row.querySelector('b') as HTMLElement).textContent = r.title;
      (row.querySelector('small') as HTMLElement).textContent = r.about + (r.shifts > 0 ? ` ${this.t('jobsDone')}: ${r.shifts}×.` : '');
      const b = el('button', 'map-btn' + (r.active ? '' : ' map-btn--primary'), row);
      b.type = 'button';
      b.textContent = this.t(r.active ? 'jobQuit' : 'jobTake');
      b.disabled = busy !== undefined && !r.active;
      b.addEventListener('click', () => this.cb.job(r.active ? null : r.id));
    }
    this.hangUp(this.screen, 'mapClose');
  }

  /** Ringing… */
  showCalling(clock: string, emoji: string, name: string): void {
    this.frame(clock);
    const c = el('div', 'phone__calling', this.screen);
    c.innerHTML = `<span class="phone__big">${emoji}</span><b></b><span class="phone__ring">${this.t('phoneCalling')}</span>`;
    (c.querySelector('b') as HTMLElement).textContent = name;
    this.hangUp(this.screen, 'phoneHangUp');
  }

  /** The dealer picks up: choose a car and a color, then order. */
  showDealer(clock: string): void {
    this.frame(clock);
    el('div', 'phone__bubble', this.screen).textContent = this.t('dealerHello');
    const cars = el('div', 'phone__cars', this.screen);
    const preview = el('div', 'phone__preview', this.screen);
    const render = (): void => {
      cars.querySelectorAll('button').forEach((b) => b.classList.toggle('is-selected', b.dataset.id === this.model));
      swatches.querySelectorAll('button').forEach((b) => b.classList.toggle('is-selected', Number(b.dataset.color) === this.color));
      const def = CAR_MODELS.find((m) => m.id === this.model);
      preview.innerHTML = `<span class="phone__car" style="--paint:${hex(this.color)}">${def?.emoji ?? '🚗'}</span><span></span>`;
      const stars = def ? '⚡'.repeat(Math.round(def.maxSpeed / 8)) + (def.offroad > 0.9 ? ' ⛰️' : '') : '';
      (preview.querySelector('span:last-child') as HTMLElement).textContent = `${def ? this.t(def.name) : ''} ${stars} · 🪙 ${def?.price ?? 0}`;
    };
    for (const def of CAR_MODELS) {
      const b = el('button', 'phone__carbtn', cars);
      b.dataset.id = def.id;
      b.innerHTML = `<span>${def.emoji}</span><small></small>`;
      (b.querySelector('small') as HTMLElement).textContent = `${this.t(def.name)} · 🪙${def.price}`;
      b.addEventListener('click', () => {
        this.model = def.id;
        render();
      });
    }
    const swatches = el('div', 'phone__swatches', this.screen);
    for (const c of DEALER_COLORS) {
      const b = el('button', 'phone__swatch', swatches);
      b.dataset.color = String(c);
      b.style.background = hex(c);
      b.setAttribute('aria-label', hex(c));
      b.addEventListener('click', () => {
        this.color = c;
        render();
      });
    }
    const row = el('div', 'phone__row', this.screen);
    const order = el('button', 'map-btn map-btn--primary phone__order', row);
    order.textContent = this.t('dealerOrder');
    order.addEventListener('click', () => this.cb.order(this.model, this.color));
    this.hangUp(row, 'phoneHangUp');
    render();
  }

  /** 112 picks up: which help is needed? Three big buttons. */
  showEmergency(clock: string): void {
    this.frame(clock);
    el('div', 'phone__bubble', this.screen).textContent = this.t('call112Ask');
    const list = el('div', 'phone__contacts', this.screen);
    for (const [service, emoji, name, color] of [['police', '🚓', 'servicePolice', '#2f5fd6'], ['fire', '🚒', 'serviceFire', '#d8322a'], ['ambulance', '🚑', 'serviceAmbulance', '#2f8f5b']] as const) {
      const b = el('button', 'phone__contact phone__service', list);
      b.style.setProperty('--service', color);
      b.innerHTML = `<span class="phone__avatar">${emoji}</span><span class="phone__who"><b></b></span><span class="phone__dial">${icon('call')}</span>`;
      (b.querySelector('b') as HTMLElement).textContent = this.t(name);
      b.addEventListener('click', () => this.cb.emergency(service));
    }
    this.hangUp(this.screen, 'phoneHangUp');
  }

  /** A short message (thanks for ordering, you can't call while driving…). */
  showMessage(clock: string, emoji: string, text: string): void {
    this.frame(clock);
    const c = el('div', 'phone__calling', this.screen);
    c.innerHTML = `<span class="phone__big">${emoji}</span><span class="phone__msg"></span>`;
    (c.querySelector('.phone__msg') as HTMLElement).textContent = text;
  }
}
