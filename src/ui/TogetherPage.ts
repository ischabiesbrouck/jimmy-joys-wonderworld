import type { Engine } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { cleanCode, isCode } from '../net/Session';
import { HOST_ID, type Multiplayer } from '../systems/Multiplayer';
import { el } from './dom';
import type { GameMenu } from './GameMenu';
import { icon, type IconName } from './icons';

/** The menu page for playing together: find each other, let people in, see who's there. */
export class TogetherPage {
  private readonly menu: GameMenu;
  private readonly engine: Engine;
  private readonly game: Multiplayer;
  private typed = '';

  constructor(menu: GameMenu, engine: Engine, game: Multiplayer) {
    this.menu = menu;
    this.engine = engine;
    this.game = game;
    menu.togetherBody.classList.add('together');
    menu.onTogether = () => this.draw();
    menu.knocking = () => game.session.waiting.length > 0;
    game.onChange = () => this.draw();
    this.draw();
  }

  private t(key: StringKey): string {
    return this.engine.i18n.t(key);
  }

  private draw(): void {
    const body = this.menu.togetherBody;
    // (Someone else joining mustn't take the code from under your fingers.)
    const typing = document.activeElement instanceof HTMLInputElement && body.contains(document.activeElement);
    const { session } = this.game;
    body.replaceChildren();
    if (session.note) this.text(this.t(`togetherNote_${session.note}`), 'together__note');
    switch (session.phase) {
      case 'off': this.start(); break;
      case 'searching':
        this.text(this.t('togetherSearching'));
        this.button('close', 'togetherStop', () => session.stop());
        break;
      case 'found':
        this.text(`${this.game.nameOf(session.hostName)} ${this.t('togetherFound')}`);
        this.button('people', 'togetherAsk', () => session.ask(), true);
        this.button('door', 'togetherOwn', () => void session.startOwn());
        this.button('close', 'togetherStop', () => session.stop());
        break;
      case 'asking':
        this.text(`${this.t('togetherAsking')} ${this.game.nameOf(session.hostName)}…`);
        this.button('close', 'togetherStop', () => session.stop());
        break;
      default: this.playing();
    }
    if (typing) body.querySelector('input')?.focus();
    this.menu.refocus();
  }

  private start(): void {
    const { session } = this.game;
    this.text(this.t('togetherIntro'));
    this.button('people', 'togetherSearch', () => void session.start(), true);

    this.heading('togetherCode');
    this.text(this.t('togetherCodeHint'));
    const row = el('div', 'together__code', this.menu.togetherBody);
    const input = el('input', 'together__input', row);
    input.dataset.stop = '';
    input.maxLength = 8;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'characters');
    input.setAttribute('aria-label', this.t('togetherCode'));
    input.value = this.typed;
    const join = this.button('check', 'togetherJoin', () => void session.join(this.typed), false, row);
    const check = (): void => {
      input.value = this.typed = cleanCode(input.value);
      join.disabled = !isCode(this.typed);
    };
    input.addEventListener('input', check);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && isCode(this.typed)) void session.join(this.typed);
      // The menu doesn't hear the keys you type here, so the way out is ours to give.
      if (e.key === 'Escape' || e.key === 'ArrowUp') this.menu.togetherBody.querySelector<HTMLElement>('button[data-stop]')?.focus();
      if (e.key === 'ArrowDown') (join.disabled ? rename : join).focus();
    });

    this.heading('togetherYou');
    const you = this.row(this.game.nameOf(session.name));
    const rename = this.button('dance', 'togetherOther', () => this.game.rename(), false, you);
    rename.innerHTML = '';
    rename.textContent = this.t('togetherOther');
    this.text(this.t('togetherPrivacy'), 'together__small');
    check();
  }

  private playing(): void {
    const { game } = this;
    const { session } = game;
    const isHost = session.phase === 'host';
    const waiting = session.waiting;
    for (const m of waiting) {
      const row = this.row(`${game.nameOf(m.name)} ${this.t('togetherWants')}`, 'together__row--ask');
      this.button('check', 'togetherYes', () => session.answer(m.id, true), true, row);
      this.button('close', 'togetherNo', () => session.answer(m.id, false), false, row);
    }
    if (waiting.length) this.text(this.t('togetherKnow'), 'together__small');
    else if (isHost && session.members.length === 1) this.text(this.t('togetherOpen'));

    this.heading('togetherPlayers');
    for (const m of session.members) {
      const mine = m.id === session.me;
      const row = this.row(`${game.nameOf(m.name)}${mine ? ` (${this.t('togetherMe')})` : ''}`);
      if (mine) continue;
      const go = this.button('pin', 'togetherGo', () => {
        if (game.canTravel) void game.visit(m.id);
        else this.text(this.t('togetherCant'), 'together__note');
      }, false, row);
      go.dataset.friend = String(m.id);
      if (isHost && m.id !== HOST_ID) this.button('close', 'togetherRemove', () => session.remove(m.id), false, row, true);
    }
    if (session.code) {
      this.heading('togetherYourCode');
      el('p', 'together__big', this.menu.togetherBody).textContent = session.code;
    }
    this.button('close', 'togetherLeave', () => session.stop());
  }

  private text(text: string, className = 'together__text'): void {
    el('p', className, this.menu.togetherBody).textContent = text;
  }

  private heading(key: StringKey): void {
    el('h3', 'menu__group', this.menu.togetherBody).textContent = this.t(key);
  }

  private row(text: string, className = ''): HTMLElement {
    const row = el('div', `together__row ${className}`, this.menu.togetherBody);
    el('span', '', row).textContent = text;
    return row;
  }

  private button(name: IconName, label: StringKey, run: () => void, main = false, parent: HTMLElement = this.menu.togetherBody, small = false): HTMLButtonElement {
    const b = el('button', `together__button${main ? ' is-main' : ''}${small ? ' is-small' : ''}`, parent);
    b.type = 'button';
    b.dataset.stop = '';
    b.innerHTML = icon(name);
    if (small) {
      b.setAttribute('aria-label', this.t(label));
      b.title = this.t(label);
    } else b.append(this.t(label));
    b.addEventListener('click', run);
    return b;
  }
}
