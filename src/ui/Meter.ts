import { el } from './dom';
import { icon, type IconName } from './icons';

export interface MeterOptions {
  icon: IconName;
  label: string;
  /** How many steps; with `names` each step has a name, otherwise it counts from 0 up to `steps`. */
  steps: number;
  names?: readonly string[];
  set: (value: number) => void;
}

/** A setting that is on or off. */
export function toggle(parent: HTMLElement, options: { icon: IconName; label: string; set: (on: boolean) => void }): { show(on: boolean): void } {
  const b = el('button', 'settings__row', parent);
  b.type = 'button';
  b.dataset.stop = '';
  b.setAttribute('role', 'switch');
  const label = el('span', 'settings__label', b);
  label.innerHTML = icon(options.icon);
  label.append(options.label);
  el('span', 'switch', b);
  const show = (on: boolean): void => b.setAttribute('aria-checked', String(on));
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-checked') !== 'true';
    show(on);
    options.set(on);
  });
  return { show };
}

/** A setting with a few steps: left and right (the menu sends `menu:step`), or press a step. */
export function meter(parent: HTMLElement, options: MeterOptions): { show(value: number): void } {
  const { names, steps } = options;
  const row = el('div', 'settings__row meter', parent);
  row.tabIndex = 0;
  row.dataset.stop = '';
  row.setAttribute('role', 'slider');
  row.setAttribute('aria-label', options.label);
  const lowest = 0;
  const highest = names ? steps - 1 : steps;
  row.setAttribute('aria-valuemin', String(lowest));
  row.setAttribute('aria-valuemax', String(highest));
  const label = el('span', 'settings__label', row);
  label.innerHTML = icon(options.icon);
  label.append(options.label);
  const side = el('span', 'meter__side', row);
  const word = el('span', 'meter__value', side);
  const bar = el('span', 'meter__bar', side);
  const cells = Array.from({ length: steps }, () => el('i', '', bar));
  let value = lowest;
  const show = (next: number): void => {
    value = Math.min(highest, Math.max(lowest, next));
    const filled = names ? value + 1 : value;
    cells.forEach((c, i) => c.classList.toggle('is-on', i < filled));
    const text = names?.[value] ?? `${Math.round((value / highest) * 100)}%`;
    word.textContent = text;
    row.setAttribute('aria-valuenow', String(value));
    row.setAttribute('aria-valuetext', text);
  };
  const change = (next: number): void => {
    const before = value;
    show(next);
    if (value !== before) options.set(value);
  };
  row.addEventListener('menu:step', (e) => change(value + (e as CustomEvent<number>).detail));
  // Press or drag along the bar.
  const at = (e: PointerEvent): void => {
    const r = bar.getBoundingClientRect();
    const cell = Math.ceil(((e.clientX - r.left) / r.width) * steps);
    change(names ? cell - 1 : cell);
  };
  bar.addEventListener('pointerdown', (e) => {
    bar.setPointerCapture(e.pointerId);
    at(e);
  });
  bar.addEventListener('pointermove', (e) => {
    if (bar.hasPointerCapture(e.pointerId)) at(e);
  });
  show(value);
  return { show };
}
