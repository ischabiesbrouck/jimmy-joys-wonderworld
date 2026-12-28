import type { AudioEngine, Spot } from './AudioEngine';
import { noise, tone } from './Synth';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Vowel formants (Hz) for little "speech" syllables. */
const VOWELS: Array<[number, number]> = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870]];

/**
 * Voices of the world, all synthesized: friendly gibberish for people
 * (pitched by age, shaped by what they say), giggles, and animals (dogs,
 * ducks, pigeons, songbirds, seagulls, crickets).
 */
export class Voices {
  private readonly a: AudioEngine;

  constructor(engine: AudioEngine) {
    this.a = engine;
  }

  /** In church everybody speaks softly. */
  hushed = false;

  /**
   * Friendly gibberish that sounds like talking: words of a few syllables, each a gliding pair of vowels with now
   * and then a soft "s", "t" or "m" in front, in a voice of their own (`seed`). `text` steers the length and the
   * tune: questions and surprise go up, greetings bounce, laughs become "hehehe", 🎵 is hummed, 🎉 is a cheer and
   * "…" a short mumble.
   */
  speak(at: Spot, kid: boolean, text: string, seed: number): void {
    if (!this.a.near(at, 30)) return;
    const to = this.a.out('voice', at, 'voice', 6, 30);
    const ctx = this.a.ctx;
    if (!to || !ctx) return;
    const out = ctx.createGain();
    out.gain.value = this.hushed ? 0.3 : 1;
    out.connect(to);
    const own = (n: number): number => {
      const v = Math.sin((seed + 1) * 12.9898 + n * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const who = {
      pitch: kid ? 285 + own(1) * 95 : 118 + own(1) * 112,
      // Children have a smaller mouth and throat, so everything rings higher.
      mouth: kid ? 1.22 + own(2) * 0.12 : 0.96 + own(1) * 0.16,
      pace: (kid ? 0.125 : 0.14) * (0.88 + own(3) * 0.3),
    };
    if (/😂|😆|🤣/.test(text)) {
      this.laugh(out, who.pitch * 1.2);
      return;
    }
    if (/🎵|🎶/.test(text)) {
      this.hum(out, who.pitch);
      return;
    }
    const cheer = /🎉|👏|🥳|Wow/i.test(text);
    const rising = cheer || /😮|😲|😵|😱|❔|\?|Oops/.test(text);
    const mumble = text === '…';
    const bounce = /👋|Hi|Hoi|Hallo|Hello/.test(text);
    // Written words are about as long as they look; an emoji stands for a whole sentence.
    const letters = (text.match(/[a-zà-ÿ]/gi) ?? []).length;
    const count = mumble ? 3 : cheer ? 2 : letters > 1 ? Math.min(9, Math.max(2, Math.round(letters / 2.4))) : Math.floor(rand(5, 11));
    const loud = mumble ? 0.35 : cheer ? 1.15 : 0.85;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const amp = ctx.createGain();
    const formants = [7, 9, 10].map((q, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = [1, 0.75, 0.3][i]!;
      osc.connect(f).connect(g).connect(amp);
      return f;
    });
    amp.connect(out);
    amp.gain.value = 0;
    const start = ctx.currentTime + 0.02;
    let t = start;
    let wordLeft = Math.ceil(rand(0, 3));
    for (let i = 0; i < count; i++) {
      const last = i === count - 1;
      const stressed = i === 0 || Math.random() < 0.3;
      const dur = who.pace * (cheer ? 2.1 : 1) * (stressed ? 1.25 : 0.9) * (last ? 1.35 : 1) * rand(0.88, 1.15);
      // A sentence drifts down, a question climbs at the end.
      const drift = rising ? 1 + (i / count) * 0.35 : 1.08 - (i / count) * 0.2;
      const f0 = who.pitch * drift * (stressed ? 1.12 : 1) * (bounce ? 1 + Math.sin(i * 1.9) * 0.14 : rand(0.95, 1.06));
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.linearRampToValueAtTime(f0 * (last && rising ? 1.3 : last ? 0.86 : 0.97), t + dur);
      const from = VOWELS[Math.floor(rand(0, VOWELS.length))]!;
      const into = Math.random() < 0.35 ? VOWELS[Math.floor(rand(0, VOWELS.length))]! : from;
      formants.forEach((f, k) => {
        const hz = (v: [number, number]): number => (k < 2 ? v[k]! : 2700) * who.mouth;
        f.frequency.setTargetAtTime(hz(from), t, 0.012);
        f.frequency.setTargetAtTime(hz(into), t + dur * 0.5, 0.03);
      });
      // Some syllables start with a hiss or a tap of the tongue.
      const start1 = Math.random();
      const lead = mumble || start1 > 0.55 ? 0.012 : 0.035;
      if (!mumble && start1 < 0.22) noise(this.a, out, { dur: 0.07, f0: kid ? 6200 : 5000, q: 1.2, peak: 0.07 * loud, delay: t - ctx.currentTime, attack: 0.02 });
      else if (!mumble && start1 < 0.55) noise(this.a, out, { dur: 0.025, f0: rand(1400, 3200), q: 1.5, peak: 0.12 * loud, delay: t - ctx.currentTime });
      const peak = 0.5 * loud * (stressed ? 1.1 : 0.8);
      amp.gain.setValueAtTime(0.02, t);
      amp.gain.linearRampToValueAtTime(peak, t + lead + 0.02);
      amp.gain.linearRampToValueAtTime(peak * 0.75, t + dur * 0.65);
      amp.gain.linearRampToValueAtTime(0.02, t + dur);
      t += dur;
      if (--wordLeft <= 0 && !last) {
        wordLeft = Math.ceil(rand(0, 3));
        amp.gain.linearRampToValueAtTime(0, t + 0.01);
        t += rand(0.03, 0.09);
      }
    }
    amp.gain.linearRampToValueAtTime(0, t + 0.03);
    osc.start(start);
    osc.stop(t + 0.06);
  }

  /** A little tune, hummed with the mouth closed. */
  private hum(out: AudioNode, pitch: number): void {
    const steps = [0, 2, 4, 5, 7, 9];
    let t = 0;
    let i = Math.floor(rand(0, 4));
    for (let n = 0; n < 5; n++) {
      const f = pitch * 1.25 * Math.pow(2, steps[i]! / 12);
      const dur = Math.random() < 0.3 ? 0.42 : 0.24;
      tone(this.a, out, { type: 'triangle', f0: f, f1: f * 0.995, dur: dur + 0.06, peak: 0.16, delay: t, attack: 0.05, lowpass: 900, vibrato: [f * 0.012, 5.5] });
      t += dur;
      i = Math.max(0, Math.min(steps.length - 1, i + (Math.random() < 0.5 ? 1 : -1) * (Math.random() < 0.25 ? 2 : 1)));
    }
  }

  private laugh(out: AudioNode, base: number): void {
    for (let i = 0; i < 4; i++) {
      tone(this.a, out, { type: 'triangle', f0: base * (1 - i * 0.04), f1: base * 0.9, dur: 0.09, peak: 0.08, delay: i * 0.13, lowpass: 2200 });
      noise(this.a, out, { dur: 0.08, f0: 1800, q: 1.5, peak: 0.05, delay: i * 0.13 });
    }
  }

  bark(at: Spot, size: number): void {
    const out = this.a.out('voice', at, 'dog', 2, 45);
    if (!out) return;
    const f = 520 / size;
    for (const d of Math.random() < 0.5 ? [0] : [0, 0.22]) {
      tone(this.a, out, { type: 'sawtooth', f0: f, f1: f * 0.6, dur: 0.13, peak: 0.22, delay: d, lowpass: 1400 });
      noise(this.a, out, { dur: 0.1, f0: 900, q: 1.5, peak: 0.16, delay: d });
    }
  }

  quack(at: Spot, chick: boolean): void {
    const out = this.a.out('voice', at, 'duck', 2, 35);
    if (!out) return;
    if (chick) tone(this.a, out, { f0: 2400, f1: 2900, dur: 0.08, peak: 0.1 });
    else for (const d of [0, 0.18]) tone(this.a, out, { type: 'sawtooth', f0: 420, f1: 300, dur: 0.14, peak: 0.15, delay: d, lowpass: 1500 });
  }

  /** Pigeons taking off: a clatter of wings. */
  flutter(at: Spot): void {
    const out = this.a.out('sfx', at, 'flutter', 2, 40);
    if (!out) return;
    for (let i = 0; i < 9; i++) noise(this.a, out, { dur: 0.05, f0: rand(900, 1500), q: 1.2, peak: 0.12, delay: i * 0.045 });
  }

  coo(at: Spot): void {
    const out = this.a.out('voice', at, 'coo', 2, 25);
    if (out) tone(this.a, out, { f0: 330, f1: 280, dur: 0.45, peak: 0.13, vibrato: [14, 7], attack: 0.08 });
  }

  /** A songbird phrase: quick rising/falling chirps. */
  chirp(at: Spot): void {
    const out = this.a.out('ambience', at, 'chirp', 3, 70);
    if (!out) return;
    const base = rand(2400, 3800);
    const n = Math.floor(rand(2, 6));
    for (let i = 0; i < n; i++) tone(this.a, out, { f0: base * rand(0.9, 1.2), f1: base * rand(1.2, 1.6), dur: 0.06, peak: 0.16, delay: i * rand(0.07, 0.12) });
  }

  seagull(at: Spot): void {
    const out = this.a.out('ambience', at, 'gull', 2, 120);
    if (!out) return;
    for (let i = 0; i < 3; i++) tone(this.a, out, { type: 'sawtooth', f0: 1300, f1: 800, dur: 0.22, peak: 0.11, delay: i * 0.26, lowpass: 2600, vibrato: [40, 18] });
  }

  /** Night crickets (a few rhythmic trills). */
  crickets(at: Spot): void {
    const out = this.a.out('ambience', at, 'cricket', 2, 60);
    if (!out) return;
    const f = rand(4200, 4800);
    for (let i = 0; i < 6; i++) tone(this.a, out, { type: 'square', f0: f, dur: 0.035, peak: 0.045, delay: i * 0.055, lowpass: 6000 });
  }
}
