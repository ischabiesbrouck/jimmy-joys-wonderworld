import type { AudioEngine } from './AudioEngine';

export interface ToneOptions {
  type?: OscillatorType;
  /** Start and end frequency (Hz); glides exponentially. */
  f0: number;
  f1?: number;
  dur: number;
  attack?: number;
  peak?: number;
  delay?: number;
  /** Vibrato depth in Hz and rate. */
  vibrato?: [number, number];
  /** Low-pass the tone (softer timbre). */
  lowpass?: number;
}

export interface NoiseOptions {
  dur: number;
  filter?: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
  attack?: number;
  peak?: number;
  delay?: number;
  pink?: boolean;
}

/** A short pitched blip/sweep with an attack–decay envelope. */
export function tone(engine: AudioEngine, out: AudioNode, o: ToneOptions): void {
  const ctx = engine.ctx;
  if (!ctx) return;
  const t = ctx.currentTime + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
  const g = ctx.createGain();
  const attack = o.attack ?? 0.005;
  const peak = o.peak ?? 0.3;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  let node: AudioNode = osc;
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato[1];
    depth.gain.value = o.vibrato[0];
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + o.dur + 0.05);
  }
  if (o.lowpass) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lowpass;
    node.connect(f);
    node = f;
  }
  node.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.05);
}

/** A note held for as long as it takes (organ pipes, singing): swells, stays, and lets go. */
export function held(engine: AudioEngine, out: AudioNode, o: { type?: OscillatorType; f: number; dur: number; peak: number; delay?: number; attack?: number; release?: number; vibrato?: [number, number]; formants?: readonly number[] }): void {
  const ctx = engine.ctx;
  if (!ctx) return;
  const t = ctx.currentTime + (o.delay ?? 0);
  const release = o.release ?? 0.18;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.value = o.f;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.peak, t + (o.attack ?? 0.07));
  g.gain.setValueAtTime(o.peak, t + Math.max(o.attack ?? 0.07, o.dur));
  g.gain.linearRampToValueAtTime(0, t + o.dur + release);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato[1];
    depth.gain.value = o.vibrato[0];
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + o.dur + release + 0.05);
  }
  // A mouth: the note through a few resonances, so it sounds like a vowel.
  if (o.formants) {
    for (const f of o.formants) {
      const b = ctx.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = 5;
      osc.connect(b).connect(g);
    }
  } else osc.connect(g);
  g.connect(out);
  osc.start(t);
  osc.stop(t + o.dur + release + 0.05);
}

/** A filtered noise burst (steps, splashes, whooshes, rustles). */
export function noise(engine: AudioEngine, out: AudioNode, o: NoiseOptions): void {
  const ctx = engine.ctx;
  const buffer = o.pink ? engine.pinkBuffer() : engine.noiseBuffer();
  if (!ctx || !buffer) return;
  const t = ctx.currentTime + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const f = ctx.createBiquadFilter();
  f.type = o.filter ?? 'bandpass';
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
  f.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  const attack = o.attack ?? 0.003;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.peak ?? 0.3, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(out);
  const offset = Math.random() * (buffer.duration - o.dur - 0.1);
  src.start(t, Math.max(0, offset));
  src.stop(t + o.dur + 0.05);
}

/** A soft "marimba" note (fundamental + octave partial, quick decay) for chimes and music. */
export function pluck(engine: AudioEngine, out: AudioNode, freq: number, delay = 0, peak = 0.25, dur = 0.6): void {
  tone(engine, out, { f0: freq, dur, peak, delay, attack: 0.004 });
  tone(engine, out, { f0: freq * 2, dur: dur * 0.5, peak: peak * 0.35, delay, attack: 0.003 });
  tone(engine, out, { type: 'triangle', f0: freq * 4, dur: dur * 0.15, peak: peak * 0.12, delay, attack: 0.002 });
}

/** Note number (C4 = 60) → Hz. */
export function hz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/**
 * A continuous sound (engine hum, wind, rain, waves): a source into a
 * filter into a gain, optionally positioned. Parameters are smoothed.
 */
export class Loop {
  readonly gain: GainNode | null = null;
  readonly filter: BiquadFilterNode | null = null;
  private readonly panner: PannerNode | null = null;
  private readonly sources: AudioScheduledSourceNode[] = [];
  readonly oscs: OscillatorNode[] = [];
  private readonly engine: AudioEngine;
  private stopped = false;

  /**
   * @param kind 'noise' / 'pink' for noise beds, or oscillator types (with `freqs` for a chord of partials)
   */
  constructor(engine: AudioEngine, bus: 'sfx' | 'ambience' | 'music', kind: 'noise' | 'pink' | OscillatorType, filter: BiquadFilterType, cutoff: number, positioned = false, freqs: number[] = [110]) {
    this.engine = engine;
    const ctx = engine.ctx;
    if (!ctx) return;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = filter;
    this.filter.frequency.value = cutoff;
    if (kind === 'noise' || kind === 'pink') {
      const src = ctx.createBufferSource();
      src.buffer = kind === 'pink' ? engine.pinkBuffer() : engine.noiseBuffer();
      src.loop = true;
      src.connect(this.filter);
      src.start();
      this.sources.push(src);
    } else {
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = kind;
        osc.frequency.value = f;
        osc.connect(this.filter);
        osc.start();
        this.sources.push(osc);
        this.oscs.push(osc);
      }
    }
    this.filter.connect(this.gain);
    const dest = engine.buses.get(bus) as GainNode;
    if (positioned) {
      this.panner = ctx.createPanner();
      this.panner.panningModel = 'equalpower';
      this.panner.distanceModel = 'inverse';
      this.panner.refDistance = 6;
      this.panner.rolloffFactor = 1.1;
      this.gain.connect(this.panner).connect(dest);
    } else {
      this.gain.connect(dest);
    }
  }

  set(level: number, smoothing = 0.15): void {
    if (!this.gain || this.stopped) return;
    this.gain.gain.setTargetAtTime(Math.max(0, level), this.engine.now, smoothing);
  }

  setCutoff(hz: number, smoothing = 0.15): void {
    this.filter?.frequency.setTargetAtTime(hz, this.engine.now, smoothing);
  }

  /** Scale every oscillator's pitch (engines). */
  setPitch(ratio: number, base: number[], smoothing = 0.1): void {
    this.oscs.forEach((o, i) => o.frequency.setTargetAtTime((base[i] ?? 110) * ratio, this.engine.now, smoothing));
  }

  at(x: number, y: number, z: number): void {
    const p = this.panner;
    if (!p) return;
    if (p.positionX) {
      p.positionX.setTargetAtTime(x, this.engine.now, 0.05);
      p.positionY.setTargetAtTime(y, this.engine.now, 0.05);
      p.positionZ.setTargetAtTime(z, this.engine.now, 0.05);
    } else {
      p.setPosition(x, y, z);
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.engine.now;
    this.gain?.gain.setTargetAtTime(0, t, 0.1);
    for (const s of this.sources) s.stop(t + 0.6);
  }
}
