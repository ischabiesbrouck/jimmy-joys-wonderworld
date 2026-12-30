import type { StringKey } from '../../../core/I18n';
import { el, iconButton } from '../../../ui/dom';
import type { Cell } from '../PlayCard';
import type { Kit, SmallGame } from './Kit';

/** A window in the middle of the screen with a game in it. */
class Board {
  readonly body: HTMLElement;
  private readonly root: HTMLElement;
  private readonly note: HTMLElement;

  constructor(kit: Kit, title: StringKey, kind: string, quit: () => void) {
    kit.engine.input.releasePointer();
    this.root = el('div', 'board', kit.engine.uiRoot);
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', kit.t(title));
    const card = el('div', 'board__card', this.root);
    const head = el('div', 'board__head', card);
    el('h2', '', head).textContent = kit.t(title);
    this.note = el('p', 'board__note', head);
    this.note.setAttribute('role', 'status');
    iconButton('map-btn map-btn--icon', 'close', kit.t('playStop'), false, head).addEventListener('click', quit);
    this.body = el('div', `board__body board__body--${kind}`, card);
    this.root.addEventListener('keydown', (e) => this.arrows(e));
  }

  say(text: string): void {
    this.note.textContent = text;
  }

  close(): void {
    this.root.remove();
  }

  /** The arrow keys walk over the cards. */
  private arrows(e: KeyboardEvent): void {
    const all = [...this.body.querySelectorAll<HTMLButtonElement>('button')];
    const cols = getComputedStyle(this.body).gridTemplateColumns.split(' ').length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (!step) return;
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[i < 0 ? 0 : Math.min(all.length - 1, Math.max(0, i + step))]?.focus();
    e.preventDefault();
  }
}

const PICTURES = ['🦊', '🐻', '🦉', '🐢', '🦋', '🐟', '🌻', '🍄'] as const;

/** Sixteen cards, eight pairs: find them in as few turns as you can. */
export class Memory implements SmallGame {
  readonly window = true;
  readonly atOnce = true;
  result: number | null = null;
  private turns = 0;
  private pairs = 0;
  private open: number[] = [];
  private back = 0;
  private done = 0;
  private quit = false;
  private readonly kit: Kit;
  private readonly board: Board;
  private readonly cards: Array<{ b: HTMLButtonElement; picture: string; found: boolean }>;

  constructor(kit: Kit) {
    this.kit = kit;
    this.board = new Board(kit, 'gameMemory', 'memory', () => (this.quit = true));
    const deck = [...PICTURES, ...PICTURES];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j]!, deck[i]!];
    }
    this.cards = deck.map((picture, i) => {
      const b = el('button', 'board__tile', this.board.body);
      b.type = 'button';
      b.setAttribute('aria-label', `${kit.t('memoryCard')} ${i + 1}`);
      el('span', '', b);
      b.addEventListener('click', () => this.turn(i));
      return { b, picture, found: false };
    });
    this.cards[0]!.b.focus();
    this.tell();
  }

  private tell(): void {
    this.board.say(`${this.kit.t('memoryTurns')}: ${this.turns}`);
  }

  private flip(i: number, up: boolean): void {
    const c = this.cards[i]!;
    c.b.classList.toggle('is-open', up);
    c.b.firstElementChild!.textContent = up ? c.picture : '';
    c.b.setAttribute('aria-label', up ? c.picture : `${this.kit.t('memoryCard')} ${i + 1}`);
  }

  private turn(i: number): void {
    if (this.cards[i]!.found || this.open.includes(i) || this.pairs === PICTURES.length) return;
    // (Quick players needn't wait for the last two to be turned back.)
    if (this.open.length === 2) this.hide();
    this.open.push(i);
    this.flip(i, true);
    this.kit.sound('tick');
    if (this.open.length < 2) return;
    this.turns++;
    this.tell();
    const [a, b] = this.open as [number, number];
    if (this.cards[a]!.picture === this.cards[b]!.picture) {
      for (const k of this.open) {
        this.cards[k]!.found = true;
        this.cards[k]!.b.classList.add('is-found');
      }
      this.open = [];
      this.pairs++;
      this.kit.sound('good');
    } else this.back = 1.1;
  }

  private hide(): void {
    for (const k of this.open) this.flip(k, false);
    this.open = [];
    this.back = 0;
  }

  update(dt: number): void {
    if (this.back > 0) {
      this.back -= dt;
      if (this.back <= 0) this.hide();
    }
    if (this.pairs === PICTURES.length) {
      this.done += dt;
      if (this.done > 0.9) this.result = this.turns;
    }
  }

  cells(): Cell[] {
    return [];
  }

  away(): boolean {
    return this.quit;
  }

  end(): void {
    this.board.close();
  }
}

