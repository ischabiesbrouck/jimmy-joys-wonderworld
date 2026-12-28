import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';

interface Star {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  life: number;
}

const POOL = 24;
const LIFE = 0.9;

function starTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.translate(32, 32);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 28 : 12;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffd84d';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.fill();
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Cartoon stars that pop out when something bumps softly (a vehicle
 * touching a wall, a tree or a person). Pure fun: bumps never cause damage.
 */
export class BumpStars implements GameSystem {
  private readonly stars: Star[] = [];
  private readonly texture = starTexture();
  private readonly material: THREE.SpriteMaterial;
  private readonly engine: Engine;
  private next = 0;
  private readonly off: () => void;

  constructor(engine: Engine) {
    this.engine = engine;
    this.material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false });
    for (let i = 0; i < POOL; i++) {
      const sprite = new THREE.Sprite(this.material.clone());
      sprite.visible = false;
      sprite.scale.setScalar(0.5);
      engine.scene.add(sprite);
      this.stars.push({ sprite, velocity: new THREE.Vector3(), life: 0 });
    }
    this.off = engine.events.on('vehicle:bump', ({ x, y, z }) => this.burst(x, y, z));
  }

  burst(x: number, y: number, z: number): void {
    for (let i = 0; i < 6; i++) {
      const star = this.stars[this.next] as Star;
      this.next = (this.next + 1) % POOL;
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
      star.sprite.position.set(x, y + 1.2, z);
      star.velocity.set(Math.cos(a) * 2.2, 3 + Math.random() * 1.5, Math.sin(a) * 2.2);
      star.life = LIFE;
      star.sprite.visible = true;
    }
  }

  update(dt: number): void {
    for (const star of this.stars) {
      if (star.life <= 0) continue;
      star.life -= dt;
      star.velocity.y -= 6 * dt;
      star.sprite.position.addScaledVector(star.velocity, dt);
      const m = star.sprite.material;
      m.opacity = Math.max(0, star.life / LIFE);
      m.rotation += dt * 6;
      star.sprite.scale.setScalar(0.35 + 0.3 * (1 - star.life / LIFE));
      if (star.life <= 0) star.sprite.visible = false;
    }
  }

  dispose(): void {
    this.off();
    for (const star of this.stars) {
      star.sprite.removeFromParent();
      star.sprite.material.dispose();
    }
    this.material.dispose();
    this.texture.dispose();
  }
}
