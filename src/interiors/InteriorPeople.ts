import * as THREE from 'three';
import type { I18n } from '../core/I18n';
import type { Random } from '../core/Random';
import { inUniform, plainClothes, randomLook } from '../entities/npc/CrowdPlanner';
import { CrowdSocial } from '../entities/npc/CrowdSocial';
import { NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import type { Waypoint } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { Poi } from '../world/city/Poi';
import { INTERIOR_LAYER } from './InteriorKit';
import type { RoomContent, RoomSpot } from './rooms/RoomTypes';

export type Posture = 'sit' | 'stand' | 'kneel';

/**
 * Everyone inside a building: staff at their posts (teacher, guide,
 * shopkeeper, firefighters) and visitors who sit, browse, look at things,
 * chat, wave at the explorer and every now and then wander to another spot
 * along the open aisle.
 */
export class InteriorPeople implements CrowdContext {
  readonly hazards: Hazard[] = [];
  readonly group = new THREE.Group();
  private readonly origin: THREE.Vector3;
  private readonly content: RoomContent;
  private readonly rng: Random;
  private readonly renderer: NpcRenderer;
  private readonly capacity: number;
  private readonly bubbles = new SpeechBubbles();
  private readonly social: CrowdSocial;
  private readonly people: Pedestrian[] = [];
  private readonly spotOf = new Map<Pedestrian, RoomSpot>();
  private readonly taken = new Set<RoomSpot>();
  private readonly staff = new Set<Pedestrian>();
  private readonly byId = new Map<number, Pedestrian>();
  private chatter = 2;
  /** Seat-belt sign on: everyone goes to a seat and stays there. */
  private hold = false;
  /** Shops (and the library desk): visitors go up to the counter now and then. */
  counter: 'shop' | 'library' | null = null;
  private readonly paying = new Set<Pedestrian>();
  private readonly later: Array<{ p: Pedestrian; at: number; text: string }> = [];
  private clock = 0;
  /** During Mass everyone in the pews sits, stands or kneels together (each a moment after the other). */
  private posture: Posture | null = null;
  private before: Posture | null = null;
  private changed = -10;
  /** Who came only for the service, and who is on the way out. */
  private readonly guests = new Set<Pedestrian>();
  private readonly leaving = new Set<Pedestrian>();
  private readonly arriving: number[] = [];
  /** Going up for communion, or on the way back to the pew. */
  private readonly procession = new Map<Pedestrian, { stage: 'wait' | 'up' | 'there' | 'back'; at: number; x: number; z: number }>();
  /** The one at the desk is needed elsewhere (the priest says Mass). */
  staffAway = false;
  private nextId = 1;

  constructor(origin: THREE.Vector3, content: RoomContent, rng: Random, i18n: I18n) {
    this.origin = origin;
    this.content = content;
    this.rng = rng;
    const staffSpots = content.spots.filter((s) => s.who === 'staff');
    this.capacity = staffSpots.length + content.visitors + (content.extra ?? 0);
    this.renderer = new NpcRenderer(staffSpots.length + content.visitors + (content.extra ?? 0) + 2);
    this.social = new CrowdSocial(i18n, this.bubbles, rng);
    this.group.add(this.renderer.group, this.bubbles.group);

    let id = 1;
    for (const spot of staffSpots) {
      const look = randomLook(rng);
      for (let i = 0; i < 8 && look.scale < 0.8; i++) Object.assign(look, randomLook(rng));
      const uniform = spot.uniform ?? content.uniform;
      if (uniform) inUniform(look, uniform[0], uniform[1]);
      if (spot.priest) {
        plainClothes(look);
        look.lips = false;
        look.top.setHex(0x17171b);
        look.bottom.setHex(0x17171b);
        look.shoes.setHex(0x111111);
        look.robe = true;
        look.collar = true;
        look.skirt = false;
        if (![0, 4, 5, 8].includes(look.hairStyle ?? 0)) look.hairStyle = 0;
      }
      this.add(id++, look, spot, true);
    }
    const open = content.spots.filter((s) => s.who !== 'staff');
    for (let v = 0; v < content.visitors && open.length > 0; v++) {
      const look = randomLook(rng);
      const child = rng.next() < content.kids;
      for (let i = 0; i < 10 && (look.scale < 0.8) !== child; i++) Object.assign(look, randomLook(rng));
      const free = open.filter((s) => !this.taken.has(s) && (s.who !== 'kid' || look.scale < 0.8));
      // (Kids-only seats left and this is a grown-up: skip them, the next visitor may fit.)
      if (free.length === 0) continue;
      this.add(id++, look, rng.pick(free));
    }
    this.nextId = id;
    this.group.traverse((o) => o.layers.set(INTERIOR_LAYER));
  }

  /** Hear what people say (for their voices). */
  listen(cb: (x: number, y: number, z: number, kid: boolean, text: string, id: number) => void): void {
    this.bubbles.onSay = (id, text) => {
      const p = this.byId.get(id);
      if (p) p.speakTimer = 1.4;
      if (p) cb(p.pos.x, p.pos.y + 1.5 * p.look.scale, p.pos.z, p.look.scale < 0.8, text, id);
    };
  }

  /**
   * Seat belts on (take-off, landing): visitors who are up go back to a seat
   * and stay seated. Off (cruising): some of them get up now and then.
   */
  setHold(on: boolean): void {
    if (on === this.hold) return;
    this.hold = on;
    for (const p of this.people) {
      if (this.staff.has(p)) continue;
      const spot = this.spotOf.get(p);
      if (on) p.timer = spot?.kind === 'sit' && p.state === 'sit' ? 1e9 : 0.2;
      else if (p.state === 'sit') p.timer = this.rng.range(4, 70);
    }
  }

  // ---- a service in church ---------------------------------------------------------------------

  get staffLook(): ReturnType<typeof randomLook> | null {
    return [...this.staff][0]?.look ?? null;
  }

  /** Sit, stand or kneel together; null: as everybody likes. */
  setPosture(posture: Posture | null): void {
    if (posture === this.posture) return;
    this.before = this.posture;
    this.posture = posture;
    this.changed = this.clock;
    if (posture === null) for (const p of this.people) p.kneel = p.pray = 0;
  }

  /** More people come in for the service: already in the pews, or one by one through the door. */
  gather(count: number, seated: boolean): void {
    if (seated) for (let i = 0; i < count; i++) this.guest(true);
    else for (let i = 0; i < count; i++) this.arriving.push(this.clock + i * 1.1 + this.rng.range(0, 0.6));
  }

  private guest(seated: boolean): void {
    // The front pews fill up first.
    const free = this.content.spots.filter((s) => s.kind === 'sit' && s.who !== 'staff' && !this.taken.has(s) && !this.blocked?.(s.x, s.z)).sort((a, b) => a.z - b.z);
    const spot = free[Math.floor(this.rng.next() ** 1.6 * free.length)];
    if (!spot || this.people.length >= this.capacity) return;
    const p = this.add(this.nextId++, randomLook(this.rng), spot);
    this.guests.add(p);
    if (seated) return;
    const door = this.content.sanctuary?.door ?? { x: 0, z: this.content.aisleZ };
    const at = this.w(door.x + this.rng.range(-0.6, 0.6), door.z);
    p.pos.set(at.x, this.origin.y, at.z);
    p.heading = Math.PI;
    p.appear = 0;
    p.pose.sit = 0;
    p.setRoute([[spot.ax ?? spot.x, spot.az ?? spot.z], [spot.x, spot.z]].map(([x, z]) => ({ ...this.w(x!, z!), crossing: false })), this.poi(spot));
  }

  /** The service is over: those who came for it walk out. */
  disperse(): void {
    this.setPosture(null);
    this.arriving.length = 0;
    this.procession.clear();
    for (const p of this.guests) {
      const spot = this.spotOf.get(p);
      const door = this.content.sanctuary?.door ?? { x: 0, z: this.content.aisleZ };
      this.leaving.add(p);
      const out = this.w(door.x + this.rng.range(-0.7, 0.7), door.z + 0.6);
      p.setRoute([...(spot ? [{ ...this.w(spot.ax ?? spot.x, spot.az ?? spot.z), crossing: false }] : []), { ...out, crossing: false }], { kind: 'door', ...out, y: this.origin.y, facing: 0 });
      if (spot) this.taken.delete(spot);
      this.spotOf.delete(p);
    }
    this.guests.clear();
    this.hold = false;
    // The others stay a while, and then go on looking around.
    for (const p of this.people) if (this.spotOf.get(p)?.kind === 'sit' && !this.staff.has(p) && p.state !== 'walk') p.timer = this.rng.range(3, 40);
  }

  /** The front pews go up to (x, z) one after the other, and back to their places. */
  goUp(x: number, z: number, count: number): void {
    const near = this.people.filter((p) => this.inPew(p) && p.look.scale > 0.8).sort((a, b) => (this.spotOf.get(a)?.z ?? 0) - (this.spotOf.get(b)?.z ?? 0) || Math.abs(a.pos.x - this.origin.x) - Math.abs(b.pos.x - this.origin.x));
    near.slice(0, count).forEach((p, i) => this.procession.set(p, { stage: 'wait', at: this.clock + 0.5 + i * 1.25, x: x + (i % 2 ? 0.5 : -0.5), z }));
  }

  /** People turn to each other and wish each other peace. */
  greetNeighbours(): void {
    for (const p of this.people) {
      if (!this.inPew(p)) continue;
      const other = this.people.filter((q) => q !== p && this.inPew(q)).sort((a, b) => a.pos.distanceToSquared(p.pos) - b.pos.distanceToSquared(p.pos))[0];
      if (!other || other.pos.distanceToSquared(p.pos) > 9) continue;
      p.face = { x: other.pos.x, z: other.pos.z };
      p.waveTimer = 1.6 + this.rng.range(0, 1.4);
    }
  }

  /** Someone sits (or is about to sit) at this place in the room. */
  seatTaken(x: number, z: number): boolean {
    for (const s of this.taken) if (s.kind === 'sit' && Math.abs(s.x - x) < 0.6 && Math.abs(s.z - z) < 0.4) return true;
    return false;
  }

  /** A place that must stay free (the explorer sits there). */
  blocked: ((x: number, z: number) => boolean) | null = null;

  private inPew(p: Pedestrian): boolean {
    return !this.staff.has(p) && !this.procession.has(p) && this.spotOf.get(p)?.kind === 'sit' && (p.state === 'sit' || p.state === 'wait');
  }

  private service(dt: number): void {
    while (this.arriving.length > 0 && this.arriving[0]! <= this.clock) {
      this.arriving.shift();
      this.guest(false);
    }
    const k = Math.min(1, dt * 3.5);
    for (const p of this.people) {
      if (!this.posture || !this.inPew(p)) continue;
      const spot = this.spotOf.get(p)!;
      const want = this.clock - this.changed > (p.id % 9) * 0.14 ? this.posture : (this.before ?? 'sit');
      p.state = want === 'sit' ? 'sit' : 'wait';
      p.timer = 1e9;
      const at = this.w(spot.x, spot.z + Math.cos(spot.facing) * (want === 'sit' ? 0 : 0.33));
      p.pos.x += (at.x - p.pos.x) * k;
      p.pos.z += (at.z - p.pos.z) * k;
      p.kneel = want === 'kneel' ? 1 : 0;
      p.pray = want === 'kneel' ? 1 : 0;
      if (p.waveTimer <= 0) p.face = null;
    }
    for (const [p, w] of this.procession) {
      const spot = this.spotOf.get(p);
      if (!spot) continue;
      const aisle = { ...this.w(w.x, spot.az ?? spot.z), crossing: false };
      if (w.stage === 'wait' && this.clock >= w.at) {
        w.stage = 'up';
        p.kneel = 0;
        p.pray = 1;
        const to = this.w(w.x, w.z);
        p.setRoute([{ ...this.w(spot.x, spot.az ?? spot.z), crossing: false }, aisle, { ...to, crossing: false }], { kind: 'look', ...to, y: this.origin.y, facing: Math.PI });
      } else if (w.stage === 'there' && this.clock >= w.at) {
        w.stage = 'back';
        p.setRoute([aisle, { ...this.w(spot.x, spot.az ?? spot.z), crossing: false }, { ...this.w(spot.x, spot.z), crossing: false }], this.poi(spot));
      }
    }
  }

  /** Who stands behind the counter (the staff member at a 'work' post, else the first one). */
  private desk(): Pedestrian | undefined {
    const all = [...this.staff];
    return all.find((s) => this.spotOf.get(s)?.kind === 'work') ?? all[0];
  }

  /** The staff member closest to (x, z) within `range` m, if any. */
  nearestStaff(x: number, z: number, range: number): Pedestrian | null {
    if (this.staffAway) return null;
    let best: Pedestrian | null = null;
    let bestD = range;
    for (const p of this.staff) {
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** A staff member turns to the explorer, waves and says something. */
  greet(p: Pedestrian, x: number, z: number, text: string): void {
    p.face = { x, z };
    p.waveTimer = 1.4;
    this.bubbles.say(p.id, text, 2.6);
  }

  /** Room → world coordinates. */
  private w(x: number, z: number): { x: number; z: number } {
    return { x: this.origin.x + x, z: this.origin.z + z };
  }

  private poi(spot: RoomSpot): Poi {
    const p = this.w(spot.x, spot.z);
    return { kind: 'look', x: p.x, y: this.origin.y, z: p.z, facing: spot.facing };
  }

  private add(id: number, look: ReturnType<typeof randomLook>, spot: RoomSpot, staff = false): Pedestrian {
    const p = new Pedestrian(id, look, look.scale < 0.8 ? 1.1 : 1.3);
    // (Before they take their place: staff stay at their post, visitors move on after a while.)
    if (staff) this.staff.add(p);
    const at = this.w(spot.x, spot.z);
    p.pos.set(at.x, this.origin.y, at.z);
    p.heading = spot.facing;
    p.appear = 1;
    p.target = this.poi(spot);
    this.people.push(p);
    this.byId.set(id, p);
    this.claim(p, spot);
    this.arrive(p);
    // Stagger so not everyone gets up at once.
    p.timer *= this.rng.range(0.2, 1);
    return p;
  }

  private claim(p: Pedestrian, spot: RoomSpot): void {
    const old = this.spotOf.get(p);
    if (old) this.taken.delete(old);
    this.spotOf.set(p, spot);
    this.taken.add(spot);
  }

  // ---- CrowdContext ----------------------------------------------------------

  groundY(): number {
    return this.origin.y;
  }

  arrive(p: Pedestrian): void {
    if (this.leaving.has(p)) {
      p.state = 'enter';
      return;
    }
    const w = this.procession.get(p);
    if (w?.stage === 'up') {
      w.stage = 'there';
      w.at = this.clock + 1.1;
      p.state = 'wait';
      p.timer = 1e9;
      return;
    }
    if (w?.stage === 'back') {
      this.procession.delete(p);
      p.pray = 0;
    }
    if (this.paying.has(p)) {
      // At the counter: coins (or a library card) on the counter, a smile back from behind it.
      p.state = 'wait';
      p.timer = 3.2;
      const desk = this.desk();
      this.bubbles.say(p.id, this.rng.pick(this.counter === 'library' ? ['📕', '📚🙂', '🪪📖'] : ['🪙', '🪙🪙', '💳', '🛍️🙂']), 2);
      if (desk) {
        desk.face = { x: p.pos.x, z: p.pos.z };
        this.later.push({ p: desk, at: this.clock + 1.3, text: this.rng.pick(this.counter === 'library' ? ['📕✅', '😊', '🤫👍'] : ['🙏', '😊', '🧾🙂', '👍']) });
      }
      return;
    }
    const spot = this.spotOf.get(p);
    if (!spot) return;
    const at = this.w(spot.x, spot.z);
    p.pos.x = at.x;
    p.pos.z = at.z;
    const staff = this.staff.has(p);
    p.state = spot.kind === 'sit' ? 'sit' : spot.kind === 'browse' ? 'browse' : spot.kind === 'look' ? 'look' : 'wait';
    if (spot.kind === 'look' && this.rng.chance(0.3)) p.photoTimer = 2.4;
    p.timer = staff || (this.hold && spot.kind === 'sit') ? 1e9 : spot.kind === 'sit' ? this.rng.range(25, 60) : this.rng.range(8, 20);
  }

  finished(p: Pedestrian): void {
    const cur = this.spotOf.get(p);
    const child = p.look.scale < 0.8;
    // In shops (and at the library desk) people now and then go to the counter to pay or check out a book.
    if (this.counter && cur && !this.hold && !this.paying.has(p) && this.rng.chance(0.35)) {
      const desk = this.desk();
      const spot = desk ? this.spotOf.get(desk) : undefined;
      if (desk && spot) {
        const fx = spot.x + Math.sin(spot.facing) * 1.3 + this.rng.range(-0.3, 0.3);
        const fz = spot.z + Math.cos(spot.facing) * 1.3;
        const aisle = this.content.aisleZ;
        const pts: Array<[number, number]> = [[cur.ax ?? cur.x, cur.az ?? cur.z], [cur.ax ?? cur.x, aisle], [fx, aisle], [fx, fz]];
        this.paying.add(p);
        p.setRoute(pts.map(([x, z]) => ({ ...this.w(x, z), crossing: false })), { kind: 'look', ...this.w(fx, fz), y: this.origin.y, facing: spot.facing + Math.PI });
        return;
      }
    }
    this.paying.delete(p);
    const free = this.content.spots.filter((s) => !this.taken.has(s) && s.who !== 'staff' && (s.who !== 'kid' || child) && (!this.hold || s.kind === 'sit'));
    if (free.length === 0 || !cur) {
      p.timer = this.rng.range(5, 10);
      return;
    }
    const next = this.rng.pick(free);
    this.claim(p, next);
    // Via the approach points and the open aisle, so nobody walks through desks.
    const aisle = this.content.aisleZ;
    const pts: Array<[number, number]> = [
      [cur.ax ?? cur.x, cur.az ?? cur.z], [cur.ax ?? cur.x, aisle], [next.ax ?? next.x, aisle], [next.ax ?? next.x, next.az ?? next.z], [next.x, next.z],
    ];
    const path: Waypoint[] = pts.map(([x, z]) => ({ ...this.w(x, z), crossing: false }));
    p.setRoute(path, this.poi(next));
  }

  reroute(p: Pedestrian): void {
    this.arrive(p);
  }

  // ---- per frame ---------------------------------------------------------------

  update(dt: number, player: Player, hour: number): void {
    if (dt <= 0) return;
    this.clock += dt;
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      if (!l || this.clock < l.at) continue;
      this.bubbles.say(l.p.id, l.text, 2);
      l.p.waveTimer = 0.8;
      this.later.splice(i, 1);
    }
    const me = player.renderPosition;
    this.service(dt);
    for (let i = this.people.length - 1; i >= 0; i--) {
      const p = this.people[i]!;
      if (!p.gone) continue;
      this.people.splice(i, 1);
      this.byId.delete(p.id);
      this.leaving.delete(p);
      this.bubbles.release(p.id);
    }
    for (const p of this.people) {
      p.lookAt = !this.posture && Math.abs(p.pos.x - me.x) < 6 && Math.abs(p.pos.z - me.z) < 6 ? { x: me.x, z: me.z } : null;
      p.update(dt, this);
    }
    // Staff stay at their posts; visitors chat and greet.
    if (!this.posture) this.social.update(dt, this.people.filter((p) => !this.staff.has(p) && !this.leaving.has(p)), player, hour, 'dry', (p) => this.finished(p));
    this.chatter -= dt;
    if (this.chatter <= 0 && !this.posture) {
      this.chatter = this.rng.range(1.5, 3.5);
      const p = this.rng.pick(this.people);
      if (p && !this.bubbles.speaking(p.id)) this.bubbles.say(p.id, this.rng.pick(this.content.lines), 2.2);
    }
    this.bubbles.update(dt, (id, out) => {
      const p = this.byId.get(id);
      return p ? (this.renderer.headTop(p.pos, p.look, p.pose.sit, out), true) : false;
    });
    this.renderer.begin();
    for (const p of this.people) if (!this.staffAway || !this.staff.has(p)) this.renderer.add(p.pos, p.heading, p.look, p.pose);
    this.renderer.commit();
  }

  dispose(): void {
    this.renderer.dispose();
    this.bubbles.dispose();
    this.group.removeFromParent();
  }
}
