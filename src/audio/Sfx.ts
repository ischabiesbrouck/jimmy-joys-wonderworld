import type { AudioEngine, Spot } from './AudioEngine';
import { held, hz, noise, pluck, tone } from './Synth';

export type Surface = 'grass' | 'hard' | 'sand' | 'water' | 'wood' | 'snow';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/**
 * Sound recipes for the explorer, objects and the interface. Each call
 * synthesizes a short sound (often at a world position) and returns
 * immediately; nothing is preloaded.
 */
export class Sfx {
  private readonly a: AudioEngine;

  constructor(engine: AudioEngine) {
    this.a = engine;
  }

  // ---- the explorer ------------------------------------------------------------

  step(surface: Surface, at: Spot, running: boolean): void {
    const out = this.a.out('sfx', at, 'step', 4, 25);
    if (!out) return;
    const loud = running ? 1 : 0.65;
    switch (surface) {
      case 'grass':
        noise(this.a, out, { dur: 0.11, f0: rand(1400, 2200), q: 0.6, peak: 0.5 * loud, attack: 0.01 });
        break;
      case 'sand':
      case 'snow':
        noise(this.a, out, { dur: 0.13, f0: surface === 'snow' ? 900 : 1400, f1: 600, q: 0.6, peak: 0.2 * loud, attack: 0.02 });
        break;
      case 'water':
        noise(this.a, out, { dur: 0.16, f0: 1100, f1: 2400, q: 2, peak: 0.18 * loud, attack: 0.01 });
        break;
      case 'wood':
        tone(this.a, out, { f0: rand(170, 200), f1: 120, dur: 0.07, peak: 0.25 * loud });
        noise(this.a, out, { dur: 0.04, f0: 1500, q: 1.5, peak: 0.12 * loud });
        break;
      default:
        // Pavement: a soft heel tap.
        tone(this.a, out, { f0: rand(140, 170), f1: 90, dur: 0.05, peak: 0.22 * loud });
        noise(this.a, out, { dur: 0.035, f0: rand(2600, 3400), q: 1.2, peak: 0.1 * loud });
    }
  }

