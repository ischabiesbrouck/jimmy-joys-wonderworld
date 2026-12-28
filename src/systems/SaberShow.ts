import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import type { Pedestrian } from '../entities/npc/Pedestrian';
import type { Player } from '../entities/Player';
import { el } from '../ui/dom';
import type { Pedestrians } from './Pedestrians';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;

type SaberTrick = 'twirl' | 'spin' | 'toss' | 'eight' | 'flip';
const TRICKS: Record<SaberTrick, { name: StringKey; points: number; lock: number }> = {
  twirl: { name: 'saberTwirl', points: 60, lock: 0.8 },
  spin: { name: 'saberSpin', points: 80, lock: 0.65 },
  toss: { name: 'saberToss', points: 120, lock: 1.15 },
  eight: { name: 'saberEight', points: 90, lock: 0.95 },
  flip: { name: 'saberFlip', points: 150, lock: 0.55 },
};
/** A show ends this long after the last trick. */
const SHOW_GAP = 3.2;
/** People this close come over to watch (at most this many), and stand in a ring this far away. */
const AUDIENCE_RANGE = 16;
const MAX_AUDIENCE = 6;
const RING = 3.3;
/** Someone who gave coins watches again, but only tips again after this long (seconds). */
const TIP_COOLDOWN = 90;
const MAX_COINS = 30;

interface Show {
  tricks: SaberTrick[];
  points: number;
  last: number;
  audience: Pedestrian[];
}

interface FlyingCoin {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  life: number;
  delay: number;
}

/**
 * A lightsaber show for coins, like a street performer. With the saber on, Z does a trick: a twirl in the
 * fist; with ← or → a pirouette; with ↑ the saber goes up spinning and you catch it; with ↓ a figure of eight;
 * and in the air (without web powers on) a somersault. Tricks within a few seconds of each other make one show;
 * a mix of different tricks is worth more, the same trick again only half. People nearby come over and stand
 * round to watch, react to every trick and, when the show is over, clap and toss you coins (more people,
 * more coins). Each spectator tips once every 90 s, so playing to a new crowd pays best. Nobody watching:
 * a friendly hint to find an audience.
 */
