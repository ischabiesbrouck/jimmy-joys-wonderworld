import * as THREE from 'three';
import { CAR_MODELS, type CarModelId, DEALER_COLORS, DELIVERY_TIME } from '../config/dealer';
import type { JobId } from '../config/jobs';
import type { AudioEngine } from '../audio/AudioEngine';
import type { Engine, GameSystem } from '../core/Engine';
import type { SaveProvider } from '../core/SaveSystem';
import type { Player } from '../entities/Player';
import { buildDealerCar, type VehicleManager } from '../entities/vehicles/VehicleManager';
import { phonePaint } from '../render/PhoneModel';
import { PhoneStage } from '../render/PhoneStage';
import { type Contact, PhonePanel, type Service } from '../ui/PhonePanel';
import { settingsRows } from '../ui/SettingsRows';
import type { Buddy } from './Buddy';
import type { Emergencies } from './Emergencies';
import type { Jobs } from './Jobs';
import type { Minigames } from './Minigames';
import type { Story } from './Story';
import type { Money } from './Money';
import type { Quests } from './Quests';
import type { WorldGenerator } from '../world/WorldGenerator';
import { type Atmosphere, WEATHER_ICON, WEATHER_TEXT } from './Atmosphere';
import type { Traffic } from './Traffic';

/** How long the car takes to float down under its balloons (s), and from how high. */
const DROP_TIME = 3.5;
const DROP_HEIGHT = 28;
/** What roadside help costs (coins). */
const MECHANIC_PRICE = 15;
const BALLOON_COLORS =[0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f, 0xff7eb6, 0xb07bff];

interface Order {
  model: CarModelId;
  color: number;
  /** Seconds until the drop starts. */
  wait: number;
  /** Seconds into the drop (-1 while waiting). */
  drop: number;
  feet: THREE.Vector3;
  facing: number;
  visual: THREE.Group | null;
  balloons: THREE.Group | null;
}

interface FloatAway {
  group: THREE.Group;
  life: number;
}

/**
 * The explorer's phone (F or the 📱 button), a real one in 3D that you hold
 * in front of you: apps for quests, work, the map and the bank. Call the car dealer and pick a
 * car and a color: a few seconds later it floats down beside you under a
 * bunch of balloons, ready to drive. Your car is remembered, so "My car"
 * brings it back wherever you are. You can also call a taxi. No calls while
 * driving (that's the rule!), and deliveries wait until you're outside.
 */
