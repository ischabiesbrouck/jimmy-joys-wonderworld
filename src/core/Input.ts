import { INPUT } from '../config/gameplay';
import { listen } from '../ui/dom';
import { Controls } from './Controls';
import type { EventBus } from './EventBus';
import type { I18n } from './I18n';
import { TouchInput, type TouchMode } from './TouchInput';

export type InputDevice = 'keyboard' | 'gamepad' | 'touch';

/**
 * Device-agnostic actions for one rendered frame.
 * "Pressed" flags are true for exactly one frame; "held" flags while down.
 */
export interface InputSnapshot {
  /** Movement, -1..1. moveY > 0 is forward. */
  moveX: number;
  moveY: number;
  /** Camera look delta for this frame, in radians. */
  lookX: number;
  lookY: number;
  /** Camera distance delta for this frame, in meters (positive = further). */
  zoom: number;
  run: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
  interactPressed: boolean;
  pausePressed: boolean;
  hintsPressed: boolean;
  /** Cycle graphics quality (G). */
  graphicsPressed: boolean;
  /** Pause/resume the day-night cycle (T). */
  timePressed: boolean;
  /** Next weather (N). */
  weatherPressed: boolean;
  /** Open/close the world map (M, gamepad right-stick click). */
  mapPressed: boolean;
  /** Show/hide the round mini map (O, compass button). */
  compassPressed: boolean;
  /** Wave hello (Q, D-pad left): people wave back, taxis stop for you. */
  wavePressed: boolean;
  /** Dodge roll (R, D-pad down). */
  rollPressed: boolean;
  /** Open/close the backpack (I or Tab, D-pad up). */
  backpackPressed: boolean;
  /** Switch straight to day or night (L, D-pad right). */
  dayNightPressed: boolean;
  /** Sound on/off (V). */
  mutePressed: boolean;
  /** Jetpack on/off (J, gamepad X, 🚀 button). */
  jetpackPressed: boolean;
  /** Lightsaber on/off once it has been found (K). */
  saberPressed: boolean;
  /** Take out the phone (F, 📱 button). */
  phonePressed: boolean;
  /** Dance! (B, 💃 button): people nearby may join in. */
  dancePressed: boolean;
  /** First / third person (C, 👁️ button). */
  cameraPressed: boolean;
  /** Web powers: shoot a web (X, 🕸️ button), held while swinging; trick (Z, ⭐ button); powers on/off (U). */
  webPressed: boolean;
  webHeld: boolean;
  trickPressed: boolean;
  heroPressed: boolean;
  /** The sled: type S-L-E-E quickly (or the sled button). */
  sledPressed: boolean;
}

/** Standard Gamepad API button indices. */
const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;
const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

/** Typed quickly, these fetch the sled (L and E do something of their own, so they wait while the word may be coming). */
const SLED_WORDS = ['SLEE', 'SLED'];
const WORD_PAUSE_MS = 650;

