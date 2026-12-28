import * as THREE from 'three';
import { PLAYER, SABER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import type { SecretSpec } from '../world/city/LandmarkKit';
import type { WorldGenerator } from '../world/WorldGenerator';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
const CRYSTALS = 6;
const SCAN_RADIUS = 140;

interface Crystal {
  root: THREE.Group;
  gem: THREE.MeshStandardMaterial;
  halo: THREE.SpriteMaterial;
  spot: SecretSpec | null;
  flash: number;
}

function haloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * The park easter egg. Every park hides a ring of standing stones with a
 * softly glowing crystal floating above it. Jump three times in a row on
 * the stone and the crystal bursts: you get a lightsaber! Doing it again
 * switches it off (and the next time it comes back in a new color). Once
 * found, K switches it on and off anywhere, and "wave" swings it. It is a
 * toy: swings only make a whoosh and sparkles.
 */
export class SaberSecret implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly crystals: Crystal[] = [];
  private readonly texture = haloTexture();
  private readonly geometry = new THREE.OctahedronGeometry(0.18, 0).scale(1, 1.6, 1);
  private readonly offs: Array<() => void>;
  private spots: SecretSpec[] = [];
  private hops: number[] = [];
  private hopStone: SecretSpec | null = null;
  private scan = 0;
  private time = 0;
  private unlocked = false;
  private colorIndex = 0;

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    for (let i = 0; i < CRYSTALS; i++) {
      const gem = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.1, metalness: 0.2, emissive: 0x3fa7ff, emissiveIntensity: 1.2, transparent: true, opacity: 0.9 });
      const halo = new THREE.SpriteMaterial({ map: this.texture, color: 0x3fa7ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
      const root = new THREE.Group();
      root.add(new THREE.Mesh(this.geometry, gem));
      const sprite = new THREE.Sprite(halo);
      sprite.scale.setScalar(1.1);
      root.add(sprite);
      root.visible = false;
      engine.scene.add(root);
      this.crystals.push({ root, gem, halo, spot: null, flash: 0 });
    }
    this.offs = [engine.events.on('player:jump', ({ position }) => this.onJump(position))];
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const p = this.player.renderPosition;
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.5;
      this.spots = this.player.indoors ? [] : this.world.city.secretsNear(p.x, p.z, SCAN_RADIUS);
      this.assign();
    }
    if (this.engine.input.snapshot.saberPressed && !this.player.driving) {
      if (this.player.quiet) this.player.remindQuiet();
      else if (this.unlocked) this.setSaber(!this.player.saber.on);
      else this.engine.events.emit('ui:toast', { icon: 'help', text: 'saberLocked' });
    }
    // The hop count runs out if you wait too long between jumps.
    if (this.hops.length > 0 && this.time - (this.hops[this.hops.length - 1] ?? 0) > SABER.jumpWindow) this.hops = [];
    const color = new THREE.Color(SABER.colors[this.colorIndex % SABER.colors.length] ?? 0x3fa7ff);
    for (const c of this.crystals) {
      if (!c.spot) continue;
      c.flash = Math.max(0, c.flash - dt * 1.5);
      const charged = c.spot === this.hopStone ? this.hops.length : 0;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.2 + c.spot.x);
      c.root.position.set(c.spot.x, c.spot.y + 1.9 + Math.sin(this.time * 1.6 + c.spot.z) * 0.08 + charged * 0.15, c.spot.z);
      c.root.rotation.y = this.time * (0.8 + charged * 2.5);
      c.root.scale.setScalar(1 + charged * 0.25 + c.flash * 0.8);
      c.gem.emissive.copy(color);
      c.halo.color.copy(color);
      c.gem.emissiveIntensity = 0.8 + pulse * 0.7 + charged * 1.2 + c.flash * 4;
      c.halo.opacity = 0.2 + pulse * 0.15 + charged * 0.15 + c.flash * 0.6;
    }
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ unlocked: this.unlocked, color: this.colorIndex, on: this.player.saberOut }),
      apply: (data) => {
        const d = data as { unlocked?: unknown; color?: unknown; on?: unknown } | null;
        this.unlocked = d?.unlocked === true;
        if (typeof d?.color === 'number' && Number.isInteger(d.color) && d.color >= 0) this.colorIndex = d.color % SABER.colors.length;
        this.player.saber.setColor(SABER.colors[this.colorIndex] ?? 0x3fa7ff);
        if (this.unlocked && d?.on === true) this.player.saber.set(true);
      },
    };
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    for (const c of this.crystals) {
      c.gem.dispose();
      c.halo.dispose();
      c.root.removeFromParent();
    }
    this.geometry.dispose();
    this.texture.dispose();
  }

  /** Give the nearest stones a crystal each. */
  private assign(): void {
    const p = this.player.renderPosition;
    const nearest = [...this.spots].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, CRYSTALS);
    const free = this.crystals.filter((c) => !c.spot || !nearest.includes(c.spot));
    for (const c of free) c.spot = null;
    for (const spot of nearest) {
      if (this.crystals.some((c) => c.spot === spot)) continue;
      const c = this.crystals.find((k) => !k.spot);
      if (c) c.spot = spot;
    }
    for (const c of this.crystals) c.root.visible = c.spot !== null;
  }

  private onJump(feet: { x: number; y: number; z: number }): void {
    if (this.player.driving || this.player.indoors) return;
    const stone = this.spots.find((s) => Math.hypot(s.x - feet.x, s.z - feet.z) < SABER.stoneRadius && Math.abs(s.y - feet.y) < 1.2);
    if (!stone) {
      this.hops = [];
      return;
    }
    if (stone !== this.hopStone) this.hops = [];
    this.hopStone = stone;
    this.hops.push(this.time);
    const count = this.hops.length;
    this.engine.events.emit('secret:hop', { count, position: { x: stone.x, y: stone.y + 0.8, z: stone.z } });
    if (count < 3) return;
    this.hops = [];
    const crystal = this.crystals.find((c) => c.spot === stone);
    if (crystal) crystal.flash = 1;
    if (this.player.saber.on) {
      this.setSaber(false);
      return;
    }
    // A new color every time the stone hands it over.
    if (this.unlocked) this.colorIndex = (this.colorIndex + 1) % SABER.colors.length;
    if (!this.unlocked) {
      this.unlocked = true;
      this.engine.events.emit('secret:found', { position: { x: stone.x, y: stone.y + 0.8, z: stone.z } });
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'saberFound' });
    }
    this.setSaber(true);
  }

  private setSaber(on: boolean): void {
    const saber = this.player.saber;
    saber.setColor(SABER.colors[this.colorIndex] ?? 0x3fa7ff);
    saber.set(on);
    const r = this.player.renderPosition;
    this.engine.events.emit('saber:toggle', { on, color: saber.color, position: { x: r.x, y: r.y - CENTER_OFFSET, z: r.z } });
  }
}
