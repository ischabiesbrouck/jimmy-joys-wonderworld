import { FAITH_FACTS, type FaithFact } from '../config/faithFacts';
import { type Beliefs, PERSPECTIVES, type Policy, type ResidentDef, ROBBERS, TASKS, type TaskKind } from '../config/community';
import type { I18n, StringKey } from '../core/I18n';
import { type SimResult, simulate } from '../sim/SocietySim';
import { el, iconButton } from './dom';

/** What the panel reads from the Community system. */
export interface CommunitySource {
  mood: number;
  society: number;
  readonly robbers: ReadonlyMap<string, { robbed: number; forgiven: number; reported: number; restored: number; changed: boolean; inclination: number; jail: number }>;
  lab: { beliefs: Beliefs; policy: Policy; play: boolean; seed: number; preset: string };
  neighbours(): Array<{ def: ResidentDef; hearts: number; helped: Partial<Record<TaskKind, number>>; asking: TaskKind | null; place: string }>;
  /** "Did you know" facts found so far, in time order. */
  timeline(): Array<{ fact: FaithFact; when: string }>;
}

type Tab = 'buurt' | 'vergeving' | 'lab' | 'persp';

const BELIEF_KEYS: ReadonlyArray<[keyof Beliefs, StringKey, StringKey]> = [
  ['mercy', 'labMercy', 'labMercyHelp'],
  ['deterrence', 'labDeterrence', 'labDeterrenceHelp'],
  ['restoration', 'labRestoration', 'labRestorationHelp'],
  ['bitterness', 'labBitterness', 'labBitternessHelp'],
  ['community', 'labCommunity', 'labCommunityHelp'],
];
const POLICY_KEYS: ReadonlyArray<[keyof Policy, StringKey]> = [
  ['forgive', 'labPolicyForgive'],
  ['restore', 'labPolicyRestore'],
  ['report', 'labPolicyReport'],
];
/** Chart series: data key, label, color slot (categorical order, light surface). */
const SERIES: ReadonlyArray<[keyof Pick<SimResult, 'safety' | 'trust' | 'wellbeing' | 'changed'>, StringKey, string]> = [
  ['safety', 'labSafety', '#257de0'],
  ['trust', 'labTrust', '#f47230'],
  ['wellbeing', 'labWellbeing', '#00b894'],
  ['changed', 'labChanged', '#f2a600'],
];

/**
 * The 🏘️ app (from the phone): how the neighbourhood is doing and who you
 * helped, every robber you met and what you decided, the Society Lab
 * (set what the world believes about people and how it responds, run a
 * year and see what happens), and the perspectives behind the presets.
 */
export class CommunityPanel {
  readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly tabs: HTMLDivElement;
  private readonly i18n: I18n;
  private readonly src: CommunitySource;
  private tab: Tab = 'buurt';
  private onClose: (() => void) | null = null;
  private result: SimResult | null = null;

