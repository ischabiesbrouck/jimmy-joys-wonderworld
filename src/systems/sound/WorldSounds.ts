import * as THREE from 'three';
import { CITY } from '../../config/city';
import type { Engine } from '../../core/Engine';
import type { Player } from '../../entities/Player';
import type { WorldGenerator } from '../../world/WorldGenerator';
import type { AirTraffic } from '../AirTraffic';
import type { Atmosphere } from '../Atmosphere';
import type { Birds } from '../Birds';
import type { Pedestrians } from '../Pedestrians';
import type { Traffic } from '../Traffic';
import type { AudioEngine } from '../../audio/AudioEngine';
import type { Sfx } from '../../audio/Sfx';
import { Loop, noise } from '../../audio/Synth';
import type { Voices } from '../../audio/Voices';

/** Engine sound per vehicle kind: oscillator partials (Hz at idle) and timbre. */
const ENGINES = {
  car: { type: 'sawtooth' as OscillatorType, base: [48, 96.5], cutoff: 420, gain: 0.07, maxSpeed: 22 },
  boat: { type: 'sawtooth' as OscillatorType, base: [38, 76, 115], cutoff: 520, gain: 0.07, maxSpeed: 16 },
  helicopter: { type: 'square' as OscillatorType, base: [11, 22], cutoff: 240, gain: 0.16, maxSpeed: 28 },
  plane: { type: 'sawtooth' as OscillatorType, base: [90, 181, 362], cutoff: 900, gain: 0.05, maxSpeed: 55 },
} as const;

const CAR_LOOPS = 3;

/**
 * The world's soundscape: wind (stronger high up), rain, waves near the
 * shore, the hum of town and the murmur of crowds, fountains, the
 * explorer's own vehicle engine, the nearest traffic, jets overhead, bus
 * doors and taxi horns, bike bells, dogs, ducks, pigeons, songbirds by day
 * and crickets by night, and everyone's babbling voices.
 */
export class WorldSounds {
  private readonly engine: Engine;
  private readonly audio: AudioEngine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly traffic: Traffic;
  private readonly pedestrians: Pedestrians;
  private readonly birds: Birds;
  private readonly air: AirTraffic;
  private readonly sfx: Sfx;
  private readonly voices: Voices;
  private readonly wind: Loop;
  private readonly rain: Loop;
  private readonly waves: Loop;
  private readonly hum: Loop;
  private readonly murmur: Loop;
  private readonly fountain: Loop;
  private readonly jet: Loop;
  private readonly room: Loop;
  private readonly cars: Loop[] = [];
  private readonly vehicleLoops = new Map<string, Loop>();
  private readonly offs: Array<() => void>;
  private readonly timers = { animal: 2, bird: 1, bell: 15, slow: 0, talk: 1, hail: 0 };
  private time = 0;
  private waterNear = 0;
  private inside = false;
  private readonly v = new THREE.Vector3();

