import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import type { Vec3Like } from '../core/EventBus';
import { snowCover } from '../render/SnowCover';
import { SoftPoints } from './SoftPoints';

interface Puff {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; total: number;
  size: number; grow: number;
  alpha: number;
}

const POOL = 180;
const DUST = new THREE.Color(0xd9ccb4);
const CLOUD = new THREE.Color(0xffffff);

/**
 * Little puffs of dust: landings (a ring, bigger for big drops and rolls),
 * skids and sprinting footsteps, and a white "cloud step" ring under a
 * double jump. Purely cosmetic and cheap (one Points draw).
 */
export class DustPuffs implements GameSystem {
  private readonly engine: Engine;
  private readonly soft = new SoftPoints(POOL);
  private readonly puffs: Puff[] = [];
  private next = 0;
  private readonly buffer = new THREE.Vector2();
  private readonly offs: Array<() => void> = [];

  constructor(engine: Engine) {
    this.engine = engine;
    for (let i = 0; i < POOL; i++) this.puffs.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, total: 1, size: 0, grow: 0, alpha: 0 });
    engine.scene.add(this.soft.points);
    const ev = engine.events;
    this.offs.push(
      ev.on('player:land', ({ impactSpeed, position, roll }) => {
        if (impactSpeed < 4) return;
        this.ring(position, Math.min(26, 6 + impactSpeed * (roll ? 1.8 : 1.1)), roll ? 3.4 : 2.4, DUST, roll ? 0.9 : 0.6);
      }),
      ev.on('player:jump', ({ position }) => this.ring(position, 5, 1.2, DUST, 0.4)),
      ev.on('player:doubleJump', ({ position }) => this.ring(position, 12, 2.6, CLOUD, 0.55)),
      ev.on('player:dust', ({ position, amount }) => this.scatter(position, amount)),
    );
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < POOL; i++) {
      const p = this.puffs[i] as Puff;
      if (p.life <= 0) {
        this.soft.hide(i);
        continue;
      }
      p.life -= dt;
      // Air drag slows the puff; it drifts up a little as it spreads.
      const drag = Math.exp(-3.2 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag + 0.25 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const age = 1 - p.life / p.total;
      this.soft.set(i, p.x, p.y, p.z, p.size + p.grow * age, p.alpha * (1 - age) * Math.min(1, age * 8));
    }
    this.soft.commit(this.engine.camera, this.engine.renderer.getDrawingBufferSize(this.buffer).y);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.soft.dispose();
  }

  private spawn(): number {
    const i = this.next;
    this.next = (this.next + 1) % POOL;
    return i;
  }

  /** A ring of puffs rolling outward along the ground. */
  private ring(at: Vec3Like, count: number, speed: number, color: THREE.Color, size: number): void {
    const n = Math.round(count);
    for (let k = 0; k < n; k++) {
      const i = this.spawn();
      const p = this.puffs[i] as Puff;
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.4;
      const s = speed * (0.7 + Math.random() * 0.5);
      p.x = at.x + Math.cos(a) * 0.25;
      p.y = at.y + 0.08;
      p.z = at.z + Math.sin(a) * 0.25;
      p.vx = Math.cos(a) * s;
      p.vy = 0.3 + Math.random() * 0.4;
      p.vz = Math.sin(a) * s;
      p.total = p.life = 0.55 + Math.random() * 0.3;
      p.size = size * (0.7 + Math.random() * 0.5);
      p.grow = size * 1.2;
      p.alpha = color === CLOUD ? 0.75 : 0.5;
      this.soft.color(i, snowCover.value > 0.3 ? CLOUD : color);
    }
  }

  /** A few puffs kicked up at the feet (skids, sprint steps). */
  private scatter(at: Vec3Like, amount: number): void {
    const n = Math.max(1, Math.round(amount * 4));
    for (let k = 0; k < n; k++) {
      const i = this.spawn();
      const p = this.puffs[i] as Puff;
      p.x = at.x + (Math.random() - 0.5) * 0.4;
      p.y = at.y + 0.06;
      p.z = at.z + (Math.random() - 0.5) * 0.4;
      p.vx = (Math.random() - 0.5) * 1.2;
      p.vy = 0.4 + Math.random() * 0.5;
      p.vz = (Math.random() - 0.5) * 1.2;
      p.total = p.life = 0.45 + Math.random() * 0.25;
      p.size = 0.25 + amount * 0.3;
      p.grow = 0.35 + amount * 0.4;
      p.alpha = 0.35 + amount * 0.25;
      this.soft.color(i, snowCover.value > 0.3 ? CLOUD : DUST);
    }
  }
}
