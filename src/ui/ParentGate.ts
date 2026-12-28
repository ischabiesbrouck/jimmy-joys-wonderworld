import type { I18n } from '../core/I18n';
import { el } from './dom';

/**
 * A grown-up check before anything leaves the game: a times-table question
 * a young child won't simply answer (a gentle speed bump, not security).
 * Only the right answer runs `onPass`; a wrong one says so and asks again.
 */
export class ParentGate {
  private readonly root: HTMLDivElement;
  private readonly question: HTMLParagraphElement;
  private readonly input: HTMLInputElement;
  private readonly status: HTMLParagraphElement;
  private readonly i18n: I18n;
  private answer = 0;
  private onPass: (() => void) | null = null;

  constructor(parent: HTMLElement, i18n: I18n) {
    this.i18n = i18n;
    this.root = el('div', 'pgate', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    const card = el('form', 'pgate__card', this.root);
    el('h3', 'pgate__title', card).textContent = i18n.t('parentGateTitle');
    el('p', 'pgate__text', card).textContent = i18n.t('parentGateText');
    this.question = el('p', 'pgate__question', card);
    this.input = el('input', 'pgate__input', card);
    this.input.type = 'text';
    this.input.inputMode = 'numeric';
    this.input.autocomplete = 'off';
    this.input.setAttribute('aria-label', i18n.t('parentGateTitle'));
    this.status = el('p', 'pgate__status', card);
    this.status.setAttribute('role', 'status');
    const row = el('div', 'pgate__row', card);
    const cancel = el('button', 'map-btn', row);
    cancel.type = 'button';
    cancel.textContent = i18n.t('parentGateCancel');
    cancel.addEventListener('click', () => this.close());
    const ok = el('button', 'map-btn map-btn--primary', row);
    ok.type = 'submit';
    ok.textContent = i18n.t('parentGateOk');
    card.addEventListener('submit', (e) => {
      e.preventDefault();
      if (Number(this.input.value.trim()) === this.answer) {
        const cb = this.onPass;
        this.close();
        cb?.();
      } else {
        this.status.textContent = i18n.t('parentGateWrong');
        this.ask();
      }
    });
    // Keys typed here must not drive the explorer.
    this.root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.close();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(onPass: () => void): void {
    this.onPass = onPass;
    this.status.textContent = '';
    this.ask();
    this.root.hidden = false;
    this.input.focus();
  }

  close(): void {
    this.root.hidden = true;
    this.onPass = null;
  }

  dispose(): void {
    this.root.remove();
  }

  private ask(): void {
    const a = 6 + Math.floor(Math.random() * 4);
    const b = 6 + Math.floor(Math.random() * 4);
    this.answer = a * b;
    this.question.textContent = this.i18n.t('parentGateQuestion').replace('{a}', String(a)).replace('{b}', String(b));
    this.input.value = '';
  }
}