  constructor(engine: Engine, audio: AudioEngine, world: WorldGenerator, player: Player, atmosphere: Atmosphere, traffic: Traffic, pedestrians: Pedestrians, birds: Birds, air: AirTraffic, sfx: Sfx, voices: Voices) {
    this.engine = engine;
    this.audio = audio;
    this.world = world;
    this.player = player;
    this.atmosphere = atmosphere;
    this.traffic = traffic;
    this.pedestrians = pedestrians;
    this.birds = birds;
    this.air = air;
    this.sfx = sfx;
    this.voices = voices;
    this.wind = new Loop(audio, 'ambience', 'pink', 'lowpass', 700);
    this.rain = new Loop(audio, 'ambience', 'noise', 'highpass', 1800);
    this.waves = new Loop(audio, 'ambience', 'pink', 'bandpass', 420);
    this.hum = new Loop(audio, 'ambience', 'pink', 'lowpass', 220);
    this.murmur = new Loop(audio, 'ambience', 'pink', 'bandpass', 700);
    this.fountain = new Loop(audio, 'ambience', 'noise', 'bandpass', 2600, true);
    this.jet = new Loop(audio, 'ambience', 'pink', 'lowpass', 320, true);
    this.room = new Loop(audio, 'ambience', 'pink', 'lowpass', 180);
    for (let i = 0; i < CAR_LOOPS; i++) this.cars.push(new Loop(audio, 'sfx', 'sawtooth', 'lowpass', 380, true, [42, 84]));
    const ev = engine.events;
    this.offs = [
      ev.on('npc:say', ({ x, y, z, kid, text, id }) => voices.speak({ x, y, z }, kid, text, id)),
      ev.on('transit:doors', ({ kind, x, y, z, summoned }) => {
        if (kind === 'bus') sfx.busDoors({ x, y, z });
        else if (summoned) sfx.horn({ x, y, z }, 'taxi');
        else sfx.carDoor({ x, y, z });
      }),
      ev.on('birds:flutter', (at) => voices.flutter(at)),
      ev.on('vehicle:bump', ({ x, y, z, strength }) => sfx.bonk({ x, y, z }, strength > 6)),
      ev.on('vehicle:enter', ({ kind }) => this.door(kind)),
      ev.on('vehicle:exit', ({ kind }) => this.door(kind)),
      ev.on('ride:changed', ({ kind }) => this.door(kind ?? 'car')),
      ev.on('ball:bounce', ({ x, y, z, speed }) => sfx.ballBounce({ x, y, z }, speed)),
      ev.on('interior:changed', ({ inside, room }) => {
        this.inside = inside;
        // Everyone speaks softly in church.
        voices.hushed = inside && room === 'church';
        sfx.door();
        if (inside && room && !['school', 'museum', 'fire', 'station', 'terminal', 'library'].includes(room)) sfx.shopBell();
      }),
    ];
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const p = this.world.focusPosition;
    const night = this.atmosphere.night;
    const w = this.atmosphere.weather.current;
    const outdoors = !this.inside;
    const ground = Math.max(this.world.heightAt(p.x, p.z), this.world.waterLevel);
    const altitude = Math.max(0, p.y - ground);

    // Slow checks (water nearby, being in town) twice a second.
    this.timers.slow -= dt;
    if (this.timers.slow <= 0) {
      this.timers.slow = 0.5;
      this.waterNear = this.shoreCloseness(p.x, p.z);
    }
    const town = this.world.map.layout.siteAt(p.x, p.z) >= 0 && p.y < CITY.groundY + 40;

    // Ambience beds.
    this.wind.set(outdoors ? 0.05 + Math.min(0.25, altitude * 0.003) + w.rain * 0.06 + (1 - (town ? 1 : 0)) * 0.03 : 0, 0.6);
    this.wind.setCutoff(500 + Math.min(1200, altitude * 6) + Math.sin(this.time * 0.3) * 150, 0.8);
    const pour = w.rain + w.hail * 0.5;
    this.rain.set(outdoors ? pour * 0.22 : pour * 0.04, 0.8);
    this.waves.set(outdoors ? this.waterNear * (0.12 + 0.08 * Math.sin(this.time * 0.45) ** 2) : 0, 0.4);
    // Snow muffles the town.
    this.hum.set(outdoors && town ? 0.06 * (1 - this.atmosphere.weather.cover * 0.6) : 0, 1.2);
    const crowd = this.pedestrians.crowdNear(p.x, p.z, 22);
    this.murmur.set(outdoors ? Math.min(0.05, crowd * 0.005) * (0.7 + 0.3 * Math.sin(this.time * 1.7)) : 0, 0.5);
    this.room.set(this.inside ? 0.05 : 0, 0.4);
    this.fountainSound(p);
    this.vehicleEngine();
    this.trafficEngines(outdoors);
    this.jets();
    if (outdoors) this.wildlife(dt, night, town);
    if (outdoors) this.talk(dt);
    if (w.hail > 0.1) this.hailstones(dt, w.hail, outdoors);
  }

  /** People around you chat, cheer, hum and mumble. */
  private talk(dt: number): void {
    this.timers.talk -= dt;
    if (this.timers.talk > 0) return;
    const p = this.world.focusPosition;
    const who = this.pedestrians.someoneTalks(p.x, p.z, 18);
    this.timers.talk = who ? 0.8 + Math.random() * 1.9 : 0.6;
    if (who) this.voices.speak(who, who.kid, who.text, who.id);
  }

  /** The tick-tick-tick of hailstones on everything. */
  private hailstones(dt: number, amount: number, outdoors: boolean): void {
    this.timers.hail -= dt;
    if (this.timers.hail > 0) return;
    this.timers.hail = (0.03 + Math.random() * 0.09) / amount;
    const out = this.audio.out('ambience');
    if (out) noise(this.audio, out, { dur: 0.025 + Math.random() * 0.02, f0: 2200 + Math.random() * 4200, q: 5, peak: (outdoors ? 0.5 : 0.12) * (0.3 + Math.random() * 0.7), attack: 0.001 });
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    for (const l of [this.wind, this.rain, this.waves, this.hum, this.murmur, this.fountain, this.jet, this.room, ...this.cars, ...this.vehicleLoops.values()]) l.stop();
  }

  private door(kind: string): void {
    const at = this.world.focusPosition;
    if (kind === 'bike') this.sfx.bikeBell(at);
    else if (kind === 'bus') this.sfx.busDoors(at);
    else this.sfx.carDoor(at);
  }

