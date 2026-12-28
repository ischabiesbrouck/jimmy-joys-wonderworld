import * as THREE from 'three';
import { LAYOUT } from '../config/world';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import { type BirdInstance, BirdMesh } from '../entities/birds/BirdMesh';
import { Ducks } from '../entities/birds/Ducks';
import type { Player } from '../entities/Player';
import type { Poi } from '../world/city/Poi';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';

const FLOCKS = 4;
const FLOCK_SIZE = 12;
const MAX_PIGEONS = 18;

interface Flock {
  anchor: THREE.Vector3;
  radius: number;
  speed: number;
  t: number;
  seagulls: boolean;
  offsets: THREE.Vector3[];
}

interface Pigeon {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  flying: boolean;
  timer: number;
  peck: number;
  phase: number;
  ground: number;
}

const SEAGULL = new THREE.Color(0xf4f4f0);
const SONGBIRD = new THREE.Color(0x3a3530);
const PIGEON = new THREE.Color(0x6a7080);

/**
 * Birds: flocks wheeling over town and countryside (seagulls near the
 * coast) and pigeons pecking on plazas and in parks that flutter away when
 * someone comes close. They roost at night.
 */
export class Birds implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly sky = new BirdMesh(FLOCKS * FLOCK_SIZE);
  private readonly ground = new BirdMesh(MAX_PIGEONS);
  private readonly ducks = new Ducks();
  private readonly rng = new Random(0xb1d5);
  private readonly flocks: Flock[] = [];
  private readonly pigeons: Pigeon[] = [];
  private readonly inst: BirdInstance = {
    position: new THREE.Vector3(), heading: 0, pitch: 0, bank: 0, scale: 1, color: new THREE.Color(), phase: 0, flap: 1, fold: 0,
  };
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private time = 0;
  private spawnTimer = 0;
  private spots: Poi[] = [];

  constructor(engine: Engine, world: WorldGenerator, player: Player, atmosphere: Atmosphere) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.atmosphere = atmosphere;
    engine.scene.add(this.sky.mesh, this.ground.mesh, this.ducks.group);
    for (let i = 0; i < FLOCKS; i++) {
      const offsets = Array.from({ length: FLOCK_SIZE }, () => new THREE.Vector3(this.rng.range(-6, 6), this.rng.range(-2, 2), this.rng.range(-6, 6)));
      this.flocks.push({ anchor: new THREE.Vector3(1e9, 0, 0), radius: 40, speed: 0.1, t: this.rng.range(0, 100), seagulls: false, offsets });
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const focus = this.world.focusPosition;
    // Fewer birds out in the rain; all roosting at night.
    const awake = this.atmosphere.night < 0.6;
    const rain = this.atmosphere.weather.falling;

    this.sky.begin(this.time);
    if (awake) {
      this.flocks.forEach((f, i) => {
        if (rain && i >= 1) return;
        if (f.anchor.distanceTo(focus) > 380) this.placeFlock(f, focus);
        this.drawFlock(f, dt);
      });
    }
    this.sky.commit();

    this.updatePigeons(dt, focus, awake && !rain);
    this.ducks.update(dt, this.time, this.rng);
  }

  dispose(): void {
    this.ducks.dispose();
    this.sky.dispose();
    this.ground.dispose();
  }

  private placeFlock(f: Flock, focus: THREE.Vector3): void {
    const a = this.rng.range(0, Math.PI * 2);
    const d = this.rng.range(60, 220);
    const x = focus.x + Math.cos(a) * d;
    const z = focus.z + Math.sin(a) * d;
    const ground = Math.max(this.world.heightAt(x, z), this.world.waterLevel);
    f.anchor.set(x, ground + this.rng.range(28, 55), z);
    f.radius = this.rng.range(30, 70);
    f.speed = this.rng.range(0.08, 0.14) * (this.rng.chance(0.5) ? 1 : -1);
    const { baseX, bayDepth, bayWidth } = LAYOUT.coast;
    const shore = baseX - bayDepth * Math.exp(-((z / bayWidth) ** 2));
    f.seagulls = x > shore - 250 || ground <= this.world.waterLevel + 1;
  }

  /** Each bird trails the flock's looping path a little behind the leader, with its own offset. */
  private drawFlock(f: Flock, dt: number): void {
    f.t += dt;
    const bird = this.inst;
    bird.color.copy(f.seagulls ? SEAGULL : SONGBIRD);
    bird.scale = f.seagulls ? 1.5 : 0.9;
    f.offsets.forEach((o, i) => {
      const t = f.t - i * 0.12;
      this.path(f, t, this.a);
      this.path(f, t + 0.05, this.b);
      const dx = this.b.x - this.a.x;
      const dz = this.b.z - this.a.z;
      bird.position.copy(this.a).add(o);
      bird.heading = Math.atan2(dx, dz);
      bird.pitch = -Math.atan2(this.b.y - this.a.y, Math.hypot(dx, dz));
      bird.bank = -Math.sign(f.speed) * 0.35;
      bird.phase = i * 1.7;
      // Flap in bursts, glide in between (seagulls glide more).
      const burst = Math.sin(this.time * (f.seagulls ? 0.5 : 0.9) + i * 2.1);
      bird.flap = burst > (f.seagulls ? 0.4 : -0.2) ? 1 : 0.08;
      bird.fold = 0;
      this.sky.add(bird);
    });
  }

  private path(f: Flock, t: number, out: THREE.Vector3): THREE.Vector3 {
    const w = t * f.speed * 2 * Math.PI * 0.35;
    return out.set(
      f.anchor.x + Math.cos(w) * f.radius,
      f.anchor.y + Math.sin(w * 2) * 5,
      f.anchor.z + Math.sin(w) * f.radius * 0.7,
    );
  }

  private updatePigeons(dt: number, focus: THREE.Vector3, active: boolean): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.5;
      // Ducks live on the ponds near the explorer.
      this.ducks.keep(new Set(this.world.city.poolsNear(focus.x, focus.z, 240)));
      this.ducks.seed(this.world.city.poolsNear(focus.x, focus.z, 160), this.rng);
      this.spots = this.world.city.poisNear(focus.x, focus.z, 80).filter((p) => p.kind === 'fountain' || p.kind === 'park' || p.kind === 'bench');
      if (active && this.pigeons.length < MAX_PIGEONS && this.spots.length > 0) this.spawnGroup(focus);
    }
    const player = this.player.renderPosition;
    const threatDist = this.player.driving ? 9 : 4.5;
    this.ground.begin(this.time);
    for (let i = this.pigeons.length - 1; i >= 0; i--) {
      const p = this.pigeons[i] as Pigeon;
      if (p.pos.distanceTo(focus) > 140 || (p.flying && p.pos.y > p.ground + 22)) {
        this.pigeons.splice(i, 1);
        continue;
      }
      if (!p.flying) {
        const near = Math.hypot(p.pos.x - player.x, p.pos.z - player.z) < threatDist && Math.abs(p.pos.y - player.y) < 3;
        if (near || !active) this.takeOff(p, player);
        else this.strut(p, dt);
      } else {
        p.vel.y += 2.5 * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.heading = Math.atan2(p.vel.x, p.vel.z);
      }
      const bird = this.inst;
      bird.position.copy(p.pos);
      bird.heading = p.heading;
      bird.pitch = p.flying ? -0.35 : p.peck;
      bird.bank = 0;
      bird.scale = 0.85;
      bird.color.copy(PIGEON);
      bird.phase = p.phase;
      bird.flap = p.flying ? 1 : 0;
      bird.fold = p.flying ? 0 : 1;
      this.ground.add(bird);
    }
    this.ground.commit();
  }

  /** A little group of pigeons around a plaza or park spot, away from the explorer. */
  private spawnGroup(focus: THREE.Vector3): void {
    const spot = this.rng.pick(this.spots);
    if (Math.hypot(spot.x - focus.x, spot.z - focus.z) < 18) return;
    const n = this.rng.int(3, 6);
    for (let k = 0; k < n && this.pigeons.length < MAX_PIGEONS; k++) {
      const x = spot.x + this.rng.range(-3, 3);
      const z = spot.z + this.rng.range(-3, 3);
      const y = Math.max(spot.y, this.world.heightAt(x, z)) + 0.1;
      this.pigeons.push({
        pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), heading: this.rng.range(0, Math.PI * 2),
        flying: false, timer: this.rng.range(0.5, 2), peck: 0, phase: this.rng.range(0, 6), ground: y,
      });
    }
  }

  /** Peck, turn, take a few steps. */
  private strut(p: Pigeon, dt: number): void {
    p.timer -= dt;
    if (p.timer <= 0) {
      p.timer = this.rng.range(0.6, 2.2);
      p.heading += this.rng.range(-1.2, 1.2);
    }
    const walking = p.timer > 1.2;
    if (walking) {
      p.pos.x += Math.sin(p.heading) * 0.35 * dt;
      p.pos.z += Math.cos(p.heading) * 0.35 * dt;
      p.peck = Math.max(0, Math.sin(this.time * 9 + p.phase)) * 0.15;
    } else {
      p.peck = Math.max(0, Math.sin(this.time * 6 + p.phase)) * 0.7;
    }
  }

  /** Where birds are, for their sounds: pigeons on the ground, ducks, and the flocks overhead. */
  soundSpots(): { pigeons: THREE.Vector3[]; ducks: Array<{ x: number; y: number; z: number; chick: boolean }>; flocks: Array<{ pos: THREE.Vector3; seagulls: boolean }> } {
    const flocks = this.flocks.filter((f) => f.anchor.x < 1e8).map((f) => ({ pos: this.path(f, f.t, new THREE.Vector3()), seagulls: f.seagulls }));
    return { pigeons: this.pigeons.filter((p) => !p.flying).map((p) => p.pos), ducks: this.ducks.spots(), flocks };
  }

  private takeOff(p: Pigeon, from: THREE.Vector3): void {
    if (!p.flying) this.engine.events.emit('birds:flutter', { x: p.pos.x, y: p.pos.y, z: p.pos.z });
    const dx = p.pos.x - from.x;
    const dz = p.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const spread = this.rng.range(-0.6, 0.6);
    const ax = (dx / d) * Math.cos(spread) - (dz / d) * Math.sin(spread);
    const az = (dx / d) * Math.sin(spread) + (dz / d) * Math.cos(spread);
    p.vel.set(ax * this.rng.range(3.5, 5.5), this.rng.range(2.5, 4), az * this.rng.range(3.5, 5.5));
    p.flying = true;
  }
}
