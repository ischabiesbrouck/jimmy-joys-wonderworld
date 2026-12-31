import { INPUT } from '../config/gameplay';
import { el, iconButton, listen } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import type { Controls } from './Controls';

/** Touch actions accumulated since the previous frame. */
export interface TouchFrame {
  moveX: number;
  moveY: number;
  run: boolean;
  lookDX: number;
  lookDY: number;
  /** Pinching: pixels the fingers moved apart (negative) or together. */
  pinch: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  interactPressed: boolean;
  rollPressed: boolean;
}

export interface TouchLabels {
  jump: string;
  use: string;
  roll: string;
  gas: string;
  brake: string;
  steer: string;
  up: string;
  down: string;
}

/** What the thumbs are for: walking, something on wheels (or a boat), or flying. */
export type TouchMode = 'walk' | 'wheels' | 'air';

const JOY_RADIUS = 56;

/** Follow a finger even when it slides off (a finger that is already gone can't be followed). */
function capture(target: Element, id: number): void {
  try {
    target.setPointerCapture(id);
  } catch {
    /* lifted already */
  }
}

/**
 * On-screen controls. On foot: a floating joystick on one half, drag to look
 * (pinch to zoom) on the other, and buttons to jump, roll and use things. In
 * a car: arrows to steer (or the joystick, see Controls), gas and brake. In
 * the air: the joystick with up and down. Hidden until the first touch, so
 * desktop players never see it.
 */
export class TouchInput {
  active = false;

  private readonly root: HTMLDivElement;
  private readonly moveZone: HTMLDivElement;
  private readonly lookZone: HTMLDivElement;
  private readonly stick: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private readonly wheel: HTMLDivElement;
  private readonly useButton: HTMLButtonElement;
  private readonly controls: Controls;
  private readonly onActivate: () => void;
  private readonly cleanups: Array<() => void> = [];
  /** Buttons that are down right now. */
  private readonly down = new Set<string>();
  private readonly tapped = new Set<string>();
  private mode: TouchMode = 'walk';

  private joyId: number | null = null;
  private readonly joyOrigin = { x: 0, y: 0 };
  private readonly joy = { x: 0, y: 0 };

  private wheelId: number | null = null;
  private steer = 0;

  /** Fingers on the looking half (one looks, two zoom). */
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private lookDX = 0;
  private lookDY = 0;
  private pinch = 0;

  constructor(parent: HTMLElement, labels: TouchLabels, controls: Controls, onActivate: () => void) {
    this.controls = controls;
    this.onActivate = onActivate;
    this.root = el('div', 'touch', parent);
    this.root.hidden = true;
    this.root.dataset.mode = this.mode;
    this.lookZone = el('div', 'touch__look', this.root);
    this.moveZone = el('div', 'touch__move', this.root);
    this.stick = el('div', 'touch__stick', this.moveZone);
    this.knob = el('div', 'touch__knob', this.stick);
    this.wheel = el('div', 'touch__wheel', this.root);
    this.wheel.setAttribute('role', 'group');
    this.wheel.setAttribute('aria-label', labels.steer);
    this.wheel.innerHTML = `<i>${icon('left')}</i><i>${icon('right')}</i>`;

    this.button('jump', 'jump', labels.jump);
    this.button('roll', 'roll', labels.roll);
    this.button('up', 'up', labels.up);
    this.button('down', 'down', labels.down);
    this.pedal('brake', labels.brake);
    this.pedal('gas', labels.gas);
    // "Use" only appears when there is something to use.
    this.useButton = this.button('use', 'car', labels.use);
    this.useButton.hidden = true;

    this.cleanups.push(
      // Reveal the controls on the first real touch anywhere.
      listen<PointerEvent>(window, 'pointerdown', (e) => e.pointerType === 'touch' && this.activate(), true),
      listen(window, 'blur', () => this.release()),
    );
    this.bindJoystick();
    this.bindWheel();
    this.bindLook();
  }

  /** Read and reset this frame's touch input. */
  consume(): TouchFrame {
    const { mode, joy, down } = this;
    const wheels = mode === 'wheels';
    const frame: TouchFrame = {
      moveX: wheels && !this.controls.choices.stick ? this.steer : joy.x,
      moveY: wheels ? Number(down.has('gas')) - Number(down.has('brake')) : joy.y,
      // In the air "run" means going down, so there it has a button of its own.
      run: mode === 'air' ? down.has('down') : mode === 'walk' && Math.hypot(joy.x, joy.y) > INPUT.touchRunThreshold,
      lookDX: this.lookDX,
      lookDY: this.lookDY,
      pinch: this.pinch,
      jumpPressed: this.tapped.has('jump'),
      jumpHeld: down.has('jump') || down.has('up'),
      interactPressed: this.tapped.has('use'),
      rollPressed: this.tapped.has('roll'),
    };
    this.lookDX = this.lookDY = this.pinch = 0;
    this.tapped.clear();
    return frame;
  }

  /** Other controls for walking, driving and flying. */
  setMode(mode: TouchMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.root.dataset.mode = mode;
    this.release();
  }

  /** Show the "use" button only when pressing it would do something, with what it does. */
  setUse(action: { icon: IconName; text: string } | null): void {
    this.useButton.hidden = action === null;
    if (!action) return;
    this.useButton.innerHTML = icon(action.icon);
    this.useButton.setAttribute('aria-label', action.text);
    el('span', 'touch__what', this.useButton).textContent = action.text;
  }