  /** 0..1: how close the shore is (sampled in rings around the explorer). */
  private shoreCloseness(x: number, z: number): number {
    for (const r of [8, 25, 50, 80]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        if (this.world.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) < this.world.waterLevel - 0.5) return 1 - r / 100;
      }
    }
    return 0;
  }

  private fountainSound(p: THREE.Vector3): void {
    const pools = this.inside ? [] : this.world.city.poolsNear(p.x, p.z, 45).filter((q) => q.y > CITY.groundY + 0.3);
    const f = pools[0];
    if (!f) {
      this.fountain.set(0);
      return;
    }
    this.fountain.at(f.x, f.y + 1, f.z);
    this.fountain.set(0.12);
  }

  /** The explorer's own vehicle: engine pitch follows speed. */
  private vehicleEngine(): void {
    const v = this.player.driving;
    for (const [kind, loop] of this.vehicleLoops) if (!v || v.spec.kind !== kind) loop.set(0, 0.2);
    if (!v || v.spec.kind === 'bike') return;
    const spec = ENGINES[v.spec.kind as keyof typeof ENGINES];
    if (!spec) return;
    let loop = this.vehicleLoops.get(v.spec.kind);
    if (!loop) {
      loop = new Loop(this.audio, 'sfx', spec.type, 'lowpass', spec.cutoff, true, [...spec.base]);
      this.vehicleLoops.set(v.spec.kind, loop);
    }
    const k = Math.min(1, Math.abs(v.speed) / spec.maxSpeed);
    loop.at(v.renderPosition.x, v.renderPosition.y + 1, v.renderPosition.z);
    loop.setPitch(1 + k * 1.6, [...spec.base]);
    loop.setCutoff(spec.cutoff * (1 + k * 1.5));
    loop.set(spec.gain * (0.55 + k * 0.6));
  }

  /** The three nearest moving cars/buses hum as they pass. */
  private trafficEngines(outdoors: boolean): void {
    const listener = this.engine.camera.position;
    const near: Array<{ pos: THREE.Vector3; speed: number; d: number }> = [];
    if (outdoors) {
      this.traffic.forEachCar((pos, _h, speed) => {
        const d = pos.distanceTo(listener);
        if (d < 70 && speed > 0.3) near.push({ pos, speed, d });
      });
    }
    near.sort((a, b) => a.d - b.d);
    this.cars.forEach((loop, i) => {
      const c = near[i];
      if (!c) {
        loop.set(0, 0.3);
        return;
      }
      loop.at(c.pos.x, c.pos.y + 0.6, c.pos.z);
      loop.setPitch(1 + c.speed / 14, [42, 84]);
      loop.set(0.035 + c.speed * 0.003, 0.2);
    });
  }

  private jets(): void {
    const listener = this.engine.camera.position;
    let best: THREE.Vector3 | null = null;
    let bestD = 1800;
    for (const pos of this.air.positions()) {
      const d = pos.distanceTo(listener);
      if (d < bestD) {
        bestD = d;
        best = pos;
      }
    }
    if (!best || this.inside) {
      this.jet.set(0, 0.5);
      return;
    }
    this.jet.at(best.x, best.y, best.z);
    this.jet.set(0.5 * (1 - bestD / 1800), 0.4);
  }

  /** Birdsong by day, crickets at night, seagulls by the sea, ducks, pigeons, dogs, bike bells. */
  private wildlife(dt: number, night: number, town: boolean): void {
    const p = this.world.focusPosition;
    const around = (r0: number, r1: number): THREE.Vector3 => {
      const a = Math.random() * Math.PI * 2;
      const r = r0 + Math.random() * (r1 - r0);
      return this.v.set(p.x + Math.cos(a) * r, p.y + 3 + Math.random() * 6, p.z + Math.sin(a) * r);
    };
    this.timers.bird -= dt;
    if (this.timers.bird <= 0) {
      this.timers.bird = 0.8 + Math.random() * (town ? 4 : 2.5);
      if (night > 0.6) this.voices.crickets(around(6, 30).setY(p.y));
      else if (!this.atmosphere.weather.falling) {
        const spots = this.birds.soundSpots();
        const gulls = spots.flocks.find((f) => f.seagulls && f.pos.distanceTo(p) < 220);
        if (gulls && Math.random() < 0.4) this.voices.seagull(gulls.pos);
        else this.voices.chirp(around(10, 45));
      }
    }
    this.timers.animal -= dt;
    if (this.timers.animal <= 0) {
      this.timers.animal = 2 + Math.random() * 4;
      const spots = this.birds.soundSpots();
      const duck = spots.ducks[Math.floor(Math.random() * spots.ducks.length)];
      const pigeon = spots.pigeons[Math.floor(Math.random() * spots.pigeons.length)];
      const dog = Math.random() < 0.35 ? this.pedestrians.randomDog() : null;
      if (dog && Math.hypot(dog.x - p.x, dog.z - p.z) < 45) this.voices.bark(dog, dog.size);
      else if (duck && Math.random() < 0.6) this.voices.quack(duck, duck.chick);
      else if (pigeon && night < 0.5) this.voices.coo(pigeon);
    }
    this.timers.bell -= dt;
    if (this.timers.bell <= 0) {
      this.timers.bell = 12 + Math.random() * 18;
      let bell: THREE.Vector3 | null = null;
      this.traffic.forEachBike((pos) => {
        if (!bell && pos.distanceTo(p) < 40) bell = pos;
      });
      if (bell) this.sfx.bikeBell(bell);
    }
  }
}
