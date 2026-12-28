import * as THREE from 'three';
import { DECOR, DECOR_SLOTS, type DecorId, type DecorSlot, HOME_UPSTAIRS } from '../config/decor';
import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import { INTERIOR_LAYER } from '../interiors/InteriorKit';
import { board, carpet } from '../interiors/RoomTextures';
import { type Choice, ChoicePanel } from '../ui/ChoicePanel';
import type { Interiors } from './Interiors';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
const Y = HOME_UPSTAIRS;
const SPINES = [0xd8322a, 0x3fa7ff, 0xffd23f, 0x6ccf5f, 0xb07bff, 0xff9f43, 0x2f4f8a];

/** Where you stand to place something at a slot (room coordinates). */
function standPoint(s: DecorSlot): { x: number; z: number } {
  return s.kind === 'wall' ? { x: s.x + Math.sin(s.rotY) * 1.1, z: s.z + Math.cos(s.rotY) * 1.1 } : { x: s.x, z: s.z };
}

/**
 * Your own room, your way. Things bought in the shops ("something for my
 * room": posters, a plant, a lamp, a bean bag, a fish tank, a bookcase, a
 * giant teddy, fairy lights, a planet mobile, a rug) are delivered home.
 * Upstairs in your bedroom, glowing spots show where they can go: stand on
 * one and press E to pick what goes there (or move it, or clear the spot).
 * Mum or Dad can paint the walls a new color. Everything is remembered.
 */