/** The bells play a tune, one note longer every time; you play it back. */
export class BellTune implements SmallGame {
  readonly window = true;
  readonly atOnce = true;
  result: number | null = null;
  private readonly tune: number[] = [];
  private at = 0;
  private wait = 0.9;
  private phase: 'play' | 'you' | 'over' = 'play';
  private lit = -1;
  private litFor = 0;
  private good = 0;
  private quit = false;
  private readonly kit: Kit;
  private readonly board: Board;
  private readonly bells: HTMLButtonElement[];
  private readonly off: () => void;

  constructor(kit: Kit) {
    this.kit = kit;
    this.board = new Board(kit, 'gameBells', 'bells', () => (this.quit = true));
    this.bells = [0, 1, 2, 3].map((k) => {
      const b = el('button', `board__bell board__bell--${k}`, this.board.body);
      b.type = 'button';
      b.setAttribute('aria-label', `${kit.t('bellsBell')} ${k + 1}`);
      const s = 64 - k * 9;
      b.innerHTML = `<svg viewBox="0 0 64 72" width="${s * 1.5}" aria-hidden="true"><path d="M32 6c-3 0-5 2-5 5C16 14 13 25 12 38c-.6 8-3 12-7 16h54c-4-4-6.4-8-7-16-1-13-4-24-15-27 0-3-2-5-5-5z"/><circle cx="32" cy="60" r="6"/></svg><kbd>${k + 1}</kbd>`;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.hit(k);
      });
      b.addEventListener('click', (e) => {
        // (From the keyboard: Enter or space on the bell.)
        if (e.detail === 0) this.hit(k);
      });
      return b;
    });
    const keys = (e: KeyboardEvent): void => {
      const k = ['1', '2', '3', '4'].indexOf(e.key);
      if (k >= 0 && !e.repeat) this.hit(k);
    };
    window.addEventListener('keydown', keys);
    this.off = () => window.removeEventListener('keydown', keys);
    this.longer();
  }

  private longer(): void {
    this.tune.push(Math.floor(Math.random() * 4));
    this.phase = 'play';
    this.at = 0;
    this.wait = 0.9;
    this.board.say(this.kit.t('bellsListen'));
  }

  private light(k: number, seconds: number): void {
    this.lit = k;
    this.litFor = seconds;
    this.bells.forEach((b, i) => b.classList.toggle('is-lit', i === k));
  }

  private hit(k: number): void {
    if (this.phase !== 'you') return;
    this.light(k, 0.28);
    if (this.tune[this.at] !== k) {
      this.phase = 'over';
      this.wait = 1.1;
      this.kit.sound('bad');
      this.board.say(this.kit.t('bellsWrong'));
      return;
    }
    this.kit.sound('note', k);
    this.at++;
    if (this.at < this.tune.length) return;
    this.good = this.tune.length;
    this.longer();
  }

  update(dt: number): void {
    if (this.lit >= 0) {
      this.litFor -= dt;
      if (this.litFor <= 0) this.light(-1, 0);
    }
    if (this.phase === 'you') return;
    this.wait -= dt;
    if (this.wait > 0) return;
    if (this.phase === 'over') {
      this.result = this.good;
      return;
    }
    const pace = Math.max(0.3, 0.62 - this.tune.length * 0.03);
    if (this.at < this.tune.length) {
      const k = this.tune[this.at++]!;
      this.light(k, pace * 0.7);
      this.kit.sound('note', k);
      this.wait = pace;
    } else {
      this.phase = 'you';
      this.at = 0;
      this.board.say(`${this.kit.t('bellsYou')} (${this.tune.length})`);
    }
  }

  cells(): Cell[] {
    return [];
  }

  away(): boolean {
    return this.quit;
  }

  end(): void {
    this.off();
    this.board.close();
  }
}
