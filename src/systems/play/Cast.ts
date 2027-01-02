import * as THREE from 'three';
import type { Engine, GameSystem } from '../../core/Engine';
import type { StringKey } from '../../core/I18n';
import { NpcRenderer, type NpcLook, type NpcPose } from '../../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../../entities/npc/Pedestrian';
import { walkY } from '../../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../../entities/npc/SpeechBubbles';
import type { Player } from '../../entities/Player';
import { passengerSeats } from '../../entities/vehicles/VehicleManager';
import { type Choice, ChoicePanel } from '../../ui/ChoicePanel';
import type { WorldGenerator } from '../../world/WorldGenerator';

/** How close you have to stand to talk to someone, and how far you can walk off before the talk is over. */
const REACH = 2.6;
const AWAY = 6;
const SEEN = 120;
const FIRST_ID = 81000;

/** Someone with a name, who stands somewhere for you. */
export interface Role {
  id: string;
  name: StringKey;
  emoji: string;
  look: NpcLook;
  x: number;
  z: number;
  facing: number;
  /** Standing on something (a stage, a floor); left out: on the ground. */
  y?: number;
  /** What pressing E does ("Praat met Noor"); null: nothing at the moment. */
  prompt: StringKey | null;
  talk: (() => void) | null;
}

export interface Actor {
  readonly role: Role;
  readonly person: Pedestrian;
  /** Walks along with you, and sits in your car. */
  follow: boolean;
  hidden: boolean;
  think: number;
}

/** A look from plain colours. */
export function looks(o: { skin: number; top: number; bottom: number; shoes?: number; hair: number; accent?: number; jacket?: number } & Partial<Omit<NpcLook, 'skin' | 'top' | 'bottom' | 'shoes' | 'hair' | 'accent' | 'jacket'>>): NpcLook {
  const { skin, top, bottom, shoes = 0x3a2f28, hair, accent, jacket, ...rest } = o;
  const c = (v: number): THREE.Color => new THREE.Color(v);
  return { scale: 1, hairStyle: 0, build: 1, ...rest, skin: c(skin), top: c(top), bottom: c(bottom), shoes: c(shoes), hair: c(hair), ...(accent === undefined ? {} : { accent: c(accent) }), ...(jacket === undefined ? {} : { jacket: c(jacket) }) };
}

/**
 * The people with a part to play: the marshal of the race track, who runs a
 * game, everyone in the story. They stand where they're put, look at you
 * when you come near, walk along when asked, and what you say to each other
 * goes through one window at the bottom of the screen.
 */