export class Phone implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly vehicles: VehicleManager;
  private readonly traffic: Traffic;
  private readonly atmosphere: Atmosphere;
  private readonly panel: PhonePanel;
  private readonly stage: PhoneStage;
  private readonly floating: FloatAway[] = [];
  private readonly balloonGeometry = new THREE.SphereGeometry(0.55, 16, 12).scale(1, 1.2, 1);
  private readonly stringGeometry = new THREE.CylinderGeometry(0.01, 0.01, 1, 4).translate(0, 0.5, 0);
  private readonly balloonMaterials = BALLOON_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.1 }));
  private readonly stringMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.8 });
  private owned: { model: CarModelId; color: number } | null = null;
  private order: Order | null = null;
  /** Pending screen change (the call connecting, a message closing), due at `timer` (ms, real time). */
  private timer = 0;
  private next: (() => void) | null = null;

  private readonly emergencies: Emergencies;
  /** The quest book (its own page in the phone); set by main. */
  quests: Quests | null = null;
  /** Coins (the dealer and roadside help cost money); set by main. */
  money: Money | null = null;
  /** Work (💼 in the phone); set by main. */
  jobs: Jobs | null = null;
  /** Jimmy or Joy, whichever you're not; set by main. */
  buddy: Buddy | null = null;
  games: Minigames | null = null;
  /** For the settings app; set by main. */
  audio: AudioEngine | null = null;
  story: Story | null = null;
  /** Apps that open a screen of their own; set by main. */
  openMap: (() => void) | null = null;
  openTogether: (() => void) | null = null;
  /** Is a friend waiting for an answer? */
  friendWaiting: (() => boolean) | null = null;
  /** The neighbourhood (🏘️ in the phone); set by main. */
  community: { summary(): string; openPanel(onClose: () => void): void; closePanel(): void } | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player, vehicles: VehicleManager, traffic: Traffic, atmosphere: Atmosphere, emergencies: Emergencies) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.vehicles = vehicles;
    this.traffic = traffic;
    this.atmosphere = atmosphere;
    this.emergencies = emergencies;
    this.panel = new PhonePanel(engine.uiRoot, engine.i18n, {
      call: (c) => this.call(c),
      emergency: (s) => this.emergency(s),
      order: (model, color) => this.placeOrder(model, color, true),
      look: (car, hole) => this.stage.showCar(car && buildDealerCar(engine.assets, car.model, car.color).root, hole),
      job: (id) => this.job(id),
      home: () => {
        engine.events.emit('phone:beep', {});
        this.next = null;
        this.home();
      },
      close: () => this.close(),
    });
    this.stage = new PhoneStage(engine, this.panel.face);
  }

  update(dt: number): void {
    const input = this.engine.input.snapshot;
    this.stage.update(this.engine.frameTime);
    if (this.panel.open) {
      if (this.player.standing) this.player.pose(this.engine.frameTime);
      // Esc (engine) or F again put the phone away.
      if (!this.engine.states.is('map') || input.phonePressed) this.close();
      // Screens move on in real time while the game is paused behind the phone.
      if (this.next) {
        if (performance.now() >= this.timer) {
          const step = this.next;
          this.next = null;
          step();
        }
      }
      return;
    }
    if (input.phonePressed && this.player.quiet) this.player.remindQuiet();
    else if (input.phonePressed && this.engine.states.is('playing')) this.open();
    if (dt > 0) this.deliver(dt);
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => this.owned,
      apply: (data) => {
        const d = data as { model?: unknown; color?: unknown } | null;
        if (!d || !CAR_MODELS.some((m) => m.id === d.model) || typeof d.color !== 'number' || !DEALER_COLORS.includes(d.color)) return;
        this.owned = { model: d.model as CarModelId, color: d.color };
      },
    };
  }

  dispose(): void {
    this.panel.root.remove();
    this.stage.dispose();
    if (this.order) this.clearDrop(this.order);
    for (const f of this.floating) f.group.removeFromParent();
    this.balloonGeometry.dispose();
    this.stringGeometry.dispose();
    this.balloonMaterials.forEach((m) => m.dispose());
    this.stringMaterial.dispose();
  }

  // ---- the phone screens ------------------------------------------------------------

  private get clock(): string {
    return this.atmosphere.clock();
  }

  private open(): void {
    this.engine.input.releasePointer();
    this.engine.states.transition('map');
    this.engine.events.emit('phone:open', { open: true });
    this.engine.uiRoot.classList.add('is-phone');
    this.stage.open(phonePaint(this.player.figure), this.player);
    this.player.phoneOut = !this.player.driving;
    if (this.player.driving) {
      // Safety first, even in a game.
      this.panel.showMessage('🚦', this.engine.i18n.t('phoneNotWhileDriving'));
      this.later(2.2, () => this.close());
      return;
    }
    this.home();
  }

  private home(): void {
    const owned = this.owned ? CAR_MODELS.find((m) => m.id === this.owned?.model) : undefined;
    const q = this.quests;
    const { kind } = this.atmosphere.weather;
    this.panel.showHome(this.clock, {
      day: this.money?.today ?? 1,
      weather: { icon: WEATHER_ICON[kind], text: WEATHER_TEXT[kind] },
      coins: this.money?.wallet ?? 0,
      car: owned ? this.engine.i18n.t(owned.name) : null,
      quests: q ? `${q.stickers}/${q.list().length}` : null,
      working: Boolean(this.jobs?.working),
      friendWaiting: this.friendWaiting?.() ?? false,
    });
  }

  private showJobs(): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.panel.showJobs(this.clock, (this.jobs?.list() ?? []).map(({ job, ...r }) => ({ ...r, id: job.id, emoji: job.emoji, title: t(job.title), about: t(job.about) })));
  }

  private job(id: JobId | null): void {
    this.engine.events.emit('phone:beep', {});
    if (id === null) {
      this.jobs?.stop();
      this.showJobs();
      return;
    }
    if (this.jobs?.start(id)) {
      this.close();
      return;
    }
    this.panel.showMessage('💼', this.engine.i18n.t(this.player.indoors ? 'jobIndoors' : 'jobNoneHere'));
    this.later(3, () => this.showJobs());
  }

  private close(): void {
    if (!this.panel.open) return;
    this.community?.closePanel();
    this.next = null;
    this.panel.hide();
    this.stage.close();
    this.player.phoneOut = false;
    this.engine.uiRoot.classList.remove('is-phone');
    this.engine.events.emit('phone:open', { open: false });
    if (this.engine.states.is('map')) this.engine.states.transition('playing');
  }

  private later(seconds: number, step: () => void): void {
    this.timer = performance.now() + seconds * 1000;
    this.next = step;
  }

  private call(contact: Contact): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.events.emit('phone:beep', {});
    if (contact === 'taxi') {
      // Taxis come to the street you're standing by (like waving at one).
      const p = this.player.renderPosition;
      this.close();
      const coming = this.traffic.summonTaxi(p.x, p.z);
      this.engine.events.emit('ui:toast', { icon: 'car', text: coming ? 'taxiComing' : 'waveAtStreet' });
      return;
    }
    if (contact === 'map' || contact === 'together') {
      this.close();
      (contact === 'map' ? this.openMap : this.openTogether)?.();
      return;
    }
    if (contact === 'community') {
      // The neighbourhood app is a big screen of its own over the phone (the game stays paused); closing it goes back.
      this.community?.openPanel(() => this.home());
      return;
    }
    if (contact === 'jobs') {
      this.showJobs();
      return;
    }
    if (contact === 'stories') {
      this.panel.showStories(this.clock, (this.story?.list() ?? []).map((r) => {
        const busy = r.state === 'active' || r.state === 'paused';
        return {
          emoji: r.script.emoji, title: t(r.script.title), about: t(busy && r.task ? r.task : r.script.about), found: r.found, of: r.script.endings.length,
          label: t(busy ? 'storyGoOn' : r.found ? 'storyAgain' : 'storyStart'),
          go: () => {
            this.close();
            void this.story?.open(r.script.id);
          },
        };
      }));
      return;
    }
    if (contact === 'games') {
      const rows = (this.games?.list() ?? []).map(({ def, stars, best }) => ({ id: def.id, emoji: def.emoji, title: t(def.name), about: best ? `${t('playRecord')} ${best}` : t(def.how), stars }));
      this.panel.showGames(this.clock, rows, (id) => {
        this.games?.guide(id);
        this.close();
        this.engine.events.emit('ui:toast', { icon: 'map', text: 'gameGuided' });
      });
      return;
    }
    if (contact === 'buddy') {
      const b = this.buddy;
      if (!b) return;
      b.invite(!b.along);
      this.panel.showMessage(b.who === 'joy' ? '👧' : '👦', `${t(`figure_${b.who}`)} ${t(b.along ? 'buddyComes' : 'buddyGoes')}`);
      this.later(1.8, () => (b.along ? this.close() : this.home()));
      return;
    }
    if (contact === 'quests') {
      const q = this.quests;
      if (q) this.panel.showQuests(this.clock, q.stickers, q.list().map((r) => ({ ...r, title: t(r.title) })));
      return;
    }
    if (contact === 'settings') {
      const { audio } = this;
      if (audio) this.panel.showSettings(this.clock, (body) => settingsRows(body, this.engine, audio));
      return;
    }
    if (contact === 'dealer') {
      this.panel.showDealer(this.clock);
      return;
    }
    if (contact === 'bank') {
      // The bank app: balance and the latest transactions.
      const m = this.money;
      const lines = (m?.history ?? []).slice(0, 8).map((h) => ({
        text: `${t(h.reason)}${h.where === 'bank' ? ' 🏦' : ''}`,
        amount: h.amount,
        when: `${t('moneyDay')} ${h.day}, ${String(h.hour).padStart(2, '0')}:00`,
      }));
      this.panel.showBank(this.clock, m?.wallet ?? 0, m?.bank ?? 0, lines);
      return;
    }
    if (contact === 'garage') this.panel.showCalling('🔧', t('contactGarage'));
    else if (contact === 'emergency') this.panel.showCalling('🆘', t('contact112'));
    else this.panel.showCalling('🔑', t('contactMyCar'));
    this.stage.ring(3);
    if (contact === 'garage') {
      // Roadside help picks up after one ring and sends the van to your car.
      this.engine.events.emit('phone:ring', {});
      this.later(1.4, () => this.emergency('mechanic'));
      return;
    }
    if (contact === 'emergency') {
      // 112 answers fast.
      this.later(1.2, () => {
        this.engine.events.emit('phone:say', { text: '🎧🙂' });
        this.stage.ring(0);
        this.panel.showEmergency();
      });
      this.engine.events.emit('phone:ring', {});
      return;
    }
    this.engine.events.emit('phone:ring', {});
    this.later(1.1, () => this.engine.events.emit('phone:ring', {}));
    const pickUp = (): void => {
      if (!this.owned) return;
      this.engine.events.emit('phone:say', { text: '👍🚗' });
      this.placeOrder(this.owned.model, this.owned.color, false);
    };
    this.later(1.1, () => {
      this.engine.events.emit('phone:ring', {});
      this.later(1.3, pickUp);
    });
  }

  /** 112: send help where it's needed (or, if all is well, a crew comes by to say hello). */
  private emergency(service: Service): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.events.emit('phone:beep', {});
    // Roadside help costs money (112 never does).
    if (service === 'mechanic' && this.money && !this.money.canAfford(MECHANIC_PRICE)) {
      this.panel.showMessage('🔧', `${t('moneyNotEnough')} (🪙${this.money.wallet} / ${MECHANIC_PRICE})`);
      this.later(3, () => this.close());
      return;
    }
    const result = this.emergencies.call(service);
    if (service === 'mechanic' && result === 'dispatched') this.money?.spend(MECHANIC_PRICE, 'moneyMechanic');
    const emoji = service === 'police' ? '🚓' : service === 'fire' ? '🚒' : service === 'mechanic' ? '🔧' : '🚑';
    this.engine.events.emit('phone:say', { text: result === 'visit' || result === 'fine' ? '🙂👋' : result === 'nocar' ? '🤔' : '👍🚨' });
    const text = {
      dispatched: service === 'mechanic' ? 'mechanicComing' : 'emergencyDispatched',
      coming: 'emergencyComing',
      visit: 'emergencyVisit',
      unreachable: 'emergencyNoRoad',
      fine: 'mechanicCarFine',
      nocar: 'mechanicNoCar',
    } as const;
    this.panel.showMessage(emoji, t(text[result]));
    this.later(2.6, () => this.close());
  }

  private placeOrder(model: CarModelId, color: number, bought: boolean): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.events.emit('phone:beep', {});
    // Buying a new car costs coins (bringing your own car back is free).
    const price = CAR_MODELS.find((m) => m.id === model)?.price ?? 0;
    if (bought && this.money && !this.money.spend(price, 'moneyCar')) {
      this.panel.showMessage('🧑‍💼', `${t('dealerNoMoney')} (🪙${this.money.wallet} / ${price})`);
      this.later(3.2, () => this.panel.showDealer(this.clock));
      return;
    }
    if (bought) this.engine.events.emit('phone:say', { text: '🎉👍' });
    this.owned = { model, color };
    if (this.order) this.clearDrop(this.order);
    this.order = { model, color, wait: DELIVERY_TIME, drop: -1, feet: new THREE.Vector3(), facing: 0, visual: null, balloons: null };
    this.panel.showMessage('📦', t(bought ? 'dealerThanks' : 'myCarComing'));
    this.later(2.2, () => {
      this.close();
      this.engine.events.emit('ui:toast', { icon: 'car', text: 'carOnItsWay' });
    });
  }

  // ---- the delivery -------------------------------------------------------------------------

  private deliver(dt: number): void {
    this.updateFloating(dt);
    const o = this.order;
    if (!o) return;
    if (o.drop < 0) {
      // Wait out the delivery time, then (once you're outdoors) find a spot and start the drop.
      o.wait -= dt;
      if (o.wait > 0 || this.player.indoors) return;
      const spot = this.findSpot();
      if (!spot) return;
      o.feet.copy(spot.feet);
      o.facing = spot.facing;
      this.startDrop(o);
      return;
    }
    o.drop += dt;
    const u = Math.min(1, o.drop / DROP_TIME);
    const visual = o.visual;
    if (visual) {
      visual.position.set(o.feet.x, o.feet.y + DROP_HEIGHT * (1 - u) ** 1.7, o.feet.z);
      visual.rotation.set(Math.sin(o.drop * 2.1) * 0.06 * (1 - u), o.facing, Math.sin(o.drop * 1.7) * 0.08 * (1 - u));
    }
    if (u < 1) return;
    // Touchdown: the real car takes over and the balloons float away.
    this.vehicles.deliver(o.model, o.color, o.feet, o.facing);
    if (o.balloons) {
      o.balloons.removeFromParent();
      this.engine.scene.add(o.balloons);
      o.balloons.position.copy(visual?.position ?? o.feet);
      o.balloons.rotation.y = o.facing;
      this.floating.push({ group: o.balloons, life: 5 });
      o.balloons = null;
    }
    this.clearDrop(o);
    this.order = null;
    this.engine.events.emit('car:delivered', { x: o.feet.x, y: o.feet.y + 1, z: o.feet.z });
    this.engine.events.emit('ui:toast', { icon: 'car', text: 'carArrived' });
  }

  private startDrop(o: Order): void {
    o.drop = 0;
    const visual = new THREE.Group();
    visual.add(buildDealerCar(this.engine.assets, o.model, o.color).root);
    const balloons = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const r = i === 0 ? 0 : 0.9;
      const top = 4.6 + (i % 3) * 0.6;
      const b = new THREE.Mesh(this.balloonGeometry, this.balloonMaterials[i % this.balloonMaterials.length]);
      b.position.set(Math.cos(a) * r, top, Math.sin(a) * r);
      b.castShadow = true;
      const s = new THREE.Mesh(this.stringGeometry, this.stringMaterial);
      s.position.set(0, 1.5, 0);
      const dir = new THREE.Vector3(Math.cos(a) * r, top - 0.6 - 1.5, Math.sin(a) * r);
      s.scale.y = dir.length();
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      balloons.add(b, s);
    }
    visual.add(balloons);
    this.engine.scene.add(visual);
    o.visual = visual;
    o.balloons = balloons;
  }

  /** Remove the falling copy of the car (and its balloons, if still attached). */
  private clearDrop(o: Order): void {
    if (o.visual) {
      o.visual.removeFromParent();
      o.visual.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry !== this.balloonGeometry && mesh.geometry !== this.stringGeometry) mesh.geometry.dispose();
      });
      o.visual = null;
    }
    o.balloons = null;
  }

  private updateFloating(dt: number): void {
    for (let i = this.floating.length - 1; i >= 0; i--) {
      const f = this.floating[i] as FloatAway;
      f.life -= dt;
      f.group.position.y += dt * (2 + (5 - f.life) * 0.8);
      f.group.position.x += dt * 0.6;
      f.group.rotation.y += dt * 0.3;
      if (f.life <= 0) {
        f.group.removeFromParent();
        this.floating.splice(i, 1);
      }
    }
  }

  /**
   * A free, flat spot 6–14 m from the explorer, preferably on a street,
   * not in water, not inside anything and clear of other vehicles.
   */
  private findSpot(): { feet: THREE.Vector3; facing: number } | null {
    const focus = this.world.focusPosition;
    const f = this.player.facing;
    const down = new THREE.Vector3(0, -1, 0);
    let best: { feet: THREE.Vector3; facing: number; score: number } | null = null;
    for (const r of [7, 10, 13]) {
      for (let k = 0; k < 16; k++) {
        const a = f + (k / 16) * Math.PI * 2;
        const x = focus.x + Math.sin(a) * r;
        const z = focus.z + Math.cos(a) * r;
        if (this.world.heightAt(x, z) < this.world.waterLevel + 0.3) continue;
        // Never in a pond or a fountain.
        if (this.world.city.poolsNear(x, z, 12).some((pool) => Math.hypot(pool.x - x, pool.z - z) < pool.radius + 3.5)) continue;
        // The whole footprint (center and four corners) must be free, level ground.
        const facing = a + Math.PI / 2;
        const fx = Math.sin(facing);
        const fz = Math.cos(facing);
        let lo = Infinity;
        let hi = -Infinity;
        let ok = true;
        for (const [along, side] of [[0, 0], [2.4, 1.1], [2.4, -1.1], [-2.4, 1.1], [-2.4, -1.1]] as const) {
          const px = x + fx * along + fz * side;
          const pz = z + fz * along - fx * side;
          const hit = this.engine.physics.raycast(new THREE.Vector3(px, focus.y + 12, pz), down, 30, this.player.collider);
          const py = hit ? hit.point.y : this.world.heightAt(px, pz);
          if (py - this.world.heightAt(px, pz) > 0.6 || this.world.city.isInsideSolid(px, py + 0.9, pz) || this.world.city.isInsideSolid(px, py + 1.6, pz)) ok = false;
          lo = Math.min(lo, py);
          hi = Math.max(hi, py);
        }
        if (!ok || hi - lo > 0.35) continue;
        const y = hi;
        if (this.vehicles.vehicles.some((v) => v.renderPosition.distanceTo(new THREE.Vector3(x, y, z)) < 5.5)) continue;
        const score = (this.world.isRoad(x, z) ? 10 : 0) - Math.abs(r - 9) - (k > 0 && k < 16 ? Math.min(k, 16 - k) * 0.2 : 0);
        if (!best || score > best.score) best = { feet: new THREE.Vector3(x, y, z), facing, score };
      }
    }
    return best;
  }
}
