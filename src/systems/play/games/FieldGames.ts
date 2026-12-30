import * as THREE from 'three';
import { FIELD } from '../../../config/minigames';
import type { InputSnapshot } from '../../../core/Input';
import { clamp, dampFactor } from '../../../core/MathUtils';
import { Random } from '../../../core/Random';
import { BALES } from '../../../world/city/GamesField';
import { G } from '../../../world/city/LandmarkKit';
import { looks } from '../Cast';
import { type Cell, clock } from '../PlayCard';
import { type Kit, type SmallGame, mesh, paint } from './Kit';

const FEET = 0.7;

/** Whether you strayed from a field. */
const outside = (k: Kit, f: { x: number; z: number; hx: number; hz: number }, margin: number): boolean => {
  const p = k.player.renderPosition;
  return Math.abs(p.x - f.x) > f.hx + margin || Math.abs(p.z - f.z) > f.hz + margin;
};

/** As many coins as you can in a minute; the blue ones on the bales of hay count for three. */
export class CoinHunt implements SmallGame {
  result: number | null = null;
  private left = 60;
  private score = 0;
  private time = 0;
  private readonly kit: Kit;
  private readonly coins: Array<{ o: THREE.Object3D; worth: number; y: number; got: number }> = [];

  constructor(kit: Kit) {
    this.kit = kit;
    const f = FIELD.coins;
    const rng = new Random((Math.random() * 1e9) | 0);
    const gold = paint(0xe8b53a, { roughness: 0.3, metalness: 0.65 });
    const blue = paint(0x3f7fc4, { roughness: 0.3, metalness: 0.55 });
    const disc = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 26).rotateX(Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.33, 0.045, 8, 28);
    const add = (x: number, y: number, z: number, worth: number): void => {
      const o = new THREE.Group();
      mesh(o, disc.clone(), worth > 1 ? blue : gold);
      mesh(o, rim.clone(), worth > 1 ? blue : gold);
      o.position.set(x, y, z);
      kit.group.add(o);
      this.coins.push({ o, worth, y, got: -1 });
    };
    for (const [x, z] of BALES) add(x, G + 1.75, z, 3);
    for (let tries = 0; this.coins.length < 32 && tries < 900; tries++) {
      const [x, z] = [f.x + rng.range(-f.hx, f.hx), f.z + rng.range(-f.hz, f.hz)];
      if (this.coins.some((c) => Math.hypot(c.o.position.x - x, c.o.position.z - z) < 6)) continue;
      add(x, G + 0.75, z, 1);
    }
    disc.dispose();
    rim.dispose();
    kit.put(f.x, G, f.z - f.hz + 2, 0);
  }

  update(dt: number): void {
    this.time += dt;
    this.left -= dt;
    const p = this.kit.player.renderPosition;
    for (const c of this.coins) {
      if (c.got >= 0) {
        c.got += dt;
        c.o.position.y = c.y + c.got * 5;
        c.o.scale.setScalar(Math.max(0.01, 1 - c.got * 3));
        c.o.visible = c.got < 0.33;
        continue;
      }
      c.o.rotation.y += dt * 2.6;
      c.o.position.y = c.y + Math.sin(this.time * 2.5 + c.o.position.x) * 0.07;
      if (Math.hypot(p.x - c.o.position.x, p.z - c.o.position.z) > 0.95 || Math.abs(p.y - c.y) > 1.15) continue;
      c.got = 0;
      this.score += c.worth;
      this.kit.sound('good');
    }
    if (this.left <= 0 || this.coins.every((c) => c.got >= 0)) this.result = this.score;
  }

  cells(): Cell[] {
    return [[this.kit.t('playTime'), clock(this.left), this.left < 10], [this.kit.t('playPoints'), String(this.score)]];
  }

  away(): boolean {
    return outside(this.kit, FIELD.coins, 26);
  }

  end(): void {}
}

const BALLOONS = [0xc4342c, 0xe0a72c, 0x2c62a8, 0x3c7a4b, 0x8a3f5c, 0xd96a2b] as const;

