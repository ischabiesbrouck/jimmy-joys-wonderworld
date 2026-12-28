import { INPUT } from '../config/gameplay';
import { el, iconButton, listen } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';

/** Touch actions accumulated since the previous frame. */
export interface TouchFrame {
  moveX: number;
  moveY: number;
  run: boolean;
  lookDX: number;
  lookDY: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  interactPressed: boolean;
}

export interface TouchLabels {
  jump: string;
  use: string;
}

const JOY_RADIUS = 56;

/**
 * On-screen touch controls: a floating joystick on the left half,
 * drag-to-look on the right half, and a big jump button.
 * Hidden until the first touch so desktop players never see it.
 * (The enter/exit "use" button joins in Phase 4 with vehicles.)
 */
export class TouchInput {
  active = false;

  private readonly root: HTMLDivElement;
  private readonly moveZone: HTMLDivElement;
  private readonly lookZone: HTMLDivElement;
  private readonly stick: HTMLDivElement;
  private readonly knob: HTMLDivElement;

  private joyId: number | null = null;
  private readonly joyOrigin = { x: 0, y: 0 };
  private readonly joy = { x: 0, y: 0 };

  private lookId: number | null = null;
  private readonly lookLast = { x: 0, y: 0 };
  private lookDX = 0;
  private lookDY = 0;

  private jumpPressed = false;
  private jumpHeld = false;
  private interactPressed = false;
  private readonly useButton: HTMLButtonElement;

  private readonly onActivate: () => void;
  private readonly cleanups: Array<() => void> = [];

  constructor(parent: HTMLElement, labels: TouchLabels, onActivate: () => void) {
    this.onActivate = onActivate;
    this.root = el('div', 'touch', parent);
    this.root.hidden = true;
    this.moveZone = el('div', 'touch__move', this.root);
    this.lookZone = el('div', 'touch__look', this.root);
    this.stick = el('div', 'touch__stick', this.moveZone);
    this.knob = el('div', 'touch__knob', this.stick);
    const jump = iconButton('round-btn touch__jump', 'jump', labels.jump, false, this.root);
    // "Use" (get in/out of vehicles) only appears when there is something to use.
    this.useButton = iconButton('round-btn touch__use', 'car', labels.use, false, this.root);
    this.useButton.hidden = true;
    this.cleanups.push(
      listen<PointerEvent>(this.useButton, 'pointerdown', (e) => {
        e.preventDefault();
        this.interactPressed = true;
      }),
    );

    // Reveal controls on the first real touch anywhere.
    this.cleanups.push(
      listen<PointerEvent>(
        window,
        'pointerdown',
        (e) => {
          if (e.pointerType === 'touch') this.activate();
        },
        true,
      ),
    );

    this.bindJoystick();
    this.bindLook();

    this.cleanups.push(
      listen<PointerEvent>(jump, 'pointerdown', (e) => {
        e.preventDefault();
        jump.setPointerCapture(e.pointerId);
        this.jumpPressed = true;
        this.jumpHeld = true;
      }),
      listen<PointerEvent>(jump, 'pointerup', () => (this.jumpHeld = false)),
      listen<PointerEvent>(jump, 'pointercancel', () => (this.jumpHeld = false)),
    );
  }

  /** Read and reset this frame's touch input. */
  consume(): TouchFrame {
    const magnitude = Math.hypot(this.joy.x, this.joy.y);
    const frame: TouchFrame = {
      moveX: this.joy.x,
      moveY: this.joy.y,
      run: magnitude > INPUT.touchRunThreshold,
      lookDX: this.lookDX,
      lookDY: this.lookDY,
      jumpPressed: this.jumpPressed,
      jumpHeld: this.jumpHeld,
      interactPressed: this.interactPressed,
    };
    this.lookDX = 0;
    this.lookDY = 0;
    this.jumpPressed = false;
    this.interactPressed = false;
    return frame;
  }

  /** Show the "use" button only when pressing it would do something, with what it does. */
  setUse(action: { icon: IconName; text: string } | null): void {
    this.useButton.hidden = action === null;
    if (!action) return;
    this.useButton.innerHTML = icon(action.icon);
    this.useButton.setAttribute('aria-label', action.text);
    el('span', 'touch__what', this.useButton).textContent = action.text;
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

  private bindJoystick(): void {
    const zone = this.moveZone;
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== this.joyId) return;
      this.joyId = null;
      this.joy.x = 0;
      this.joy.y = 0;
      this.knob.style.transform = '';
      this.stick.style.left = '';
      this.stick.style.top = '';
      this.stick.classList.remove('is-active');
    };
    this.cleanups.push(
      listen<PointerEvent>(zone, 'pointerdown', (e) => {
        if (this.joyId !== null) return;
        e.preventDefault();
        this.joyId = e.pointerId;
        zone.setPointerCapture(e.pointerId);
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

  private bindLook(): void {
    const zone = this.lookZone;
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.lookId) this.lookId = null;
    };
    this.cleanups.push(
      listen<PointerEvent>(zone, 'pointerdown', (e) => {
        if (this.lookId !== null) return;
        e.preventDefault();
        this.lookId = e.pointerId;
        zone.setPointerCapture(e.pointerId);
        this.lookLast.x = e.clientX;
        this.lookLast.y = e.clientY;
      }),
      listen<PointerEvent>(zone, 'pointermove', (e) => {
        if (e.pointerId !== this.lookId) return;
        this.lookDX += e.clientX - this.lookLast.x;
        this.lookDY += e.clientY - this.lookLast.y;
        this.lookLast.x = e.clientX;
        this.lookLast.y = e.clientY;
      }),
      listen<PointerEvent>(zone, 'pointerup', end),
      listen<PointerEvent>(zone, 'pointercancel', end),
    );
  }
}
