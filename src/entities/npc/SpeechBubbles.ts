import * as THREE from 'three';

const POOL = 12;
const HEIGHT = 0.5;
const FADE = 0.25;

interface Bubble {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  owner: number;
  life: number;
  total: number;
}

/**
 * Little comic speech bubbles above pedestrians' heads (emoji and short
 * greetings). Textures are drawn once per text and cached; a small sprite
 * pool is reused, so the busiest plaza costs a dozen sprites at most.
 */
export class SpeechBubbles {
  readonly group = new THREE.Group();
  private readonly bubbles: Bubble[] = [];
  private readonly textures = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();

  constructor() {
    this.group.name = 'SpeechBubbles';
    for (let i = 0; i < POOL; i++) {
      const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false });
      const sprite = new THREE.Sprite(material);
      sprite.center.set(0.5, 0);
      sprite.visible = false;
      sprite.renderOrder = 10;
      this.group.add(sprite);
      this.bubbles.push({ sprite, material, owner: -1, life: 0, total: 1 });
    }
  }

  /** Called whenever a bubble appears (the voices babble along). */
  onSay: ((owner: number, text: string) => void) | null = null;

  /** Show `text` over person `owner` for `seconds` (replaces their current bubble). */
  say(owner: number, text: string, seconds: number): void {
    this.onSay?.(owner, text);
    let bubble = this.bubbles.find((b) => b.owner === owner) ?? this.bubbles.find((b) => b.life <= 0);
    if (!bubble) bubble = this.bubbles.reduce((a, b) => (a.life < b.life ? a : b));
    const { texture, aspect } = this.texture(text);
    bubble.material.map = texture;
    bubble.material.needsUpdate = true;
    bubble.sprite.scale.set(HEIGHT * aspect, HEIGHT, 1);
    bubble.owner = owner;
    bubble.life = seconds;
    bubble.total = seconds;
  }

  /** Is `owner` currently showing a bubble? */
  speaking(owner: number): boolean {
    return this.bubbles.some((b) => b.owner === owner && b.life > 0);
  }

  /** Advance timers and place bubbles; `anchor(owner, out)` returns false if the owner is gone. */
  update(dt: number, anchor: (owner: number, out: THREE.Vector3) => boolean): void {
    for (const b of this.bubbles) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0 || !anchor(b.owner, b.sprite.position)) {
        b.life = 0;
        b.owner = -1;
        b.sprite.visible = false;
        continue;
      }
      const age = b.total - b.life;
      const pop = Math.min(1, age / 0.15);
      b.material.opacity = Math.min(1, b.life / FADE, pop);
      b.sprite.position.y += 0.15 + 0.05 * (1 - pop);
      b.sprite.visible = true;
    }
  }

  /** Forget a person (they despawned). */
  release(owner: number): void {
    for (const b of this.bubbles) {
      if (b.owner !== owner) continue;
      b.owner = -1;
      b.life = 0;
      b.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const b of this.bubbles) b.material.dispose();
    for (const t of this.textures.values()) t.texture.dispose();
    this.group.removeFromParent();
  }

  private texture(text: string): { texture: THREE.CanvasTexture; aspect: number } {
    const cached = this.textures.get(text);
    if (cached) return cached;
    const px = 64;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const font = `600 ${Math.round(px * 0.5)}px system-ui, "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.font = font;
    const w = Math.max(px * 1.1, Math.ceil(ctx.measureText(text).width + px * 0.6));
    const tail = px * 0.22;
    canvas.width = w;
    canvas.height = px + tail;
    ctx.font = font;
    // Rounded bubble with a small tail pointing down at the speaker.
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = 'rgba(40,50,70,0.35)';
    ctx.lineWidth = 3;
    const r = px * 0.4;
    ctx.beginPath();
    ctx.moveTo(r, 2);
    ctx.arcTo(w - 2, 2, w - 2, px - 2, r);
    ctx.arcTo(w - 2, px - 2, 2, px - 2, r);
    ctx.lineTo(w / 2 + tail * 0.7, px - 2);
    ctx.lineTo(w / 2, px + tail - 2);
    ctx.lineTo(w / 2 - tail * 0.7, px - 2);
    ctx.arcTo(2, px - 2, 2, 2, r);
    ctx.arcTo(2, 2, w - 2, 2, r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#2a3346';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, px / 2 + 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const entry = { texture, aspect: w / (px + tail) };
    this.textures.set(text, entry);
    return entry;
  }
}