/** Pop the balloons with your head: some hang low, for others you have to jump. The gold ones are quick and count for three. */
export class BalloonPop implements SmallGame {
  result: number | null = null;
  private left = 45;
  private score = 0;
  private time = 0;
  private golden = 6;
  private readonly kit: Kit;
  private readonly rng = new Random((Math.random() * 1e9) | 0);
  private readonly balloons: Array<{ o: THREE.Group; vx: number; vz: number; y: number; worth: number; phase: number; life: number }> = [];
  private readonly bits: Array<{ o: THREE.Mesh; v: THREE.Vector3; t: number }> = [];

  constructor(kit: Kit) {
    this.kit = kit;
    for (let k = 0; k < 13; k++) this.add(false);
    kit.put(FIELD.balloons.x, G, FIELD.balloons.z - 6, 0);
  }

  private add(gold: boolean): void {
    const { rng } = this;
    const f = FIELD.balloons;
    const color = gold ? 0xe8b53a : rng.pick(BALLOONS);
    const o = new THREE.Group();
    const m = paint(color, { roughness: gold ? 0.25 : 0.32, metalness: gold ? 0.6 : 0 });
    mesh(o, new THREE.SphereGeometry(0.36, 22, 16).scale(1, 1.18, 1), m);
    mesh(o, new THREE.ConeGeometry(0.06, 0.09, 10), m, 0, -0.45, 0);
    mesh(o, new THREE.CylinderGeometry(0.006, 0.006, 0.7, 4), paint(0xe8e6e0), 0, -0.83, 0);
    const p = this.kit.player.renderPosition;
    let [x, z] = [0, 0];
    for (let tries = 0; tries < 12; tries++) {
      [x, z] = [f.x + rng.range(-f.hx, f.hx), f.z + rng.range(-f.hz, f.hz)];
      if (Math.hypot(p.x - x, p.z - z) > 5) break;
    }
    // Low ones you simply run through; for the others you jump, or jump twice.
    const y = G + (gold ? 2.6 : rng.pick([1.25, 1.35, 2.2, 2.5, 3.3]));
    o.position.set(x, y, z);
    this.kit.group.add(o);
    const [a, v] = [rng.range(0, 6.28), gold ? 3.4 : rng.range(0.3, 1.1)];
    this.balloons.push({ o, vx: Math.sin(a) * v, vz: Math.cos(a) * v, y, worth: gold ? 3 : 1, phase: rng.range(0, 6), life: gold ? 11 : 1e9 });
  }

