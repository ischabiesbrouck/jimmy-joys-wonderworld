import { icon, type IconName } from './icons';

/** Create an element with a class name and optionally append it to a parent. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent?.appendChild(node);
  return node;
}

/**
 * Accessible button with an icon and optional visible label.
 * Every key action shows an icon so early readers are never stuck on text.
 */
export function iconButton(
  className: string,
  iconName: IconName,
  label: string,
  showLabel: boolean,
  parent?: HTMLElement,
): HTMLButtonElement {
  const button = el('button', className, parent);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = icon(iconName);
  if (showLabel) {
    const span = el('span', 'btn-label', button);
    span.textContent = label;
  }
  return button;
}

/** The column at the top of the screen where cards and messages go, one below the other so they never cover each other. */
export function notices(ui: HTMLElement): HTMLElement {
  return ui.querySelector<HTMLElement>(':scope > .notices') ?? el('div', 'notices', ui);
}

/** The small figures at the right of it (the neighbourhood, your job, web points). */
export function sideNotices(ui: HTMLElement): HTMLElement {
  const area = notices(ui);
  return area.querySelector<HTMLElement>(':scope > .notices__side') ?? el('div', 'notices__side', area);
}

/** addEventListener that returns its own remover, for tidy dispose() methods. */
export function listen<E extends Event>(
  target: EventTarget,
  type: string,
  handler: (event: E) => void,
  options?: AddEventListenerOptions | boolean,
): () => void {
  const fn = handler as EventListener;
  target.addEventListener(type, fn, options);
  return () => target.removeEventListener(type, fn, options);
}