export class HomeDecor implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly interiors: Interiors;
  private readonly owned = new Set<DecorId>();
  private readonly placed = new Map<string, DecorId>();
  private paint = 0;
  private group: THREE.Group | null = null;
  private readonly panel: ChoicePanel;
  private readonly offs: Array<() => void>;
  private near: DecorSlot | null = null;
  private shown: string | null = null;
  private time = 0;
  /** Things that move: fish, the mobile, twinkling lights, pulsing markers. */
  private readonly animated: Array<(t: number) => void> = [];
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(engine: Engine, player: Player, interiors: Interiors) {
    this.engine = engine;
    this.player = player;
    this.interiors = interiors;
    this.panel = new ChoicePanel(engine.uiRoot, () => this.closePanel());
    interiors.decorOwned = (id) => this.owned.has(id);
    this.offs = [
      engine.events.on('decor:bought', ({ id }) => {
        if (!(id in DECOR)) return;
        this.owned.add(id as DecorId);
        engine.events.emit('ui:toast', { icon: 'home', text: 'decorNew' });
        if (this.group) this.rebuild();
      }),
      engine.events.on('decor:paint', ({ color }) => {
        this.paint = color;
        if (this.group) this.rebuild();
      }),
      engine.events.on('interior:changed', ({ inside, room }) => {
        this.clear();
        if (inside && room === 'home') this.rebuild();
      }),
    ];
  }

  /** How many spots in your room have something in them. */
  get filled(): number {
    return this.placed.size;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ owned: [...this.owned], placed: Object.fromEntries(this.placed), paint: this.paint }),
      apply: (data) => {
        const d = data as { owned?: unknown; placed?: unknown; paint?: unknown } | null;
        if (!d) return;
        if (Array.isArray(d.owned)) for (const id of d.owned) if (typeof id === 'string' && id in DECOR) this.owned.add(id as DecorId);
        if (d.placed && typeof d.placed === 'object') {
          for (const [slot, id] of Object.entries(d.placed as Record<string, unknown>)) {
            const s = DECOR_SLOTS.find((q) => q.id === slot);
            if (s && typeof id === 'string' && id in DECOR && this.owned.has(id as DecorId) && DECOR[id as DecorId].kind === s.kind) this.placed.set(slot, id as DecorId);
          }
        }
        if (typeof d.paint === 'number') this.paint = d.paint;
      },
    };
  }

  update(dt: number): void {
    if (!this.group) return;
    this.time += dt;
    for (const a of this.animated) a(this.time);
    const room = this.interiors.room;
    if (!room || room.kind !== 'home') return;
    const o = room.origin;
    const p = this.player.renderPosition;
    const upstairs = Math.abs(p.y - CENTER_OFFSET - (o.y + Y)) < 1.2;
    // Walk away and the choice closes.
    if (this.panel.open) {
      const s = this.near;
      const sp = s ? standPoint(s) : null;
      if (!sp || Math.hypot(p.x - (o.x + sp.x), p.z - (o.z + sp.z)) > 2.4 || (dt > 0 && this.engine.input.snapshot.interactPressed)) this.closePanel();
      this.prompt(null);
      return;
    }
    let best: DecorSlot | null = null;
    let bestD = 1.3;
    if (upstairs && !this.player.busy && !this.interiors.panelOpen) {
      for (const s of DECOR_SLOTS) {
        if (!this.placed.has(s.id) && this.choicesFor(s).length === 0) continue;
        const sp = standPoint(s);
        const d = Math.hypot(p.x - (o.x + sp.x), p.z - (o.z + sp.z));
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
    }
    this.near = best;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const here = best ? this.placed.get(best.id) : undefined;
    this.prompt(best ? (here ? `${DECOR[here].emoji} ${t('decorChange')}` : `➕ ${t('decorPlace')}`) : null);
    if (best && dt > 0 && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('decor')) this.openPanel(best);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.clear();
    this.panel.root.remove();
  }

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('decor', text, 'home');
  }

  /** Owned things that fit this spot (and aren't standing somewhere else already). */
  private choicesFor(s: DecorSlot): DecorId[] {
    const elsewhere = new Set([...this.placed.entries()].filter(([slot]) => slot !== s.id).map(([, id]) => id));
    return [...this.owned].filter((id) => DECOR[id].kind === s.kind && !elsewhere.has(id));
  }

  private openPanel(s: DecorSlot): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.input.releasePointer();
    const current = this.placed.get(s.id);
    const choices: Choice[] = this.choicesFor(s).map((id) => ({
      label: `${DECOR[id].emoji} ${t(DECOR[id].name)}${id === current ? ' ✓' : ''}`,
      current: id === current,
      pick: () => this.place(s, id),
    }));
    if (current) choices.push({ label: `🧹 ${t('decorEmpty')}`, pick: () => this.place(s, null) });
    choices.push({ label: `👋 ${t('talkBye')}`, pick: () => this.closePanel() });
    this.panel.show('🏠', t('decorTitle'), t('decorChoose'), choices);
  }

  private closePanel(): void {
    this.panel.hide();
  }

  private place(s: DecorSlot, id: DecorId | null): void {
    if (id) this.placed.set(s.id, id);
    else this.placed.delete(s.id);
    this.closePanel();
    this.engine.events.emit('decor:placed', { count: this.placed.size });
    if (id) {
      const o = this.interiors.room?.origin;
      if (o) this.engine.events.emit('npc:gift', { x: o.x + s.x, y: o.y + Y + 1.2, z: o.z + s.z });
    }
    this.rebuild();
  }

  // ---- building the room's things ------------------------------------------------------------

  private clear(): void {
    if (this.group) {
      this.group.removeFromParent();
      this.group.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.animated.length = 0;
    this.group = null;
    this.prompt(null);
    this.closePanel();
  }

  private rebuild(): void {
    const room = this.interiors.room;
    this.clear();
    if (!room || room.kind !== 'home') return;
    const group = new THREE.Group();
    group.name = 'homeDecor';
    group.position.copy(room.origin);
    this.paintWalls(group);
    for (const s of DECOR_SLOTS) {
      const id = this.placed.get(s.id);
      if (id) {
        const thing = this.build(id, s);
        group.add(thing);
      } else if (this.choicesFor(s).length > 0) group.add(this.marker(s));
    }
    group.traverse((o) => {
      o.layers.set(INTERIOR_LAYER);
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.engine.scene.add(group);
    this.group = group;
  }

  private mat(color: number, opts: { rough?: number; metal?: number; emissive?: number; intensity?: number; map?: THREE.Texture; opacity?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color, roughness: opts.rough ?? 0.7, metalness: opts.metal ?? 0, emissive: opts.emissive ?? 0, emissiveIntensity: opts.emissive ? (opts.intensity ?? 1) : 0,
      map: opts.map ?? null, transparent: opts.opacity !== undefined, opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide,
    });
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  /** A glowing ring (on the floor, or a frame on the wall) where something can go. */
  private marker(s: DecorSlot): THREE.Object3D {
    const g = new THREE.Group();
    const glow = this.mat(0xffd23f, { emissive: 0xffd23f, intensity: 1.2, opacity: 0.8 });
    if (s.kind === 'wall') {
      g.position.set(s.x, Y + 1.9, s.z);
      g.rotation.y = s.rotY;
      for (const [w, h, x, y] of [[1.3, 0.05, 0, 0.8], [1.3, 0.05, 0, -0.8], [0.05, 1.6, -0.65, 0], [0.05, 1.6, 0.65, 0]] as const) this.mesh(new THREE.BoxGeometry(w, h, 0.02), glow, x, y, 0.02, g);
      this.mesh(new THREE.BoxGeometry(0.3, 0.06, 0.02), glow, 0, 0, 0.02, g);
      this.mesh(new THREE.BoxGeometry(0.06, 0.3, 0.02), glow, 0, 0, 0.02, g);
    } else {
      g.position.set(s.x, Y + 0.03, s.z);
      const r = s.kind === 'rug' ? 1.3 : 0.6;
      this.mesh(new THREE.TorusGeometry(r, 0.04, 6, 40).rotateX(Math.PI / 2), glow, 0, 0, 0, g);
      const plus = new THREE.Group();
      plus.position.y = 0.9;
      this.mesh(new THREE.BoxGeometry(0.3, 0.07, 0.07), glow, 0, 0, 0, plus);
      this.mesh(new THREE.BoxGeometry(0.07, 0.3, 0.07), glow, 0, 0, 0, plus);
      g.add(plus);
      if (s.kind === 'ceiling') this.mesh(new THREE.CylinderGeometry(0.01, 0.01, 2.6, 4), glow, 0, 2.1, 0, g);
      this.animated.push((t) => {
        plus.rotation.y = t * 1.5;
        plus.position.y = 0.9 + Math.sin(t * 2.5) * 0.08;
        glow.opacity = 0.55 + Math.sin(t * 3) * 0.25;
      });
    }
    return g;
  }

  /** Paint the bedroom walls (thin colored panels over the plaster, leaving room for the window, door and sign). */
  private paintWalls(group: THREE.Group): void {
    if (!this.paint) return;
    const m = this.mat(this.paint, { rough: 0.9 });
    const hw = 11;
    const hd = 8.5;
    const panel = (w: number, h: number, x: number, y: number, z: number, rotY: number): void => {
      const p = this.mesh(new THREE.PlaneGeometry(w, h), m, x, Y + y, z, group);
      p.rotation.y = rotY;
      p.castShadow = false;
    };
    const top = 3.4;
    // Back wall (to the playroom) and the outside wall at the front.
    panel(hw - 1.6, top, (-hw - 1.6) / 2, top / 2, 0.104, 0);
    panel(hw - 1.6, top, (-hw - 1.6) / 2, top / 2, hd - 0.015, Math.PI);
    // The outside wall on the left (behind the window and the poster).
    panel(hd, top, -hw + 0.012, top / 2, hd / 2, Math.PI / 2);
    // The wall to the landing, round the doorway and the "My room" sign.
    const x = -1.603;
    const r = -Math.PI / 2;
    panel(0.6, top, x, top / 2, 0.3, r);
    panel(1.2, top - 2.2, x, 2.2 + (top - 2.2) / 2, 1.2, r);
    panel(1.5, top, x, top / 2, 2.55, r);
    panel(1.4, 2.35, x, 2.35 / 2, 4.0, r);
    panel(1.4, top - 2.85, x, 2.85 + (top - 2.85) / 2, 4.0, r);
    panel(hd - 4.7, top, x, top / 2, (4.7 + hd) / 2, r);
  }

  private build(id: DecorId, s: DecorSlot): THREE.Object3D {
    const g = new THREE.Group();
    const center = { x: -6, z: 4 };
    if (s.kind === 'wall') {
      g.position.set(s.x, Y + 1.9, s.z);
      g.rotation.y = s.rotY;
    } else if (s.kind === 'ceiling') {
      g.position.set(s.x, Y, s.z);
    } else {
      g.position.set(s.x, Y, s.z);
      g.rotation.y = s.kind === 'rug' ? 0 : Math.atan2(center.x - s.x, center.z - s.z);
    }
    switch (id) {
      case 'rug': {
        const tex = carpet('#7fb0e8');
        this.disposables.push(tex);
        this.mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.02, 48), this.mat(0xffffff, { map: tex, rough: 1 }), 0, 0.03, 0, g).castShadow = false;
        this.mesh(new THREE.TorusGeometry(1.45, 0.05, 6, 48).rotateX(Math.PI / 2), this.mat(0xffd23f, { rough: 1 }), 0, 0.04, 0, g).castShadow = false;
        break;
      }
      case 'plant': {
        this.mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.45, 16), this.mat(0xc8643a, { rough: 0.8 }), 0, 0.225, 0, g);
        this.mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.03, 16), this.mat(0x5a3a22, { rough: 1 }), 0, 0.44, 0, g);
        const leaf = this.mat(0x3f9a4a, { rough: 0.7, side: THREE.DoubleSide });
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2;
          const l = this.mesh(new THREE.SphereGeometry(0.22, 10, 6).scale(0.45, 0.08, 1), leaf, Math.sin(a) * 0.22, 0.75 + (k % 3) * 0.22, Math.cos(a) * 0.22, g);
          l.rotation.set(-0.6, a, 0);
        }
        this.mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.7, 5), this.mat(0x5a8a3a), 0, 0.8, 0, g);
        break;
      }
      case 'lamp': {
        this.mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.05, 20), this.mat(0x3a3f45, { metal: 0.5, rough: 0.4 }), 0, 0.025, 0, g);
        this.mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.5, 8), this.mat(0xd8b04a, { metal: 0.8, rough: 0.3 }), 0, 0.8, 0, g);
        this.mesh(new THREE.CylinderGeometry(0.2, 0.35, 0.4, 20, 1, true), this.mat(0xfff0d0, { emissive: 0xffd890, intensity: 0.6, side: THREE.DoubleSide }), 0, 1.6, 0, g);
        this.mesh(new THREE.SphereGeometry(0.08, 10, 8), this.mat(0xffffff, { emissive: 0xfff2c0, intensity: 2 }), 0, 1.52, 0, g);
        const light = new THREE.PointLight(0xffd890, 5, 6, 1.5);
        light.position.set(0, 1.5, 0);
        g.add(light);
        break;
      }
      case 'beanbag': {
        this.mesh(new THREE.SphereGeometry(0.55, 20, 14).scale(1, 0.6, 1), this.mat(0xff7eb6, { rough: 0.95 }), 0, 0.32, 0, g);
        this.mesh(new THREE.SphereGeometry(0.4, 16, 10).scale(1, 0.55, 0.6), this.mat(0xff7eb6, { rough: 0.95 }), 0, 0.55, -0.28, g);
        break;
      }
      case 'aquarium': {
        this.mesh(new THREE.BoxGeometry(1.2, 0.7, 0.5), this.mat(0x5a3a22, { rough: 0.6 }), 0, 0.35, 0, g);
        this.mesh(new THREE.BoxGeometry(1.1, 0.6, 0.42), this.mat(0x4fa8e0, { rough: 0.1, opacity: 0.45, emissive: 0x1f6fbf, intensity: 0.35 }), 0, 1.0, 0, g).castShadow = false;
        this.mesh(new THREE.BoxGeometry(1.12, 0.03, 0.44), this.mat(0x2a2c30), 0, 1.31, 0, g);
        this.mesh(new THREE.BoxGeometry(1.08, 0.05, 0.4), this.mat(0xe8d8a8, { rough: 1 }), 0, 0.73, 0, g);
        for (const [px, h] of [[-0.35, 0.35], [0.3, 0.45], [0.1, 0.25]] as const) this.mesh(new THREE.ConeGeometry(0.04, h, 5), this.mat(0x3f9a4a), px, 0.75 + h / 2, 0.05, g);
        const fishColors = [0xff9f43, 0xffd23f, 0xff5a4f];
        fishColors.forEach((c, k) => {
          const fish = new THREE.Group();
          this.mesh(new THREE.SphereGeometry(0.05, 10, 8).scale(1.6, 1, 0.6), this.mat(c, { rough: 0.4 }), 0, 0, 0, fish);
          const tail = this.mesh(new THREE.ConeGeometry(0.04, 0.06, 3).rotateZ(Math.PI / 2), this.mat(c, { rough: 0.4 }), -0.1, 0, 0, fish);
          g.add(fish);
          this.animated.push((t) => {
            const a = t * (0.6 + k * 0.2) + k * 2;
            fish.position.set(Math.sin(a) * 0.42, 0.9 + k * 0.12 + Math.sin(t * 1.3 + k) * 0.04, Math.cos(a * 1.3) * 0.1);
            fish.rotation.y = Math.cos(a) > 0 ? 0 : Math.PI;
            tail.rotation.y = Math.sin(t * 12 + k) * 0.5;
          });
        });
        break;
      }
      case 'bookcase': {
        const wood = this.mat(0x8a5a36, { rough: 0.6 });
        this.mesh(new THREE.BoxGeometry(1.2, 1.9, 0.35), wood, 0, 0.95, -0.05, g);
        for (let row = 0; row < 4; row++) {
          let x = -0.52;
          let k = row * 7;
          while (x < 0.5) {
            const w = 0.06 + ((k * 37) % 5) * 0.012;
            const h = 0.26 + ((k * 13) % 4) * 0.025;
            this.mesh(new THREE.BoxGeometry(w, h, 0.22), this.mat(SPINES[k % SPINES.length] ?? 0x3fa7ff), x + w / 2, 0.12 + row * 0.45 + h / 2, 0.14, g);
            x += w + 0.01;
            k++;
          }
          this.mesh(new THREE.BoxGeometry(1.15, 0.03, 0.3), wood, 0, 0.1 + row * 0.45, 0.13, g);
        }
        break;
      }
      case 'bigTeddy': {
        const fur = this.mat(0xb8834a, { rough: 1 });
        const light = this.mat(0xf2d4a8, { rough: 1 });
        this.mesh(new THREE.SphereGeometry(0.42, 18, 14).scale(1, 1.05, 0.9), fur, 0, 0.45, 0, g);
        this.mesh(new THREE.SphereGeometry(0.26, 14, 10).scale(1, 1, 0.5), light, 0, 0.42, 0.22, g);
        this.mesh(new THREE.SphereGeometry(0.32, 18, 14), fur, 0, 1.05, 0.02, g);
        this.mesh(new THREE.SphereGeometry(0.13, 12, 10), light, 0, 0.98, 0.29, g);
        this.mesh(new THREE.SphereGeometry(0.045, 8, 6), this.mat(0x2a1a10), 0, 1.02, 0.4, g);
        for (const sx of [-1, 1]) {
          this.mesh(new THREE.SphereGeometry(0.11, 12, 10), fur, sx * 0.24, 1.3, 0, g);
          this.mesh(new THREE.SphereGeometry(0.06, 8, 6), light, sx * 0.24, 1.3, 0.06, g);
          this.mesh(new THREE.SphereGeometry(0.035, 8, 6), this.mat(0x1c1c1c, { rough: 0.3 }), sx * 0.11, 1.12, 0.29, g);
          this.mesh(new THREE.SphereGeometry(0.15, 12, 10).scale(0.8, 1.3, 0.8), fur, sx * 0.42, 0.55, 0.08, g);
          this.mesh(new THREE.SphereGeometry(0.16, 12, 10).scale(0.9, 0.8, 1.3), fur, sx * 0.22, 0.12, 0.25, g);
        }
        const bow = this.mat(0xd8322a, { rough: 0.5 });
        for (const sx of [-1, 1]) this.mesh(new THREE.ConeGeometry(0.07, 0.14, 8).rotateZ(sx * Math.PI / 2), bow, sx * 0.08, 0.78, 0.26, g);
        break;
      }
      case 'posterSpace':
      case 'posterDino':
      case 'posterUnicorn': {
        const design = { posterSpace: ['🚀', ['🌍 🌙 ⭐'], '#1d2a44', '#ffd23f'], posterDino: ['🦖', ['🌋 🦕 🌴'], '#3f8a3a', '#fff4c0'], posterUnicorn: ['🦄', ['🌈 ✨ ☁️'], '#ffc8e0', '#7a3aa8'] }[id] as [string, string[], string, string];
        const tex = board(design[0], design[1], design[2], design[3], 512, 640);
        this.disposables.push(tex);
        this.mesh(new THREE.BoxGeometry(1.1, 1.38, 0.03), this.mat(0xf4f1ea), 0, 0, 0.015, g);
        this.mesh(new THREE.PlaneGeometry(1.0, 1.25), this.mat(0xffffff, { map: tex, emissive: 0xffffff, intensity: 0.15, rough: 0.8 }), 0, 0, 0.032, g).castShadow = false;
        break;
      }
      case 'fairyLights': {
        const wire = this.mat(0x2a5a2a);
        const bulbs: THREE.MeshStandardMaterial[] = [0xffd23f, 0xff7eb6, 0x7fd8ff, 0x9fe08a].map((c) => this.mat(c, { emissive: c, intensity: 1.5 }));
        for (let k = 0; k <= 16; k++) {
          const u = k / 16;
          const x = -1.4 + u * 2.8;
          const y = 0.9 - Math.sin(u * Math.PI * 2) ** 2 * 0.35;
          this.mesh(new THREE.SphereGeometry(0.045, 8, 6), bulbs[k % bulbs.length] as THREE.Material, x, y, 0.05, g).castShadow = false;
          if (k < 16) {
            const nx = -1.4 + ((k + 1) / 16) * 2.8;
            const ny = 0.9 - Math.sin(((k + 1) / 16) * Math.PI * 2) ** 2 * 0.35;
            const seg = this.mesh(new THREE.CylinderGeometry(0.006, 0.006, Math.hypot(nx - x, ny - y), 3), wire, (x + nx) / 2, (y + ny) / 2 + 0.03, 0.04, g);
            seg.rotation.z = Math.atan2(nx - x, ny - y) * -1;
          }
        }
        this.animated.push((t) => bulbs.forEach((b, k) => (b.emissiveIntensity = 0.8 + Math.max(0, Math.sin(t * 2.2 + k * 1.7)) * 1.4)));
        const light = new THREE.PointLight(0xffe0b0, 2, 4, 1.5);
        light.position.set(0, 0.6, 0.4);
        g.add(light);
        break;
      }
      case 'mobile': {
        const string = this.mat(0x9aa0a8);
        const spin = new THREE.Group();
        spin.position.y = 2.7;
        g.add(spin);
        this.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.9, 4), string, 0, 3.15, 0, g);
        this.mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6).rotateZ(Math.PI / 2), this.mat(0xd8b04a, { metal: 0.6 }), 0, 0, 0, spin);
        this.mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6).rotateX(Math.PI / 2), this.mat(0xd8b04a, { metal: 0.6 }), 0, 0, 0, spin);
        this.mesh(new THREE.SphereGeometry(0.16, 16, 12), this.mat(0xffc93c, { emissive: 0xffa020, intensity: 0.8 }), 0, -0.35, 0, spin);
        for (const [x, z, r, c] of [[0.7, 0, 0.1, 0x3f8ad8], [-0.7, 0, 0.13, 0xd8603a], [0, 0.7, 0.08, 0x9a8a7a], [0, -0.7, 0.15, 0xd9b27a]] as const) {
          this.mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.4, 3), string, x, -0.2, z, spin);
          this.mesh(new THREE.SphereGeometry(r, 12, 10), this.mat(c, { rough: 0.6 }), x, -0.42, z, spin);
        }
        this.animated.push((t) => {
          spin.rotation.y = t * 0.4;
        });
        break;
      }
    }
    return g;
  }
}
