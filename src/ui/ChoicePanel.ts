import { el } from './dom';

export interface Choice {
  label: string;
  /** Picked: do something (the panel stays open unless the callback closes it). */
  pick: () => void;
  /** Highlighted (the current floor in the lift). */
  current?: boolean;
}

/**
 * A small speech-bubble window at the bottom of the screen: who's talking
 * (emoji and name), what they say, and big answer buttons. Used for chatting
 * with staff inside buildings and for the lift's floor buttons.
 */
export class ChoicePanel {
  readonly root: HTMLDivElement;
  private readonly who: HTMLDivElement;
  private readonly text: HTMLParagraphElement;
  private readonly buttons: HTMLDivElement;

  constructor(parent: HTMLElement, onBackdrop: () => void) {
    this.root = el('div', 'choice', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) onBackdrop();
    });
    const card = el('div', 'choice__card', this.root);
    this.who = el('div', 'choice__who', card);
    this.text = el('p', 'choice__text', card);
    this.text.setAttribute('aria-live', 'polite');
    this.buttons = el('div', 'choice__buttons', card);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(emoji: string, name: string, text: string, choices: Choice[]): void {
    this.root.hidden = false;
    this.who.innerHTML = `<span class="choice__avatar"></span><b></b>`;
    (this.who.querySelector('.choice__avatar') as HTMLElement).textContent = emoji;
    (this.who.querySelector('b') as HTMLElement).textContent = name;
    this.text.textContent = text;
    this.buttons.replaceChildren();
    for (const c of choices) {
      const b = el('button', `map-btn choice__btn${c.current ? ' is-current' : ''}`, this.buttons);
      b.textContent = c.label;
      b.addEventListener('click', () => c.pick());
    }
  }

  hide(): void {
    this.root.hidden = true;
  }
}