export class SaberShow implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly crowd: Pedestrians;
  private show: Show | null = null;
  private lock = 0;
  private time = 0;
  private gather = 0;
  private webOn = false;
  private tipShown = false;
  private lonelyHint = -999;
  private readonly tipped = new WeakMap<Pedestrian, number>();
  private readonly coins: FlyingCoin[] = [];
  private pendingCoins = 0;
  private readonly coinGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14).rotateX(Math.PI / 2);
  private readonly coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 0.9, roughness: 0.25, emissive: 0x6a4a00, emissiveIntensity: 0.5 });
  private readonly pop: HTMLDivElement;
  private popTimer = 0;
  private readonly offs: Array<() => void>;
  private readonly to = new THREE.Vector3();

  constructor(engine: Engine, player: Player, crowd: Pedestrians) {
    this.engine = engine;
    this.player = player;
    this.crowd = crowd;
    this.pop = el('div', 'hero-pop saber-pop', engine.uiRoot);
    this.pop.hidden = true;
    this.offs = [
      engine.events.on('hero:powers', ({ on }) => (this.webOn = on)),
      engine.events.on('saber:toggle', ({ on }) => {
        if (on && !this.tipShown) {
          this.tipShown = true;
          engine.events.emit('ui:toast', { icon: 'help', text: 'saberShowTip' });
        }
      }),
    ];
  }

  update(dt: number): void {
    this.updatePop(dt);
    if (dt <= 0) return;
    this.time += dt;
    this.lock = Math.max(0, this.lock - dt);
    const pl = this.player;
    const able = pl.saber.on && !pl.indoors && !pl.driving && !pl.actions.riding && this.engine.states.is('playing');
    if (!able) {
      if (this.show) this.endShow();
    } else {
      const input = this.engine.input.snapshot;
      const airborne = !pl.landed;
      if (input.trickPressed && this.lock <= 0 && (!airborne || !this.webOn)) {
        const kind: SaberTrick = airborne ? 'flip' : Math.abs(input.moveX) > 0.5 ? 'spin' : input.moveY > 0.5 ? 'toss' : input.moveY < -0.5 ? 'eight' : 'twirl';
        if (pl.saberTrick(kind)) this.addTrick(kind);
      }
      if (this.show) {
        this.gather -= dt;
        if (this.gather <= 0) {
          this.gather = 0.6;
          this.callAudience();
        }
        this.keepWatching();
        if (this.time - this.show.last > SHOW_GAP) this.endShow();
      }
    }
    this.flyCoins(dt);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    for (const c of this.coins) c.mesh.removeFromParent();
    this.coinGeo.dispose();
    this.coinMat.dispose();
    this.pop.remove();
  }

  // ---- the show -------------------------------------------------------------------------------

  private addTrick(kind: SaberTrick): void {
    const def = TRICKS[kind];
    if (!this.show) {
      this.show = { tricks: [], points: 0, last: this.time, audience: [] };
      this.gather = 0;
    }
    const show = this.show;
    const again = show.tricks[show.tricks.length - 1] === kind;
    const points = again ? Math.round(def.points / 2) : def.points;
    show.tricks.push(kind);
    show.points += points;
    show.last = this.time;
    this.lock = def.lock;
    const name = this.engine.i18n.t(def.name);
    const n = show.tricks.length;
    this.showPop('⚔️', `${name} +${points}${n > 1 ? ` (${n})` : ''}`);
    const r = this.player.renderPosition;
    // Whoosh and sparkles, like a swing.
    this.engine.events.emit('player:swing', { position: { x: r.x, y: r.y - CENTER_OFFSET, z: r.z }, color: this.player.saber.color });
    this.engine.events.emit('saber:trick', { name, points });
    // The audience reacts.
    for (const q of show.audience) {
      if (Math.random() < 0.45) this.crowd.say(q, pick(kind === 'toss' ? ['😮⬆️', '😲!', 'Wow!'] : ['😮', '✨😍', 'Ooh!', '🤩', '👏']), 1.4);
    }
  }

  /** Who's nearby and free comes over and stands in a ring round the explorer. */
  private callAudience(): void {
    const show = this.show;
    if (!show) return;
    show.audience = show.audience.filter((q) => !q.gone && q.state !== 'enter' && q.state !== 'fallen');
    if (show.audience.length >= MAX_AUDIENCE) return;
    const p = this.player.renderPosition;
    // Not people in a game, going inside or picking themselves up; those on a bench watch from where they sit.
    const free = this.crowd.people
      .filter((q) => q.appear >= 1 && !q.gone && q.state !== 'play' && q.state !== 'enter' && q.state !== 'fallen' && !show.audience.includes(q))
      .map((q) => ({ q, d: Math.hypot(q.pos.x - p.x, q.pos.z - p.z) }))
      .filter((c) => c.d < AUDIENCE_RANGE)
      .sort((a, b) => a.d - b.d);
    for (const { q } of free.slice(0, MAX_AUDIENCE - show.audience.length)) {
      if (q.state === 'sit') {
        q.timer = Math.max(q.timer, 4);
        show.audience.push(q);
        continue;
      }
      // A place on the ring, on their side of the explorer, a little apart from the others.
      let ang = Math.atan2(q.pos.x - p.x, q.pos.z - p.z);
      for (let k = 0; k < 6 && show.audience.some((o) => o.target && Math.abs(angleDiff(Math.atan2(o.target.x - p.x, o.target.z - p.z), ang)) < 0.55); k++) ang += 0.6 * (k % 2 ? -k : k);
      const x = p.x + Math.sin(ang) * RING;
      const z = p.z + Math.cos(ang) * RING;
      this.crowd.release(q);
      q.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: p.y - CENTER_OFFSET, z, facing: Math.atan2(p.x - x, p.z - z) });
      if (Math.random() < 0.6) this.crowd.say(q, pick(['⚔️😮', '👀', '😃', '✨']), 1.4);
      show.audience.push(q);
    }
  }

  /** While the show is on, spectators stay and keep their eyes on you. */
  private keepWatching(): void {
    const show = this.show;
    if (!show) return;
    const p = this.player.renderPosition;
    for (const q of show.audience) {
      q.lookAt = { x: p.x, z: p.z };
      if (q.state === 'sit') q.timer = Math.max(q.timer, 2.5);
      if (q.state === 'look') {
        q.timer = Math.max(q.timer, 2.5);
        q.face = { x: p.x, z: p.z };
      }
    }
  }

  private endShow(): void {
    const show = this.show;
    this.show = null;
    if (!show || show.points <= 0) return;
    const p = this.player.renderPosition;
    const kinds = new Set(show.tricks).size;
    const total = Math.round(show.points * (1 + 0.2 * (kinds - 1)));
    const watching = show.audience.filter((q) => !q.gone && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < (q.state === 'sit' ? AUDIENCE_RANGE : 9));
    const payers = watching.filter((q) => (this.tipped.get(q) ?? -999) + TIP_COOLDOWN < this.time);
    // Everyone who watched claps.
    for (const q of watching) {
      q.face = { x: p.x, z: p.z };
      q.clapTimer = Math.max(q.clapTimer, 2);
      this.crowd.say(q, pick(['👏', '👏😄', 'Bravo!', '🤩👏', '👏👏']), 1.8);
      if (q.state === 'look') q.timer = Math.min(q.timer, 2.2);
    }
    const coins = payers.length > 0 ? Math.min(MAX_COINS, Math.round(total / 80) + payers.length) : 0;
    this.engine.events.emit('saber:show', { points: total, audience: watching.length, coins });
    if (coins <= 0) {
      this.showPop('⚔️', `+${total}`);
      if (this.time - this.lonelyHint > 180 && watching.length === 0) {
        this.lonelyHint = this.time;
        this.engine.events.emit('ui:toast', { icon: 'help', text: 'saberShowNoAudience' });
      }
      return;
    }
    this.showPop('👏', `${this.engine.i18n.t('saberShowEnd')} 🪙 +${coins}`);
    // Each payer tosses coins over; the money arrives with the last one.
    this.pendingCoins += coins;
    payers.forEach((q, i) => {
      this.tipped.set(q, this.time);
      const n = Math.max(1, Math.min(3, Math.round(coins / payers.length)));
      for (let k = 0; k < n; k++) this.throwCoin(q, 0.25 + i * 0.18 + k * 0.12);
    });
  }

  private throwCoin(q: Pedestrian, delay: number): void {
    const mesh = new THREE.Mesh(this.coinGeo, this.coinMat);
    mesh.visible = false;
    this.engine.scene.add(mesh);
    this.coins.push({ mesh, from: new THREE.Vector3(q.pos.x, q.pos.y + 1.1 * q.look.scale, q.pos.z), life: 0, delay });
  }

  private flyCoins(dt: number): void {
    if (this.coins.length === 0) return;
    const p = this.player.renderPosition;
    this.to.set(p.x, p.y + 0.1, p.z);
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i]!;
      if (c.delay > 0) {
        c.delay -= dt;
        continue;
      }
      c.life += dt / 0.75;
      const u = Math.min(1, c.life);
      c.mesh.visible = true;
      c.mesh.position.lerpVectors(c.from, this.to, u);
      c.mesh.position.y += Math.sin(u * Math.PI) * 1.4;
      c.mesh.rotation.set(u * 14, u * 5, 0);
      if (u >= 1) {
        c.mesh.removeFromParent();
        this.coins.splice(i, 1);
        this.engine.events.emit('money:coin', { x: this.to.x, y: this.to.y, z: this.to.z, value: 1 });
      }
    }
    if (this.coins.length === 0 && this.pendingCoins > 0) {
      this.engine.events.emit('money:reward', { amount: this.pendingCoins, reason: 'moneySaberShow' });
      this.pendingCoins = 0;
    }
  }

  private showPop(emoji: string, text: string): void {
    this.pop.textContent = `${emoji} ${text}`;
    this.pop.hidden = false;
    this.pop.classList.remove('is-in');
    void this.pop.offsetWidth;
    this.pop.classList.add('is-in');
    this.popTimer = 1.6;
  }

  private updatePop(dt: number): void {
    if (this.popTimer <= 0) return;
    this.popTimer -= Math.max(dt, 1 / 60);
    if (this.popTimer <= 0) this.pop.hidden = true;
  }
}

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

function angleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