/** Unifies keyboard + mouse, gamepad and touch into one {@link InputSnapshot}. */
export class Input {
  readonly snapshot: InputSnapshot = {
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    zoom: 0,
    run: false,
    jumpHeld: false,
    jumpPressed: false,
    interactPressed: false,
    pausePressed: false,
    hintsPressed: false,
    graphicsPressed: false,
    timePressed: false,
    weatherPressed: false,
    mapPressed: false,
    compassPressed: false,
    wavePressed: false,
    rollPressed: false,
    backpackPressed: false,
    dayNightPressed: false,
    mutePressed: false,
    jetpackPressed: false,
    saberPressed: false,
    phonePressed: false,
    dancePressed: false,
    cameraPressed: false,
    webPressed: false,
    webHeld: false,
    trickPressed: false,
    heroPressed: false,
    sledPressed: false,
  };
  device: InputDevice = 'keyboard';
  /** How the player likes the controls (see the settings page). */
  readonly controls: Controls;
  /** In the menu Tab moves on to the next choice, as in any other page. */
  tabMoves = false;

  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private mouseDX = 0;
  private mouseDY = 0;
  private wheel = 0;
  private dragging = false;
  private prevPad: boolean[] = [];
  /** Set by the on-screen map button; read once like a key press. */
  mapRequested = false;
  /** Set by the compass button (mini map on/off). */
  compassRequested = false;
  /** On-screen buttons for touch players (wave, backpack). */
  waveRequested = false;
  backpackRequested = false;
  jetpackRequested = false;
  phoneRequested = false;
  danceRequested = false;
  cameraRequested = false;
  /** On-screen web button held down, and the trick button tapped. */
  webTouch = false;
  private webTouchWas = false;
  trickRequested = false;
  sledRequested = false;
  /** Letters typed in quick succession, and an L held back until we know whether it was part of the word. */
  private typed = '';
  private typedAt = 0;
  private waitingL = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly events: EventBus;
  private readonly touch: TouchInput;
  private readonly cleanups: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, events: EventBus, i18n: I18n) {
    this.canvas = canvas;
    this.events = events;
    this.uiRoot = uiRoot;
    this.controls = new Controls(uiRoot);
    const t = i18n.t.bind(i18n);
    const labels = { jump: t('jump'), use: t('use'), roll: t('roll'), gas: t('touchGas'), brake: t('touchBrake'), steer: t('touchSteer'), up: t('touchUp'), down: t('touchDown') };
    this.touch = new TouchInput(uiRoot, labels, this.controls, () => this.setDevice('touch'));

    this.cleanups.push(
      listen<KeyboardEvent>(window, 'keydown', (e) => this.onKeyDown(e)),
      listen<KeyboardEvent>(window, 'keyup', (e) => this.keys.delete(e.code)),
      listen<FocusEvent>(window, 'blur', () => this.keys.clear()),
      listen<PointerEvent>(canvas, 'pointerdown', (e) => this.onCanvasPointerDown(e)),
      listen<PointerEvent>(window, 'pointermove', (e) => this.onPointerMove(e)),
      listen<PointerEvent>(window, 'pointerup', () => (this.dragging = false)),
      listen<WheelEvent>(canvas, 'wheel', (e) => this.onWheel(e), { passive: false }),
      listen<MouseEvent>(canvas, 'contextmenu', (e) => e.preventDefault()),
      events.on('action:prompt', ({ prompt }) => this.touch.setUse(prompt && !prompt.hint ? prompt : null)),
      events.on('state:changed', () => this.touch.release()),
      events.on('vehicle:bump', ({ strength }) => this.device === 'touch' && this.controls.buzz(20 + Math.min(1, strength) * 50)),
    );
  }

  /** On a touch screen: walking, driving and flying each have their own buttons. */
  set steering(mode: TouchMode) {
    this.touch.setMode(mode);
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  releasePointer(): void {
    if (this.pointerLocked) document.exitPointerLock();
    this.dragging = false;
  }

  /** Sample every device once per rendered frame. */
  poll(dt: number): void {
    if (this.waitingL > 0 && performance.now() > this.waitingL) {
      this.waitingL = 0;
      this.pressed.add('KeyL');
    }
    const held = (...codes: string[]): boolean => codes.some((c) => this.keys.has(c));
    const hit = (...codes: string[]): boolean => codes.some((c) => this.pressed.has(c));
    const axis = (neg: boolean, pos: boolean): number => (pos ? 1 : 0) - (neg ? 1 : 0);

    let moveX = axis(held('KeyA', 'ArrowLeft'), held('KeyD', 'ArrowRight'));
    let moveY = axis(held('KeyS', 'ArrowDown'), held('KeyW', 'ArrowUp'));
    let lookX = this.mouseDX * INPUT.mouseSensitivity;
    let lookY = this.mouseDY * INPUT.mouseSensitivity;
    const keyZoom = axis(held('Equal', 'NumpadAdd'), held('Minus', 'NumpadSubtract'));
    let zoom = this.wheel * INPUT.wheelZoomScale + keyZoom * INPUT.keyZoomSpeed * dt;
    let run = held('ShiftLeft', 'ShiftRight');
    let jumpHeld = held('Space');
    let jumpPressed = hit('Space');
    let interactPressed = hit('KeyE');
    let pausePressed = hit('Escape', 'KeyP');
    let hintsPressed = hit('KeyH');
    let mapPressed = hit('KeyM');
    let wavePressed = hit('KeyQ');
    let rollPressed = hit('KeyR');
    let backpackPressed = hit('KeyI', 'Tab');
    let dayNightPressed = hit('KeyL');
    let jetpackPressed = hit('KeyJ');

    const pad = this.firstGamepad();
    if (pad) {
      const [lx, ly] = this.deadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
      const [rx, ry] = this.deadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
      const down = pad.buttons.map((b) => b.pressed);
      const edge = (i: number): boolean => (down[i] ?? false) && !(this.prevPad[i] ?? false);
      const isDown = (i: number): boolean => down[i] ?? false;
      if (lx || ly || rx || ry || down.some(Boolean)) this.setDevice('gamepad');

      moveX += lx;
      moveY -= ly;
      lookX += rx * INPUT.stickLookSpeed * dt;
      lookY += ry * INPUT.stickLookSpeed * dt;
      zoom += axis(isDown(PAD.rb), isDown(PAD.lb)) * INPUT.keyZoomSpeed * dt;
      run ||= isDown(PAD.b) || isDown(PAD.lt) || isDown(PAD.rt) || isDown(PAD.l3);
      jumpHeld ||= isDown(PAD.a);
      jumpPressed ||= edge(PAD.a);
      interactPressed ||= edge(PAD.y);
      pausePressed ||= edge(PAD.start);
      hintsPressed ||= edge(PAD.back);
      mapPressed ||= edge(PAD.r3);
      wavePressed ||= edge(PAD.left);
      jetpackPressed ||= edge(PAD.x);
      rollPressed ||= edge(PAD.down);
      backpackPressed ||= edge(PAD.up);
      dayNightPressed ||= edge(PAD.right);
      this.prevPad = down;
    } else {
      this.prevPad = [];
    }

    if (this.touch.active) {
      const t = this.touch.consume();
      moveX += t.moveX;
      moveY += t.moveY;
      lookX += t.lookDX * INPUT.touchLookSensitivity;
      lookY += t.lookDY * INPUT.touchLookSensitivity;
      run ||= t.run;
      jumpHeld ||= t.jumpHeld;
      jumpPressed ||= t.jumpPressed;
      interactPressed ||= t.interactPressed;
      rollPressed ||= t.rollPressed;
      zoom += t.pinch * INPUT.pinchZoomScale;
    }
    lookX *= this.controls.lookFactor;
    lookY *= this.controls.lookFactor * (this.controls.choices.invert ? -1 : 1);

    // Diagonals (and combined devices) never exceed full speed.
    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }

    const s = this.snapshot;
    s.moveX = moveX;
    s.moveY = moveY;
    s.lookX = lookX;
    s.lookY = lookY;
    s.zoom = zoom;
    s.run = run;
    s.jumpHeld = jumpHeld;
    s.jumpPressed = jumpPressed;
    s.interactPressed = interactPressed;
    s.pausePressed = pausePressed;
    s.hintsPressed = hintsPressed;
    s.graphicsPressed = hit('KeyG');
    s.timePressed = hit('KeyT');
    s.weatherPressed = hit('KeyN');
    s.mapPressed = mapPressed || this.mapRequested;
    this.mapRequested = false;
    s.compassPressed = hit('KeyO') || this.compassRequested;
    this.compassRequested = false;
    s.wavePressed = wavePressed || this.waveRequested;
    s.rollPressed = rollPressed;
    s.backpackPressed = backpackPressed || this.backpackRequested;
    s.dayNightPressed = dayNightPressed;
    s.mutePressed = hit('KeyV');
    s.jetpackPressed = jetpackPressed || this.jetpackRequested;
    s.saberPressed = hit('KeyK');
    s.phonePressed = hit('KeyF') || this.phoneRequested;
    s.dancePressed = hit('KeyB') || this.danceRequested;
    s.cameraPressed = hit('KeyC') || this.cameraRequested;
    s.webHeld = held('KeyX') || this.webTouch;
    s.webPressed = hit('KeyX') || (this.webTouch && !this.webTouchWas);
    this.webTouchWas = this.webTouch;
    s.trickPressed = hit('KeyZ') || this.trickRequested;
    s.heroPressed = hit('KeyU');
    s.sledPressed = this.sledRequested;
    this.sledRequested = false;
    this.waveRequested = this.backpackRequested = this.jetpackRequested = this.phoneRequested = this.danceRequested = this.cameraRequested = this.trickRequested = false;

    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.pressed.clear();
  }

  /** The menu takes this frame's input for itself; nothing is left for the game (only the sound key still works). */
  takeForMenu(): InputSnapshot {
    const taken = { ...this.snapshot };
    const s = this.snapshot as unknown as Record<string, number | boolean>;
    for (const key of Object.keys(s)) if (key !== 'mutePressed') s[key] = typeof s[key] === 'number' ? 0 : false;
    return taken;
  }

  dispose(): void {
    this.cleanups.forEach((off) => off());
    this.touch.dispose();
    this.releasePointer();
  }

  private setDevice(device: InputDevice): void {
    if (device === this.device) return;
    this.device = device;
    this.uiRoot.classList.toggle('is-touch', device === 'touch');
    this.events.emit('input:device', { device });
  }

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (BLOCK_DEFAULT.has(e.code) && !(this.tabMoves && e.code === 'Tab')) e.preventDefault();
    if (!e.repeat && !this.spell(e.code)) this.pressed.add(e.code);
    this.keys.add(e.code);
    this.setDevice('keyboard');
  }

  /** Follow the letters being typed; true when this key belongs to the word and shouldn't do its usual thing. */
  private spell(code: string): boolean {
    const now = performance.now();
    if (now - this.typedAt > WORD_PAUSE_MS) this.typed = '';
    this.typedAt = now;
    const letter = /^Key([A-Z])$/.exec(code)?.[1];
    const next = this.typed + (letter ?? ' ');
    if (letter === undefined || !SLED_WORDS.some((w) => w.startsWith(next))) {
      this.typed = letter === 'S' ? 'S' : '';
      return false;
    }
    this.typed = next;
    if (next === 'S') return false;
    if (next === 'SL') {
      this.waitingL = now + WORD_PAUSE_MS;
      return true;
    }
    this.waitingL = 0;
    if (SLED_WORDS.includes(next)) {
      this.typed = '';
      this.sledRequested = true;
    }
    return true;
  }

  private onCanvasPointerDown(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    this.dragging = true;
    this.setDevice('keyboard');
    if (!this.pointerLocked) {
      // Some browsers return a Promise that rejects if the lock is refused; drag-to-look still works.
      const result = this.canvas.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => undefined);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    if (this.pointerLocked || this.dragging) {
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    }
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.wheel += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  }

  private firstGamepad(): Gamepad | null {
    if (typeof navigator.getGamepads !== 'function') return null;
    for (const pad of navigator.getGamepads()) {
      if (pad && pad.connected) return pad;
    }
    return null;
  }

  /** Radial deadzone with rescaling so small stick drift is ignored. */
  private deadzone(x: number, y: number): [number, number] {
    const dz = INPUT.stickDeadzone;
    const mag = Math.hypot(x, y);
    if (mag < dz) return [0, 0];
    const scale = Math.min(1, (mag - dz) / (1 - dz)) / mag;
    return [x * scale, y * scale];
  }
}
