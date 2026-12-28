import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';

/** One line on the bank statement. */
export interface Transaction {
  /** Positive: money in; negative: money out. */
  amount: number;
  reason: StringKey;
  /** In the wallet or on the bank account. */
  where: 'wallet' | 'bank';
  /** Game day and hour it happened. */
  day: number;
  hour: number;
}

const START_WALLET = 50;
const HISTORY = 30;
/** Interest per game day on the bank balance (paid at 6 in the morning). */
const INTEREST = 0.02;
const COINS = 10;
const COIN_RANGE = 70;

interface Coin {
  mesh: THREE.Group;
  value: number;
  spin: number;
}

/**
 * Money in Wonder City: coins (🪙) in your wallet and on your account at
 * the bank. You earn by finding coins lying around town (they glint in
 * parks and on pavements), by helping out (rewards when a thief is caught,
 * when help you called arrives, for bringing back the lost teddy…), from
 * pocket money at home, and from the interest the bank pays every morning.
 * You spend it in shops, at the car dealer, on taxis, buses and flights,
 * and at the garage. Nothing ever gets stuck for lack of money: the bus
 * driver lets you ride for free and shops say where to earn some.
 */
export class Money implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly rng = new Random(0xc017);
  private walletCoins = START_WALLET;
  private bankCoins = 0;
  private day = 1;
  private lastHour = 0;
  /** Day of the last pocket money (once a day). */
  private allowanceDay = 0;
  readonly history: Transaction[] = [];
  private readonly coins: Coin[] = [];
  private readonly coinGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.06, 20).rotateX(Math.PI / 2);
  private readonly stackGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.32, 20);
  private readonly coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 0.9, roughness: 0.25, emissive: 0x6a4a00, emissiveIntensity: 0.6 });
  private readonly group = new THREE.Group();
  private readonly offs: Array<() => void>;
  private spawn = 0;
  private time = 0;
  private announced = false;

  constructor(engine: Engine, world: WorldGenerator, player: Player, atmosphere: Atmosphere) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.atmosphere = atmosphere;
    this.lastHour = atmosphere.hour;
    this.group.name = 'Coins';
    engine.scene.add(this.group);
    // Rewards from anywhere in the game come in as events.
    this.offs = [engine.events.on('money:reward', ({ amount, reason }) => this.earn(amount, reason as StringKey))];
  }

  /** Which day it is (counting from the first time you played). */
  get today(): number {
    return this.day;
  }

  get wallet(): number {
    return this.walletCoins;
  }

  get bank(): number {
    return this.bankCoins;
  }

  /** Can you pay this (from your wallet)? */
  canAfford(amount: number): boolean {
    return this.walletCoins >= amount;
  }

  /** Pay from your wallet. Returns false (and pays nothing) if there isn't enough. */
  spend(amount: number, reason: StringKey): boolean {
    if (amount <= 0) return true;
    if (this.walletCoins < amount) {
      this.engine.events.emit('money:short', { amount });
      return false;
    }
    this.walletCoins -= amount;
    this.log(-amount, reason, 'wallet');
    return true;
  }

  /** Money into your wallet. */
  earn(amount: number, reason: StringKey): void {
    if (amount <= 0) return;
    this.walletCoins += amount;
    this.log(amount, reason, 'wallet');
  }

  /** Wallet → bank. Returns how much went in. */
  deposit(amount = this.walletCoins): number {
    const n = Math.min(amount, this.walletCoins);
    if (n <= 0) return 0;
    this.walletCoins -= n;
    this.bankCoins += n;
    this.log(n, 'moneyDeposit', 'bank');
    return n;
  }

  /** Bank → wallet. Returns how much came out. */
  withdraw(amount: number): number {
    const n = Math.min(amount, this.bankCoins);
    if (n <= 0) return 0;
    this.bankCoins -= n;
    this.walletCoins += n;
    this.log(-n, 'moneyWithdraw', 'bank');
    return n;
  }

  /** Pocket money from Mum or Dad: once a game day. Returns the amount (0 if you already had it today). */
  allowance(): number {
    if (this.allowanceDay === this.day) return 0;
    this.allowanceDay = this.day;
    this.earn(10, 'moneyAllowance');
    return 10;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ wallet: this.walletCoins, bank: this.bankCoins, day: this.day, allowanceDay: this.allowanceDay, history: this.history.slice(0, HISTORY) }),
      apply: (data) => {
        const d = data as { wallet?: unknown; bank?: unknown; day?: unknown; allowanceDay?: unknown; history?: unknown } | null;
        if (!d) return;
        const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback);
        this.walletCoins = num(d.wallet, START_WALLET);
        this.bankCoins = num(d.bank, 0);
        this.day = Math.max(1, num(d.day, 1));
        this.allowanceDay = num(d.allowanceDay, 0);
        if (Array.isArray(d.history)) {
          this.history.length = 0;
          for (const h of d.history.slice(0, HISTORY)) {
            const t = h as Partial<Transaction>;
            if (typeof t.amount === 'number' && typeof t.reason === 'string' && (t.where === 'wallet' || t.where === 'bank')) {
              this.history.push({ amount: t.amount, reason: t.reason as StringKey, where: t.where, day: num(t.day, 1), hour: typeof t.hour === 'number' ? t.hour : 12 });
            }
          }
        }
        this.changed(0, 'moneyStart');
      },
    };
  }

  update(dt: number): void {
    // Show the balance once everything (the HUD) is listening.
    if (!this.announced) {
      this.announced = true;
      this.changed(0, 'moneyStart');
    }
    if (dt <= 0) return;
    this.time += dt;
    // A new morning: count the day and pay interest on what's in the bank.
    const hour = this.atmosphere.hour;
    if (this.lastHour < 6 && hour >= 6 && hour - this.lastHour < 12) {
      this.day++;
      // (At least one coin, so saving is worth it even with a small balance.)
      const interest = this.bankCoins > 0 ? Math.max(1, Math.floor(this.bankCoins * INTEREST)) : 0;
      if (interest > 0) {
        this.bankCoins += interest;
        this.log(interest, 'moneyInterest', 'bank');
      }
    }
    this.lastHour = hour;
    this.updateCoins(dt);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.group.removeFromParent();
    this.coinGeo.dispose();
    this.stackGeo.dispose();
    this.coinMat.dispose();
  }

  private log(amount: number, reason: StringKey, where: 'wallet' | 'bank'): void {
    this.history.unshift({ amount, reason, where, day: this.day, hour: Math.floor(this.atmosphere.hour) });
    if (this.history.length > HISTORY) this.history.length = HISTORY;
    this.changed(where === 'wallet' ? amount : 0, reason);
  }

  private changed(delta: number, reason: StringKey): void {
    this.engine.events.emit('money:changed', { wallet: this.walletCoins, bank: this.bankCoins, delta, reason });
  }

  // ---- coins lying around ---------------------------------------------------------------------

  /** Keep a few coins glinting near the explorer in town; walk over one to pick it up. */
  private updateCoins(dt: number): void {
    const p = this.player.renderPosition;
    const feet = p.y - 0.7;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i] as Coin;
      c.spin += dt * 3;
      c.mesh.rotation.y = c.spin;
      c.mesh.position.y += Math.sin(this.time * 3 + i) * 0.002;
      const d = Math.hypot(c.mesh.position.x - p.x, c.mesh.position.z - p.z);
      if (d < 0.9 && Math.abs(c.mesh.position.y - 0.5 - feet) < 1.4 && !this.player.driving) {
        this.earn(c.value, 'moneyFound');
        this.engine.events.emit('money:coin', { x: c.mesh.position.x, y: c.mesh.position.y, z: c.mesh.position.z, value: c.value });
        this.removeCoin(i);
      } else if (d > COIN_RANGE * 1.6 || this.player.indoors) this.removeCoin(i);
    }
    this.spawn -= dt;
    if (this.spawn > 0 || this.player.indoors || this.coins.length >= COINS) return;
    this.spawn = 1.2;
    if (this.world.map.layout.siteAt(p.x, p.z) < 0) return;
    // Somewhere on open ground a little way off, out of the street.
    for (let tries = 0; tries < 6; tries++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(15, COIN_RANGE);
      const x = p.x + Math.sin(a) * r;
      const z = p.z + Math.cos(a) * r;
      if (this.world.isRoad(x, z) || this.world.map.layout.siteAt(x, z) < 0) continue;
      const y = this.world.heightAt(x, z);
      const ground = this.world.city.isInsideSolid(x, y + 0.5, z) ? null : y;
      if (ground === null || ground < this.world.waterLevel + 0.2) continue;
      // Pavement height in town (the curb), or the ground.
      const hit = this.engine.physics.raycast(new THREE.Vector3(x, y + 6, z), new THREE.Vector3(0, -1, 0), 10, this.player.collider);
      const gy = hit ? y + 6 - hit.distance : y;
      if (gy - y > 1) continue;
      this.addCoin(x, gy, z, this.rng.chance(0.15) ? 5 : 1);
      return;
    }
  }

  private addCoin(x: number, y: number, z: number, value: number): void {
    const mesh = new THREE.Group();
    if (value > 1) {
      // A little stack (worth 5).
      const stack = new THREE.Mesh(this.stackGeo, this.coinMat);
      stack.position.y = 0.16;
      mesh.add(stack);
      mesh.position.set(x, y + 0.05, z);
    } else {
      mesh.add(new THREE.Mesh(this.coinGeo, this.coinMat));
      mesh.position.set(x, y + 0.5, z);
    }
    for (const m of mesh.children) m.castShadow = true;
    this.group.add(mesh);
    this.coins.push({ mesh, value, spin: Math.random() * 6 });
  }

  private removeCoin(i: number): void {
    const c = this.coins[i];
    if (!c) return;
    c.mesh.removeFromParent();
    this.coins.splice(i, 1);
  }
}
