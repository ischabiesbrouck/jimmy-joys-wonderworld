import * as THREE from 'three';
import { CITY } from '../config/city';
import type { QuotePair } from '../config/faithFacts';
import { type GiftRoom, ITEMS, type ItemId, SHOP_GIFTS, STARTER_ITEMS } from '../config/items';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import { disposeItemModel, itemModel } from '../entities/ItemModels';
import type { Player } from '../entities/Player';
import { BackpackPanel, type PanelAction } from '../ui/BackpackPanel';
import type { WorldGenerator } from '../world/WorldGenerator';

interface ThrownBall {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  resting: number;
}

const GIFT_COOLDOWN = 120;

/**
 * The explorer's backpack: things you're given in shops (a present from
 * the shopkeeper on each visit) and a starter snack. Open it with I / Tab
 * (or the backpack button) to hold an item in your hand, eat or drink for
 * energy, throw the ball (walk over it to pick it up again) or give
 * something to someone nearby, who is delighted.
 */
export class Backpack implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly giveTo: (at: THREE.Vector3, emoji: string) => boolean;
  private readonly items = new Map<ItemId, number>();
  private readonly panel: BackpackPanel;
  private readonly rng = new Random(0xbac4);
  private readonly lastGift = new Map<string, number>();
  private readonly balls: ThrownBall[] = [];
  private readonly q = new THREE.Quaternion();
  private readonly off: () => void;
  private held: ItemId | null = null;
  private heldModel: THREE.Object3D | null = null;
  private time = 0;
  /** The quote book (texts swapped with neighbours of another faith); set by main. */
  quoteBook: (() => Array<{ pair: QuotePair; with: string }>) | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player, giveTo: (at: THREE.Vector3, emoji: string) => boolean) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.giveTo = giveTo;
    for (const [id, n] of STARTER_ITEMS) this.items.set(id, n);
    this.panel = new BackpackPanel(engine.uiRoot, engine.i18n, (id, action) => this.act(id, action), () => this.close());
    const offs = [
      engine.events.on('interior:changed', ({ inside, room, key }) => {
        if (inside && room && key && room in SHOP_GIFTS) this.gift(room as GiftRoom, key);
      }),
      // Someone hands you something (a shop service, the family at home…).
      engine.events.on('item:receive', ({ id }) => {
        if (!(id in ITEMS)) return;
        this.add(id as ItemId);
        engine.events.emit('ui:toast', { icon: 'hand', text: 'gotItem' });
        engine.events.emit('item:used', { id, action: 'gift' });
      }),
    ];
    this.off = () => offs.forEach((off) => off());
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ items: Object.fromEntries(this.items), held: this.held }),
      apply: (data) => {
        const d = data as { items?: Record<string, unknown>; held?: unknown } | null;
        if (!d || typeof d.items !== 'object' || d.items === null) return;
        this.items.clear();
        for (const [id, n] of Object.entries(d.items)) {
          if (id in ITEMS && typeof n === 'number' && n > 0) this.items.set(id as ItemId, Math.min(99, Math.floor(n)));
        }
        if (typeof d.held === 'string' && this.items.has(d.held as ItemId)) this.hold(d.held as ItemId);
      },
    };
  }

  update(dt: number): void {
    const input = this.engine.input.snapshot;
    if (this.panel.open) {
      // Esc (engine) or I / Tab close it.
      if (!this.engine.states.is('map') || input.backpackPressed) this.close();
      return;
    }
    if (input.backpackPressed && this.player.quiet) this.player.remindQuiet();
    else if (input.backpackPressed && this.engine.states.is('playing') && !this.player.driving) {
      this.open();
      return;
    }
    if (dt <= 0) return;
    this.time += dt;
    this.uprightHeld();
    this.updateBalls(dt);
  }

  /** What's in your hand. */
  get holding(): ItemId | null {
    return this.held;
  }

  /** Where thrown balls are right now (your dog fetches them). */
  thrownBalls(): THREE.Vector3[] {
    return this.balls.map((b) => b.mesh.position);
  }

  /** A ball has been picked up (by your dog): it disappears from the ground. */
  takeBall(at: THREE.Vector3): boolean {
    const i = this.balls.findIndex((b) => b.mesh.position === at);
    if (i < 0) return false;
    disposeItemModel((this.balls[i] as ThrownBall).mesh);
    this.balls.splice(i, 1);
    return true;
  }

  /** Something comes back into your backpack (the dog drops the ball at your feet). */
  putBack(id: ItemId): void {
    this.add(id);
  }

  dispose(): void {
    this.off();
    this.panel.root.remove();
    if (this.heldModel) disposeItemModel(this.heldModel);
    for (const b of this.balls) disposeItemModel(b.mesh);
  }

  private open(): void {
    this.engine.input.releasePointer();
    this.engine.states.transition('map');
    this.panel.show(this.items, this.held);
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.panel.setQuotes(t('quoteBook'), t('quoteBookEmpty'), (this.quoteBook?.() ?? []).map(({ pair, with: who }) => ({
      theme: t(pair.theme), mine: t(pair.mine), mineSrc: t(pair.mineSrc), theirs: t(pair.theirs), theirsSrc: t(pair.theirsSrc), who,
    })));
    this.engine.events.emit('backpack:open', { open: true });
  }

  private close(): void {
    if (this.panel.open) this.engine.events.emit('backpack:open', { open: false });
    this.panel.hide();
    if (this.engine.states.is('map')) this.engine.states.transition('playing');
  }

  private add(id: ItemId, n = 1): void {
    this.items.set(id, Math.min(99, (this.items.get(id) ?? 0) + n));
    this.engine.events.emit('backpack:changed', {});
  }

  private take(id: ItemId): boolean {
    const n = this.items.get(id) ?? 0;
    if (n <= 0) return false;
    if (n === 1) this.items.delete(id);
    else this.items.set(id, n - 1);
    if (this.held === id && !this.items.has(id)) this.hold(null);
    this.engine.events.emit('backpack:changed', {});
    return true;
  }

  /** A present from the shopkeeper (once per shop every couple of minutes). */
  private gift(room: GiftRoom, key: string): void {
    const last = this.lastGift.get(key);
    if (last !== undefined && this.time - last < GIFT_COOLDOWN) return;
    this.lastGift.set(key, this.time);
    const id = this.rng.pick(SHOP_GIFTS[room]);
    this.add(id);
    this.engine.events.emit('ui:toast', { icon: 'hand', text: 'gotItem' });
    this.engine.events.emit('item:used', { id, action: 'gift' });
  }

  private hold(id: ItemId | null): void {
    if (this.heldModel) disposeItemModel(this.heldModel);
    this.heldModel = null;
    this.held = id;
    if (!id) return;
    this.heldModel = itemModel(id);
    this.player.hand.add(this.heldModel);
  }

  private act(id: ItemId, action: PanelAction): void {
    const def = ITEMS[id];
    switch (action) {
      case 'hold': this.hold(id); break;
      case 'putAway': this.hold(null); break;
      case 'eat':
      case 'drink':
        if (this.take(id)) {
          this.player.actions.refresh(def.energy ?? 0.3);
          this.engine.events.emit('ui:toast', { icon: 'hand', text: 'yum' });
          this.engine.events.emit('item:used', { id, action });
        }
        break;
      case 'throw':
        this.close();
        if (this.take(id)) {
          this.throwBall();
          this.engine.events.emit('item:used', { id, action });
        }
        return;
      case 'give': {
        this.close();
        const p = this.player.renderPosition;
        if (this.giveTo(p, def.emoji)) {
          this.take(id);
          this.engine.events.emit('item:used', { id, action: 'give' });
        } else this.engine.events.emit('ui:toast', { icon: 'hand', text: 'noOneNear' });
        return;
      }
    }
    this.panel.render(this.items, this.held);
  }

  /** Keep the held item upright whatever the arm is doing. */
  private uprightHeld(): void {
    const m = this.heldModel;
    if (!m || !m.parent) return;
    m.parent.getWorldQuaternion(this.q);
    m.quaternion.copy(this.q.invert());
    // Balloons bob on their string.
    if (this.held === 'balloon') m.rotation.z += Math.sin(this.time * 1.3) * 0.08;
  }

  private throwBall(): void {
    const p = this.player.renderPosition;
    const f = this.player.facing;
    const mesh = itemModel('ball');
    mesh.position.set(p.x + Math.sin(f) * 0.5, p.y + 0.5, p.z + Math.cos(f) * 0.5);
    this.engine.scene.add(mesh);
    this.balls.push({ mesh, vel: new THREE.Vector3(Math.sin(f) * 9, 5, Math.cos(f) * 9), resting: 0 });
  }

  private ground(x: number, z: number): number {
    const kind = this.world.map.layout.groundAt(x, z);
    if (kind === 'sidewalk' || kind === 'paved') return CITY.groundY + CITY.curbHeight;
    return Math.max(this.world.heightAt(x, z), this.world.waterLevel - 0.1);
  }

  /** Thrown balls fly, bounce and roll to a stop; walk over one to pick it up. */
  private updateBalls(dt: number): void {
    const p = this.player.renderPosition;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i] as ThrownBall;
      const pos = b.mesh.position;
      b.vel.y -= 18 * dt;
      pos.addScaledVector(b.vel, dt);
      const floor = this.ground(pos.x, pos.z) - 0.0;
      if (pos.y < floor) {
        pos.y = floor;
        if (Math.abs(b.vel.y) > 1.5) this.engine.events.emit('ball:bounce', { x: pos.x, y: pos.y, z: pos.z, speed: Math.abs(b.vel.y) });
        b.vel.y = Math.abs(b.vel.y) > 1.5 ? -b.vel.y * 0.55 : 0;
        b.vel.x *= 0.8;
        b.vel.z *= 0.8;
      }
      if (pos.y <= floor + 0.001) {
        b.vel.x *= Math.exp(-1.5 * dt);
        b.vel.z *= Math.exp(-1.5 * dt);
      }
      b.mesh.rotation.x += b.vel.z * dt * 4;
      b.mesh.rotation.z -= b.vel.x * dt * 4;
      b.resting = Math.hypot(b.vel.x, b.vel.z) < 0.2 ? b.resting + dt : 0;
      const d = Math.hypot(pos.x - p.x, pos.z - p.z);
      const pickup = d < 1.1 && Math.abs(pos.y - p.y) < 1.5 && b.resting > 0.3;
      if (pickup || d > 200) {
        if (pickup) this.add('ball');
        disposeItemModel(b.mesh);
        this.balls.splice(i, 1);
      }
    }
  }
}