  /** Let go of everything (the menu opens, you step into a car…). */
  release(): void {
    this.down.clear();
    this.root.querySelectorAll('.is-down').forEach((b) => b.classList.remove('is-down'));
    this.fingers.clear();
    this.endJoystick();
    this.wheelId = null;
    this.turn(0);
  }

  dispose(): void {
    this.cleanups.forEach((off) => off());
    this.root.remove();
  }

  private activate(): void {
    if (this.active) return;
    this.active = true;
    this.root.hidden = false;
    this.onActivate();
  }

  private button(name: string, picture: IconName, label: string): HTMLButtonElement {
    const b = iconButton(`round-btn touch__btn touch__${name}`, picture, label, false, this.root);
    this.hold(b, name);
    return b;
  }

  /** Gas and brake say what they are in words. */
  private pedal(name: string, label: string): void {
    const b = el('button', `round-btn touch__btn touch__${name}`, this.root);
    b.type = 'button';
    b.textContent = label;
    this.hold(b, name);
  }

  private hold(b: HTMLElement, name: string): void {
    const up = (): void => {
      this.down.delete(name);
      b.classList.remove('is-down');
    };
    this.cleanups.push(
      listen<PointerEvent>(b, 'pointerdown', (e) => {
        e.preventDefault();
        capture(b, e.pointerId);
        this.down.add(name);
        this.tapped.add(name);
        b.classList.add('is-down');
        this.controls.buzz(12);
      }),
      ...['pointerup', 'pointercancel', 'lostpointercapture'].map((type) => listen(b, type, up)),
      listen(b, 'contextmenu', (e) => e.preventDefault()),
    );
  }

  private endJoystick(): void {
    this.joyId = null;
    this.joy.x = this.joy.y = 0;
    this.knob.style.transform = '';
    this.stick.style.left = '';
    this.stick.style.top = '';
    this.stick.classList.remove('is-active');
  }

  private bindJoystick(): void {
    const zone = this.moveZone;
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.joyId) this.endJoystick();
    };
    this.cleanups.push(
      listen<PointerEvent>(zone, 'pointerdown', (e) => {
        if (this.joyId !== null) return;
        e.preventDefault();
        this.joyId = e.pointerId;
        capture(zone, e.pointerId);
        const rect = zone.getBoundingClientRect();
        this.joyOrigin.x = e.clientX;
        this.joyOrigin.y = e.clientY;
        // The joystick appears wherever the thumb lands: no aiming needed.
        this.stick.style.left = `${e.clientX - rect.left}px`;
        this.stick.style.top = `${e.clientY - rect.top}px`;
        this.stick.classList.add('is-active');
      }),
      listen<PointerEvent>(zone, 'pointermove', (e) => {
        if (e.pointerId !== this.joyId) return;
        let dx = e.clientX - this.joyOrigin.x;
        let dy = e.clientY - this.joyOrigin.y;
        const len = Math.hypot(dx, dy);
        if (len > JOY_RADIUS) {
          dx *= JOY_RADIUS / len;
          dy *= JOY_RADIUS / len;
        }
        this.joy.x = dx / JOY_RADIUS;
        this.joy.y = -dy / JOY_RADIUS;
        this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      }),
      listen<PointerEvent>(zone, 'pointerup', end),
      listen<PointerEvent>(zone, 'pointercancel', end),
    );
  }

  /** The two arrows are one strip: slide from left to right without letting go, gently near the middle. */
  private bindWheel(): void {
    const { wheel } = this;
    const at = (e: PointerEvent): void => {
      const r = wheel.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      this.turn(Math.max(-1, Math.min(1, x * 2.4)));
    };
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== this.wheelId) return;
      this.wheelId = null;
      this.turn(0);
    };
    this.cleanups.push(
      listen<PointerEvent>(wheel, 'pointerdown', (e) => {
        if (this.wheelId !== null) return;
        e.preventDefault();
        this.wheelId = e.pointerId;
        capture(wheel, e.pointerId);
        this.controls.buzz(8);
        at(e);
      }),
      listen<PointerEvent>(wheel, 'pointermove', (e) => e.pointerId === this.wheelId && at(e)),
      listen<PointerEvent>(wheel, 'pointerup', end),
      listen<PointerEvent>(wheel, 'pointercancel', end),
    );
  }

  private turn(steer: number): void {
    this.steer = steer;
    this.wheel.firstElementChild?.classList.toggle('is-down', steer < -0.15);
    this.wheel.lastElementChild?.classList.toggle('is-down', steer > 0.15);
  }

  private bindLook(): void {
    const zone = this.lookZone;
    const { fingers } = this;
    const spread = (): number => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const end = (e: PointerEvent): void => void fingers.delete(e.pointerId);
    this.cleanups.push(
      listen<PointerEvent>(zone, 'pointerdown', (e) => {
        if (fingers.size > 1) return;
        e.preventDefault();
        capture(zone, e.pointerId);
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }),
      listen<PointerEvent>(zone, 'pointermove', (e) => {
        const f = fingers.get(e.pointerId);
        if (!f) return;
        const before = spread();
        if (fingers.size === 1) {
          this.lookDX += e.clientX - f.x;
          this.lookDY += e.clientY - f.y;
        }
        f.x = e.clientX;
        f.y = e.clientY;
        if (fingers.size === 2) this.pinch += before - spread();
      }),
      listen<PointerEvent>(zone, 'pointerup', end),
      listen<PointerEvent>(zone, 'pointercancel', end),
    );
  }
}