  jump(at: Spot): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    noise(this.a, out, { dur: 0.2, filter: 'bandpass', f0: 600, f1: 1800, q: 0.8, peak: 0.3, attack: 0.02 });
    tone(this.a, out, { type: 'triangle', f0: 320, f1: 560, dur: 0.14, peak: 0.16 });
  }

  /** The flip: a springy "boing" with a sparkle. */
  doubleJump(at: Spot): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    tone(this.a, out, { type: 'triangle', f0: 260, f1: 780, dur: 0.32, peak: 0.16, vibrato: [18, 22] });
    pluck(this.a, out, hz(84), 0.08, 0.08, 0.3);
    noise(this.a, out, { dur: 0.3, f0: 900, f1: 2600, q: 0.8, peak: 0.08, attack: 0.03 });
  }

  land(at: Spot, impact: number, surface: Surface): void {
    const out = this.a.out('sfx', at);
    if (!out || impact < 3) return;
    const k = Math.min(1, impact / 16);
    tone(this.a, out, { f0: 110 - k * 40, f1: 50, dur: 0.18 + k * 0.15, peak: 0.25 + k * 0.25 });
    if (surface === 'water') this.splash(at, k > 0.5);
    else noise(this.a, out, { dur: 0.15 + k * 0.15, filter: 'lowpass', f0: 900 + k * 700, q: 0.7, peak: 0.12 + k * 0.15, pink: true });
  }

  roll(at: Spot): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    noise(this.a, out, { dur: 0.45, f0: 500, f1: 1400, q: 0.8, peak: 0.14, attack: 0.05, pink: true });
    tone(this.a, out, { f0: 90, f1: 70, dur: 0.2, peak: 0.12, delay: 0.3 });
  }

  skid(at: Spot): void {
    const out = this.a.out('sfx', at, 'skid', 2);
    if (out) noise(this.a, out, { dur: 0.12, f0: 2200, q: 2.5, peak: 0.07 });
  }

  /** Cartoon bonk + slide whistle down (running into a car, a vehicle bump). */
  bonk(at: Spot, big: boolean): void {
    const out = this.a.out('sfx', at, 'bonk', 3);
    if (!out) return;
    tone(this.a, out, { type: 'square', f0: 220, f1: 110, dur: 0.12, peak: 0.1, lowpass: 1600 });
    tone(this.a, out, { f0: 180, f1: 90, dur: 0.2, peak: 0.25 });
    if (big) tone(this.a, out, { type: 'sine', f0: 1600, f1: 300, dur: 0.6, peak: 0.1, delay: 0.1, vibrato: [30, 9] });
    // Twinkly stars.
    for (let i = 0; i < 3; i++) pluck(this.a, out, hz(88 + i * 4), 0.15 + i * 0.07, 0.05, 0.25);
  }

  splash(at: Spot, big: boolean): void {
    const out = this.a.out('sfx', at, 'splash', 3);
    if (!out) return;
    noise(this.a, out, { dur: big ? 0.7 : 0.35, filter: 'lowpass', f0: 3000, f1: 500, q: 0.5, peak: big ? 0.35 : 0.2, pink: true });
    for (let i = 0; i < (big ? 5 : 3); i++) tone(this.a, out, { f0: rand(500, 900), f1: rand(1200, 1800), dur: 0.08, peak: 0.05, delay: rand(0.05, 0.35) });
  }

  swimStroke(at: Spot): void {
    const out = this.a.out('sfx', at, 'swim', 2);
    if (out) noise(this.a, out, { dur: 0.35, filter: 'lowpass', f0: 1500, f1: 600, q: 0.5, peak: 0.12, attack: 0.08, pink: true });
  }

  climb(at: Spot): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    noise(this.a, out, { dur: 0.12, f0: 1600, q: 1.2, peak: 0.1 });
    noise(this.a, out, { dur: 0.12, f0: 1300, q: 1.2, peak: 0.1, delay: 0.18 });
  }

  /** The glider unfolding: a cloth "fwump". */
  glider(at: Spot, open: boolean): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    noise(this.a, out, { dur: open ? 0.5 : 0.3, filter: 'lowpass', f0: open ? 400 : 1200, f1: open ? 1600 : 300, q: 0.9, peak: 0.25, attack: 0.04, pink: true });
    if (open) tone(this.a, out, { f0: 80, f1: 60, dur: 0.3, peak: 0.15, delay: 0.15 });
  }

  /** Jetpack strapped on (click-clack) or taken off. */
  jetpackStrap(at: Spot, on: boolean): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    tone(this.a, out, { type: 'square', f0: on ? 900 : 700, f1: on ? 1300 : 500, dur: 0.05, peak: 0.08, lowpass: 2500 });
    tone(this.a, out, { type: 'square', f0: on ? 1200 : 600, dur: 0.05, peak: 0.08, lowpass: 2500, delay: 0.09 });
    noise(this.a, out, { dur: 0.25, filter: 'highpass', f0: 2500, q: 0.7, peak: 0.06, delay: 0.12 });
  }

  /** The jetpack lights up: a soft "whoomph". */
  jetIgnite(at: Spot): void {
    const out = this.a.out('sfx', at, 'jet', 2);
    if (!out) return;
    noise(this.a, out, { dur: 0.35, filter: 'lowpass', f0: 300, f1: 1400, q: 0.8, peak: 0.25, attack: 0.03, pink: true });
    tone(this.a, out, { f0: 70, f1: 110, dur: 0.25, peak: 0.15 });
  }

  /** Lightsaber on (a rising electric "vwoom") or off (falling). */
  saber(at: Spot, on: boolean): void {
    const out = this.a.out('sfx', at, 'saber', 2);
    if (!out) return;
    tone(this.a, out, { type: 'sawtooth', f0: on ? 60 : 160, f1: on ? 160 : 50, dur: on ? 0.45 : 0.35, peak: 0.12, lowpass: 900, vibrato: [6, 30] });
    tone(this.a, out, { type: 'sawtooth', f0: on ? 61 : 162, f1: on ? 163 : 51, dur: on ? 0.45 : 0.35, peak: 0.08, lowpass: 1400 });
    noise(this.a, out, { dur: on ? 0.4 : 0.3, filter: 'bandpass', f0: on ? 600 : 2400, f1: on ? 2400 : 500, q: 1.5, peak: 0.08 });
  }

  /** A lightsaber swoosh. */
  saberSwing(at: Spot): void {
    const out = this.a.out('sfx', at, 'swing', 2);
    if (!out) return;
    tone(this.a, out, { type: 'sawtooth', f0: 140, f1: 85, dur: 0.38, peak: 0.12, attack: 0.04, lowpass: 1100, vibrato: [10, 24] });
    noise(this.a, out, { dur: 0.35, filter: 'bandpass', f0: 700, f1: 2600, q: 1.2, peak: 0.1, attack: 0.06 });
  }

  /** Jumping on the secret stone: a magic note that climbs with each hop. */
  secretHop(at: Spot, count: number): void {
    const out = this.a.out('sfx', at, 'secret', 2, 40);
    if (!out) return;
    pluck(this.a, out, hz(72 + count * 5), 0, 0.12, 0.9);
    pluck(this.a, out, hz(79 + count * 5), 0.07, 0.07, 0.9);
    tone(this.a, out, { type: 'triangle', f0: hz(96 + count * 5), dur: 0.5, peak: 0.03, delay: 0.1, vibrato: [8, 7] });
  }

  /** One puff of panting (out of breath). */
  pant(at: Spot): void {
    const out = this.a.out('sfx', at, 'pant', 1);
    if (out) noise(this.a, out, { dur: 0.32, f0: 1100, f1: 700, q: 1.4, peak: 0.07, attack: 0.08 });
  }

  // ---- things ---------------------------------------------------------------------

  ballBounce(at: Spot, strength: number): void {
    const out = this.a.out('sfx', at, 'ball', 3);
    if (out) tone(this.a, out, { f0: 260, f1: 150, dur: 0.12, peak: Math.min(0.3, 0.06 + strength * 0.03) });
  }

  whoosh(at?: Spot): void {
    const out = this.a.out(at ? 'sfx' : 'ui', at);
    if (out) noise(this.a, out, { dur: 0.4, f0: 400, f1: 2400, q: 1.2, peak: 0.12, attack: 0.1 });
  }

  eat(): void {
    const out = this.a.out('sfx');
    if (!out) return;
    for (let i = 0; i < 3; i++) noise(this.a, out, { dur: 0.07, f0: 2500, q: 1.5, peak: 0.14, delay: i * 0.16 });
    pluck(this.a, out, hz(79), 0.55, 0.08);
    pluck(this.a, out, hz(84), 0.65, 0.08);
  }

  drink(): void {
    const out = this.a.out('sfx');
    if (!out) return;
    for (let i = 0; i < 3; i++) tone(this.a, out, { f0: 300 + i * 30, f1: 520 + i * 40, dur: 0.12, peak: 0.12, delay: i * 0.22 });
    tone(this.a, out, { type: 'triangle', f0: 660, f1: 880, dur: 0.2, peak: 0.06, delay: 0.75 });
  }

  carDoor(at: Spot): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    tone(this.a, out, { f0: 120, f1: 70, dur: 0.15, peak: 0.3 });
    noise(this.a, out, { dur: 0.06, f0: 2000, q: 1, peak: 0.12 });
  }

  /** Pneumatic bus doors: a hiss and a soft double chime. */
  busDoors(at: Spot): void {
    const out = this.a.out('sfx', at, 'bus', 2, 60);
    if (!out) return;
    noise(this.a, out, { dur: 0.6, filter: 'highpass', f0: 3000, q: 0.7, peak: 0.12, attack: 0.03 });
    pluck(this.a, out, hz(76), 0.3, 0.1);
    pluck(this.a, out, hz(72), 0.55, 0.1);
  }

  horn(at: Spot, kind: 'car' | 'taxi' | 'boat'): void {
    const out = this.a.out('sfx', at, 'horn', 2, 80);
    if (!out) return;
    const base = kind === 'boat' ? 140 : kind === 'taxi' ? 420 : 350;
    const dur = kind === 'boat' ? 0.9 : 0.22;
    for (const ratio of [1, 1.26]) tone(this.a, out, { type: 'square', f0: base * ratio, dur, peak: 0.12, attack: 0.02, lowpass: 2000 });
    if (kind === 'taxi') for (const ratio of [1, 1.26]) tone(this.a, out, { type: 'square', f0: base * ratio, dur, peak: 0.12, attack: 0.02, lowpass: 2000, delay: 0.3 });
  }

  bikeBell(at: Spot): void {
    const out = this.a.out('sfx', at, 'bell', 2, 40);
    if (!out) return;
    for (const d of [0, 0.14]) {
      tone(this.a, out, { f0: 2600, dur: 0.5, peak: 0.07, delay: d });
      tone(this.a, out, { f0: 3900, dur: 0.3, peak: 0.03, delay: d });
    }
  }

  /** Shop door: a little bell on the door, and the door. */
  shopBell(): void {
    const out = this.a.out('sfx');
    if (!out) return;
    for (let i = 0; i < 4; i++) tone(this.a, out, { f0: 2100 + (i % 2) * 360, dur: 0.6, peak: 0.06, delay: i * 0.07 });
  }

  door(): void {
    const out = this.a.out('sfx');
    if (!out) return;
    noise(this.a, out, { dur: 0.35, f0: 300, f1: 180, q: 3, peak: 0.08, attack: 0.08 });
    tone(this.a, out, { f0: 95, f1: 70, dur: 0.18, peak: 0.2, delay: 0.3 });
  }

  // ---- interface ------------------------------------------------------------------

  click(): void {
    const out = this.a.out('ui', undefined, 'click', 2);
    if (out) tone(this.a, out, { type: 'triangle', f0: 900, f1: 1200, dur: 0.06, peak: 0.1 });
  }

  /** Another choice in the menu lights up. */
  tick(): void {
    const out = this.a.out('ui', undefined, 'tick', 2);
    if (out) tone(this.a, out, { type: 'triangle', f0: 620, dur: 0.035, peak: 0.05 });
  }

  pop(): void {
    const out = this.a.out('ui', undefined, 'pop', 2);
    if (out) tone(this.a, out, { f0: 500, f1: 900, dur: 0.1, peak: 0.12 });
  }

  /** Something nice happened: a present, a new place, back to full energy. */
  jingle(kind: 'gift' | 'discover' | 'yum'): void {
    const out = this.a.out('ui');
    if (!out) return;
    const notes = kind === 'discover' ? [72, 76, 79, 84, 88] : kind === 'gift' ? [79, 83, 86, 91] : [76, 79, 84];
    notes.forEach((n, i) => pluck(this.a, out, hz(n), i * 0.09, 0.14, 0.7));
  }

  /** A web shot: a quick "thwip" sliding down, with a sticky little click. */
  webShot(): void {
    const out = this.a.out('ui', undefined, 'web', 3);
    if (!out) return;
    tone(this.a, out, { type: 'triangle', f0: 2200, f1: 380, dur: 0.13, peak: 0.07, attack: 0.002 });
    tone(this.a, out, { type: 'square', f0: 900, f1: 600, dur: 0.04, peak: 0.025, delay: 0.1, lowpass: 2500 });
  }

  /** A trick in the air: a rising swoosh. */
  trickWhoosh(points: number): void {
    const out = this.a.out('ui', undefined, 'trick', 2);
    if (!out) return;
    tone(this.a, out, { f0: 300, f1: 900 + points * 2, dur: 0.35, peak: 0.06, attack: 0.03 });
  }

  /** Dance party: a bouncy little riff over a plucky bass (about four seconds). */
  danceTune(): void {
    const out = this.a.out('ui', undefined, 'dance', 1);
    if (!out) return;
    const beat = 0.22;
    const riff = [72, 76, 79, 76, 81, 79, 76, 72, 74, 77, 81, 77, 79, 76, 72, 0];
    riff.forEach((n, i) => {
      if (n) pluck(this.a, out, hz(n), i * beat, 0.16, 0.55);
    });
    const bass = [48, 48, 55, 55, 50, 50, 55, 48];
    bass.forEach((n, i) => tone(this.a, out, { type: 'triangle', f0: hz(n), dur: beat * 1.6, peak: 0.08, delay: i * beat * 2, attack: 0.01 }));
  }

  /** Ringing out on the phone: a double "brr-brr". */
  phoneRing(): void {
    const out = this.a.out('ui', undefined, 'ring', 1);
    if (!out) return;
    for (const d of [0, 0.42]) {
      tone(this.a, out, { f0: 440, dur: 0.36, peak: 0.07, delay: d, attack: 0.01, vibrato: [18, 20] });
      tone(this.a, out, { f0: 480, dur: 0.36, peak: 0.07, delay: d, attack: 0.01, vibrato: [18, 20] });
    }
  }

  /** A soft key click on the phone screen. */
  phoneBeep(up = true): void {
    const out = this.a.out('ui', undefined, 'click', 2);
    if (out) tone(this.a, out, { type: 'triangle', f0: up ? 1320 : 990, f1: up ? 1500 : 800, dur: 0.08, peak: 0.07 });
  }

  /** Races and small games: counting down, off you go, well done, a pity, won, or one of the bells. */
  play(kind: 'tick' | 'go' | 'good' | 'bad' | 'win' | 'note', note = 0): void {
    const out = this.a.out('ui', undefined, 'play', 6);
    if (!out) return;
    if (kind === 'tick') tone(this.a, out, { type: 'triangle', f0: 660, dur: 0.16, peak: 0.12 });
    else if (kind === 'go') tone(this.a, out, { type: 'triangle', f0: 1320, dur: 0.5, peak: 0.14 });
    else if (kind === 'bad') tone(this.a, out, { type: 'triangle', f0: 260, f1: 180, dur: 0.3, peak: 0.12 });
    else if (kind === 'note') pluck(this.a, out, hz([72, 76, 79, 84][note] ?? 72), 0, 0.22, 1.1);
    else (kind === 'win' ? [72, 76, 79, 84, 79, 84] : [79, 84]).forEach((n, i) => pluck(this.a, out, hz(n), i * 0.1, 0.15, 0.6));
  }

  /** A church bell: a low hum with the overtones a bell has. */
  churchBell(at: Spot): void {
    const out = this.a.out('sfx', at, 'bell', 4);
    if (!out) return;
    for (const [ratio, peak, dur] of [[0.5, 0.16, 3.2], [1, 0.3, 2.6], [1.2, 0.16, 1.8], [1.5, 0.1, 1.4], [2, 0.18, 1.2], [2.7, 0.06, 0.7]] as const) tone(this.a, out, { f0: 392 * ratio, dur, peak, attack: 0.004 });
  }

  private echo: ConvolverNode | null = null;

  /** A tall stone room: everything rings on for a few seconds. */
  private nave(): AudioNode | null {
    const { ctx } = this.a;
    const out = this.a.out('ambience');
    if (!ctx || !out) return null;
    if (!this.echo) {
      const len = Math.round(ctx.sampleRate * 2.8);
      const b = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = b.getChannelData(c);
        let soft = 0;
        for (let i = 0; i < len; i++) {
          soft += ((Math.random() * 2 - 1) - soft) * 0.35;
          d[i] = soft * (1 - i / len) ** 3.2;
        }
      }
      this.echo = ctx.createConvolver();
      this.echo.buffer = b;
      this.echo.connect(out);
    }
    return this.echo;
  }

  /** The church organ: a few quiet chords with a tune on top (four bars, about nine seconds). */
  organ(turn: number): void {
    const wet = this.nave();
    const dry = this.a.out('ambience', undefined, 'organ', 2);
    if (!wet || !dry) return;
    const bars = turn
      ? [[53, 60, 65, 69, 77], [55, 62, 67, 70, 74], [48, 60, 64, 67, 76], [53, 60, 65, 69, 77]]
      : [[53, 60, 65, 69, 72], [50, 57, 65, 69, 74], [58, 62, 65, 70, 74], [48, 60, 64, 67, 72]];
    const passing = turn ? [76, 72, 74, 72] : [70, 77, 72, 70];
    bars.forEach((chord, bar) => {
      const at = bar * 2.3;
      chord.forEach((n, i) => {
        const top = i === chord.length - 1;
        // Pipes of different lengths: the note itself, an octave and a twelfth above it.
        for (const [ratio, level] of [[1, 1], [2, 0.5], [3, 0.16], [4, 0.14]] as const) {
          held(this.a, wet, { f: hz(n) * ratio, dur: top ? 1.45 : 2.2, delay: at, peak: (i === 0 ? 0.05 : top ? 0.038 : 0.026) * level, attack: 0.05 });
          if (ratio < 3) held(this.a, dry, { f: hz(n) * ratio, dur: top ? 1.45 : 2.2, delay: at, peak: 0.022 * level, attack: 0.05 });
        }
      });
      for (const [ratio, level] of [[1, 1], [2, 0.5], [3, 0.16]] as const) held(this.a, wet, { f: hz(passing[bar]!) * ratio, dur: 0.72, delay: at + 1.52, peak: 0.036 * level, attack: 0.04 });
    });
  }

  /** Monks and sisters singing half a verse of a psalm together, on one line. */
  chant(turn: number): void {
    const wet = this.nave();
    const dry = this.a.out('ambience', undefined, 'chant', 2);
    if (!wet || !dry) return;
    // Up to the note the words are sung on, a small turn, and down again.
    const line: Array<[number, number]> = turn
      ? [[57, 0.42], [57, 0.42], [57, 0.42], [57, 0.42], [57, 0.5], [55, 0.42], [57, 0.42], [53, 0.6], [52, 0.6], [50, 1.5]]
      : [[53, 0.42], [55, 0.42], [57, 0.5], [57, 0.42], [57, 0.42], [57, 0.42], [58, 0.6], [57, 0.5], [55, 0.6], [57, 1.4]];
    let at = 0.1;
    for (const [n, dur] of line) {
      for (const [detune, octave, level] of [[-6, 0, 1], [5, 0, 1], [0, 0, 0.8], [3, 12, 0.35]] as const) {
        const f = hz(n + octave) * Math.pow(2, detune / 1200);
        const note = { type: 'sawtooth' as const, f, dur: dur * 0.94, delay: at + Math.random() * 0.03, attack: 0.09, release: 0.12, vibrato: [f * 0.004, 4.6 + Math.random()] as [number, number], formants: [430, 780, 2500] };
        held(this.a, wet, { ...note, peak: 0.055 * level });
        held(this.a, dry, { ...note, peak: 0.028 * level });
      }
      at += dur;
    }
  }

  /** The little bells an altar server rings: three bright shakes. */
  altarBell(): void {
    const wet = this.nave();
    if (!wet) return;
    for (let k = 0; k < 3; k++) for (let i = 0; i < 7; i++) {
      const f = [1568, 1976, 2349][i % 3]!;
      tone(this.a, wet, { f0: f, dur: 0.5, peak: 0.05, delay: k * 1.5 + i * 0.075, attack: 0.002 });
      tone(this.a, wet, { f0: f * 2.76, dur: 0.2, peak: 0.018, delay: k * 1.5 + i * 0.075, attack: 0.002 });
    }
  }

  /** Two bars of the band's march (two seconds): bass drum and snare, tubas on the beat, trumpets with the tune. */
  band(at: Spot, turn: number): void {
    const out = this.a.out('ambience', at, 'band', 3, 60);
    if (!out) return;
    const beat = 0.5;
    const tune: ReadonlyArray<ReadonlyArray<[note: number, beats: number]>> = [
      [[67, 0.5], [67, 0.5], [72, 1], [71, 0.5], [72, 0.5], [74, 1]],
      [[76, 1], [74, 0.5], [72, 0.5], [74, 1], [67, 1]],
      [[69, 0.5], [71, 0.5], [72, 1], [76, 0.5], [74, 0.5], [72, 1]],
      [[71, 0.5], [72, 0.5], [74, 1], [72, 2]],
      [[79, 1], [76, 0.5], [77, 0.5], [79, 1], [76, 1]],
      [[77, 0.5], [76, 0.5], [74, 1], [71, 0.5], [72, 0.5], [74, 1]],
      [[76, 0.5], [74, 0.5], [72, 1], [69, 1], [74, 1]],
      [[71, 0.5], [74, 0.5], [71, 1], [72, 2]],
    ];
    const bass = [[48, 55], [48, 43], [45, 48], [43, 48], [48, 52], [41, 43], [45, 50], [43, 48]][turn % 8]!;
    for (let b = 0; b < 4; b++) {
      const t = b * beat;
      if (b % 2 === 0) tone(this.a, out, { f0: 82, f1: 44, dur: 0.24, peak: 0.42, delay: t });
      noise(this.a, out, { dur: 0.1, filter: 'highpass', f0: 1900, peak: b % 2 ? 0.16 : 0.07, delay: t });
      noise(this.a, out, { dur: 0.06, filter: 'highpass', f0: 2300, peak: 0.05, delay: t + beat * 0.75 });
      held(this.a, out, { type: 'triangle', f: hz(bass[b >> 1]! - (b % 2 ? 0 : 12)), dur: 0.26, peak: 0.13, delay: t, attack: 0.02, release: 0.08 });
    }
    let t = 0;
    for (const [n, beats] of tune[turn % 8]!) {
      for (const [f, peak] of [[hz(n), 0.06], [hz(n) * 1.004, 0.045], [hz(n - (n % 12 === 7 ? 3 : 4)), 0.03]] as const) {
        held(this.a, out, { type: 'sawtooth', f, dur: beats * beat * 0.8, peak: peak * 2.2, delay: t, attack: 0.025, release: 0.06, formants: [900, 1500, 2500] });
      }
      t += beats * beat;
    }
  }

  /** Two seconds of dance music out of a speaker. */
  beat(at: Spot, turn: number): void {
    const out = this.a.out('ambience', at, 'beat', 3, 45);
    if (!out) return;
    const root = [45, 41, 48, 43][turn % 4]!;
    const chord = [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]][turn % 4]!;
    const lead = [[76, 79, 76, 74], [77, 76, 72, 74], [76, 72, 79, 76], [74, 71, 74, 79]][turn % 4]!;
    for (let b = 0; b < 4; b++) {
      const t = b * 0.5;
      tone(this.a, out, { f0: 125, f1: 46, dur: 0.2, peak: 0.42, delay: t });
      if (b % 2) noise(this.a, out, { dur: 0.13, filter: 'bandpass', f0: 1700, q: 0.8, peak: 0.2, delay: t });
      noise(this.a, out, { dur: 0.04, filter: 'highpass', f0: 7000, peak: 0.07, delay: t + 0.25 });
      tone(this.a, out, { type: 'triangle', f0: hz(root + (b === 3 ? 12 : 0)), dur: 0.2, peak: 0.24, delay: t + 0.25, lowpass: 420 });
      for (const n of chord) if (b % 2 === 0) tone(this.a, out, { type: 'square', f0: hz(n), dur: 0.17, peak: 0.035, delay: t + 0.25, lowpass: 1900 });
      if (turn >= 4) pluck(this.a, out, hz(lead[b]!), t + (b % 2 ? 0.125 : 0), 0.09, 0.3);
    }
  }

  /** Picking up a coin: a bright two-note "ka-ching" (a bigger sparkle for a stack). */
  coin(big: boolean): void {
    const out = this.a.out('ui', undefined, 'coin', 3);
    if (!out) return;
    tone(this.a, out, { type: 'square', f0: 988, dur: 0.08, peak: 0.05, lowpass: 4000 });
    tone(this.a, out, { type: 'square', f0: 1319, dur: 0.35, peak: 0.05, lowpass: 4000, delay: 0.07 });
    if (big) for (let i = 0; i < 3; i++) tone(this.a, out, { f0: 2093 + i * 300, dur: 0.15, peak: 0.03, delay: 0.18 + i * 0.06 });
  }

  /** Paying: the cash register's "cha-ching". */
  till(): void {
    const out = this.a.out('ui', undefined, 'till', 2);
    if (!out) return;
    noise(this.a, out, { dur: 0.08, f0: 3000, q: 1.5, peak: 0.08 });
    tone(this.a, out, { f0: 2637, dur: 0.4, peak: 0.05, delay: 0.06 });
    tone(this.a, out, { f0: 3520, dur: 0.3, peak: 0.03, delay: 0.06 });
  }

  /** A wrench on metal: a bright little "tink". */
  clink(at: Spot): void {
    const out = this.a.out('sfx', at, 'clink', 2, 30);
    if (!out) return;
    tone(this.a, out, { type: 'triangle', f0: rand(1800, 2600), dur: 0.18, peak: 0.07 });
    tone(this.a, out, { f0: rand(3800, 4600), dur: 0.08, peak: 0.03 });
  }

  /** A small cat's "mew" (rising then falling, a little nasal). */
  meow(at: Spot): void {
    const out = this.a.out('sfx', at, 'meow', 1, 40);
    if (!out) return;
    tone(this.a, out, { type: 'sawtooth', f0: rand(620, 720), f1: rand(420, 500), dur: 0.55, peak: 0.08, attack: 0.08, lowpass: 1800, vibrato: [12, 6] });
    tone(this.a, out, { f0: 1300, f1: 900, dur: 0.45, peak: 0.03, attack: 0.1 });
  }

  /** A delivered car lands with a soft bounce. */
  thud(at: Spot): void {
    const out = this.a.out('sfx', at);
    if (!out) return;
    tone(this.a, out, { f0: 120, f1: 55, dur: 0.3, peak: 0.3 });
    noise(this.a, out, { dur: 0.3, filter: 'lowpass', f0: 800, q: 0.7, peak: 0.12, pink: true });
  }

  paper(open: boolean): void {
    const out = this.a.out('ui');
    if (out) noise(this.a, out, { dur: 0.35, f0: open ? 2500 : 1800, f1: open ? 1500 : 2800, q: 0.8, peak: 0.1, attack: 0.05 });
  }
}
