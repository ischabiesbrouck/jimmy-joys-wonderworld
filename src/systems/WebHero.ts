import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS } from '../config/city';
import { PLAYER, WEB } from '../config/gameplay';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import { buildCat } from '../entities/emergency/IncidentProps';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { el, sideNotices } from '../ui/dom';
import { icon } from '../ui/icons';
import type { MapGoal } from '../ui/map/MapGoals';
import { WEB_SHRINE } from '../world/city/Landmarks';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Emergencies } from './Emergencies';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
type Trick = 'flip' | 'backflip' | 'spin' | 'superman';
const TRICKS: Record<Trick, { name: StringKey; points: number; time: number }> = {
  flip: { name: 'trickFlip', points: 100, time: 0.5 },
  backflip: { name: 'trickBackflip', points: 125, time: 0.5 },
  spin: { name: 'trickSpin', points: 150, time: 0.6 },
  superman: { name: 'trickSuperman', points: 80, time: 0.9 },
};
/** Every this many trick points: a few coins. */
const COIN_STEP = 500;

/** A rescue the web hero can do: a balloon floating off, or a kitten stuck on a roof. */
interface Rescue {
  kind: 'balloon' | 'kitten';
  owner: Pedestrian;
  thing: THREE.Object3D;
  beam: THREE.Mesh | null;
  carried: boolean;
  timer: number;
  done: boolean;
  next: number;
}

/**
 * Web powers! Touch the giant web shrine in the city park and you get web
 * shooters on your wrists (U switches them on and off). Hold X (or the 🕸️
 * button) to shoot a line at the nearest building ahead and above (in the
 * open, it catches the sky, comic-style) and swing; let go to fly on, shoot
 * again before you land to keep going. Space + X reels you up the line.
 *
 * In the air, Z does a trick (no direction: a somersault; ← → a pirouette;
 * ↓ a backflip; ↑ a superhero dive). Tricks in a row multiply (×2, ×3…);
 * landing banks the points, and every 500 points pays a few coins.
 *
 * Heroes help: web a running thief to a stop, lower a cat out of its tree
 * to its child, smother a bin fire in web, catch a balloon that's floating
 * away or fetch a kitten off a roof and bring them back. People look up as
 * you swing by, gasp "Ooooh!", clap, point, wave and take photos.
 */
