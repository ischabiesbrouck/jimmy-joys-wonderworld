import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import { JOB_RAISE, JOBS, type JobDef, type JobId } from '../config/jobs';
import { AssetRegistry } from '../core/AssetRegistry';
import type { Engine, GameSystem } from '../core/Engine';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import { ThirstyPot, disposeModel, jobTool, litter, newspaper } from '../entities/JobModels';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { el, sideNotices } from '../ui/dom';
import { icon } from '../ui/icons';
import type { MapGoal } from '../ui/map/MapGoals';
import type { WorldGenerator } from '../world/WorldGenerator';

const FEET = PLAYER.halfHeight + PLAYER.radius;
/** How close you have to be to do the work (m). */
const REACH = 2.1;
const WATERING = 1.9;
const X = new THREE.Vector3(1, 0, 0);
const TOSS = 0.65;
/** This far from the next stop you've clearly gone and done something else. */
const LOST = 480;

interface Stop {
  x: number;
  y: number;
  z: number;
  facing: number;
  done: boolean;
  object: THREE.Object3D | null;
  pot: ThirstyPot | null;
}

interface Shift {
  job: JobDef;
  stops: Stop[];
  tool: THREE.Group;
  /** Busy at a stop (watering, throwing), seconds in; -1: not. */
  working: number;
  /** Seconds left to be quick (null: no hurry). */
  left: number | null;
  /** Cleaning: where the full bag goes. */
  bin: Stop | null;
  customer: Pedestrian | null;
  /** All done: a moment to enjoy it before you change back (s). */
  ending: number;
}

/** What the phone shows about a job. */
export interface JobRow {
  job: JobDef;
  pay: number;
  shifts: number;
  active: boolean;
}

/**
 * Work. In the phone (or from someone in the street) you find a job: deliver
 * the newspaper, bring fresh bread round, water the flowers or clean up the
 * litter. You get the clothes and the tools, a golden beam and the maps show
 * where to go, and a finished shift pays coins, a little more each time.
 * After the first one the work clothes are yours to keep.
 */