  update(dt: number): void {
    this.time += dt;
    this.left -= dt;
    this.golden -= dt;
    const f = FIELD.balloons;
    const p = this.kit.player.renderPosition;
    if (this.golden <= 0) {
      this.golden = 9;
      this.add(true);
    }
    for (const b of [...this.balloons]) {
      const at = b.o.position;
      at.x += b.vx * dt;
      at.z += b.vz * dt;
      if (Math.abs(at.x - f.x) > f.hx) b.vx = -Math.sign(at.x - f.x) * Math.abs(b.vx);
      if (Math.abs(at.z - f.z) > f.hz) b.vz = -Math.sign(at.z - f.z) * Math.abs(b.vz);
      b.life -= dt;
      at.y = b.y + Math.sin(this.time * 1.4 + b.phase) * 0.12 + Math.max(0, -b.life) * 6;
      b.o.rotation.z = Math.sin(this.time * 1.1 + b.phase) * 0.1;
      if (b.life < -2) {
        this.drop(b);
        continue;
      }
      if (Math.hypot(p.x - at.x, p.z - at.z) > 0.85 || at.y - 0.45 > p.y + 0.85 || at.y + 0.4 < p.y - 0.6) continue;
      this.score += b.worth;
      this.kit.sound('good');
      this.burst(at, b.worth > 1 ? 0xe8b53a : (((b.o.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex()));
      this.drop(b);
      if (b.worth === 1) this.add(false);
    }
    for (const q of [...this.bits]) {
      q.t += dt;
      q.v.y -= 9 * dt;
      q.o.position.addScaledVector(q.v, dt);
      q.o.rotation.x += dt * 9;
      if (q.t < 0.8) continue;
      q.o.removeFromParent();
      q.o.geometry.dispose();
      this.bits.splice(this.bits.indexOf(q), 1);
    }
    if (this.left <= 0) this.result = this.score;
  }

  private drop(b: (typeof this.balloons)[number]): void {
    b.o.removeFromParent();
    b.o.traverse((n) => {
      if (n instanceof THREE.Mesh) n.geometry.dispose();
    });
    this.balloons.splice(this.balloons.indexOf(b), 1);
  }

  private burst(at: THREE.Vector3, color: number): void {
    const m = paint(color, { side: THREE.DoubleSide });
    for (let k = 0; k < 9; k++) {
      const o = mesh(this.kit.group, new THREE.PlaneGeometry(0.13, 0.09), m, at.x, at.y, at.z);
      const a = (k / 9) * Math.PI * 2;
      this.bits.push({ o, v: new THREE.Vector3(Math.sin(a) * 2.4, 1.5 + (k % 3), Math.cos(a) * 2.4), t: 0 });
    }
  }

  cells(): Cell[] {
    return [[this.kit.t('playTime'), clock(this.left), this.left < 10], [this.kit.t('playPoints'), String(this.score)]];
  }

  away(): boolean {
    return outside(this.kit, FIELD.balloons, 18);
  }

  end(): void {}
}

type Fruit = { o: THREE.Group; mark: THREE.Mesh; speed: number; worth: number; landed: number };

/** Fruit falls on the mown square; stand under it with the basket on your head. Leave the pine cones. */
export class FruitCatch implements SmallGame {
  result: number | null = null;
  private left = 45;
  private score = 0;
  private wait = 0.3;
  private readonly kit: Kit;
  private readonly rng = new Random((Math.random() * 1e9) | 0);
  private readonly fruit: Fruit[] = [];
  private readonly basket = new THREE.Group();
  private full = 0;

  constructor(kit: Kit) {
    this.kit = kit;
    const f = FIELD.fruit;
    // The square itself.
    const mat = paint(0xf2f2ee, { roughness: 0.9 });
    for (const s of [-1, 1]) {
      mesh(kit.group, new THREE.BoxGeometry(f.hx * 2 + 1, 0.03, 0.12), mat, f.x, G + 0.03, f.z + s * (f.hz + 0.5));
      mesh(kit.group, new THREE.BoxGeometry(0.12, 0.03, f.hz * 2 + 1), mat, f.x + s * (f.hx + 0.5), G + 0.03, f.z);
    }
    const straw = paint(0xc99a55, { roughness: 0.85, side: THREE.DoubleSide });
    mesh(this.basket, new THREE.CylinderGeometry(0.42, 0.3, 0.3, 20, 1, true), straw, 0, 0.15, 0);
    mesh(this.basket, new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20), straw, 0, 0.01, 0);
    mesh(this.basket, new THREE.TorusGeometry(0.42, 0.03, 8, 26).rotateX(Math.PI / 2), paint(0x8a6a2c), 0, 0.3, 0);
    kit.group.add(this.basket);
    kit.put(f.x, G, f.z, Math.PI);
  }

  private drop(): void {
    const { rng } = this;
    const f = FIELD.fruit;
    const o = new THREE.Group();
    const r = rng.next();
    const cone = r > 0.8;
    const gold = r < 0.09;
    if (cone) {
      const m = paint(0x6d4a33, { roughness: 0.9 });
      for (let k = 0; k < 5; k++) mesh(o, new THREE.ConeGeometry(0.2 - k * 0.03, 0.14, 9), m, 0, k * 0.09 - 0.18, 0);
    } else {
      const pear = !gold && r > 0.5;
      const m = paint(gold ? 0xe8b53a : pear ? 0xb6bf3e : 0xc4342c, { roughness: gold ? 0.25 : 0.4, metalness: gold ? 0.6 : 0 });
      mesh(o, new THREE.SphereGeometry(0.2, 18, 14), m);
      if (pear) mesh(o, new THREE.SphereGeometry(0.12, 14, 10), m, 0, 0.19, 0);
      mesh(o, new THREE.CylinderGeometry(0.014, 0.014, 0.12, 6), paint(0x5a3825), 0, pear ? 0.35 : 0.24, 0);
      mesh(o, new THREE.SphereGeometry(0.07, 8, 6).scale(1.5, 0.25, 0.8), paint(0x3c7a4b), 0.08, pear ? 0.36 : 0.26, 0);
    }
    // (Never further from the last one than you can run.)
    const p = this.kit.player.renderPosition;
    const reach = 6.5;
    const x = clamp(p.x + rng.range(-reach, reach), f.x - f.hx, f.x + f.hx);
    const z = clamp(p.z + rng.range(-reach, reach), f.z - f.hz, f.z + f.hz);
    o.position.set(x, G + 9.5, z);
    const mark = mesh(this.kit.group, new THREE.CircleGeometry(0.5, 26).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1d2023, transparent: true, opacity: 0, depthWrite: false }), x, G + 0.07, z);
    mark.castShadow = false;
    this.kit.group.add(o);
    this.fruit.push({ o, mark, speed: 4.2 + (1 - this.left / 45) * 2.6, worth: cone ? -2 : gold ? 3 : 1, landed: -1 });
  }

  update(dt: number): void {
    this.left -= dt;
    this.wait -= dt;
    if (this.wait <= 0 && this.left > 1.6) {
      this.wait = 0.95 - (1 - this.left / 45) * 0.38;
      this.drop();
    }
    const p = this.kit.player.renderPosition;
    const top = p.y + 0.95;
    for (const q of [...this.fruit]) {
      const at = q.o.position;
      if (q.landed >= 0) {
        q.landed += dt;
        if (q.landed > 0.7) this.take(q);
        continue;
      }
      at.y -= q.speed * dt;
      q.o.rotation.y += dt * 2;
      (q.mark.material as THREE.MeshBasicMaterial).opacity = clamp(1 - (at.y - G) / 9.5, 0.08, 0.5) * 0.8;
      if (at.y < top + 0.15 && at.y > top - 0.55 && Math.hypot(p.x - at.x, p.z - at.z) < 0.72) {
        this.score = Math.max(0, this.score + q.worth);
        this.kit.sound(q.worth > 0 ? 'good' : 'bad');
        if (q.worth > 0 && this.full < 7) {
          const a = this.full * 2.2;
          const piece = q.o.children[0] as THREE.Mesh;
          mesh(this.basket, piece.geometry.clone(), piece.material as THREE.Material, Math.sin(a) * 0.17, 0.17 + (this.full > 3 ? 0.12 : 0), Math.cos(a) * 0.17);
          this.full++;
        }
        this.take(q);
      } else if (at.y < G + 0.2) {
        at.y = G + 0.2;
        q.landed = 0;
        q.mark.visible = false;
      }
    }
    this.basket.position.set(p.x, top - 0.13, p.z);
    this.basket.rotation.y = this.kit.player.facing;
    if (this.left <= 0) this.result = this.score;
  }

  private take(q: Fruit): void {
    q.o.removeFromParent();
    q.mark.removeFromParent();
    q.mark.geometry.dispose();
    (q.mark.material as THREE.Material).dispose();
    this.fruit.splice(this.fruit.indexOf(q), 1);
  }

  cells(): Cell[] {
    return [[this.kit.t('playTime'), clock(this.left), this.left < 10], [this.kit.t('playPoints'), String(this.score)]];
  }

  away(): boolean {
    return outside(this.kit, FIELD.fruit, 22);
  }

  end(): void {}
}