export class WebHero implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly emergencies: Emergencies;
  private readonly cameraRig: CameraRig;
  private owned = false;
  private on = false;
  private points = 0;
  private bestCombo = 0;
  private coinsPaid = 0;
  // The web line and its sticky splat, and short "zip" lines at thieves and fires.
  private readonly line: THREE.Mesh;
  private readonly splat: THREE.Sprite;
  private readonly zips: Array<{ mesh: THREE.Mesh; to: THREE.Vector3; life: number }> = [];
  private readonly lineGeometry = new THREE.CylinderGeometry(0.028, 0.028, 1, 6).translate(0, 0.5, 0);
  private readonly lineMaterial = new THREE.MeshBasicMaterial({ color: 0xf6f8ff });
  private readonly shooters: THREE.Object3D[] = [];
  private readonly shooterMaterial = new THREE.MeshStandardMaterial({ color: 0xc8323a, roughness: 0.4, metalness: 0.3 });
  private readonly nozzleMaterial = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.2, metalness: 0.9 });
  // Tricks and score.
  private combo: Array<{ name: string; points: number }> = [];
  private trickLock = 0;
  private wasAirborne = false;
  private flyTimer = 0;
  private swingStart = 0;
  private readonly chip: HTMLDivElement;
  private chipPoints = -1;
  private readonly pop: HTMLDivElement;
  private popTimer = 0;
  // The shrine in the park.
  private readonly shrine: THREE.Vector3;
  private readonly shrineGlow: THREE.Mesh;
  private shown: string | null = null;
  // Rescues.
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(2);
  private readonly bubbles = new SpeechBubbles();
  private rescue: Rescue | null = null;
  private rescueTimer = 45;
  private readonly rng = new Random(0x5b1d);
  private time = 0;
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly hand = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  constructor(engine: Engine, world: WorldGenerator, player: Player, emergencies: Emergencies, cameraRig: CameraRig) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.emergencies = emergencies;
    this.cameraRig = cameraRig;
    const [i, j] = LANDMARK_BLOCKS.park;
    this.shrine = new THREE.Vector3(i * CITY.pitch + WEB_SHRINE.dx, CITY.groundY, j * CITY.pitch + WEB_SHRINE.dz);
    this.line = new THREE.Mesh(this.lineGeometry, this.lineMaterial);
    this.line.visible = false;
    this.line.frustumCulled = false;
    this.splat = new THREE.Sprite(new THREE.SpriteMaterial({ map: webTexture(), transparent: true, depthWrite: false }));
    this.splat.scale.setScalar(1.6);
    this.splat.visible = false;
    // A soft shimmer on the shrine until you've found your powers.
    this.shrineGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(2.8, 2.8, 5, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.shrineGlow.position.set(this.shrine.x, this.shrine.y + 2.5, this.shrine.z);
    this.group.name = 'WebHero';
    this.group.add(this.line, this.splat, this.shrineGlow, this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    // Web shooters on both wrists (shown while the powers are on).
    for (const name of ['elbowL', 'elbowR']) {
      const forearm = player.mesh.getObjectByName(name);
      if (!forearm) continue;
      const g = new THREE.Group();
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.07, 12), this.shooterMaterial);
      const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.03), this.nozzleMaterial);
      nozzle.position.set(0, 0, 0.065);
      g.add(cuff, nozzle);
      g.position.set(0, -0.19, 0);
      g.visible = false;
      forearm.add(g);
      this.shooters.push(g);
    }
    this.chip = el('div', 'hero-chip', sideNotices(engine.uiRoot));
    this.chip.hidden = true;
    this.pop = el('div', 'hero-pop', engine.uiRoot);
    this.pop.hidden = true;
    this.bubbles.onSay = (id, text) => {
      const o = this.rescue?.owner;
      if (o && o.id === id) engine.events.emit('npc:say', { x: o.pos.x, y: o.pos.y + 1.5 * o.look.scale, z: o.pos.z, kid: o.look.scale < 0.8, text, id });
    };
  }

  /** For the maps: a balloon or kitten to rescue, then who it belongs to. */
  goals(): MapGoal[] {
    const r = this.rescue;
    if (!r || r.done) return [];
    const emoji = r.kind === 'balloon' ? '🎈' : '🐱';
    if (r.carried) return [{ x: r.owner.pos.x, z: r.owner.pos.z, kind: 'task', emoji }];
    return [{ x: r.thing.position.x, z: r.thing.position.z, kind: 'help', emoji }];
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ owned: this.owned, on: this.on, points: this.points, best: this.bestCombo, paid: this.coinsPaid }),
      apply: (data) => {
        const d = data as { owned?: unknown; on?: unknown; points?: unknown; best?: unknown; paid?: unknown } | null;
        if (!d) return;
        this.owned = d.owned === true;
        this.points = typeof d.points === 'number' ? d.points : 0;
        this.bestCombo = typeof d.best === 'number' ? d.best : 0;
        this.coinsPaid = typeof d.paid === 'number' ? d.paid : Math.floor(this.points / COIN_STEP);
        this.setOn(this.owned && d.on !== false, false);
      },
    };
  }

  // ---- CrowdContext (the people you rescue things for) ---------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    p.state = this.rescue?.done ? 'enter' : 'wait';
    p.timer = 1e9;
    if (p.state === 'enter') p.target = { kind: 'door', x: p.pos.x, y: p.pos.y, z: p.pos.z, facing: p.heading };
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    this.arrive(p);
  }

  // ---- per frame -------------------------------------------------------------------------------

  update(dt: number): void {
    this.updatePop(dt);
    if (dt <= 0) return;
    this.time += dt;
    const input = this.engine.input.snapshot;
    const player = this.player;
    // The shrine: touch it to get your powers.
    this.shrineGlow.visible = !this.owned;
    (this.shrineGlow.material as THREE.MeshBasicMaterial).opacity = 0.1 + Math.sin(this.time * 2) * 0.06;
    const p = player.renderPosition;
    const nearShrine = !player.indoors && Math.hypot(p.x - this.shrine.x, p.z - (this.shrine.z + 3.2)) < 2.6 && Math.abs(p.y - CENTER_OFFSET - this.shrine.y) < 2;
    this.prompt(nearShrine && !this.owned ? this.engine.i18n.t('heroTouch') : null);
    if (nearShrine && !this.owned && input.interactPressed && this.engine.prompts.isTop('quest')) this.gainPowers();
    if (input.heroPressed && player.quiet) player.remindQuiet();
    else if (input.heroPressed && this.owned && this.engine.states.is('playing')) this.setOn(!this.on, true);
    for (const s of this.shooters) s.visible = this.on && !player.quiet;

    const canWeb = this.on && !player.driving && !player.indoors && !player.actions.riding && !player.busy && this.engine.states.is('playing');
    if (!canWeb && player.swinging) player.endSwing();
    if (canWeb) {
      if (input.webPressed) this.shoot();
      if (player.swinging) {
        if (!input.webHeld) this.letGo();
        else if (input.jumpHeld) player.reelIn(dt);
      }
      this.tricks(dt, input);
    }
    this.drawLine();
    this.updateZips(dt);
    this.reactions(dt);
    this.updateRescue(dt);
    this.chip.hidden = !this.on || player.quiet;
    if (this.on && this.chipPoints !== this.points) {
      this.chipPoints = this.points;
      this.chip.innerHTML = `${icon('web')}${this.points}`;
    }
  }

  dispose(): void {
    this.endRescue();
    this.group.removeFromParent();
    for (const z of this.zips) z.mesh.removeFromParent();
    for (const s of this.shooters) s.removeFromParent();
    this.lineGeometry.dispose();
    this.lineMaterial.dispose();
    this.shooterMaterial.dispose();
    this.nozzleMaterial.dispose();
    this.renderer.dispose();
    this.bubbles.dispose();
    this.chip.remove();
    this.pop.remove();
  }

  // ---- powers -----------------------------------------------------------------------------------

  private gainPowers(): void {
    this.owned = true;
    this.setOn(true, false);
    this.engine.events.emit('npc:gift', { x: this.shrine.x, y: this.shrine.y + 2.5, z: this.shrine.z });
    this.engine.events.emit('secret:found', { position: { x: this.shrine.x, y: this.shrine.y, z: this.shrine.z } });
    this.engine.events.emit('ui:toast', { icon: 'jump', text: 'heroGot' });
    this.showPop('🕸️', this.engine.i18n.t('heroGotTitle'));
  }

  private setOn(on: boolean, toast: boolean): void {
    this.on = on && this.owned;
    for (const s of this.shooters) s.visible = this.on;
    if (!this.on && this.player.swinging) this.player.endSwing();
    if (toast) this.engine.events.emit('ui:toast', { icon: 'jump', text: this.on ? 'heroOn' : 'heroOff' });
    this.engine.events.emit('hero:powers', { on: this.on });
  }

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('quest', text, 'jump');
  }

  /** Where you're looking (horizontal heading, 0 = +Z). */
  private get heading(): number {
    return this.cameraRig.yaw + Math.PI;
  }

  // ---- shooting webs ------------------------------------------------------------------------------

  /** X: help with something right ahead (thief, cat, fire, a rescue), or swing. */
  private shoot(): void {
    const player = this.player;
    const p = player.renderPosition;
    const h = this.heading;
    // Something to help with in the direction you're looking?
    for (const t of this.emergencies.heroTargets(p, 28)) {
      const dx = t.pos.x - p.x;
      const dz = t.pos.z - p.z;
      const ahead = Math.cos(Math.atan2(dx, dz) - h);
      const close = Math.hypot(dx, dz) < (t.kind === 'thief' ? 28 : 12);
      if (ahead > 0.75 && close && this.emergencies.heroHelp(t.ref)) {
        this.zip(t.pos, t.kind === 'cat' ? 0.9 : 1.6);
        this.award(t.kind === 'thief' ? 'heroThiefDone' : t.kind === 'cat' ? 'heroCatDone' : 'heroFireDone', 250);
        this.engine.events.emit('money:reward', { amount: 5, reason: 'moneyHeroHelp' });
        this.engine.events.emit('hero:rescue', { kind: t.kind });
        return;
      }
    }
    // Swing: find something to fasten the line to, ahead and above.
    const origin = this.tmp.copy(p).setY(p.y + 0.6);
    let best: { point: THREE.Vector3; score: number } | null = null;
    const dir = new THREE.Vector3();
    for (const e of [0.95, 1.15, 0.75, 1.35]) {
      for (const off of [0, 0.35, -0.35, 0.7, -0.7]) {
        const a = h + off;
        dir.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
        const hit = this.engine.physics.raycast(origin, dir, WEB.range, player.collider);
        if (!hit || hit.point.y < origin.y + 3) continue;
        const score = Math.abs(hit.distance - WEB.preferred) + Math.abs(off) * 8 + Math.abs(e - 0.95) * 6;
        if (!best || score < best.score) best = { point: hit.point.clone(), score };
      }
    }
    const sky = !best;
    const anchor = best ? best.point : origin.clone().add(dir.set(Math.sin(h) * Math.cos(0.95), Math.sin(0.95), Math.cos(h) * Math.cos(0.95)).multiplyScalar(WEB.skyReach));
    const length = anchor.distanceTo(p) * 0.92;
    player.startSwing(anchor, length);
    this.swingStart = this.time;
    this.splat.visible = !sky;
    this.splat.position.copy(anchor);
    this.engine.events.emit('hero:web', { x: anchor.x, y: anchor.y, z: anchor.z, on: true });
  }

  /** Let go of the line: a fast swing counts as a move in your combo. */
  private letGo(): void {
    const v = this.player.velocity;
    const speed = Math.hypot(v.x, v.y, v.z);
    this.player.endSwing();
    this.splat.visible = false;
    if (speed > 12 && this.time - this.swingStart > 0.6) this.addTrick(this.engine.i18n.t('trickSwing'), Math.round(speed * 2));
  }

  /** A short web shot at something (a thief, a cat, a fire). */
  private zip(to: THREE.Vector3, blob: number): void {
    const mesh = new THREE.Mesh(this.lineGeometry, this.lineMaterial);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.zips.push({ mesh, to: to.clone(), life: 0.6 });
    // A web blob stuck on the target for a little while.
    const s = new THREE.Sprite(this.splat.material);
    s.position.copy(to);
    s.scale.setScalar(blob);
    this.group.add(s);
    this.zips.push({ mesh: s as unknown as THREE.Mesh, to: to.clone(), life: 4 });
    this.engine.events.emit('hero:web', { x: to.x, y: to.y, z: to.z, on: true });
  }

  private handPosition(out: THREE.Vector3): THREE.Vector3 {
    this.player.mesh.updateMatrixWorld(true);
    return this.player.hand.getWorldPosition(out);
  }

  private drawLine(): void {
    const anchor = this.player.swingAnchor;
    this.line.visible = anchor !== null;
    if (!anchor) {
      this.splat.visible = false;
      return;
    }
    const from = this.handPosition(this.hand);
    const d = this.tmp.copy(anchor).sub(from);
    const len = d.length();
    this.line.position.copy(from);
    this.line.scale.set(1, len, 1);
    this.line.quaternion.setFromUnitVectors(this.up, d.normalize());
  }

  private updateZips(dt: number): void {
    const from = this.handPosition(this.hand);
    for (let i = this.zips.length - 1; i >= 0; i--) {
      const z = this.zips[i];
      if (!z) continue;
      z.life -= dt;
      if ((z.mesh as unknown as THREE.Sprite).isSprite) {
        if (z.life <= 0) {
          z.mesh.removeFromParent();
          this.zips.splice(i, 1);
        }
        continue;
      }
      const d = this.tmp.copy(z.to).sub(from);
      z.mesh.position.copy(from);
      z.mesh.scale.set(1, d.length() * Math.min(1, (0.6 - z.life) / 0.12 + 0.01), 1);
      z.mesh.quaternion.setFromUnitVectors(this.up, d.normalize());
      if (z.life <= 0) {
        z.mesh.removeFromParent();
        this.zips.splice(i, 1);
      }
    }
  }

  // ---- tricks and points ------------------------------------------------------------------------

  private tricks(dt: number, input: { trickPressed: boolean; moveX: number; moveY: number }): void {
    const player = this.player;
    this.trickLock = Math.max(0, this.trickLock - dt);
    const airborne = !player.landed;
    if (input.trickPressed && airborne && this.trickLock <= 0) {
      const kind: Trick = Math.abs(input.moveX) > 0.5 ? 'spin' : input.moveY < -0.5 ? 'backflip' : input.moveY > 0.5 ? 'superman' : 'flip';
      if (player.trick(kind)) {
        const def = TRICKS[kind];
        this.trickLock = def.time;
        this.addTrick(this.engine.i18n.t(def.name), def.points);
      }
    }
    // Landing banks the combo.
    if (this.wasAirborne && !airborne && this.combo.length > 0) {
      const sum = this.combo.reduce((s, c) => s + c.points, 0);
      const mult = this.combo.length;
      const total = sum * mult;
      this.points += total;
      this.bestCombo = Math.max(this.bestCombo, total);
      this.showPop('🕸️', `+${total}${mult > 1 ? ` (×${mult})` : ''}`);
      this.engine.events.emit('hero:land', { points: total, combo: mult });
      this.combo = [];
      this.payCoins();
    }
    this.wasAirborne = airborne;
  }

  private addTrick(name: string, points: number): void {
    this.combo.push({ name, points });
    const mult = this.combo.length;
    this.showPop('⭐', `${name} +${points}${mult > 1 ? ` ×${mult}` : ''}`);
    this.engine.events.emit('hero:trick', { name, points });
  }

  /** Points for good deeds go straight onto your score. */
  private award(text: StringKey, points: number): void {
    this.points += points;
    this.showPop('🦸', `${this.engine.i18n.t(text)} +${points}`);
    this.payCoins();
  }

  /** Every 500 points: 5 coins. */
  private payCoins(): void {
    const due = Math.floor(this.points / COIN_STEP);
    if (due > this.coinsPaid) {
      this.engine.events.emit('money:reward', { amount: (due - this.coinsPaid) * 5, reason: 'moneyHeroTricks' });
      this.coinsPaid = due;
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

  // ---- people look up ----------------------------------------------------------------------------

  private reactions(dt: number): void {
    this.flyTimer -= dt;
    if (this.flyTimer > 0) return;
    this.flyTimer = 0.4;
    const player = this.player;
    const v = player.velocity;
    const speed = Math.hypot(v.x, v.y, v.z);
    if (!this.on || player.landed || player.indoors) return;
    if (!player.swinging && speed < 7) return;
    const p = player.renderPosition;
    this.engine.events.emit('hero:fly', { position: { x: p.x, y: p.y - CENTER_OFFSET, z: p.z }, speed });
  }

  // ---- rescues: a balloon floating off, a kitten on a roof ---------------------------------------

  private updateRescue(dt: number): void {
    const p = this.player.renderPosition;
    const r = this.rescue;
    if (!r) {
      this.renderer.begin();
      this.renderer.commit();
      if (!this.on || this.player.indoors) return;
      this.rescueTimer -= dt;
      if (this.rescueTimer <= 0 && this.world.map.layout.siteAt(p.x, p.z) >= 0) {
        this.rescueTimer = 15;
        if (this.rng.chance(0.5) ? this.startBalloon() : this.startKitten()) this.rescueTimer = 0;
      }
      return;
    }
    const owner = r.owner;
    owner.update(dt, this);
    const dOwner = Math.hypot(p.x - owner.pos.x, p.z - owner.pos.z);
    owner.lookAt = dOwner < 30 ? { x: p.x, z: p.z } : null;
    r.timer += dt;
    r.next -= dt;
    if (dOwner > 300 || this.player.indoors || (r.done && (owner.gone || r.timer > 14))) {
      this.endRescue();
      this.rescueTimer = this.rng.range(70, 130);
      return;
    }
    const hand = this.handPosition(this.hand);
    if (!r.done && !r.carried) {
      if (r.kind === 'balloon') {
        // Up and away, drifting with the wind.
        r.thing.position.y += dt * 1.1;
        r.thing.position.x += Math.sin(this.time * 0.3) * dt * 0.6;
        r.thing.rotation.z = Math.sin(this.time * 1.4) * 0.15;
        if (r.thing.position.y > owner.pos.y + 75) {
          this.bubbles.say(owner.id, '😢', 3);
          r.done = true;
          r.timer = 10;
        }
      } else if (r.next <= 0) {
        this.engine.events.emit('emergency:meow', { x: r.thing.position.x, y: r.thing.position.y, z: r.thing.position.z });
      }
      if (r.next <= 0) {
        r.next = this.rng.range(3, 5);
        this.bubbles.say(owner.id, r.kind === 'balloon' ? this.rng.pick(['😢🎈', '🎈⬆️😭', '😭']) : this.rng.pick(['😿⬆️', '🐱❓😢', '😢']), 2.5);
      }
      if (r.beam) (r.beam.material as THREE.MeshBasicMaterial).opacity = 0.14 + Math.sin(this.time * 3) * 0.06;
      // Grab it!
      if (r.thing.position.distanceTo(hand) < 2.2 || r.thing.position.distanceTo(p) < 2) {
        r.carried = true;
        r.beam?.removeFromParent();
        this.engine.events.emit('ui:toast', { icon: 'hand', text: r.kind === 'balloon' ? 'heroGotBalloon' : 'heroGotKitten' });
      }
    }
    if (r.carried && !r.done) {
      // Hold it up in your hand (the balloon floats above it on its string).
      r.thing.position.copy(hand).add(this.tmp.set(0, r.kind === 'balloon' ? 1.3 : 0.05, 0));
      if (dOwner < 2.8 && Math.abs(p.y - CENTER_OFFSET - owner.pos.y) < 2) {
        r.done = true;
        r.carried = false;
        r.timer = 0;
        r.thing.position.set(owner.pos.x, owner.pos.y + (r.kind === 'balloon' ? 2.2 : 0.9), owner.pos.z);
        owner.face = { x: p.x, z: p.z };
        owner.waveTimer = 2;
        owner.danceTimer = 3;
        this.bubbles.say(owner.id, r.kind === 'balloon' ? '🎈😍' : '😻❤️', 3);
        this.engine.events.emit('npc:gift', { x: owner.pos.x, y: owner.pos.y + 1.4, z: owner.pos.z });
        this.award(r.kind === 'balloon' ? 'heroBalloonDone' : 'heroKittenDone', 300);
        this.engine.events.emit('money:reward', { amount: 5, reason: 'moneyHeroHelp' });
        this.engine.events.emit('hero:rescue', { kind: r.kind });
      }
    }
    if (r.done && r.timer > 4 && owner.state !== 'enter' && owner.state !== 'walk') {
      const away = { x: owner.pos.x + Math.sin(owner.heading + Math.PI) * 10, z: owner.pos.z + Math.cos(owner.heading + Math.PI) * 10 };
      owner.setRoute([{ x: away.x, z: away.z, crossing: false }], { kind: 'look', x: away.x, y: owner.pos.y, z: away.z, facing: owner.heading });
    }
    if (r.done && r.kind === 'balloon') r.thing.position.set(owner.pos.x, owner.pos.y + 2.2, owner.pos.z);
    if (r.done && r.kind === 'kitten') r.thing.position.set(owner.pos.x + 0.3, owner.pos.y + 0.75, owner.pos.z);
    this.renderer.begin();
    this.renderer.add(owner.pos, owner.heading, owner.look, owner.pose);
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => (id === owner.id ? (this.renderer.headTop(owner.pos, owner.look, owner.pose.sit, out), true) : false));
  }

  /** Is (x, z) open sidewalk or grass to stand on? */
  private clear(x: number, z: number): boolean {
    const y = this.groundY(x, z);
    const city = this.world.city;
    if (y < this.world.waterLevel + 0.2 || this.world.isRoad(x, z)) return false;
    return !city.isInsideSolid(x, y + 0.3, z) && !city.isInsideSolid(x, y + 1.2, z);
  }

  private person(x: number, z: number, kid: boolean): Pedestrian {
    let look = randomLook(this.rng);
    for (let i = 0; i < 12 && (look.scale < 0.8) !== kid; i++) look = randomLook(this.rng);
    const p = new Pedestrian(72001, look, kid ? 1.1 : 1.3);
    p.pos.set(x, this.groundY(x, z), z);
    p.heading = this.rng.range(0, Math.PI * 2);
    p.state = 'wait';
    p.timer = 1e9;
    p.appear = 0;
    p.target = { kind: 'look', x, y: p.pos.y, z, facing: p.heading };
    return p;
  }

  private startBalloon(): boolean {
    const me = this.player.renderPosition;
    const spots = this.world.city.poisNear(me.x, me.z, 90).filter((q) => (q.kind === 'park' || q.kind === 'look' || q.kind === 'busstop') && Math.hypot(q.x - me.x, q.z - me.z) > 25);
    const spot = spots.length ? this.rng.pick(spots) : null;
    if (!spot || !this.clear(spot.x, spot.z)) return false;
    const owner = this.person(spot.x, spot.z, true);
    const balloon = new THREE.Group();
    const color = this.rng.pick([0xff5a4f, 0xffd23f, 0x3fa7ff, 0xff7eb6]);
    balloon.add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12).scale(1, 1.2, 1), new THREE.MeshStandardMaterial({ color, roughness: 0.3 })));
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.2, 4), new THREE.MeshStandardMaterial({ color: 0xf4f4f0 }));
    string.position.y = -1;
    balloon.add(string);
    balloon.position.set(owner.pos.x, owner.pos.y + 2.4, owner.pos.z);
    this.group.add(balloon);
    this.rescue = { kind: 'balloon', owner, thing: balloon, beam: null, carried: false, timer: 0, done: false, next: 0.5 };
    this.engine.events.emit('ui:toast', { icon: 'help', text: 'heroBalloon' });
    return true;
  }

  private startKitten(): boolean {
    const me = this.player.renderPosition;
    const down = new THREE.Vector3(0, -1, 0);
    for (let k = 0; k < 14; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(30, 80);
      const x = me.x + Math.sin(a) * r;
      const z = me.z + Math.cos(a) * r;
      const hit = this.engine.physics.raycast(new THREE.Vector3(x, 160, z), down, 200, this.player.collider);
      if (!hit || hit.point.y < CITY.groundY + 9 || hit.point.y > CITY.groundY + 70) continue;
      // Someone on the sidewalk nearby, looking up at it.
      let owner: Pedestrian | null = null;
      for (let s = 0; s < 16 && !owner; s++) {
        const b = (s / 16) * Math.PI * 2;
        for (const rr of [12, 18, 24]) {
          const ox = x + Math.sin(b) * rr;
          const oz = z + Math.cos(b) * rr;
          if (this.clear(ox, oz)) {
            owner = this.person(ox, oz, this.rng.chance(0.5));
            break;
          }
        }
      }
      if (!owner) continue;
      const kitten = buildCat(this.engine.assets);
      kitten.position.set(x, hit.point.y + 0.05, z);
      kitten.scale.setScalar(1.2);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.7, 8, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.set(x, hit.point.y + 4, z);
      this.group.add(kitten, beam);
      this.rescue = { kind: 'kitten', owner, thing: kitten, beam, carried: false, timer: 0, done: false, next: 0.5 };
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'heroKitten' });
      return true;
    }
    return false;
  }

  private endRescue(): void {
    const r = this.rescue;
    if (!r) return;
    r.thing.removeFromParent();
    r.thing.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && r.kind === 'balloon') {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    if (r.beam) {
      r.beam.removeFromParent();
      r.beam.geometry.dispose();
      (r.beam.material as THREE.Material).dispose();
    }
    this.bubbles.release(r.owner.id);
    this.rescue = null;
  }
}

/** A round little web (for where a line sticks). */
function webTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.strokeStyle = 'rgba(250,252,255,0.95)';
  ctx.lineWidth = 3;
  const cx = 64;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cx);
    ctx.lineTo(cx + Math.cos(a) * 58, cx + Math.sin(a) * 58);
    ctx.stroke();
  }
  ctx.lineWidth = 2;
  for (let r = 14; r < 60; r += 13) {
    ctx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const y = cx + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
