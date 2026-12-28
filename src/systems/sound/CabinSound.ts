import type { AudioEngine } from '../../audio/AudioEngine';

/**
 * The sound of flying, heard inside the cabin: a deep engine roar (filtered
 * noise) that swells on take-off and settles into a steady hum at cruise, the
 * whine of the turbines, the thump and rumble of the wheels on the runway,
 * and the two-tone "ding-dong" before every announcement.
 */
export class CabinSound {
  private readonly audio: AudioEngine;
  private roar: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private whine: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private rumble: { osc: OscillatorNode; gain: GainNode } | null = null;
  private on = false;

  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  /** thrust 0..1 (engine power), rumble 0..1 (wheels on the runway). */
  set(on: boolean, thrust: number, rumble: number): void {
    const ctx = this.audio.ctx;
    const bus = this.audio.buses.get('ambience');
    if (!ctx || !bus || ctx.state !== 'running') return;
    if (on && !this.on) this.start(ctx, bus);
    if (!on && this.on) this.stop(ctx);
    this.on = on;
    if (!on) return;
    const t = ctx.currentTime;
    if (this.roar) {
      this.roar.gain.gain.setTargetAtTime(0.25 + thrust * 0.9, t, 0.4);
      this.roar.filter.frequency.setTargetAtTime(220 + thrust * 700, t, 0.5);
    }
    if (this.whine) {
      this.whine.osc.frequency.setTargetAtTime(700 + thrust * 1700, t, 0.8);
      this.whine.osc2.frequency.setTargetAtTime(707 + thrust * 1712, t, 0.8);
      this.whine.gain.gain.setTargetAtTime(0.008 + thrust * 0.03, t, 0.6);
    }
    if (this.rumble) {
      this.rumble.gain.gain.setTargetAtTime(rumble * (0.25 + Math.random() * 0.25), t, 0.05);
      this.rumble.osc.frequency.setTargetAtTime(38 + Math.random() * 14, t, 0.05);
    }
  }

  /** "Ding-dong" before an announcement. */
  chime(): void {
    const ctx = this.audio.ctx;
    const out = this.audio.out('ui');
    if (!ctx || !out) return;
    const t = ctx.currentTime;
    [880, 698].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.5);
      g.gain.linearRampToValueAtTime(0.18, t + i * 0.5 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0005, t + i * 0.5 + 1.4);
      osc.connect(g).connect(out);
      osc.start(t + i * 0.5);
      osc.stop(t + i * 0.5 + 1.5);
    });
  }

  dispose(): void {
    const ctx = this.audio.ctx;
    if (ctx && this.on) this.stop(ctx);
  }

  private start(ctx: AudioContext, bus: GainNode): void {
    const pink = this.audio.pinkBuffer();
    if (pink) {
      const src = ctx.createBufferSource();
      src.buffer = pink;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 300;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(bus);
      src.start();
      this.roar = { src, filter, gain };
    }
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc.type = 'triangle';
    osc2.type = 'triangle';
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1500;
    band.Q.value = 2;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(band);
    osc2.connect(band);
    band.connect(gain).connect(bus);
    osc.start();
    osc2.start();
    this.whine = { osc, osc2, gain };
    const r = ctx.createOscillator();
    r.type = 'sine';
    const rg = ctx.createGain();
    rg.gain.value = 0;
    r.connect(rg).connect(bus);
    r.start();
    this.rumble = { osc: r, gain: rg };
  }

  private stop(ctx: AudioContext): void {
    const t = ctx.currentTime;
    const end = t + 1.2;
    if (this.roar) {
      this.roar.gain.gain.setTargetAtTime(0, t, 0.3);
      this.roar.src.stop(end);
    }
    if (this.whine) {
      this.whine.gain.gain.setTargetAtTime(0, t, 0.3);
      this.whine.osc.stop(end);
      this.whine.osc2.stop(end);
    }
    if (this.rumble) {
      this.rumble.gain.gain.setTargetAtTime(0, t, 0.1);
      this.rumble.osc.stop(end);
    }
    this.roar = null;
    this.whine = null;
    this.rumble = null;
  }
}