export class Cast implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly renderer = new NpcRenderer(26);
  private readonly bubbles = new SpeechBubbles();
  private readonly panel: ChoicePanel;
  private readonly actors = new Map<string, Actor>();
  private next = FIRST_ID;
  private speaking: Actor | null = null;
  private from: { x: number; z: number } | null = null;
  private onClose: (() => void) | null = null;
  private shown: string | null = null;
  private readonly at = new THREE.Vector3();
  private readonly sitting: NpcPose = { phase: 0, stride: 0, sit: 1, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: 0 };

  constructor(engine: Engine, world: WorldGenerator, player: Player) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.panel = new ChoicePanel(engine.uiRoot, () => this.close());
    engine.scene.add(this.renderer.group, this.bubbles.group);
    this.bubbles.onSay = (id, text) => {
      const a = [...this.actors.values()].find((q) => q.person.id === id);
      if (a) engine.events.emit('npc:say', { x: a.person.pos.x, y: a.person.pos.y + 1.5 * a.role.look.scale, z: a.person.pos.z, kid: a.role.look.scale < 0.8, text, id });
    };
  }

  add(role: Role): Actor {
    this.remove(role.id);
    const person = new Pedestrian(this.next++, role.look, 1.5);
    const y = role.y ?? this.groundY(role.x, role.z);
    person.pos.set(role.x, y, role.z);
    person.heading = role.facing;
    person.chatCooldown = 1e9;
    const actor: Actor = { role, person, follow: false, hidden: false, think: 0 };
    this.actors.set(role.id, actor);
    this.stand(actor, role.facing);
    return actor;
  }

  remove(id: string): void {
    const a = this.actors.get(id);
    if (!a) return;
    if (this.speaking === a) this.close();
    this.bubbles.release(a.person.id);
    this.actors.delete(id);
  }

  get(id: string): Actor | null {
    return this.actors.get(id) ?? null;
  }

  /** Send someone on foot to another spot. */
  send(id: string, x: number, z: number, facing: number, jog = false): void {
    const a = this.actors.get(id);
    if (!a) return;
    a.follow = false;
    a.person.jog = jog;
    a.role.x = x;
    a.role.z = z;
    a.role.facing = facing;
    delete a.role.y;
    a.person.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: this.groundY(x, z), z, facing });
  }

  say(id: string, text: string, seconds = 2.2): void {
    const a = this.actors.get(id);
    if (!a) return;
    a.person.speakTimer = seconds * 0.8;
    this.bubbles.say(a.person.id, text, seconds);
  }

  wave(id: string, seconds = 1.6): void {
    const a = this.actors.get(id);
    if (!a) return;
    const p = this.player.renderPosition;
    a.person.face = { x: p.x, z: p.z };
    a.person.waveTimer = seconds;
  }

  // ---- talking --------------------------------------------------------------------------------------

  get talking(): boolean {
    return this.panel.open;
  }

  /** Somebody says something and you answer. `who` is an actor's id, or just a picture and a name. */
  ask(who: string | { emoji: string; name: StringKey }, text: string, choices: Choice[], onClose: (() => void) | null = null): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const actor = typeof who === 'string' ? this.actors.get(who) ?? null : null;
    const role = typeof who === 'string' ? actor?.role : who;
    if (!role) return;
    this.engine.input.releasePointer();
    const p = this.player.renderPosition;
    this.speaking = actor;
    this.from = { x: p.x, z: p.z };
    this.onClose = onClose;
    if (actor) {
      actor.person.face = { x: p.x, z: p.z };
      actor.person.waveTimer = Math.max(actor.person.waveTimer, 0.05);
      actor.person.speakTimer = Math.min(4, 0.6 + text.length * 0.03);
      const at = actor.person.pos;
      this.engine.events.emit('npc:say', { x: at.x, y: at.y + 1.5 * actor.role.look.scale, z: at.z, kid: actor.role.look.scale < 0.8, text, id: actor.person.id });
    }
    this.panel.show(role.emoji, t(role.name), text, choices);
  }

  close(): void {
    if (!this.panel.open) return;
    this.panel.hide();
    this.speaking = null;
    this.from = null;
    const done = this.onClose;
    this.onClose = null;
    done?.();
  }

  // ---- CrowdContext ---------------------------------------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    p.state = 'wait';
    p.timer = 1e9;
    p.jog = false;
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    this.arrive(p);
  }

  // ---- per frame ------------------------------------------------------------------------------------

  update(dt: number): void {
    const inside = this.player.indoors;
    const p = this.player.renderPosition;
    if (this.panel.open && this.from && !this.player.driving && Math.hypot(p.x - this.from.x, p.z - this.from.z) > AWAY) this.close();
    if (dt <= 0) return;
    this.renderer.begin();
    let near: Actor | null = null;
    let nearD = REACH;
    const car = this.player.driving;
    const seats = car?.look ? passengerSeats(car.look.id, car.model) : [];
    let seat = car && car.model.back?.length ? 1 : 0;
    for (const a of this.actors.values()) {
      if (a.hidden) continue;
      const q = a.person;
      if (a.follow && car) {
        // In the car with you (on the back bench, so there's room for whoever sits in front).
        const s = seats[Math.min(seat++, seats.length - 1)];
        if (!s) continue;
        q.pos.set(s.at.x, s.at.y, s.at.z).applyEuler(car.model.root.rotation).add(car.model.root.position);
        q.heading = car.facing;
        this.sitting.time += dt;
        if (!s.hidden && !inside) this.renderer.add(q.pos, q.heading, { ...a.role.look, scale: a.role.look.scale * 0.78 }, this.sitting);
        a.think = 0;
        continue;
      }
      const d = Math.hypot(q.pos.x - p.x, q.pos.z - p.z);
      if (a.follow) this.tagAlong(a, d, dt);
      if (d > SEEN) continue;
      if (a.role.y !== undefined) q.pos.y = a.role.y;
      const y = q.pos.y;
      q.update(dt, this);
      if (a.role.y !== undefined) q.pos.y = y;
      const listening = this.speaking === a;
      q.face = d < 9 || listening ? { x: p.x, z: p.z } : null;
      if (listening) q.waveTimer = Math.max(q.waveTimer, 0.05);
      q.pose.talk += ((listening && q.speakTimer > 0 ? 1 : 0) - q.pose.talk) * Math.min(1, dt * 6);
      if (d < 11 && d > 9 && q.waveTimer <= 0 && q.waveCooldown <= 0 && a.role.talk) {
        q.waveTimer = 1.6;
        q.waveCooldown = 20;
      }
      if (!inside) this.renderer.add(q.pos, q.heading, a.role.look, q.pose);
      if (a.role.talk && a.role.prompt && d < nearD && Math.abs(q.pos.y - (p.y - 0.7)) < 2.2) {
        near = a;
        nearD = d;
      }
    }
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => {
      if (inside) return false;
      for (const a of this.actors.values()) {
        if (a.person.id !== id || a.hidden) continue;
        this.renderer.headTop(a.person.pos, a.role.look, a.person.pose.sit, out);
        return true;
      }
      return false;
    });

    const free = !this.panel.open && !inside && !car && !this.player.busy;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const text = near && free ? t(near.role.prompt!).replace('{name}', t(near.role.name)) : null;
    if (text !== this.shown) {
      this.shown = text;
      this.engine.prompts.set('cast', text, 'hand');
    }
    if (near && free && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('cast')) {
      const who = near;
      this.wave(who.role.id, 0.8);
      who.role.talk?.();
    }
  }

  dispose(): void {
    this.renderer.dispose();
    this.bubbles.dispose();
    this.panel.root.remove();
  }

  /** Height of someone's head, for things that hang above them. */
  spot(id: string, out = this.at): THREE.Vector3 | null {
    const a = this.actors.get(id);
    return a ? out.copy(a.person.pos) : null;
  }

  private stand(a: Actor, facing: number): void {
    const q = a.person;
    q.state = 'wait';
    q.timer = 1e9;
    q.target = { kind: 'look', x: q.pos.x, y: q.pos.y, z: q.pos.z, facing };
  }

  /** Walking along: a step behind you, running when you get ahead, and never left behind for good. */
  private tagAlong(a: Actor, d: number, dt: number): void {
    const q = a.person;
    const p = this.player.renderPosition;
    a.think -= dt;
    if (a.think > 0) return;
    a.think = 0.35;
    if (d > 45 && this.player.onGround) {
      q.pos.set(p.x - Math.sin(this.player.facing) * 2, p.y - 0.72, p.z - Math.cos(this.player.facing) * 2);
      this.stand(a, this.player.facing);
      return;
    }
    if (d < 2.4) {
      if (q.state === 'walk') this.stand(a, Math.atan2(p.x - q.pos.x, p.z - q.pos.z));
      return;
    }
    q.jog = d > 6;
    const f = Math.atan2(p.x - q.pos.x, p.z - q.pos.z);
    const x = p.x - Math.sin(f) * 1.7;
    const z = p.z - Math.cos(f) * 1.7;
    q.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: p.y, z, facing: f });
  }
}
