import { Random } from '../core/Random';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'hail' | 'snow' | 'fog';
export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'hail', 'snow', 'fog'];

export interface WeatherState {
  /** Cloud cover 0..1. */
  clouds: number;
  /** How grey/heavy the clouds are 0..1. */
  darkness: number;
  /** Falling rain 0..1 (snow where it is cold), hail and snow. */
  rain: number;
  hail: number;
  snow: number;
  /** Mist density 0..1. */
  fog: number;
}

const PRESETS: Record<WeatherKind, WeatherState> = {
  clear: { clouds: 0.32, darkness: 0, rain: 0, hail: 0, snow: 0, fog: 0 },
  cloudy: { clouds: 0.66, darkness: 0.3, rain: 0, hail: 0, snow: 0, fog: 0.1 },
  rain: { clouds: 0.9, darkness: 0.65, rain: 1, hail: 0, snow: 0, fog: 0.3 },
  hail: { clouds: 0.95, darkness: 0.75, rain: 0.35, hail: 1, snow: 0, fog: 0.15 },
  snow: { clouds: 0.86, darkness: 0.3, rain: 0, hail: 0, snow: 1, fog: 0.4 },
  fog: { clouds: 0.55, darkness: 0.2, rain: 0, hail: 0, snow: 0, fog: 1 },
};

/** Gentle odds: mostly nice weather, never storms or thunder (nothing scary). */
const ODDS: ReadonlyArray<[WeatherKind, number]> = [
  ['clear', 0.4],
  ['cloudy', 0.21],
  ['rain', 0.17],
  ['snow', 0.1],
  ['hail', 0.04],
  ['fog', 0.08],
];

/** Seconds a weather state lasts before the next is chosen. */
const MIN_DURATION = 240;
const MAX_DURATION = 540;
/** A hail shower is over sooner. */
const HAIL_DURATION = 80;
/** Seconds for a full transition between states. */
const TRANSITION = 20;

/**
 * Weather scheduler: picks a new state every few minutes and blends the
 * visible parameters smoothly toward it. Also tracks how wet the ground is
 * (it dries slowly after rain) and when to show a rainbow.
 */
export class Weather {
  kind: WeatherKind = 'clear';
  readonly current: WeatherState = { ...PRESETS.clear };
  /** Ground wetness 0..1. */
  wet = 0;
  /** Snow lying on the ground 0..1. */
  cover = 0;
  /** Rainbow strength 0..1 (fades out after a while). */
  rainbow = 0;
  /** Someone else decides when it changes (you're playing in their game). */
  led = false;
  private timer: number;
  private readonly rng: Random;

  constructor(seed: number) {
    this.rng = new Random(seed);
    this.timer = this.rng.range(MIN_DURATION, MAX_DURATION);
  }

  /** Umbrella weather: rain or hail. */
  get wetSky(): boolean {
    return this.kind === 'rain' || this.kind === 'hail';
  }

  /** Anything coming down. */
  get falling(): boolean {
    return this.wetSky || this.kind === 'snow';
  }

  /** Switch to a state (manually or from a save). The change still blends in smoothly. */
  set(kind: WeatherKind): void {
    if (this.wetSky && kind !== 'rain' && kind !== 'hail' && kind !== 'snow') this.rainbow = 1;
    this.kind = kind;
    this.timer = kind === 'hail' ? HAIL_DURATION : this.rng.range(MIN_DURATION, MAX_DURATION);
  }

  /** Cycle to the next state (the player pressed the weather key). */
  next(): WeatherKind {
    const i = WEATHER_KINDS.indexOf(this.kind);
    this.set(WEATHER_KINDS[(i + 1) % WEATHER_KINDS.length] ?? 'clear');
    return this.kind;
  }

  update(dt: number): void {
    this.timer -= dt;
    if (this.timer <= 0 && !this.led) this.set(this.pick());
    const target = PRESETS[this.kind];
    const k = Math.min(1, dt / TRANSITION) * 2.5;
    for (const key of Object.keys(target) as Array<keyof WeatherState>) {
      this.current[key] += (target[key] - this.current[key]) * Math.min(1, k);
    }
    // Ground soaks up quickly in rain, dries over about two minutes.
    if (this.current.rain > 0.3) this.wet = Math.min(1, this.wet + dt / 25);
    else this.wet = Math.max(0, this.wet - dt / 120);
    // Snow settles in about a minute and a half and melts slowly (rain washes it away); hail leaves a thin white layer.
    const { snow, hail, rain } = this.current;
    if (snow > 0.3) this.cover = Math.min(1, this.cover + dt / 90);
    else if (hail > 0.5 && this.cover < 0.3) this.cover = Math.min(0.3, this.cover + dt / 120);
    else if (this.cover > 0) {
      this.cover = Math.max(0, this.cover - dt / (rain > 0.5 && hail < 0.3 ? 45 : 150));
      this.wet = Math.max(this.wet, Math.min(0.5, this.cover));
    }
    this.rainbow = Math.max(0, this.rainbow - dt / 90);
  }

  private pick(): WeatherKind {
    const r = this.rng.next();
    let acc = 0;
    for (const [kind, p] of ODDS) {
      acc += p;
      if (r < acc && kind !== this.kind) return kind;
    }
    return this.kind === 'clear' ? 'cloudy' : 'clear';
  }
}