const SHOTS = 5;

/** Five penalties. A ring slides over the goal: E once for left or right, once more for how high. */
export class Penalties implements SmallGame {
  readonly usesKey = true;
  result: number | null = null;
  private goals = 0;
  private shot = 0;
  private phase: 'side' | 'height' | 'run' | 'fly' | 'after' = 'side';
  private t = 0;
  private readonly aim = { x: 0, y: 1.1 };
  private in = false;
  private saved = false;
  private readonly kit: Kit;
  private readonly rng = new Random((Math.random() * 1e9) | 0);
  private readonly ball: THREE.Group;
  private readonly ring: THREE.Mesh;
  private readonly target;
  private readonly pitch: number;
  private keeper = 0;
  private dive = 0;

  constructor(kit: Kit) {
    this.kit = kit;
    const g = FIELD.goal;
    this.ball = new THREE.Group();
    mesh(this.ball, new THREE.SphereGeometry(0.16, 24, 18), paint(0xf4f4f0, { roughness: 0.45 }));
    const black = paint(0x22252a, { roughness: 0.5 });
    const ico = new THREE.IcosahedronGeometry(0.152, 0).getAttribute('position');
    const seen = new Set<string>();
    for (let i = 0; i < ico.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(ico, i);
      const id = v.toArray().map((n) => n.toFixed(2)).join();
      if (seen.has(id)) continue;
      seen.add(id);
      const patch = mesh(this.ball, new THREE.CircleGeometry(0.062, 5), black);
      patch.position.copy(v).normalize().multiplyScalar(0.1605);
      patch.lookAt(patch.position.clone().multiplyScalar(2));
    }
    kit.group.add(this.ball);
    this.ring = mesh(kit.group, new THREE.TorusGeometry(0.34, 0.05, 10, 36), new THREE.MeshBasicMaterial({ color: 0xe0a72c }));
    this.ring.castShadow = false;
    kit.cast.add({
      id: 'keeper', name: 'gameKeeper', emoji: '🧤', x: g.x, z: g.z - 0.5, y: G, facing: Math.PI, prompt: null, talk: null,
      look: looks({ skin: 0xc68642, top: 0x3c7a4b, bottom: 0x2a2d33, hair: 0x1d1512, longSleeves: true }),
    });
    this.target = {
      renderPosition: new THREE.Vector3(g.x, G + 0.9, g.spot), velocity: new THREE.Vector3(), facing: 0, collider: kit.player.collider,
      cameraDistance: 7.6 - kit.cameraRig.distance, cameraHeight: 0.6, cameraThirdPersonOnly: true,
    };
    this.pitch = kit.cameraRig.pitch;
    kit.put(g.x - 1.1, G, g.spot - 2.6, 0.3);
    kit.cameraRig.setTarget(this.target, true);
    kit.cameraRig.pitch = 0.16;
    this.ready();
  }

