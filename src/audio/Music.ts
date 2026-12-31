import type { AudioEngine } from './AudioEngine';
import { hz, pluck, tone } from './Synth';

export type Mood = 'day' | 'night' | 'inside' | 'flying';

/** Chords as note numbers (root position triads + an added color tone). */
const PROGRESSIONS: Record<Mood, number[][]> = {
  day: [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]], // C  Am F  G
  flying: [[60, 64, 67, 74], [55, 59, 62, 69], [57, 60, 64, 71], [53, 57, 60, 67]], // C  G  Am F (open)
  night: [[57, 60, 64, 71], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 69]], // Am F  C  G
  inside: [[60, 64, 67, 71], [62, 65, 69, 72], [64, 67, 71, 74], [62, 65, 69, 72]], // Cmaj7 Dm Em Dm
};
const TEMPO: Record<Mood, number> = { day: 88, flying: 96, night: 64, inside: 80 };
/** Pentatonic melody notes (C major pentatonic over two octaves). */
const SCALE = [72, 74, 76, 79, 81, 84, 86, 88];

/**
 * Gentle background music, composed on the fly: soft pad chords, a plucked
 * bass and a marimba melody that wanders over a pentatonic scale (so it
 * always sounds friendly). The mood follows the game: bright by day,
 * slower and dreamier at night, airy while gliding, small and cosy
 * indoors. Notes are scheduled a little ahead on the audio clock.
 */
export class Music {
  private readonly a: AudioEngine;
  private mood: Mood = 'day';
  private nextBeat = 0;
  private beat = 0;
  private melody = 3;
  private started = false;
  /** Quiet for now (during a service in church you hear the organ). */
  resting = false;

  constructor(engine: AudioEngine) {
    this.a = engine;
  }

  setMood(mood: Mood): void {
    this.mood = mood;
  }

  update(): void {
    const ctx = this.a.ctx;
    if (!ctx || !this.a.running || !this.a.music || !this.a.sound || this.resting) {
      this.started = false;
      return;
    }
    const now = ctx.currentTime;
    if (!this.started || this.nextBeat < now - 0.5) {
      this.started = true;
      this.nextBeat = now + 0.2;
      this.beat = 0;
    }
    // Schedule everything that starts within the next 0.4 s.
    while (this.nextBeat < now + 0.4) {
      this.playBeat(this.nextBeat - now);
      this.nextBeat += 60 / TEMPO[this.mood];
      this.beat++;
    }
  }

  private playBeat(delay: number): void {
    const out = this.a.out('music');
    if (!out) return;
    const mood = this.mood;
    const prog = PROGRESSIONS[mood];
    const bar = Math.floor(this.beat / 4) % prog.length;
    const inBar = this.beat % 4;
    const chord = prog[bar] ?? prog[0]!;
    const beatLen = 60 / TEMPO[mood];
    const night = mood === 'night';

    // Pad: the chord, softly swelling over the whole bar.
    if (inBar === 0) {
      for (const n of chord) {
        for (const detune of [-4, 4]) {
          tone(this.a, out, {
            type: 'triangle', f0: hz(n) * Math.pow(2, detune / 1200), dur: beatLen * 4.2,
            attack: beatLen * 1.2, peak: night ? 0.028 : 0.022, delay, lowpass: night ? 900 : 1400,
          });
        }
      }
    }
    // Bass on beats 1 and 3 (not indoors).
    if (mood !== 'inside' && (inBar === 0 || (inBar === 2 && !night))) {
      tone(this.a, out, { f0: hz((chord[0] ?? 48) - 12), dur: beatLen * 1.6, peak: 0.09, delay, attack: 0.01, lowpass: 500 });
    }
    // Melody: a wandering marimba line with rests; two notes per beat sometimes.
    const density = night ? 0.35 : mood === 'inside' ? 0.45 : 0.6;
    for (const sub of mood === 'flying' || (!night && Math.random() < 0.3) ? [0, 0.5] : [0]) {
      if (Math.random() > density) continue;
      this.melody = Math.max(0, Math.min(SCALE.length - 1, this.melody + Math.round((Math.random() - 0.5) * 3)));
      // Land on chord tones at the start of a bar.
      let note = SCALE[this.melody] ?? 76;
      if (inBar === 0 && sub === 0) note = (chord[1] ?? 64) + 12;
      pluck(this.a, out, hz(night ? note - 12 : note), delay + sub * beatLen, night ? 0.05 : 0.065, night ? 1.2 : 0.7);
    }
    // A sparkle (glockenspiel) now and then.
    if (inBar === 3 && Math.random() < (night ? 0.4 : 0.2)) {
      tone(this.a, out, { f0: hz((chord[2] ?? 67) + 24), dur: 1.2, peak: 0.025, delay: delay + beatLen * 0.5 });
    }
  }
}
