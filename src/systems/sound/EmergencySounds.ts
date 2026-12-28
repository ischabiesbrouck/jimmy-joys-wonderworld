import type { AudioEngine } from '../../audio/AudioEngine';
import type { Sfx } from '../../audio/Sfx';
import { Loop } from '../../audio/Synth';
import type { Engine } from '../../core/Engine';
import type { Emergencies } from '../Emergencies';

const SIRENS = 2;

/**
 * Sirens of the emergency vehicles on their way (police and ambulance
 * alternate two tones, the fire engine wails up and down), the hiss of a
 * fire hose, and a stuck cat meowing. Kept soft: it's a children's game.
 */
export class EmergencySounds {
  private readonly emergencies: Emergencies;
  private readonly sirens: Loop[] = [];
  private readonly hose: Loop;
  private readonly off: () => void;
  private time = 0;

  constructor(engine: Engine, audio: AudioEngine, sfx: Sfx, emergencies: Emergencies) {
    this.emergencies = emergencies;
    for (let i = 0; i < SIRENS; i++) this.sirens.push(new Loop(audio, 'sfx', 'square', 'lowpass', 1800, true, [1]));
    this.hose = new Loop(audio, 'sfx', 'noise', 'bandpass', 2200, true);
    this.off = engine.events.on('emergency:meow', (at) => sfx.meow(at));
  }

  update(dt: number): void {
    this.time += dt;
    const list = this.emergencies.sirens();
    this.sirens.forEach((loop, i) => {
      const s = list[i];
      if (!s) {
        loop.set(0);
        return;
      }
      loop.at(s.x, s.y, s.z);
      loop.set(0.05);
      let f: number;
      if (s.kind === 'fire') f = 620 + 380 * (0.5 - 0.5 * Math.cos((this.time / 2.6) * Math.PI * 2));
      else if (s.kind === 'police') f = Math.floor(this.time / 0.5) % 2 === 0 ? 660 : 880;
      else f = Math.floor(this.time / 0.65) % 2 === 0 ? 560 : 750;
      loop.setPitch(f, [1], 0.02);
    });
    const hose = this.emergencies.hoses()[0];
    if (hose) {
      this.hose.at(hose.x, hose.y + 1, hose.z);
      this.hose.set(0.1);
    } else this.hose.set(0);
  }

  dispose(): void {
    this.off();
    for (const s of this.sirens) s.stop();
    this.hose.stop();
  }
}