  private ready(): void {
    const g = FIELD.goal;
    this.phase = 'side';
    this.t = this.rng.range(0, 4);
    this.aim.y = 1.1;
    this.dive = 0;
    this.saved = this.in = false;
    this.ball.position.set(g.x, G + 0.16, g.spot);
    this.ring.visible = true;
    if (this.shot > 0) this.kit.put(g.x - 1.1, G, g.spot - 2.6, 0.3);
    this.kit.cameraRig.setTarget(this.target, false);
    this.kit.cameraRig.yaw = Math.PI;
  }

  hold(input: InputSnapshot): void {
    input.moveX = input.moveY = 0;
    input.jumpPressed = input.jumpHeld = false;
    input.lookX = input.lookY = input.zoom = 0;
  }

  update(dt: number): void {
    const { kit } = this;
    const g = FIELD.goal;
    this.t += dt;
    const pace = 1 + this.shot * 0.16;
    // Over the edges on purpose: you can miss.
    if (this.phase === 'side') this.aim.x = Math.sin(this.t * 1.9 * pace) * (g.half + 0.5);
    if (this.phase === 'height') this.aim.y = 1.5 - Math.cos(this.t * 2.4 * pace) * 1.25;
    this.ring.position.set(g.x + this.aim.x, G + this.aim.y, g.z - 0.1);
    const pressed = kit.engine.input.snapshot.interactPressed && kit.engine.prompts.isTop('game');
    kit.engine.prompts.set('game', this.phase === 'side' ? kit.t('penaltySide') : this.phase === 'height' ? kit.t('penaltyHeight') : null, 'hand');
    if (this.phase === 'side' && pressed) {
      this.phase = 'height';
      this.t = 0;
      kit.sound('tick');
    } else if (this.phase === 'height' && pressed) {
      this.phase = 'run';
      this.t = 0;
      kit.sound('tick');
      kit.player.walkTo(g.x - 0.15, g.spot - 0.35, 0.7);
      // The keeper guesses; often enough the right way.
      const right = this.rng.chance(0.42);
      const corner = Math.sign(this.aim.x || 1) * (right ? 1 : -1);
      this.keeper = Math.abs(this.aim.x) < 0.9 ? (this.rng.chance(0.5) ? 0 : corner * 1.6) : corner * this.rng.range(1.5, 2.3);
    } else if (this.phase === 'run' && this.t > 0.5) {
      this.phase = 'fly';
      this.t = 0;
      this.ring.visible = false;
      kit.engine.events.emit('ball:bounce', { x: this.ball.position.x, y: this.ball.position.y, z: this.ball.position.z, speed: 9 });
    }
    if (this.phase === 'fly' || this.phase === 'after') this.fly(dt);
    this.keep(dt);
  }