  constructor(parent: HTMLElement, i18n: I18n, src: CommunitySource) {
    this.i18n = i18n;
    this.src = src;
    this.root = el('div', 'cpanel', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    const card = el('div', 'cpanel__card', this.root);
    const head = el('div', 'cpanel__head', card);
    el('h2', 'cpanel__title', head).textContent = this.t('communityTitle');
    const close = iconButton('map-btn cpanel__close', 'close', this.t('communityClose'), true, head);
    close.addEventListener('click', () => {
      const cb = this.onClose;
      this.close();
      cb?.();
    });
    this.tabs = el('div', 'cpanel__tabs', card);
    this.tabs.setAttribute('role', 'tablist');
    for (const [id, key] of [['buurt', 'communityTabNeighbours'], ['vergeving', 'communityTabForgive'], ['lab', 'communityTabLab'], ['persp', 'communityTabViews']] as const) {
      const b = el('button', 'cpanel__tab', this.tabs);
      b.dataset.tab = id;
      b.setAttribute('role', 'tab');
      b.textContent = this.t(key);
      b.addEventListener('click', () => {
        this.tab = id;
        this.render();
      });
    }
    this.body = el('div', 'cpanel__body', card);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(onClose: () => void): void {
    this.onClose = onClose;
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    this.onClose = null;
  }

  dispose(): void {
    this.root.remove();
  }

  private t(key: StringKey): string {
    return this.i18n.t(key);
  }

  private render(): void {
    for (const b of this.tabs.querySelectorAll<HTMLButtonElement>('.cpanel__tab')) {
      const on = b.dataset.tab === this.tab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', String(on));
    }
    this.body.replaceChildren();
    this.body.scrollTop = 0;
    if (this.tab === 'buurt') this.renderNeighbours();
    else if (this.tab === 'vergeving') this.renderForgive();
    else if (this.tab === 'lab') this.renderLab();
    else this.renderViews();
  }

  private p(text: string, cls = 'cpanel__p'): HTMLParagraphElement {
    const p = el('p', cls, this.body);
    p.textContent = text;
    return p;
  }

  private meter(parent: HTMLElement, emoji: string, label: string, value: number): void {
    const row = el('div', 'cpanel__meter', parent);
    el('span', 'cpanel__meter-label', row).textContent = `${emoji} ${label}`;
    const bar = el('i', 'cpanel__meter-bar', row);
    const fill = el('b', '', bar);
    fill.style.width = `${Math.round(value)}%`;
    el('span', 'cpanel__meter-value', row).textContent = `${Math.round(value)}`;
  }

  // ---- the neighbourhood -------------------------------------------------------------------------

  private renderNeighbours(): void {
    const meters = el('div', 'cpanel__meters', this.body);
    this.meter(meters, '😊', this.t('communityMood'), this.src.mood);
    this.meter(meters, '🏘️', this.t('communitySociety'), this.src.society);
    this.p(this.t('communityExplain'));
    const list = el('div', 'cpanel__people', this.body);
    for (const n of this.src.neighbours()) {
      const card = el('div', 'cpanel__person', list);
      const top = el('div', 'cpanel__person-top', card);
      el('span', 'cpanel__avatar', top).textContent = n.def.emoji;
      const who = el('div', 'cpanel__who', top);
      el('b', '', who).textContent = n.def.name;
      el('small', '', who).textContent = n.hearts > 0 ? `${'❤️'.repeat(Math.min(5, n.hearts))}${n.hearts > 5 ? ` ×${n.hearts}` : ''}` : this.t('communityNotMet');
      el('p', 'cpanel__life', card).textContent = this.t(n.def.life);
      const status = el('p', 'cpanel__status', card);
      if (n.asking) status.textContent = `❗ ${TASKS[n.asking].emoji} ${this.t(TASKS[n.asking].title)}`;
      else {
        const done = (Object.entries(n.helped) as Array<[TaskKind, number]>).filter(([, c]) => c > 0);
        status.textContent = done.length > 0 ? done.map(([k]) => TASKS[k].emoji).join(' ') : '';
      }
    }
  }

  // ---- forgiveness: every robber you met ------------------------------------------------------------

  private renderForgive(): void {
    this.p(this.t('forgiveExplain'));
    const table = el('table', 'cpanel__table', this.body);
    const head = el('tr', '', el('thead', '', table));
    for (const k of ['forgiveName', 'forgiveRobbed', 'forgiveForgiven', 'forgiveRestored', 'forgiveReported', 'forgiveInclination', 'forgiveStatus'] as const) {
      el('th', '', head).textContent = this.t(k);
    }
    const tbody = el('tbody', '', table);
    for (const def of ROBBERS) {
      const r = this.src.robbers.get(def.id);
      if (!r) continue;
      const tr = el('tr', '', tbody);
      el('td', '', tr).textContent = def.name;
      for (const n of [r.robbed, r.forgiven, r.restored, r.reported]) el('td', 'is-num', tr).textContent = String(n);
      const inc = el('td', '', tr);
      const bar = el('i', 'cpanel__mini-bar', inc);
      el('b', '', bar).style.width = `${Math.round(r.inclination * 100)}%`;
      inc.setAttribute('aria-label', `${Math.round(r.inclination * 100)}%`);
      el('td', '', tr).textContent = r.changed ? `🌱 ${this.t('forgiveChanged')}` : r.jail > 0 ? `🚓 ${this.t('forgiveJail')}` : `🦹 ${this.t('forgiveStill')}`;
    }
    this.p(this.t('forgiveMilestonesInfo'), 'cpanel__note');
  }

  // ---- the Society Lab ---------------------------------------------------------------------------------

  private renderLab(): void {
    const lab = this.src.lab;
    this.p(this.t('labIntro'));
    const presets = el('div', 'cpanel__presets', this.body);
    for (const persp of PERSPECTIVES) {
      const b = el('button', `cpanel__preset${lab.preset === persp.id ? ' is-on' : ''}`, presets);
      b.textContent = `${persp.emoji} ${this.t(persp.name)}`;
      b.addEventListener('click', () => {
        lab.beliefs = { ...persp.beliefs };
        lab.policy = { ...persp.policy };
        lab.preset = persp.id;
        this.result = null;
        this.render();
        this.run();
      });
    }
    const grid = el('div', 'cpanel__sliders', this.body);
    const group = (title: StringKey): HTMLDivElement => {
      const g = el('div', 'cpanel__slider-group', grid);
      el('h3', '', g).textContent = this.t(title);
      return g;
    };
    const slider = (parent: HTMLElement, label: string, help: string | null, value: number, set: (v: number) => void): void => {
      const row = el('label', 'cpanel__slider', parent);
      const name = el('span', 'cpanel__slider-name', row);
      name.textContent = label;
      const input = el('input', '', row);
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(Math.round(value * 100));
      const out = el('output', '', row);
      out.textContent = input.value;
      if (help) el('small', 'cpanel__slider-help', row).textContent = help;
      input.addEventListener('input', () => {
        out.textContent = input.value;
        set(Number(input.value) / 100);
        lab.preset = 'custom';
        for (const b of presets.querySelectorAll('.cpanel__preset')) b.classList.remove('is-on');
      });
      input.addEventListener('change', () => this.run());
    };
    const g1 = group('labBeliefs');
    for (const [k, label, help] of BELIEF_KEYS) slider(g1, this.t(label), this.t(help), lab.beliefs[k], (v) => (lab.beliefs[k] = v));
    const g2 = group('labPolicy');
    for (const [k, label] of POLICY_KEYS) slider(g2, this.t(label), null, lab.policy[k], (v) => (lab.policy[k] = v));
    el('small', 'cpanel__slider-help', g2).textContent = this.t('labPolicyHelp');

    const actions = el('div', 'cpanel__actions', this.body);
    const run = iconButton('map-btn map-btn--primary cpanel__run', 'play', this.t('labRun'), true, actions);
    run.addEventListener('click', () => this.run());
    const seed = el('button', 'map-btn', actions);
    seed.textContent = this.t('labNewSeed');
    seed.addEventListener('click', () => {
      lab.seed = (lab.seed * 48271 + 11) % 2147483647;
      this.run();
    });
    const play = el('label', 'cpanel__play', actions);
    const box = el('input', '', play);
    box.type = 'checkbox';
    box.checked = lab.play;
    box.addEventListener('change', () => (lab.play = box.checked));
    el('span', '', play).textContent = this.t('labPlay');

    el('div', 'cpanel__result', this.body);
    this.run();
    this.renderTimeline();
  }

  /** Every "did you know" you've come across, in time order: the Bible first, then by year. */
  private renderTimeline(): void {
    const box = el('section', 'cpanel__timeline', this.body);
    const found = this.src.timeline();
    el('h3', 'cpanel__chart-title', box).textContent = `🕰️ ${this.t('timelineTitle')} (${found.length} / ${FAITH_FACTS.length})`;
    if (found.length === 0) {
      el('p', 'cpanel__p', box).textContent = this.t('timelineEmpty');
      return;
    }
    const list = el('ol', 'cpanel__tl', box);
    for (const { fact, when } of found) {
      const li = el('li', 'cpanel__tl-item', list);
      el('span', 'cpanel__tl-when', li).textContent = when;
      const body = el('div', 'cpanel__tl-body', li);
      el('p', '', body).textContent = this.t(fact.text);
      el('small', '', body).textContent = this.t(fact.source);
      if (fact.others) el('p', 'cpanel__tl-others', body).textContent = `🤝 ${this.t(fact.others)}`;
    }
  }

  private run(): void {
    const lab = this.src.lab;
    this.result = simulate({ beliefs: lab.beliefs, policy: lab.policy, seed: lab.seed });
    const box = this.body.querySelector('.cpanel__result') as HTMLDivElement | null;
    if (!box) return;
    box.replaceChildren();
    const res = this.result;
    el('h3', 'cpanel__chart-title', box).textContent = this.t('labChartTitle');
    const legend = el('div', 'cpanel__legend', box);
    for (const [, label, color] of SERIES) {
      const item = el('span', 'cpanel__legend-item', legend);
      const sw = el('i', '', item);
      sw.style.background = color;
      el('span', '', item).textContent = this.t(label);
    }
    const wrap = el('div', 'cpanel__chart', box);
    const canvas = el('canvas', '', wrap);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', this.t('labChartTitle'));
    const tip = el('div', 'cpanel__tip', wrap);
    tip.hidden = true;
    this.drawChart(canvas, tip, res);

    const sum = el('div', 'cpanel__summary', box);
    const stat = (label: StringKey, value: string): void => {
      const s = el('div', 'cpanel__stat', sum);
      el('b', '', s).textContent = value;
      el('small', '', s).textContent = this.t(label);
    };
    const last = (a: number[]): number => Math.round(a[a.length - 1] ?? 0);
    stat('labSafety', `${last(res.safety)}`);
    stat('labTrust', `${last(res.trust)}`);
    stat('labWellbeing', `${last(res.wellbeing)}`);
    stat('labChangedCount', `${res.changedCount} / ${res.offenders}`);
    stat('labThefts', `${res.thefts}`);
    stat('labCaught', `${res.caught}`);
    stat('labForgivenTotal', `${res.forgiven}`);
    stat('labRestoredTotal', `${res.restored}`);
    stat('labReportedTotal', `${res.reported}`);
    el('p', 'cpanel__reading', box).textContent = this.reading(res);
    if (res.maxForgivenOne >= 100) el('p', 'cpanel__note', box).textContent = this.t('labHundred');

    // The same numbers as a table (for screen readers, or to read exact values).
    const details = el('details', 'cpanel__details', box);
    el('summary', '', details).textContent = this.t('labTable');
    const table = el('table', 'cpanel__table', details);
    const hr = el('tr', '', el('thead', '', table));
    el('th', '', hr).textContent = this.t('labWeek');
    for (const [, label] of SERIES) el('th', '', hr).textContent = this.t(label);
    const tb = el('tbody', '', table);
    for (let w = 3; w < res.safety.length; w += 4) {
      const tr = el('tr', '', tb);
      el('td', 'is-num', tr).textContent = String(w + 1);
      for (const [k] of SERIES) el('td', 'is-num', tr).textContent = String(Math.round(res[k][w] ?? 0));
    }
    el('p', 'cpanel__note', box).textContent = this.t('labNote');
  }

  /** A one-line reading of the year: what went up, what went down. */
  private reading(res: SimResult): string {
    const end = (a: number[]): number => a[a.length - 1] ?? 0;
    const parts: string[] = [];
    const safe = end(res.safety);
    const trust = end(res.trust);
    parts.push(this.t(safe >= 60 ? 'labReadSafeHigh' : safe >= 45 ? 'labReadSafeMid' : 'labReadSafeLow'));
    parts.push(this.t(trust >= 60 ? 'labReadTrustHigh' : trust >= 45 ? 'labReadTrustMid' : 'labReadTrustLow'));
    const share = res.changedCount / Math.max(1, res.offenders);
    parts.push(this.t(share >= 0.6 ? 'labReadChangedMany' : share >= 0.25 ? 'labReadChangedSome' : 'labReadChangedFew'));
    return parts.join(' ');
  }

  /** Four lines over 52 weeks on one 0–100 axis, labeled at their ends; hover shows the week's values. */
  private drawChart(canvas: HTMLCanvasElement, tip: HTMLDivElement, res: SimResult): void {
    const W = 640;
    const H = 250;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = '100%';
    canvas.style.aspectRatio = `${W} / ${H}`;
    const g = canvas.getContext('2d');
    if (!g) return;
    const pad = { l: 34, r: 92, t: 10, b: 26 };
    const n = res.safety.length;
    const x = (i: number): number => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
    const y = (v: number): number => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
    const font = "600 12px 'Segoe UI Rounded', 'Arial Rounded MT Bold', 'Nunito', 'Trebuchet MS', system-ui, sans-serif";
    const paint = (hover: number | null): void => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.font = font;
      // Recessive grid and axis labels.
      g.strokeStyle = '#e4e1d8';
      g.lineWidth = 1;
      g.fillStyle = '#6b6f78';
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      for (const v of [0, 25, 50, 75, 100]) {
        g.beginPath();
        g.moveTo(pad.l, y(v) + 0.5);
        g.lineTo(W - pad.r, y(v) + 0.5);
        g.stroke();
        g.fillText(String(v), pad.l - 6, y(v));
      }
      g.textAlign = 'center';
      g.textBaseline = 'top';
      for (const w of [1, 13, 26, 39, 52]) if (w <= n) g.fillText(`${this.t('labWeekShort')} ${w}`, x(w - 1), H - pad.b + 8);
      // The lines (2px).
      g.lineWidth = 2;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      const ends: Array<{ y: number; label: string; color: string }> = [];
      for (const [k, label, color] of SERIES) {
        const data = res[k];
        g.strokeStyle = color;
        g.beginPath();
        data.forEach((v, i) => (i === 0 ? g.moveTo(x(i), y(v)) : g.lineTo(x(i), y(v))));
        g.stroke();
        ends.push({ y: y(data[n - 1] ?? 0), label: this.t(label), color });
      }
      // Direct labels at the line ends, nudged apart so they never overlap.
      ends.sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) {
        const prev = ends[i - 1];
        const cur = ends[i];
        if (prev && cur && cur.y - prev.y < 14) cur.y = prev.y + 14;
      }
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      for (const e of ends) {
        g.fillStyle = e.color;
        g.fillRect(W - pad.r + 6, e.y - 1, 8, 2);
        g.fillStyle = '#2a2f3a';
        g.fillText(e.label, W - pad.r + 18, e.y, pad.r - 20);
      }
      if (hover !== null) {
        g.strokeStyle = '#9aa0a8';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x(hover) + 0.5, pad.t);
        g.lineTo(x(hover) + 0.5, H - pad.b);
        g.stroke();
        for (const [k, , color] of SERIES) {
          const v = res[k][hover] ?? 0;
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.arc(x(hover), y(v), 5, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = color;
          g.beginPath();
          g.arc(x(hover), y(v), 4, 0, Math.PI * 2);
          g.fill();
        }
      }
    };
    paint(null);
    const move = (clientX: number): void => {
      const rect = canvas.getBoundingClientRect();
      const px = ((clientX - rect.left) / rect.width) * W;
      if (px < pad.l - 10 || px > W - pad.r + 10) return hide();
      const i = Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1))));
      paint(i);
      tip.hidden = false;
      tip.replaceChildren();
      el('b', '', tip).textContent = `${this.t('labWeek')} ${i + 1}`;
      for (const [k, label, color] of SERIES) {
        const row = el('div', 'cpanel__tip-row', tip);
        el('i', '', row).style.background = color;
        el('span', '', row).textContent = this.t(label);
        el('b', '', row).textContent = String(Math.round(res[k][i] ?? 0));
      }
      const left = (x(i) / W) * rect.width;
      tip.style.left = `${Math.min(rect.width - 170, Math.max(0, left + 12))}px`;
    };
    const hide = (): void => {
      paint(null);
      tip.hidden = true;
    };
    canvas.addEventListener('pointermove', (e) => move(e.clientX));
    canvas.addEventListener('pointerdown', (e) => move(e.clientX));
    canvas.addEventListener('pointerleave', hide);
  }

  // ---- the perspectives ---------------------------------------------------------------------------------

  private renderViews(): void {
    this.p(this.t('viewsIntro'));
    const list = el('div', 'cpanel__views', this.body);
    for (const persp of PERSPECTIVES) {
      const card = el('div', 'cpanel__view', list);
      el('h3', '', card).textContent = `${persp.emoji} ${this.t(persp.name)}`;
      el('p', '', card).textContent = this.t(persp.text);
      el('small', '', card).textContent = this.t(persp.source);
    }
    this.p(this.t('labNote'), 'cpanel__note');
  }
}
