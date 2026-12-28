import type * as THREE from 'three';

export type Bus = 'sfx' | 'ambience' | 'voice' | 'music' | 'ui';

export interface Spot {
  x: number;
  y: number;
  z: number;
}

/** Levels per bus (before the master volume). Gentle by design: this is a game for children. */
const BUS_LEVEL: Record<Bus, number> = { sfx: 2.0, ambience: 0.45, voice: 2.2, music: 0.45, ui: 1.1 };

/**
 * All sound is synthesized with the Web Audio API (no audio files, works
 * offline). The engine owns the context, a bus per kind of sound (effects,
 * ambience, voices, music, UI) into a master gain and a soft limiter, the
 * listener (follows the camera), cached noise buffers, and helpers for
 * positioned one-shots. The context starts on the first click/key/touch
 * (browsers require a user gesture).
 */
export class AudioEngine {
  readonly ctx: AudioContext | null;
  readonly buses = new Map<Bus, GainNode>();
  private readonly master: GainNode | null;
  private readonly muffle: BiquadFilterNode | null;
  private noise: AudioBuffer | null = null;
  private pink: AudioBuffer | null = null;
  private soundOn = true;
  private musicOn = true;
  private volume = 0.8;
  /** Voices currently playing per tag, to avoid pile-ups (e.g. 40 footsteps at once). */
  private readonly playing = new Map<string, number>();

  constructor() {
    const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    this.ctx = Ctor ? new Ctor({ latencyHint: 'interactive' }) : null;
    if (!this.ctx) {
      this.master = null;
      this.muffle = null;
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    // Menus and the map muffle the world (a low-pass that opens when playing).
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 12;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.2;
    this.master.connect(limiter).connect(ctx.destination);
    for (const bus of Object.keys(BUS_LEVEL) as Bus[]) {
      const g = ctx.createGain();
      g.gain.value = BUS_LEVEL[bus];
      // UI and music are not muffled; the world is.
      if (bus === 'ui' || bus === 'music') g.connect(this.master);
      else g.connect(this.muffle);
      this.buses.set(bus, g);
    }
    this.muffle.connect(this.master);
    const unlock = (): void => {
      void ctx.resume();
    };
    for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, unlock, { passive: true });
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  get sound(): boolean {
    return this.soundOn;
  }

  get music(): boolean {
    return this.musicOn;
  }

  setSound(on: boolean): void {
    this.soundOn = on;
    this.applyLevels();
  }

  /** How loud everything is, 0 to 1. */
  get level(): number {
    return this.volume;
  }

  setLevel(level: number): void {
    this.volume = Math.min(1, Math.max(0, level));
    this.applyLevels();
  }

  setMusic(on: boolean): void {
    this.musicOn = on;
    this.applyLevels();
  }

  /** Soften the world while a menu/map is open (or underwater). */
  setMuffled(amount: number): void {
    if (!this.ctx || !this.muffle) return;
    const f = amount > 0 ? 20000 * Math.pow(0.03, amount) : 20000;
    this.muffle.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.08);
  }

  private applyLevels(): void {
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(this.soundOn ? this.volume : 0, this.ctx.currentTime, 0.05);
    const music = this.buses.get('music');
    music?.gain.setTargetAtTime(this.musicOn ? BUS_LEVEL.music : 0, this.ctx.currentTime, 0.3);
  }

  /** Put the listener where the camera is, facing where it looks. */
  updateListener(camera: THREE.Camera, forward: THREE.Vector3): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const p = camera.position;
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(forward.x, t, 0.02);
      l.forwardY.setTargetAtTime(forward.y, t, 0.02);
      l.forwardZ.setTargetAtTime(forward.z, t, 0.02);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  /** White noise (2 s), shared. */
  noiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.noise) {
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  /** Softer, darker noise (wind, waves, rain), shared. */
  pinkBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.pink) {
      const len = this.ctx.sampleRate * 4;
      this.pink = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.pink.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
      }
    }
    return this.pink;
  }

  /**
   * The output node for a one-shot: straight into a bus, or through a
   * panner at a world position. Returns null when sound can't play (no
   * context yet, muted, or too many of this tag already).
   */
  out(bus: Bus, at?: Spot, tag?: string, maxOfTag = 6, range = 40): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.soundOn) return null;
    if (bus === 'music' && !this.musicOn) return null;
    if (tag) {
      const n = this.playing.get(tag) ?? 0;
      if (n >= maxOfTag) return null;
      this.playing.set(tag, n + 1);
      window.setTimeout(() => this.playing.set(tag, Math.max(0, (this.playing.get(tag) ?? 1) - 1)), 1200);
    }
    const dest = this.buses.get(bus) as GainNode;
    if (!at) return dest;
    const pan = ctx.createPanner();
    pan.panningModel = 'equalpower';
    pan.distanceModel = 'inverse';
    pan.refDistance = 4;
    pan.maxDistance = range * 4;
    pan.rolloffFactor = 1.2;
    if (pan.positionX) {
      pan.positionX.value = at.x;
      pan.positionY.value = at.y;
      pan.positionZ.value = at.z;
    } else {
      pan.setPosition(at.x, at.y, at.z);
    }
    pan.connect(dest);
    return pan;
  }

  /** Is a world position close enough to the listener to bother playing a sound there? */
  near(at: Spot, range: number): boolean {
    const l = this.ctx?.listener;
    if (!l) return false;
    const x = l.positionX ? l.positionX.value : 0;
    const y = l.positionY ? l.positionY.value : 0;
    const z = l.positionZ ? l.positionZ.value : 0;
    return Math.hypot(at.x - x, at.y - y, at.z - z) < range;
  }
}
