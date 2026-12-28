import { el } from './dom';

export interface Insight {
  emoji: string;
  title: string;
  /** The yin-yang frame for the three lines below. */
  frame: string;
  /** Each line: its label (One side, The other side, Together) and text. */
  justice: [string, string];
  mercy: [string, string];
  together: [string, string];
  /** "Did you know…" (with source and when), and the same value elsewhere. */
  fact?: { label: string; text: string; source: string; when: string; othersLabel: string; others?: string };
  ok: string;
}

/**
 * A card at the side of the screen after a choice, yin-yang style: ☀️ one
 * side, 🌙 the other side and ☯️ together (how the two make a whole); then
 * "✝️ Did you know…" and "🤝 Also
 * elsewhere". It doesn't stop the game: it goes away by itself after a
 * while, or with its button.
 */
export class InsightCard {
  readonly root: HTMLDivElement;
  private timer = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'insight', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(c: Insight, seconds = 28): void {
    this.root.replaceChildren();
    const head = el('div', 'insight__head', this.root);
    el('span', 'insight__emoji', head).textContent = c.emoji;
    el('b', 'insight__title', head).textContent = c.title;
    el('p', 'insight__frame', this.root).textContent = c.frame;
    const sides = el('div', 'insight__sides', this.root);
    for (const [cls, mark, [label, text]] of [['justice', '☀️', c.justice], ['mercy', '🌙', c.mercy], ['together', '☯️', c.together]] as const) {
      const row = el('div', `insight__side insight__side--${cls}`, sides);
      el('span', 'insight__mark', row).textContent = mark;
      const body = el('div', '', row);
      el('b', 'insight__side-label', body).textContent = label;
      el('p', '', body).textContent = text;
    }
    if (c.fact) {
      const f = el('div', 'insight__fact', this.root);
      el('b', 'insight__label', f).textContent = c.fact.label;
      el('p', '', f).textContent = c.fact.text;
      el('small', 'insight__source', f).textContent = `${c.fact.source} · ${c.fact.when}`;
      if (c.fact.others) {
        const o = el('div', 'insight__others', this.root);
        el('b', 'insight__label', o).textContent = c.fact.othersLabel;
        el('p', '', o).textContent = c.fact.others;
      }
    }
    const ok = el('button', 'map-btn insight__ok', this.root);
    ok.textContent = c.ok;
    ok.addEventListener('click', () => this.hide());
    this.root.hidden = false;
    this.timer = seconds;
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** Seconds of play (the card counts down while you play). */
  update(dt: number): void {
    if (this.root.hidden) return;
    this.timer -= dt;
    if (this.timer <= 0) this.hide();
  }

  dispose(): void {
    this.root.remove();
  }
}