  private fly(dt: number): void {
    const { kit, aim } = this;
    const g = FIELD.goal;
    const at = this.ball.position;
    if (this.phase === 'fly') {
      const u = Math.min(1, this.t / 0.55);
      at.set(g.x + aim.x * u, G + 0.16 + (aim.y - 0.16) * u + Math.sin(u * Math.PI) * 0.25, g.spot + (g.z - 0.25 - g.spot) * u);
      this.ball.rotation.x += dt * 16;
      if (u < 1) return;
      const inside = Math.abs(aim.x) < g.half - 0.12 && aim.y < g.height - 0.12;
      this.saved = inside && Math.abs(aim.x - this.keeper) < 0.85 && aim.y < 1.95;
      this.in = inside && !this.saved;
      this.phase = 'after';
      this.t = 0;
      this.shot++;
      if (this.in) this.goals++;
      kit.sound(this.in ? 'good' : 'bad');
      kit.shout(kit.t(this.in ? 'penaltyGoal' : this.saved ? 'penaltySaved' : 'penaltyMissed'));
      if (this.in) kit.player.cheer();
      return;
    }
    // In the net, back off the keeper, or a long way over.
    const s = this.saved ? -5 : this.in ? 2.2 * Math.max(0, 1 - this.t * 2) : 9;
    at.z += s * dt;
    if (!this.in && !this.saved && aim.y > g.height) at.y += (3 - this.t * 9) * dt;
    else at.y += -this.t * 9 * dt;
    at.y = Math.max(G + 0.16, at.y);
    this.ball.rotation.x += (dt * s) / 0.16;
    if (this.t < 1.5) return;
    if (this.shot >= SHOTS) this.result = this.goals;
    else this.ready();
  }

  private keep(dt: number): void {
    const a = this.kit.cast.get('keeper');
    if (!a) return;
    const flying = this.phase === 'fly' || (this.phase === 'after' && this.t < 0.5);
    this.dive += ((flying ? 1 : 0) - this.dive) * dampFactor(flying ? 11 : 4, dt);
    const idle = this.phase === 'side' || this.phase === 'height' ? Math.sin(this.t * 2.2) * 0.5 : 0;
    a.person.pos.x = FIELD.goal.x + this.keeper * this.dive + idle * (1 - this.dive);
    a.role.y = G + Math.sin(Math.min(1, this.dive) * Math.PI) * 0.45;
    if (flying) a.person.waveTimer = 0.3;
  }

  cells(): Cell[] {
    return [[this.kit.t('penaltyShot'), `${Math.min(SHOTS, this.shot + 1)} / ${SHOTS}`], [this.kit.t('penaltyGoals'), String(this.goals)]];
  }

  away(): boolean {
    return Math.hypot(this.kit.player.renderPosition.x - FIELD.goal.x, this.kit.player.renderPosition.z - FIELD.goal.spot) > 30;
  }

  end(): void {
    const { kit } = this;
    kit.engine.prompts.set('game', null);
    kit.cast.remove('keeper');
    kit.player.halt();
    kit.cameraRig.setTarget(kit.player, true);
    kit.cameraRig.pitch = this.pitch;
  }
}
