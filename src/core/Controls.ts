import type { SaveProvider } from './SaveSystem';

/** How you like to play; chosen on the settings page and remembered. */
export interface ControlChoices {
  /** How fast you look around, 0 (very calm) to 4 (very quick). */
  look: number;
  /** Dragging down looks up. */
  invert: boolean;
  /** On foot the camera swings round behind you by itself. */
  follow: boolean;
  /** Size of the buttons on a touch screen: 0 small, 1 normal, 2 big. */
  size: number;
  /** Joystick on the right, buttons on the left. */
  lefty: boolean;
  /** In a car: steer with the joystick instead of the arrows. */
  stick: boolean;
  /** A short buzz when you press a button or bump into something. */
  buzz: boolean;
}

export type ControlKey = keyof ControlChoices;

export const LOOK_STEPS = 5;
export const SIZE_STEPS = 3;
const LOOK_FACTOR = [0.45, 0.7, 1, 1.45, 2] as const;
const SIZES = ['is-small', '', 'is-big'] as const;

/** Remembers the choices and puts them on the page (as classes, for the style sheet). */
export class Controls {
  readonly choices: ControlChoices = { look: 2, invert: false, follow: true, size: 1, lefty: false, stick: false, buzz: true };
  private readonly ui: HTMLElement;

  constructor(ui: HTMLElement) {
    this.ui = ui;
    this.show();
  }

  get lookFactor(): number {
    return LOOK_FACTOR[this.choices.look] ?? 1;
  }

  set<K extends ControlKey>(key: K, value: ControlChoices[K]): void {
    this.choices[key] = value;
    this.show();
  }

  /** Can this device buzz at all? */
  static get canBuzz(): boolean {
    return typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches;
  }

  buzz(ms: number): void {
    if (this.choices.buzz && Controls.canBuzz) navigator.vibrate(ms);
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ ...this.choices }),
      apply: (data) => {
        if (typeof data !== 'object' || data === null) return;
        const d = data as Record<string, unknown>;
        const c = this.choices;
        const step = (v: unknown, steps: number, now: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < steps ? v : now);
        c.look = step(d.look, LOOK_STEPS, c.look);
        c.size = step(d.size, SIZE_STEPS, c.size);
        for (const key of ['invert', 'follow', 'lefty', 'stick', 'buzz'] as const) if (typeof d[key] === 'boolean') c[key] = d[key];
        this.show();
      },
    };
  }

  private show(): void {
    const { size, lefty, stick } = this.choices;
    SIZES.forEach((name, i) => name && this.ui.classList.toggle(name, i === size));
    this.ui.classList.toggle('is-lefty', lefty);
    this.ui.classList.toggle('is-stick', stick);
  }
}
