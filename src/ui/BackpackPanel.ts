import { ITEMS, type ItemId, type ItemUse } from '../config/items';
import type { I18n, StringKey } from '../core/I18n';
import { el, iconButton } from './dom';

export type PanelAction = ItemUse | 'hold' | 'putAway';

/**
 * The backpack screen: a grid of big item cards (emoji, name, how many),
 * and for the chosen item a row of big action buttons (hold, eat, drink,
 * throw, give, put away).
 */
export class BackpackPanel {
  readonly root: HTMLDivElement;
  private readonly grid: HTMLDivElement;
  private readonly actions: HTMLDivElement;
  private readonly empty: HTMLParagraphElement;
  private readonly quotes: HTMLDetailsElement;
  private readonly i18n: I18n;
  private selected: ItemId | null = null;

  constructor(parent: HTMLElement, i18n: I18n, onAction: (id: ItemId, action: PanelAction) => void, onClose: () => void) {
    this.i18n = i18n;
    const t = i18n.t.bind(i18n);
    this.root = el('div', 'backpack', parent);
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    const card = el('div', 'backpack__card', this.root);
    const bar = el('div', 'backpack__bar', card);
    el('h2', 'backpack__title', bar).textContent = t('backpackTitle');
    const close = iconButton('map-btn', 'close', t('mapClose'), true, bar);
    close.addEventListener('click', onClose);
    this.empty = el('p', 'backpack__empty', card);
    this.empty.textContent = t('backpackEmpty');
    this.grid = el('div', 'backpack__grid', card);
    this.actions = el('div', 'backpack__actions', card);
    this.quotes = el('details', 'backpack__quotes', card);
    this.actions.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button');
      const action = btn?.dataset.action as PanelAction | undefined;
      if (action && this.selected) onAction(this.selected, action);
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(items: ReadonlyMap<ItemId, number>, held: ItemId | null): void {
    this.root.hidden = false;
    this.render(items, held);
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** The quote book: texts swapped with neighbours (yours first, then theirs), each with its source. */
  setQuotes(title: string, empty: string, list: ReadonlyArray<{ theme: string; mine: string; mineSrc: string; theirs: string; theirsSrc: string; who: string }>): void {
    this.quotes.replaceChildren();
    const summary = el('summary', 'backpack__quotes-title', this.quotes);
    summary.textContent = `${title} (${list.length})`;
    if (list.length === 0) {
      el('p', 'backpack__empty', this.quotes).textContent = empty;
      return;
    }
    for (const q of list) {
      const item = el('div', 'backpack__quote', this.quotes);
      el('b', 'backpack__quote-theme', item).textContent = `${q.theme} · ${q.who}`;
      const mine = el('p', '', item);
      mine.textContent = `✝️ «${q.mine}»`;
      el('small', '', item).textContent = q.mineSrc;
      el('p', '', item).textContent = `«${q.theirs}»`;
      el('small', '', item).textContent = q.theirsSrc;
    }
  }

  render(items: ReadonlyMap<ItemId, number>, held: ItemId | null): void {
    const t = (k: StringKey): string => this.i18n.t(k);
    this.grid.replaceChildren();
    const ids = [...items.keys()].filter((id) => (items.get(id) ?? 0) > 0);
    this.empty.hidden = ids.length > 0;
    if (this.selected && !ids.includes(this.selected)) this.selected = null;
    this.selected ??= held ?? ids[0] ?? null;
    for (const id of ids) {
      const def = ITEMS[id];
      const b = el('button', `backpack__item${id === this.selected ? ' is-selected' : ''}${id === held ? ' is-held' : ''}`, this.grid);
      b.innerHTML = `<span class="backpack__emoji">${def.emoji}</span><span class="backpack__name"></span><span class="backpack__count">×${items.get(id)}</span>`;
      (b.querySelector('.backpack__name') as HTMLElement).textContent = t(def.name);
      b.addEventListener('click', () => {
        this.selected = id;
        this.render(items, held);
      });
    }
    this.actions.replaceChildren();
    if (!this.selected) return;
    const def = ITEMS[this.selected];
    const labels: Record<PanelAction, string> = { hold: t('hold'), putAway: t('putAway'), eat: t('eat'), drink: t('drink'), throw: t('throw'), give: t('give') };
    const list: PanelAction[] = [held === this.selected ? 'putAway' : 'hold', ...def.uses];
    for (const action of list) {
      const b = el('button', 'map-btn', this.actions);
      b.dataset.action = action;
      b.textContent = labels[action];
    }
  }
}
