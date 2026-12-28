import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { Vec3Like } from '../core/EventBus';
import type { Player } from '../entities/Player';
import { SoftPoints } from './SoftPoints';

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  total: number;
  size: number;
  gravity: number;
}

interface Heart {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
}

const POOL = 160;
const HEARTS = 12;
const WATER = new THREE.Color(0xdff4ff);
const GOLD = new THREE.Color(0xffd84d);
const SMOKE = new THREE.Color(0x808080);
const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;

function heartTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.font = '52px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('❤️', 32, 36);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Little bursts of joy and physics: water splashes when you jump into
 * water, golden sparkles when you get a present, eat a snack or discover a
 * place, and hearts floating up from someone you gave a present to.
 */
export class Bursts implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly soft = new SoftPoints(POOL);
  private readonly particles: Particle[] = [];
  private readonly hearts: Heart[] = [];
  private readonly texture = heartTexture();
  private next = 0;
  private readonly buffer = new THREE.Vector2();
  private readonly offs: Array<() => void>;

  constructor(engine: Engine, player: Player) {
    this.engine = engine;
    this.player = player;
    for (let i = 0; i < POOL; i++) this.particles.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, total: 1, size: 0.1, gravity: 0 });
    engine.scene.add(this.soft.points);
    const material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false });
    for (let i = 0; i < HEARTS; i++) {
      const sprite = new THREE.Sprite(material.clone());
      sprite.visible = false;
      sprite.scale.setScalar(0.4);
      engine.scene.add(sprite);
      this.hearts.push({ sprite, vel: new THREE.Vector3(), life: 0 });
    }
    const ev = engine.events;
    this.offs = [
      ev.on('player:water', ({ inWater }) => {
        if (inWater) this.splash(this.feet(), Math.abs(player.velocity.y) > 4 ? 40 : 20);
      }),
      ev.on('item:used', ({ action }) => {
        if (action === 'gift' || action === 'eat' || action === 'drink') this.sparkle(this.head(), action === 'gift' ? 30 : 18);
      }),
      ev.on('map:discovered', () => this.sparkle(this.head(), 36)),
      ev.on('npc:gift', (at) => this.heartsAt(at)),
      ev.on('player:swing', ({ color }) => this.swoosh(new THREE.Color(color))),
      ev.on('car:delivered', (at) => this.sparkle(at, 40)),
      ev.on('vehicle:repaired', (at) => this.sparkle({ x: at.x, y: at.y + 0.6, z: at.z }, 40)),
      ev.on('portal:travel', (at) => this.sparkle(at, 70)),
      // Dance party: confetti in party colors.
      ev.on('player:dance', () => {
        for (const c of [0xff5a4f, 0x3fa7ff, 0x6ccf5f, 0xff7eb6]) this.sparkle(this.head(), 12, new THREE.Color(c));
      }),
      ev.on('money:coin', (at) => this.sparkle(at, at.value > 1 ? 30 : 14)),
      ev.on('vehicle:smoke', ({ x, y, z, amount }) => {
        const v = new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4);
        SMOKE.setScalar(0.75 - amount * 0.45);
        this.emit({ x, y, z }, v, 1.4 + amount, 0.3 + amount * 0.25, -0.3, SMOKE);
      }),
      ev.on('secret:hop', ({ count, position }) => this.sparkle({ x: position.x, y: position.y + 0.4, z: position.z }, count * 10, new THREE.Color(0x9fd8ff))),
      ev.on('saber:toggle', ({ on, color }) => {
        if (on) this.sparkle(this.head(), 40, new THREE.Color(color));
      }),
    ];
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < POOL; i++) {
      const p = this.particles[i] as Particle;
      if (p.life <= 0) {
        this.soft.hide(i);
        continue;
      }
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const u = Math.max(0, p.life / p.total);
      this.soft.set(i, p.pos.x, p.pos.y, p.pos.z, p.size * (0.6 + 0.4 * u), Math.min(1, u * 1.5) * 0.9);
    }
    this.soft.commit(this.engine.camera, this.engine.renderer.getDrawingBufferSize(this.buffer).y);
    for (const h of this.hearts) {
      if (h.life <= 0) continue;
      h.life -= dt;
      h.sprite.position.addScaledVector(h.vel, dt);
      h.sprite.position.x += Math.sin(h.life * 6) * 0.004;
      const m = h.sprite.material;
      m.opacity = Math.min(1, h.life / 0.5);
      h.sprite.scale.setScalar(0.3 + (1.6 - h.life) * 0.1);
      if (h.life <= 0) h.sprite.visible = false;
    }
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.soft.dispose();
    for (const h of this.hearts) {
      h.sprite.material.dispose();
      h.sprite.removeFromParent();
    }
    this.texture.dispose();
  }

  /** Where a splash starts: at the water surface (about chest height when swimming). */
  private feet(): Vec3Like {
    const r = this.player.renderPosition;
    return { x: r.x, y: this.player.isSwimming ? r.y - 0.3 : r.y - CENTER_OFFSET, z: r.z };
  }

  private head(): Vec3Like {
    const r = this.player.renderPosition;
    return { x: r.x, y: r.y + 0.6, z: r.z };
  }

  private emit(at: Vec3Like, vel: THREE.Vector3, life: number, size: number, gravity: number, color: THREE.Color): void {
    const i = this.next;
    this.next = (this.next + 1) % POOL;
    const p = this.particles[i] as Particle;
    p.pos.set(at.x, at.y, at.z);
    p.vel.copy(vel);
    p.life = p.total = life;
    p.size = size;
    p.gravity = gravity;
    this.soft.color(i, color);
  }

  /** A crown of droplets thrown up and out, falling back. */
  private splash(at: Vec3Like, count: number): void {
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1 + Math.random() * 2.2;
      v.set(Math.cos(a) * s, 2.5 + Math.random() * 3.5, Math.sin(a) * s);
      this.emit({ x: at.x + Math.cos(a) * 0.3, y: at.y + 0.1, z: at.z + Math.sin(a) * 0.3 }, v, 0.7 + Math.random() * 0.4, 0.12 + Math.random() * 0.1, 14, WATER);
    }
  }

  /** Golden (or colored) sparkles spiralling up around someone. */
  private sparkle(at: Vec3Like, count: number, color = GOLD): void {
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 4;
      v.set(Math.cos(a) * 0.9, 1 + Math.random() * 1.5, Math.sin(a) * 0.9);
      this.emit({ x: at.x + Math.cos(a) * 0.4, y: at.y - 0.6 + Math.random() * 0.4, z: at.z + Math.sin(a) * 0.4 }, v, 0.9 + Math.random() * 0.5, 0.14, -0.5, color);
    }
  }

  /** A lightsaber swing leaves an arc of glowing specks in front of the explorer. */
  private swoosh(color: THREE.Color): void {
    const r = this.player.renderPosition;
    const f = this.player.facing;
    const v = new THREE.Vector3();
    for (let k = 0; k < 18; k++) {
      const u = k / 17;
      const side = (u - 0.5) * 2.2;
      const x = r.x + Math.sin(f) * 0.9 + Math.cos(f) * side * 0.7;
      const z = r.z + Math.cos(f) * 0.9 - Math.sin(f) * side * 0.7;
      v.set(Math.sin(f) * 0.6, 0.3 + Math.random() * 0.4, Math.cos(f) * 0.6);
      this.emit({ x, y: r.y + 0.9 - u * 1.1, z }, v, 0.35 + Math.random() * 0.25, 0.1, 0, color);
    }
  }

  private heartsAt(at: Vec3Like): void {
    let n = 0;
    for (const h of this.hearts) {
      if (h.life > 0) continue;
      h.sprite.position.set(at.x + (Math.random() - 0.5) * 0.6, at.y, at.z + (Math.random() - 0.5) * 0.6);
      h.vel.set((Math.random() - 0.5) * 0.4, 0.9 + Math.random() * 0.5, (Math.random() - 0.5) * 0.4);
      h.life = 1.6 + n * 0.2;
      h.sprite.visible = true;
      if (++n >= 4) break;
    }
  }
}
