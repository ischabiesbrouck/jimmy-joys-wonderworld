import type { IconName } from '../ui/icons';
import type { EventBus } from './EventBus';

/** Who may offer an "E …" action, most important first. */
const PRIORITY = ['race', 'sled', 'game', 'lift', 'vehicle', 'ride', 'job', 'cast', 'door', 'seat', 'park', 'decor', 'quest', 'help', 'street', 'talk', 'pet'] as const;
export type PromptSource = (typeof PRIORITY)[number];

export interface PromptEntry {
  source: PromptSource;
  text: string;
  icon: IconName;
  /** A hint only (e.g. "Slow down to get out"): no key cap, E does nothing. */
  hint: boolean;
}

/**
 * One "use" button, many things to use: vehicles, bus/taxi rides, doors and
 * benches each offer a prompt; the most important one is shown and only
 * its owner reacts to E. Emits 'action:prompt' when the shown prompt changes.
 */
export class Prompts {
  private readonly entries = new Map<PromptSource, PromptEntry>();
  private readonly events: EventBus;
  private shown: PromptEntry | null = null;

  constructor(events: EventBus) {
    this.events = events;
  }

  set(source: PromptSource, text: string | null, icon: IconName = 'hand', hint = false): void {
    const old = this.entries.get(source);
    if (text === null) {
      if (!old) return;
      this.entries.delete(source);
    } else {
      if (old && old.text === text && old.icon === icon && old.hint === hint) return;
      this.entries.set(source, { source, text, icon, hint });
    }
    const top = this.top();
    if (top !== this.shown) {
      this.shown = top;
      this.events.emit('action:prompt', { prompt: top });
    }
  }

  top(): PromptEntry | null {
    for (const s of PRIORITY) {
      const e = this.entries.get(s);
      if (e) return e;
    }
    return null;
  }

  /** Does `source` own the E key right now? */
  isTop(source: PromptSource): boolean {
    const t = this.top();
    return t !== null && t.source === source && !t.hint;
  }
}