export class Jobs implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly rng = new Random(0x10b5);
  private readonly group = new THREE.Group();
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private readonly drops: THREE.InstancedMesh;
  private readonly renderer = new NpcRenderer(2);
  private readonly bubbles = new SpeechBubbles();
  private readonly card: HTMLDivElement;
  private cardText = '';
  private readonly shifts = new Map<JobId, number>();
  private shift: Shift | null = null;
  /** Newspapers on their way to a doormat. */
  private readonly flying: Array<{ mesh: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number }> = [];
  /** Things that stay for a while after the shift (papers, flowers), and until when. */
  private leftovers: Array<{ object: THREE.Object3D; until: number }> = [];
  private shown: string | null = null;
  private time = 0;
  private readonly m4 = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly tip = new THREE.Quaternion();
  private readonly pour = new THREE.Quaternion();

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.group.name = 'Jobs';
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 7, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.beam.visible = false;
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 6, 5).scale(1, 1.8, 1), new THREE.MeshStandardMaterial({ color: 0xbfe2f2, roughness: 0.1, transparent: true, opacity: 0.8 }), 36);
    this.drops.visible = false;
    this.drops.frustumCulled = false;
    this.group.add(this.beam, this.drops, this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    this.card = el('div', 'job-card', sideNotices(engine.uiRoot));
    this.card.hidden = true;
  }

  // ---- finding work --------------------------------------------------------------------------------

  list(): JobRow[] {
    return JOBS.map((job) => ({ job, pay: this.pay(job), shifts: this.shifts.get(job.id) ?? 0, active: this.shift?.job === job }));
  }

  get working(): JobDef | null {
    return this.shift?.job ?? null;
  }

  /** Start a job here and now. False when there is no work around (out in the countryside, or indoors). */
  start(id: JobId): boolean {
    const job = JOBS.find((j) => j.id === id);
    if (!job || this.player.indoors) return false;
    const spots = this.route(job);
    if (!spots) return false;
    this.stop();
    const tool = jobTool(id);
    this.player.hand.add(tool);
    const s: Shift = { job, stops: spots, tool, working: -1, left: null, bin: null, customer: null, ending: -1 };
    if (id === 'garden') {
      spots.forEach((q, i) => {
        q.pot = new ThirstyPot(i + this.rng.int(0, 20));
        this.put(q, q.pot.root);
      });
    } else if (id === 'clean') {
      spots.forEach((q, i) => this.put(q, litter(i), this.rng.range(0, 6)));
      const p = this.player.renderPosition;
      s.bin = this.near(p.x, p.z, 4, 12) ?? { x: p.x, y: p.y - FEET, z: p.z, facing: 0, done: false, object: null, pot: null };
      this.put(s.bin, this.engine.assets.create('city.bin'));
    }
    if (job.tip > 0) {
      let length = 0;
      let at: { x: number; z: number } = this.player.renderPosition;
      for (const q of spots) {
        length += Math.hypot(q.x - at.x, q.z - at.z);
        at = q;
      }
      s.left = Math.round(length / 2.4 + 30);
    }
    this.shift = s;
    this.player.setWorkwear(job.outfit);
    this.player.greet();
    this.engine.events.emit('ui:toast', { icon: 'briefcase', text: 'jobStarted' });
    return true;
  }

  /** Put the tools down (or never mind). */
  stop(): void {
    const s = this.shift;
    if (!s) return;
    this.shift = null;
    disposeModel(s.tool);
    for (const q of [...s.stops, ...(s.bin ? [s.bin] : [])]) {
      if (!q.object) continue;
      // Watered flowers and the bin stay for a bit.
      if (q.done) this.leftovers.push({ object: q.object, until: this.time + 60 });
      else this.remove(q.object);
    }
    if (s.customer) this.bubbles.release(s.customer.id);
    this.player.setWorkwear(null);
    this.beam.visible = false;
    this.drops.visible = false;
    this.card.hidden = true;
    this.cardText = '';
    this.prompt(null);
  }

  goals(): MapGoal[] {
    const s = this.shift;
    if (!s || s.ending >= 0) return [];
    const next = this.next(s);
    const out: MapGoal[] = next ? [{ x: next.x, z: next.z, kind: 'task', emoji: next === s.bin ? '🗑️' : s.job.emoji }] : [];
    if (s.job.id === 'clean') for (const q of s.stops) if (!q.done && q !== next) out.push({ x: q.x, z: q.z, kind: 'ask', emoji: s.job.emoji });
    return out;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ shifts: Object.fromEntries(this.shifts) }),
      apply: (data) => {
        const d = data as { shifts?: Record<string, unknown> } | null;
        for (const j of JOBS) {
          const n = d?.shifts?.[j.id];
          if (typeof n === 'number' && n > 0) this.shifts.set(j.id, Math.floor(n));
        }
      },
    };
  }

  // ---- CrowdContext (the customer waiting for bread) -------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    p.state = 'wait';
    p.timer = 1e9;
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    this.arrive(p);
  }

  // ---- per frame ---------------------------------------------------------------------------------------

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    this.updateFlying(dt);
    if (this.leftovers.length > 0 && this.leftovers[0]!.until < this.time) this.remove(this.leftovers.shift()!.object);
    this.renderer.begin();
    if (this.shift) this.work(this.shift, dt);
    this.renderer.commit();
    const c = this.shift?.customer;
    this.bubbles.update(dt, (id, out) => (c && c.id === id && !this.player.indoors ? (this.renderer.headTop(c.pos, c.look, c.pose.sit, out), true) : false));
  }

  dispose(): void {
    this.stop();
    for (const l of this.leftovers) this.remove(l.object);
    this.renderer.dispose();
    this.bubbles.dispose();
    this.beam.geometry.dispose();
    this.beam.material.dispose();
    this.drops.geometry.dispose();
    (this.drops.material as THREE.Material).dispose();
    this.drops.dispose();
    this.group.removeFromParent();
    this.card.remove();
  }

  private work(s: Shift, dt: number): void {
    const inside = this.player.indoors;
    s.tool.visible = !inside && !this.player.driving;
    this.hang(s);
    if (s.ending >= 0) {
      s.ending += dt;
      if (s.ending > 2.6) this.stop();
      return;
    }
    const next = this.next(s);
    if (!next) {
      this.finish(s);
      return;
    }
    const p = this.player.renderPosition;
    const d = Math.hypot(p.x - next.x, p.z - next.z);
    if (d > LOST) {
      this.engine.events.emit('ui:toast', { icon: 'briefcase', text: 'jobTooFar' });
      this.stop();
      return;
    }
    if (s.left !== null && s.left > 0) s.left = Math.max(0, s.left - dt);
    this.beam.visible = !inside;
    this.beam.position.set(next.x, next.y + 3.5, next.z);
    this.beam.rotation.y += dt * 0.5;
    this.beam.material.opacity = 0.16 + Math.sin(this.time * 3) * 0.06;
    this.customer(s, next, d, dt);
    this.showCard(s);

    const level = Math.abs(p.y - FEET - next.y) < 1.6;
    const canWork = !inside && level && !this.player.driving && !this.player.busy;
    // Litter: just walk up to it.
    if (s.job.id === 'clean' && next !== s.bin) {
      if (!canWork) return;
      for (const q of s.stops) {
        if (q.done || Math.hypot(p.x - q.x, p.z - q.z) > 1.15) continue;
        this.complete(q);
        if (q.object) this.remove(q.object);
        q.object = null;
      }
      return;
    }
    if (s.working >= 0) {
      this.busy(s, next, dt);
      return;
    }
    const ready = canWork && d < REACH;
    this.prompt(ready ? `${next === s.bin ? '🗑️' : s.job.emoji} ${this.engine.i18n.t(s.job.action)}` : null);
    if (!ready || !this.engine.input.snapshot.interactPressed || !this.engine.prompts.isTop('job')) return;
    this.prompt(null);
    this.act(s, next);
  }

  /** Whatever the arm is doing, what you carry hangs straight down (tipped forward while watering). */
  private hang(s: Shift): void {
    const k = s.working < 0 ? 0 : Math.min(1, s.working / WATERING);
    const { q, tip } = this;
    s.tool.parent?.getWorldQuaternion(q);
    this.player.mesh.getWorldQuaternion(tip).multiply(this.pour.setFromAxisAngle(X, Math.sin(Math.min(1, k * 5) * (Math.PI / 2)) * 0.6));
    s.tool.quaternion.copy(q.invert().multiply(tip));
  }

  /** E at a stop. */
  private act(s: Shift, at: Stop): void {
    const { events } = this.engine;
    switch (s.job.id) {
      case 'post': {
        this.player.toss();
        const paper = newspaper();
        this.group.add(paper);
        const from = s.tool.getWorldPosition(new THREE.Vector3());
        const to = new THREE.Vector3(at.x + Math.sin(at.facing) * 0.45, at.y + 0.045, at.z + Math.cos(at.facing) * 0.45);
        this.flying.push({ mesh: paper, from, to, t: 0 });
        this.complete(at);
        break;
      }
      case 'baker': {
        const c = s.customer;
        if (c) {
          this.bubbles.say(c.id, this.rng.pick(['🥖😋', '😍🥐', '🙏🥖']), 2.4);
          c.waveTimer = 1.5;
          events.emit('npc:gift', { x: c.pos.x, y: c.pos.y + 1.3 * c.look.scale, z: c.pos.z });
          events.emit('npc:say', { x: c.pos.x, y: c.pos.y + 1.4, z: c.pos.z, kid: c.look.scale < 0.8, text: '🥖', id: c.id });
        }
        this.complete(at);
        break;
      }
      case 'garden':
        s.working = 0;
        break;
      case 'clean':
        events.emit('city:compactor', { x: at.x, y: at.y, z: at.z });
        this.complete(at);
        break;
    }
  }

  /** Watering: drops fall from the can and the flowers lift their heads. */
  private busy(s: Shift, at: Stop, dt: number): void {
    s.working += dt;
    const p = this.player.renderPosition;
    if (Math.hypot(p.x - at.x, p.z - at.z) > REACH + 0.6) {
      s.working = -1;
      this.drops.visible = false;
      return;
    }
    const k = Math.min(1, s.working / WATERING);
    at.pot?.freshen(Math.max(0, (k - 0.25) / 0.75));
    const from = s.tool.getWorldPosition(this.v);
    this.drops.visible = k > 0.1;
    for (let i = 0; i < this.drops.count; i++) {
      const f = (i / this.drops.count + this.time * 2.1) % 1;
      const a = i * 2.4;
      const r = 0.2 * Math.sqrt(((i * 7) % 12) / 12);
      const x = THREE.MathUtils.lerp(from.x, at.x + Math.cos(a) * r, 0.35 + 0.65 * f);
      const z = THREE.MathUtils.lerp(from.z, at.z + Math.sin(a) * r, 0.35 + 0.65 * f);
      const y = THREE.MathUtils.lerp(Math.max(from.y, at.y + 0.72), at.y + 0.4, f * f) + 0.12 * Math.sin(f * Math.PI);
      this.drops.setMatrixAt(i, this.m4.makeTranslation(x, y, z));
    }
    this.drops.instanceMatrix.needsUpdate = true;
    if (k < 1) return;
    s.working = -1;
    this.drops.visible = false;
    this.engine.events.emit('npc:gift', { x: at.x, y: at.y + 1, z: at.z });
    this.complete(at);
  }

  private complete(at: Stop): void {
    at.done = true;
    this.engine.events.emit('phone:beep', {});
  }

  private finish(s: Shift): void {
    const { events } = this.engine;
    const n = (this.shifts.get(s.job.id) ?? 0) + 1;
    const quick = s.left !== null && s.left > 0;
    const amount = this.pay(s.job) + (quick ? s.job.tip : 0);
    this.shifts.set(s.job.id, n);
    events.emit('money:reward', { amount, reason: 'moneyJob' });
    const fresh = this.player.earn(s.job.outfit);
    events.emit('ui:toast', { icon: 'briefcase', text: fresh ? 'jobKeepClothes' : quick ? 'jobQuick' : 'jobDone' });
    events.emit('job:done', { id: s.job.id, kinds: this.shifts.size });
    this.player.cheer();
    this.beam.visible = false;
    this.card.hidden = true;
    s.ending = 0;
    void this.engine.save.saveAll();
  }

  private pay(job: JobDef): number {
    return job.pay + Math.min(JOB_RAISE, Math.floor((this.shifts.get(job.id) ?? 0) / 2));
  }

  /** Where to go now: along the route, or (cleaning) to the nearest bit of litter, and then to the bin. */
  private next(s: Shift): Stop | null {
    if (s.job.id !== 'clean') return s.stops.find((q) => !q.done) ?? null;
    const p = this.player.renderPosition;
    let best: Stop | null = null;
    let bestD = Infinity;
    for (const q of s.stops) {
      const d = q.done ? Infinity : Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bestD) [best, bestD] = [q, d];
    }
    return best ?? (s.bin && !s.bin.done ? s.bin : null);
  }

  /** Someone is waiting for their bread at the next stop, waving when they see you. */
  private customer(s: Shift, next: Stop, d: number, dt: number): void {
    if (s.job.id !== 'baker') return;
    const id = 72000 + s.stops.indexOf(next);
    if (!s.customer || (s.customer.id !== id && (d < 40 || Math.hypot(this.player.renderPosition.x - s.customer.pos.x, this.player.renderPosition.z - s.customer.pos.z) > 14))) {
      if (s.customer) this.bubbles.release(s.customer.id);
      const c = new Pedestrian(id, randomLook(this.rng), 1.2);
      c.pos.set(next.x, next.y, next.z);
      c.heading = next.facing;
      c.state = 'wait';
      c.timer = 1e9;
      c.appear = 0;
      c.target = { kind: 'look', x: next.x, y: next.y, z: next.z, facing: next.facing };
      s.customer = c;
    }
    const c = s.customer;
    const p = this.player.renderPosition;
    const near = Math.hypot(p.x - c.pos.x, p.z - c.pos.z);
    c.update(dt, this);
    c.face = near < 12 ? { x: p.x, z: p.z } : null;
    if (near < 14 && near > 12 && c.waveTimer <= 0) c.waveTimer = 1.6;
    if (!this.player.indoors) this.renderer.add(c.pos, c.heading, c.look, c.pose);
  }

  private updateFlying(dt: number): void {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i]!;
      f.t = Math.min(1, f.t + dt / TOSS);
      f.mesh.position.lerpVectors(f.from, f.to, f.t);
      f.mesh.position.y += Math.sin(f.t * Math.PI) * 0.55;
      f.mesh.rotation.set(0, f.t * 5, (1 - f.t) * 9);
      if (f.t < 1) continue;
      this.flying.splice(i, 1);
      this.leftovers.push({ object: f.mesh, until: this.time + 60 });
    }
  }

  // ---- the route -----------------------------------------------------------------------------------------

  private stopAt(x: number, y: number, z: number, facing: number): Stop {
    return { x, y, z, facing, done: false, object: null, pot: null };
  }

  /** Is (x, z) open ground where you can stand (no road, no wall, no water)? */
  private clear(x: number, z: number): boolean {
    const y = this.groundY(x, z);
    const { city } = this.world;
    if (y < this.world.waterLevel + 0.2 || this.world.isRoad(x, z)) return false;
    return !city.isInsideSolid(x, y + 0.4, z) && !city.isInsideSolid(x, y + 1, z) && !city.poolsNear(x, z, 30).some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + 0.8);
  }

  /** A free spot between `min` and `max` metres away. */
  private near(x: number, z: number, min: number, max: number): Stop | null {
    for (let k = 0; k < 24; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(min, max);
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      if (this.clear(px, pz)) return this.stopAt(px, this.groundY(px, pz), pz, a);
    }
    return null;
  }

  /** Stops for a round on foot. Null if there's nothing here. */
  private route(job: JobDef): Stop[] | null {
    let best: Stop[] = [];
    // (A round may run into a dead end: try a few.)
    for (let k = 0; k < 8 && best.length < job.stops; k++) {
      const r = this.walk(job);
      if (r.length > best.length) best = r;
    }
    return best.length >= 3 ? best : null;
  }

  /** One round, each stop a short walk from the one before. */
  private walk(job: JobDef): Stop[] {
    const p = this.player.renderPosition;
    const pois = this.world.city.poisNear(p.x, p.z, 170).filter((q) => job.at.includes(q.kind) && this.clear(q.x, q.z));
    const out: Stop[] = [];
    let at: { x: number; z: number } = p;
    const gap = job.id === 'clean' ? 7 : 16;
    while (out.length < job.stops) {
      const options = pois
        .filter((q) => Math.hypot(q.x - p.x, q.z - p.z) > gap * 0.6 && out.every((o) => Math.hypot(o.x - q.x, o.z - q.z) > gap))
        .map((q) => ({ q, d: Math.hypot(q.x - at.x, q.z - at.z) }))
        .filter((o) => o.d < 95)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3);
      if (options.length === 0) break;
      const { q } = this.rng.pick(options);
      // Flower pots and litter lie beside the way, not in a doorway.
      const beside = job.id === 'garden' ? this.near(q.x, q.z, 1.2, 2.6) : job.id === 'clean' ? this.near(q.x, q.z, 1, 4.5) : null;
      const s = beside ?? this.stopAt(q.x, q.y, q.z, q.facing);
      out.push(s);
      at = s;
    }
    return out;
  }

  private put(at: Stop, object: THREE.Object3D, turn = at.facing): void {
    object.position.set(at.x, at.y, at.z);
    object.rotation.y = turn;
    at.object = object;
    this.group.add(object);
  }

  private remove(object: THREE.Object3D): void {
    // (The bin's materials belong to the city.)
    if (object.userData.shared || object.name.startsWith('city.')) {
      AssetRegistry.disposeGeometries(object);
      object.removeFromParent();
    } else disposeModel(object);
  }

  // ---- on the screen ---------------------------------------------------------------------------------------

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('job', text, 'hand');
  }

  private showCard(s: Shift): void {
    const done = s.stops.filter((q) => q.done).length;
    const clock = s.left === null ? '' : s.left > 0 ? `${Math.floor(s.left / 60)}:${String(Math.floor(s.left % 60)).padStart(2, '0')}` : '';
    const text = `${s.job.id}|${done}|${clock}`;
    this.card.hidden = this.player.indoors;
    if (text === this.cardText) return;
    this.cardText = text;
    this.card.innerHTML = `${icon('briefcase')}<span></span><b></b>${clock ? `<em>${icon('clock')}${clock}</em>` : ''}`;
    (this.card.querySelector('span') as HTMLElement).textContent = this.engine.i18n.t(s.job.title);
    (this.card.querySelector('b') as HTMLElement).textContent = `${done} / ${s.stops.length}`;
  }
}
