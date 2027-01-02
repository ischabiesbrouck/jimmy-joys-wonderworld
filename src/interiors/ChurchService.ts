import * as THREE from 'three';
import { type Community, type Part, type Service, partAt } from '../config/churchHours';
import type { EventBus } from '../core/EventBus';
import { Random } from '../core/Random';
import { plainClothes, randomLook } from '../entities/npc/CrowdPlanner';
import { type NpcLook, NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import { INTERIOR_LAYER } from './InteriorKit';
import type { InteriorPeople } from './InteriorPeople';
import type { RoomContent, Sanctuary } from './rooms/RoomTypes';

type Pt = [x: number, z: number];
type Role = 'priest' | 'serverL' | 'serverR' | 'reader';
/** The colours of the church's year: green for most of it, white and red for feasts, purple before Christmas and Easter. */
const GREEN = 0x2f6b3c;

/** A habit's look, on a person of their own. */
export function habitLook(c: Community, sister: boolean, rng: Random): NpcLook {
  const look = randomLook(rng);
  for (let i = 0; i < 12 && look.scale < 0.8; i++) Object.assign(look, randomLook(rng));
  plainClothes(look);
  look.lips = false;
  if (sister) {
    look.beard = false;
    look.stubble = 0;
  }
  look.top = new THREE.Color(c.robe);
  look.bottom = new THREE.Color(c.robe);
  look.shoes = new THREE.Color(c.shoes);
  look.robe = true;
  look.skirt = false;
  look.longSleeves = true;
  look.habit = new THREE.Color(sister ? (c.hood === c.robe || c.cord ? c.robe : c.hood) : c.hood);
  look.veil = sister;
  look.cord = c.cord && !sister;
  look.hairStyle = sister ? 0 : rng.pick([0, 0, 5, 5]);
  return look;
}

/**
 * A service in the church you're in. Mass: the priest and two altar servers
 * come up the aisle, someone reads, bread and wine are brought, people go up
 * for communion and are sent home with a blessing. Prayer of the hours: the
 * monks and sisters come in, take their places in the choir and sing psalms,
 * one side after the other. Everyone moves with the parts in config/churchHours.
 */
export class ChurchService implements CrowdContext {
  readonly hazards: Hazard[] = [];
  readonly group = new THREE.Group();
  readonly service: Service;
  part: Part | null = null;
  private readonly events: EventBus;
  private readonly origin: THREE.Vector3;
  private readonly s: Sanctuary;
  private readonly people: InteriorPeople;
  private readonly community: Community;
  private readonly rng: Random;
  private readonly renderer = new NpcRenderer(14);
  private readonly bubbles = new SpeechBubbles();
  private readonly clergy = new Map<Role, Pedestrian>();
  private readonly choir: Pedestrian[] = [];
  private readonly all: Pedestrian[] = [];
  private readonly goal = new Map<Pedestrian, { then: (() => void) | null }>();
  private readonly out = new Set<Pedestrian>();
  private readonly door: Pt;
  private sing = 0;
  private speak = 0;
  private side = 0;
  private bells = 0;
  private ended = false;

  constructor(events: EventBus, hall: { origin: THREE.Vector3; content: RoomContent; people: InteriorPeople }, sanctuary: Sanctuary, service: Service, community: Community, seed: number) {
    this.events = events;
    this.origin = hall.origin;
    this.people = hall.people;
    this.s = sanctuary;
    this.service = service;
    this.community = community;
    this.rng = new Random(seed);
    this.door = [sanctuary.door.x, sanctuary.door.z];
    this.group.add(this.renderer.group, this.bubbles.group);
    this.group.traverse((o) => o.layers.set(INTERIOR_LAYER));
    this.bubbles.onSay = (id, text) => {
      const p = this.all.find((q) => q.id === id);
      if (!p) return;
      p.speakTimer = 1.8;
      events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.6, z: p.pos.z, kid: false, text, id });
    };
  }

  /** `t` seconds into the service (below 0: about to begin). */
  update(dt: number, t: number): void {
    if (dt <= 0) return;
    const part = partAt(this.service.kind, t);
    if (part !== this.part && !this.ended) {
      const first = this.part === null;
      this.part = part;
      this.begin(part, first && t > 12);
    }
    if (this.part && !this.ended) this.sounds(dt, this.part);
    for (const p of [...this.all]) {
      p.update(dt, this);
      if (p.gone) this.drop(p);
    }
    this.renderer.begin();
    for (const p of this.all) this.renderer.add(p.pos, p.heading, p.look, p.pose);
    this.renderer.commit();
    this.bubbles.update(dt, (id, at) => {
      const p = this.all.find((q) => q.id === id);
      return p ? (this.renderer.headTop(p.pos, p.look, p.pose.sit, at), true) : false;
    });
  }

  /** A monk or sister comes in (or is there already) and goes to the choir. */
  enter(index: number, seated: boolean): void {
    const c = this.community;
    const seat = this.s.choir[(index % 2) * (this.s.choir.length / 2) + Math.floor(index / 2)];
    if (!seat || this.choir.length >= c.brothers + c.sisters) return;
    const look = habitLook(c, index >= c.brothers, new Random(index * 97 + c.robe));
    const p = this.add(700 + index, look, seated ? [seat.x, seat.z] : [this.door[0] + this.rng.range(-0.5, 0.5), this.door[1]], 1.95);
    this.choir.push(p);
    const settle = (): void => {
      const now = this.part?.posture ?? 'sit';
      this.pose(p, this.service.kind === 'prayer' ? now : 'sit', seat);
    };
    if (seated) {
      p.heading = seat.facing;
      settle();
      return;
    }
    p.pray = 1;
    this.walk(p, [...this.aisle(p, this.s.front + 0.4), [seat.ax, this.s.front - 0.6], [seat.ax, seat.z], [seat.x, seat.z]], seat.facing, settle);
  }

  /** It's over: everyone walks out. */
  end(): void {
    if (this.ended) return;
    this.ended = true;
    this.choir.forEach((p, i) => {
      p.pray = p.kneel = 0;
      const seat = this.s.choir.find((q) => Math.hypot(q.x - this.local(p)[0], q.z - this.local(p)[1]) < 1.2);
      const x = seat?.ax ?? this.local(p)[0];
      this.leave(p, [[x, this.local(p)[1]], [x, this.s.front - 0.6 + (i % 3) * 0.4]]);
    });
    for (const [role, p] of this.clergy) if (!this.out.has(p)) this.leave(p, this.offPlatform(role));
    if (this.service.kind === 'mass') this.people.disperse();
  }

  get over(): boolean {
    return this.ended;
  }

  get empty(): boolean {
    return this.ended && this.all.length === 0;
  }

  dispose(): void {
    this.people.staffAway = false;
    this.renderer.dispose();
    this.bubbles.dispose();
    this.group.removeFromParent();
  }

  // ---- CrowdContext -----------------------------------------------------------------------------

  groundY(x: number, z: number): number {
    const f = this.s.floor;
    const lx = x - this.origin.x;
    const lz = z - this.origin.z;
    if (lx < f.x0 || lx > f.x1 || lz < f.z0) return this.origin.y;
    // The steps in front of the platform.
    return this.origin.y + this.s.altar.y * THREE.MathUtils.clamp(1 - (lz - f.z1) / 1.05, 0, 1);
  }

  arrive(p: Pedestrian): void {
    if (this.out.has(p)) {
      p.state = 'enter';
      return;
    }
    p.state = 'wait';
    p.timer = 1e9;
    const g = this.goal.get(p);
    this.goal.delete(p);
    g?.then?.();
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(): void {
    // (Nothing drives in here.)
  }

  // ---- moving people about -------------------------------------------------------------------------

  private w([x, z]: Pt): { x: number; z: number } {
    return { x: this.origin.x + x, z: this.origin.z + z };
  }

  private local(p: Pedestrian): Pt {
    return [p.pos.x - this.origin.x, p.pos.z - this.origin.z];
  }

  private add(id: number, look: NpcLook, at: Pt, speed = 1.35): Pedestrian {
    const p = new Pedestrian(id, look, speed);
    const w = this.w(at);
    p.pos.set(w.x, this.groundY(w.x, w.z), w.z);
    p.heading = Math.PI;
    p.appear = 1;
    p.state = 'wait';
    p.timer = 1e9;
    p.target = { kind: 'look', x: w.x, y: p.pos.y, z: w.z, facing: Math.PI };
    this.all.push(p);
    return p;
  }

  private drop(p: Pedestrian): void {
    this.all.splice(this.all.indexOf(p), 1);
    const i = this.choir.indexOf(p);
    if (i >= 0) this.choir.splice(i, 1);
    for (const [role, q] of this.clergy) if (q === p) this.clergy.delete(role);
    this.out.delete(p);
    this.bubbles.release(p.id);
  }

  private walk(p: Pedestrian, path: Pt[], facing: number, then: (() => void) | null = null): void {
    p.kneel = 0;
    const end = this.w(path[path.length - 1] as Pt);
    this.goal.set(p, { then });
    p.setRoute(path.map((q) => ({ ...this.w(q), crossing: false })), { kind: 'look', ...end, y: this.origin.y, facing });
  }

  /** Straight to a place (when you come in halfway). */
  private put(p: Pedestrian, at: Pt, facing: number): void {
    const w = this.w(at);
    p.pos.set(w.x, this.groundY(w.x, w.z), w.z);
    p.heading = facing;
    p.state = 'wait';
    p.timer = 1e9;
    p.target = { kind: 'look', ...w, y: p.pos.y, facing };
  }

  /** Down the middle, from where they stand to `z`. */
  private aisle(p: Pedestrian, z: number): Pt[] {
    const x = THREE.MathUtils.clamp(this.local(p)[0], -0.6, 0.6);
    return [[x, z]];
  }

  private leave(p: Pedestrian, first: Pt[]): void {
    this.out.add(p);
    const x = this.rng.range(-0.6, 0.6);
    this.walk(p, [...first, [x, this.s.front], [x, this.door[1] + 0.6]], 0);
  }

  /** Sit, stand or kneel at a choir seat. */
  private pose(p: Pedestrian, posture: Part['posture'], seat: Sanctuary['choir'][number]): void {
    // (There is no kneeling board in the choir: they stand and bow their heads.)
    const step = posture === 'sit' ? 0 : 0.42;
    this.put(p, [seat.x + Math.sin(seat.facing) * step, seat.z], seat.facing);
    p.state = posture === 'sit' ? 'sit' : 'wait';
    p.pray = posture === 'sit' ? 0 : 1;
  }

  // ---- the parts of the service ------------------------------------------------------------------------

  private begin(part: Part, already: boolean): void {
    if (this.service.kind === 'prayer') {
      this.choir.forEach((p) => {
        if (this.goal.has(p)) return;
        const [x, z] = this.local(p);
        const seat = this.s.choir.find((q) => Math.hypot(q.x - x, q.z - z) < 0.8);
        if (seat) this.pose(p, part.posture, seat);
      });
      if (part.id === 'reading') this.say(this.choir[0], '📖');
      return;
    }
    this.mass(part, already);
  }

  private clergyLook(role: Role): NpcLook {
    const rng = new Random(this.community.robe ^ role.length);
    const priest = this.people.staffLook;
    const look: NpcLook = { ...(role === 'priest' && priest ? priest : randomLook(rng)) };
    if (role === 'reader') {
      for (let i = 0; i < 12 && look.scale < 0.8; i++) Object.assign(look, randomLook(rng));
      return look;
    }
    const linen = new THREE.Color(0xf4f0e6);
    plainClothes(look);
    look.top = linen;
    look.longSleeves = true;
    look.robe = true;
    look.skirt = false;
    look.shoes = new THREE.Color(0x15131a);
    if (role === 'priest') {
      look.bottom = linen;
      look.chasuble = new THREE.Color(GREEN);
      look.collar = false;
    } else {
      look.bottom = new THREE.Color(0x8c1d22);
      look.scale = 0.84;
      look.hairStyle = role === 'serverL' ? 0 : 2;
      look.glasses = look.beard = look.lips = false;
      look.stubble = look.age = 0;
      look.hair = new THREE.Color(role === 'serverL' ? 0x5a3825 : 0x2b1d14);
    }
    return look;
  }

  /** Where each of them stands in each part (room coordinates), and which way they look. */
  private place(role: Role, part: string): { at: Pt; facing: number } {
    const a = this.s.altar;
    const behind: Pt = [a.x, a.z - 1.02];
    const chairs: Pt = [a.x + a.w / 2 + 0.55, a.z - 0.9];
    if (role === 'priest') {
      if (part === 'readings') return { at: chairs, facing: 0 };
      if (part === 'gospel' || part === 'homily') return { at: [this.s.ambo.x, this.s.ambo.z], facing: 0 };
      if (part === 'communion') return { at: [0, this.s.front - 0.75], facing: 0 };
      return { at: behind, facing: 0 };
    }
    if (role === 'reader') return { at: [this.s.ambo.x, this.s.ambo.z], facing: 0 };
    const s = role === 'serverL' ? -1 : 1;
    if (part === 'consecration') return { at: [a.x + s * (a.w / 2 - 0.4), a.z + 1.5], facing: Math.PI };
    if (part === 'communion' && s > 0) return { at: [1, this.s.front - 0.95], facing: -0.4 };
    return { at: [a.x + s * (a.w / 2 + 0.45), a.z - 0.2], facing: 0 };
  }

  /** From the altar down to the floor of the nave (or up), round the altar rather than through it. */
  private offPlatform(role: Role): Pt[] {
    const p = this.clergy.get(role);
    const a = this.s.altar;
    const [x, z] = p ? this.local(p) : [0, 0];
    const s = role === 'serverL' ? -1 : 1;
    if (z > a.z + 1) return [[x, Math.max(z, this.s.floor.z1 + 1.2)]];
    return [[s * (a.w / 2 + 0.45), z], [s * (a.w / 2 + 0.45), a.z + 1.2], [s * 0.7, this.s.floor.z1 + 1.2]];
  }

  private ontoPlatform(role: Role, to: Pt): Pt[] {
    const p = this.clergy.get(role);
    const a = this.s.altar;
    const [x, z] = p ? this.local(p) : [0, 0];
    const s = role === 'serverL' ? -1 : 1;
    const behindTo = to[1] < a.z + 1;
    const behindNow = z < a.z + 1;
    if (behindTo && behindNow) return Math.abs(x - to[0]) > a.w / 2 && Math.abs(z - to[1]) > 0.5 ? [[x, a.z - 1.1], to] : [to];
    const path: Pt[] = [];
    if (behindNow) path.push([s * (a.w / 2 + 0.45), z], [s * (a.w / 2 + 0.45), a.z + 1.2]);
    if (behindTo) path.push([s * 0.6, Math.max(this.s.floor.z1 + 1.2, a.z + 2)], [s * (a.w / 2 + 0.45), a.z + 1.2], [s * (a.w / 2 + 0.45), to[1]]);
    return [...path, to];
  }

  private send(role: Role, part: string, already: boolean): void {
    const p = this.clergy.get(role);
    if (!p) return;
    const { at, facing } = this.place(role, part);
    if (already) this.put(p, at, facing);
    else {
      const [x, z] = this.local(p);
      if (Math.hypot(x - at[0], z - at[1]) > 0.4) this.walk(p, this.ontoPlatform(role, at), facing);
    }
  }

  private mass(part: Part, already: boolean): void {
    const { people } = this;
    people.staffAway = true;
    people.setPosture(part.posture);
    if (this.clergy.size === 0) {
      const roles: Role[] = ['serverL', 'serverR', 'priest'];
      roles.forEach((role, i) => {
        const p = this.add(710 + i, this.clergyLook(role), [role === 'priest' ? 0 : i ? 0.5 : -0.5, this.door[1] - (role === 'priest' ? 0 : 1.5)], 1.75);
        p.pray = 1;
        this.clergy.set(role, p);
      });
    }
    const priest = this.clergy.get('priest');
    for (const p of this.clergy.values()) p.orans = p.kneel = 0;
    if (part.id === 'recession') {
      if (already) return;
      for (const [role, p] of this.clergy) {
        p.pray = role === 'reader' ? 0 : 1;
        this.leave(p, this.offPlatform(role));
      }
      return;
    }
    for (const role of ['serverL', 'serverR', 'priest'] as const) this.send(role, part.id, already);
    if (part.id === 'readings') {
      // Someone from the pews reads aloud.
      const reader = this.add(713, this.clergyLook('reader'), [-0.8, this.s.front + 0.6]);
      this.clergy.set('reader', reader);
      const { at } = this.place('reader', part.id);
      if (already) this.put(reader, at, 0);
      else this.walk(reader, [[at[0], this.s.front - 0.9], [at[0], at[1] + 1], [at[0] + 0.8, at[1] + 0.4], at], 0);
    } else if (part.id === 'gospel') {
      const reader = this.clergy.get('reader');
      if (reader) {
        this.clergy.delete('reader');
        this.out.add(reader);
        const x = this.local(reader)[0];
        this.walk(reader, [[x + 0.8, this.s.ambo.z + 0.6], [-0.8, this.s.front - 0.6], [-0.8, this.s.front + 0.9]], 0);
      }
    }
    if (!priest) return;
    const open = part.id === 'greeting' || part.id === 'father' || part.id === 'blessing' || part.id === 'consecration';
    priest.pray = open || part.id === 'homily' || part.id === 'communion' ? 0 : 1;
    if (open) window.setTimeout(() => (priest.orans = this.part === part ? 1 : 0), already ? 0 : 1800);
    if (part.id === 'consecration') {
      this.bells = 5;
      for (const role of ['serverL', 'serverR'] as const) {
        const p = this.clergy.get(role);
        const g = p && this.goal.get(p);
        if (p && g) g.then = () => (p.kneel = p.pray = 1);
        else if (p) p.kneel = p.pray = 1;
      }
    }
    if (part.id === 'communion') {
      priest.photoTimer = 0;
      people.goUp(0, this.s.front + 0.45, 9);
    }
    if (part.id === 'peace') people.greetNeighbours();
  }

  private say(p: Pedestrian | undefined, text: string): void {
    if (p) this.bubbles.say(p.id, text, 2.4);
  }

  /** Organ, song, reading aloud and the little altar bell. */
  private sounds(dt: number, part: Part): void {
    this.sing -= dt;
    this.speak -= dt;
    const a = this.s.altar;
    const at = { x: this.origin.x + a.x, y: this.origin.y + 3, z: this.origin.z + a.z };
    if (this.bells > 0) {
      this.bells -= dt;
      if (this.bells <= 0) this.events.emit('church:sound', { kind: 'altarBell', ...at });
    }
    if (this.sing <= 0 && (part.sound === 'organ' || part.sound === 'chant')) {
      this.sing = part.sound === 'organ' ? 9.6 : 7.4;
      this.side = 1 - this.side;
      this.events.emit('church:sound', { kind: part.sound, ...at, turn: this.side });
      if (part.sound === 'chant') {
        // The two sides of the choir take turns.
        const half = this.choir.filter((p) => p.pos.x - this.origin.x > 0 === (this.side === 1));
        for (const p of half) p.speakTimer = 6.4;
        this.say(half[0], '🎶');
      }
    }
    if (this.speak <= 0 && part.sound === 'voice') {
      this.speak = 3.1;
      const who = this.service.kind === 'prayer' ? this.choir[0] : part.id === 'readings' ? this.clergy.get('reader') : this.clergy.get('priest');
      if (who && !this.goal.has(who)) this.say(who, part.id === 'readings' || part.id === 'gospel' || part.id === 'reading' ? '📖' : part.id === 'homily' ? '💬' : '🙏');
    }
  }
}
