import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import { smoothstep } from '../core/MathUtils';
import type { Thermal } from '../entities/glider/ThermalField';
import type { Player } from '../entities/Player';
import type { Atmosphere } from '../systems/Atmosphere';
import type { WorldGenerator } from '../world/WorldGenerator';
import { SoftPoints } from './SoftPoints';

const MAX_THERMALS = 6;
const PER_THERMAL = 70;
const RANGE = 280;
const HEIGHT = 140;

/**
 * Makes rising air visible: slow spirals of warm sparkles (think pollen and
 * seeds carried upward) over each nearby thermal, so young pilots can spot
 * where to circle to climb. Also sets how strong thermals are from the time
 * of day and weather (none at night, weak in rain).
 */
export class ThermalSparkles implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly soft = new SoftPoints(MAX_THERMALS * PER_THERMAL);
  private readonly near: Thermal[] = [];
  private readonly bases = new Map<number, number>();
  private readonly buffer = new THREE.Vector2();
  private readonly tint = new THREE.Color(0xffc93c);
  private visibility = 0;
  private time = 0;
  private refresh = 0;

  constructor(engine: Engine, world: WorldGenerator, player: Player, atmosphere: Atmosphere) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.atmosphere = atmosphere;
    for (let i = 0; i < this.soft.capacity; i++) this.soft.color(i, this.tint);
    engine.scene.add(this.soft.points);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const day = 1 - this.atmosphere.night;
    const weather = this.atmosphere.weather.kind;
    const activity = Math.max(0, day * (this.atmosphere.weather.falling ? 0.3 : weather === 'cloudy' || weather === 'fog' ? 0.75 : 1));
    this.player.thermals.activity = activity;
    // Brighter when there is a reason to look: airborne or gliding.
    const want = activity * (this.player.isGliding ? 1 : 0.55);
    this.visibility += (want - this.visibility) * Math.min(1, dt * 2);

    const p = this.player.renderPosition;
    this.refresh -= dt;
    if (this.refresh <= 0) {
      this.refresh = 0.5;
      this.player.thermals.near(p.x, p.z, RANGE, this.near);
      this.near.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      this.near.length = Math.min(this.near.length, MAX_THERMALS);
      for (const t of this.near) {
        if (!this.bases.has(t.id)) this.bases.set(t.id, Math.max(this.world.heightAt(t.x, t.z), this.world.waterLevel));
      }
      if (this.bases.size > 64) this.bases.clear();
    }

    let i = 0;
    for (const t of this.near) {
      const base = this.bases.get(t.id) ?? 0;
      const dist = Math.hypot(t.x - p.x, t.z - p.z);
      const fade = this.visibility * (1 - smoothstep(RANGE * 0.6, RANGE, dist)) * Math.min(1, t.strength / 4);
      for (let k = 0; k < PER_THERMAL; k++, i++) {
        const seed = (t.id * 7919 + k * 104729) % 1000 / 1000;
        const seed2 = (t.id * 3571 + k * 7727) % 1000 / 1000;
        const rise = 2.2 + seed2 * 1.6;
        const h = (seed * HEIGHT + this.time * rise) % HEIGHT;
        const r = t.radius * (0.25 + 0.6 * seed2) * (0.8 + h / HEIGHT * 0.5);
        const a = seed * 40 + this.time * (0.35 + seed2 * 0.3);
        const edge = smoothstep(0, 12, h) * (1 - smoothstep(HEIGHT - 30, HEIGHT, h));
        const twinkle = 0.65 + 0.35 * Math.sin(this.time * 3 + k);
        this.soft.set(i, t.x + Math.cos(a) * r, base + 3 + h, t.z + Math.sin(a) * r, 1.0 + seed * 0.7, 0.85 * fade * edge * twinkle);
      }
    }
    for (; i < this.soft.capacity; i++) this.soft.hide(i);
    this.soft.commit(this.engine.camera, this.engine.renderer.getDrawingBufferSize(this.buffer).y);
  }

  dispose(): void {
    this.soft.dispose();
  }
}
