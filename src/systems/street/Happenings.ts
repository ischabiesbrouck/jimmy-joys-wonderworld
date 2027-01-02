import * as THREE from 'three';
import type { StringKey } from '../../core/I18n';
import type { StrayDog } from '../../entities/npc/Dogs';
import type { Pedestrian } from '../../entities/npc/Pedestrian';
import { type Happening, type Spot, type Stage, type Trail, hold } from './Stage';

const TAU = Math.PI * 2;

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

/** What they all share: the people, the props, and leaving. */
abstract class Scene implements Happening {
  readonly at: Spot = { x: 0, z: 0 };
  protected t = 0;
  protected readonly cast: Pedestrian[] = [];
  protected readonly props: THREE.Object3D[] = [];
  protected readonly stage: Stage;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  update(dt: number): boolean {
    this.t += dt;
    const lead = this.cast[0];
    if (lead) {
      (this.at as Spot).x = lead.pos.x;
      (this.at as Spot).z = lead.pos.z;
    }
    return this.play(dt);
  }

  protected abstract play(dt: number): boolean;

  protected prop(o: THREE.Object3D): THREE.Object3D {
    this.props.push(o);
    return this.stage.prop(o);
  }

  protected drop(o: THREE.Object3D): void {
    o.removeFromParent();
    o.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    const i = this.props.indexOf(o);
    if (i >= 0) this.props.splice(i, 1);
  }

  /** Someone from the group says one of these now and then. */
  protected chatter(dt: number, every: number, lines: readonly string[]): void {
    if (this.stage.rng.next() > dt / every) return;
    const p = this.stage.rng.pick(this.cast);
    if (p.state !== 'enter') this.stage.say(p, this.stage.rng.pick(lines), 2);
  }

  dispose(): void {
    for (const p of this.cast) this.stage.leave(p);
    for (const o of [...this.props]) this.drop(o);
  }
}

/** A group on its way along a trail: everyone has a place behind the first one. */
abstract class Parade extends Scene {
  protected s = 0;
  protected readonly trail: Trail;
  protected readonly places: Array<{ back: number; side: number }> = [];

  constructor(stage: Stage, trail: Trail) {
    super(stage);
    this.trail = trail;
  }

  protected join(p: Pedestrian, back: number, side: number): Pedestrian {
    this.cast.push(p);
    this.places.push({ back, side });
    return p;
  }

  /** Where the group starts: out of sight, but not so far that it takes forever (and with the last one on the trail). */
  protected ready(): void {
    const me = this.stage.player.renderPosition;
    this.s = Math.max(...this.places.map((q) => q.back), this.trail.closest(me.x, me.z) - 42);
    this.cast.forEach((p, i) => {
      const at = this.trail.at(this.s - this.places[i]!.back, this.places[i]!.side);
      p.pos.set(at.x, this.stage.groundY(at.x, at.z), at.z);
      p.heading = p.playHeading = at.heading;
    });
  }

  /** On they go; true when everybody has left at the end. */
  protected march(speed: number, dt: number, weave = 0): boolean {
    this.s += speed * dt;
    let gone = 0;
    this.cast.forEach((p, i) => {
      const { back, side } = this.places[i]!;
      const s = this.s - back;
      if (p.state === 'enter' || p.gone) return void gone++;
      const at = this.trail.at(s, side + Math.sin(this.t * 0.6 + i * 2.1) * weave);
      this.stage.place(p, at.x, at.z, at.heading, dt);
      if (s >= this.trail.length - 0.5) this.stage.leave(p);
    });
    return gone >= this.cast.length;
  }
}

/** A running club, out for a jog together. */
export class Joggers extends Parade {
  private readonly speed: number;

  constructor(stage: Stage, trail: Trail) {
    super(stage, trail);
    const { rng } = stage;
    const shirt = new THREE.Color(rng.pick([0xf07830, 0x2ab0b0, 0xd8322a, 0x2f6fd6]));
    const start = trail.at(0);
    for (let i = 0; i < 5; i++) {
      const p = stage.person(start, start.heading, 'adult', { top: shirt, bottom: new THREE.Color(0x23262d), shoes: new THREE.Color(rng.pick([0xffffff, 0xf2c230, 0xff7eb6])), longSleeves: false, skirt: false });
      this.join(p, i * 1.15 + rng.range(0, 0.4), (i % 2 ? 0.45 : -0.45) + rng.range(-0.1, 0.1));
    }
    this.speed = rng.range(2.7, 3.1);
    this.ready();
  }

  protected play(dt: number): boolean {
    this.chatter(dt, 4, ['😅', '💪', '🏃', this.stage.t('streetRun1'), this.stage.t('streetRun2')]);
    return this.march(this.speed, dt, 0.12);
  }
}

/** Visitors behind a guide with a flag: they stop, listen, look up and take pictures. */
export class Tour extends Parade {
  private readonly flag: THREE.Object3D;
  private readonly stop: number;
  private rest = -1;
  private line = 0;

  constructor(stage: Stage, trail: Trail) {
    super(stage, trail);
    const start = trail.at(0);
    this.join(stage.person(start, 0, 'adult', { top: new THREE.Color(0xf07830) }), 0, 0).perform('flag', 1e9);
    for (let i = 0; i < 6; i++) this.join(stage.person(start, 0, stage.rng.chance(0.2) ? 'child' : 'adult'), 1.7 + Math.floor(i / 2) * 1.15 + stage.rng.range(0, 0.3), i % 2 ? 0.5 : -0.5);
    const me = stage.player.renderPosition;
    this.stop = trail.closest(me.x, me.z) - 4;
    const flag = new THREE.Group();
    flag.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6), stage.material(0x8a8f96), 0, 0.35, 0), mesh(new THREE.BoxGeometry(0.012, 0.26, 0.4), stage.material(0xf07830), 0, 0.75, 0.2));
    this.flag = this.prop(flag);
    this.ready();
  }

  protected play(dt: number): boolean {
    const { stage } = this;
    const guide = this.cast[0]!;
    hold(this.flag, guide, 0.21, 1.72, 0.2);
    if (this.line === 0 && this.rest < 0 && this.s >= this.stop) this.rest = 11;
    if (this.rest > 0) {
      this.rest -= dt;
      // The guide turns round and tells them something; they take it all in.
      guide.playSpeed = 0;
      const back = this.cast[1]!.pos;
      guide.playHeading = Math.atan2(back.x - guide.pos.x, back.z - guide.pos.z);
      const line = Math.floor((11 - this.rest) / 3.4) + 1;
      if (line !== this.line && line <= 3) {
        this.line = line;
        stage.tell(guide, `streetTour${line}` as StringKey, 3.2);
      }
      this.cast.slice(1).forEach((p, i) => {
        p.playSpeed = 0;
        if (p.photoTimer <= 0 && !p.gesture && stage.rng.next() < dt * 0.4) {
          if (stage.rng.chance(0.6)) p.photoTimer = 2.4;
          else p.perform(stage.rng.pick(['point', 'shade', 'drink'] as const), 2.2);
        }
        if (stage.rng.next() < dt * 0.05) stage.say(p, stage.rng.pick(['📸', '😮', '🤩']), 1.6);
        p.playHeading = this.trail.at(this.s - this.places[i + 1]!.back).heading;
      });
      return false;
    }
    return this.march(1.15, dt, 0.05);
  }

  override update(dt: number): boolean {
    const over = super.update(dt);
    if (this.cast[0]!.state === 'enter' && this.flag.parent) this.drop(this.flag);
    return over;
  }
}

/** The brass band of the neighbourhood marches by; people clap along. */
export class Band extends Parade {
  private readonly gear: Array<{ o: THREE.Object3D; p: Pedestrian; right: number; up: number; ahead: number }> = [];
  private bar = 0;
  private next = 0;

  constructor(stage: Stage, trail: Trail) {
    super(stage, trail);
    const uniform = { top: new THREE.Color(0xa8202c), bottom: new THREE.Color(0x1f2a44), shoes: new THREE.Color(0x16181c), accent: new THREE.Color(0x1f2a44), hairStyle: 6, longSleeves: true, skirt: false };
    const start = trail.at(0);
    const gold = stage.material(0xd9ab3c, 0.28, 0.9);
    const major = this.join(stage.person(start, 0, 'adult', uniform), 0, 0);
    major.perform('flag', 1e9);
    this.gear.push({ o: this.prop(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 8), gold)), p: major, right: 0.21, up: 1.98, ahead: 0.2 });
    for (let i = 0; i < 6; i++) {
      const p = this.join(stage.person(start, 0, 'adult', uniform), 1.9 + Math.floor(i / 2) * 1.35, i % 2 ? 0.55 : -0.55);
      if (i < 4) {
        p.perform('horn', 1e9);
        const horn = new THREE.Group();
        const big = i > 1 ? 1.35 : 1;
        horn.add(
          mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 8).rotateX(Math.PI / 2), gold, 0, 0, 0.15),
          mesh(new THREE.CylinderGeometry(0.085 * big, 0.016, 0.17, 16, 1, true).rotateX(Math.PI / 2), stage.engine.assets.material(0xd9ab3c, { roughness: 0.28, metalness: 0.9, side: THREE.DoubleSide }), 0, 0, 0.43),
          mesh(new THREE.TorusGeometry(0.06 * big, 0.013, 8, 18).rotateY(Math.PI / 2), gold, 0, -0.05, 0.16),
        );
        this.gear.push({ o: this.prop(horn), p, right: 0, up: 1.56, ahead: 0.14 });
      } else {
        p.perform('drum', 1e9);
        const drum = new THREE.Group();
        drum.add(
          mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.22, 20), stage.material(0xf4efe6, 0.5)),
          ...[-0.1, 0.1].map((y) => mesh(new THREE.TorusGeometry(0.2, 0.014, 6, 22).rotateX(Math.PI / 2), stage.material(0x2f6fd6, 0.5), 0, y, 0)),
        );
        this.gear.push({ o: this.prop(drum), p, right: 0, up: 0.92, ahead: 0.36 });
      }
    }
    this.ready();
  }

  protected play(dt: number): boolean {
    const { stage } = this;
    const lead = this.cast[2]!;
    this.next -= dt;
    if (this.next <= 0) {
      this.next += 2;
      stage.sound('band', lead.pos, this.bar++);
      stage.cheerers(lead.pos, 15, 0.45);
      const listener = stage.near(lead.pos, 14)[0];
      if (listener && stage.rng.chance(0.25)) stage.crowd.say(listener, stage.rng.pick(['🎺', '👏', '🥁😄', '🎶']), 1.8);
    }
    const over = this.march(1.05, dt);
    for (const g of this.gear) hold(g.o, g.p, g.right, g.up + Math.abs(Math.sin(g.p.pose.phase)) * 0.015, g.ahead);
    return over;
  }
}

const DOGS = ['Bello', 'Max', 'Luna', 'Saartje', 'Boef'];

/** A dog slips its leash. Catch it for the owner — or watch it come back by itself in the end. */
export class RunawayDog extends Scene {
  private readonly trail: Trail;
  private readonly dog: StrayDog;
  private readonly name: string;
  private readonly passes: number;
  private stageNo: 'run' | 'play' | 'held' | 'home' = 'run';
  private s = 9;
  private walk = 0;
  private wait = 0;
  private shout = 0.5;
  private byYou = false;

  constructor(stage: Stage, trail: Trail) {
    super(stage);
    this.trail = trail;
    this.name = stage.rng.pick(DOGS);
    const start = trail.at(0);
    const ahead = trail.at(this.s);
    this.cast.push(stage.person(start, start.heading));
    this.dog = stage.dogs.stray(ahead.x, stage.groundY(ahead.x, ahead.z), ahead.z, stage.rng);
    const me = stage.player.renderPosition;
    this.passes = trail.closest(me.x, me.z) - 3;
  }

  /** What E does here, if you're close to the dog. */
  get prompt(): string | null {
    const d = this.dog.pos;
    return (this.stageNo === 'run' || this.stageNo === 'play') && this.stage.reach(d.x, d.z, d.y) < 2.6 ? this.stage.t('streetCatchDog').replace('{name}', this.name) : null;
  }

  use(): void {
    if (!this.prompt) return;
    this.byYou = true;
    this.caught();
  }

  private caught(): void {
    const { dog, stage } = this;
    this.stageNo = 'held';
    dog.goal.x = dog.pos.x;
    dog.goal.z = dog.pos.z;
    stage.engine.events.emit('pet:sound', { x: dog.pos.x, y: dog.pos.y + 0.4, z: dog.pos.z, kind: 'dog', size: dog.scale });
  }

  protected play(dt: number): boolean {
    const { dog, stage, trail } = this;
    const owner = this.cast[0]!;
    const far = Math.hypot(owner.pos.x - dog.pos.x, owner.pos.z - dog.pos.z);
    switch (this.stageNo) {
      case 'run':
      case 'play': {
        this.shout -= dt;
        if (this.shout <= 0) {
          this.shout = 4.5;
          stage.say(owner, stage.t(stage.rng.chance(0.5) ? 'streetDogCall1' : 'streetDogCall2').replace('{name}', this.name), 2.4);
          if (stage.rng.chance(0.6)) stage.engine.events.emit('pet:sound', { x: dog.pos.x, y: dog.pos.y + 0.4, z: dog.pos.z, kind: 'dog', size: dog.scale });
        }
        if (this.stageNo === 'run') {
          this.s += 4.3 * dt;
          const at = trail.at(this.s, Math.sin(this.t * 1.3) * 0.7);
          dog.run = 5.2;
          dog.goal.x = at.x;
          dog.goal.z = at.z;
          this.walk = Math.max(this.walk, 0) + 2.9 * dt;
          const o = trail.at(Math.min(this.walk, this.s - 2));
          stage.place(owner, o.x, o.z, o.heading, dt);
          if (this.s >= this.passes) this.stageNo = 'play';
          break;
        }
        // Round and round, just out of the owner's reach.
        this.wait -= dt;
        const at = Math.hypot(dog.goal.x - dog.pos.x, dog.goal.z - dog.pos.z);
        if ((this.wait <= 0 && at < 0.5) || far < 1.5) {
          this.wait = stage.rng.range(0.6, 2.2);
          const s = trail.closest(dog.pos.x, dog.pos.z) + (stage.rng.chance(0.5) ? 1 : -1) * stage.rng.range(3, 7);
          const to = trail.at(Math.max(4, Math.min(trail.length - 4, Math.max(this.passes - 9, Math.min(this.passes + 11, s)))), stage.rng.range(-0.9, 0.9));
          dog.goal.x = to.x;
          dog.goal.z = to.z;
          dog.run = stage.rng.range(2.6, 4.4);
        }
        if (far > 2.2) stage.steer(owner, { x: dog.pos.x, z: dog.pos.z }, 2.1, dt);
        else owner.playSpeed = 0;
        // A tired dog sits down.
        if (this.t > 80) this.caught();
        break;
      }
      case 'held': {
        const there = far < 1.1 || stage.steer(owner, { x: dog.pos.x, z: dog.pos.z }, 2.6, dt);
        if (!there) break;
        owner.playSpeed = 0;
        owner.playHeading = Math.atan2(dog.pos.x - owner.pos.x, dog.pos.z - owner.pos.z);
        if (this.wait > -50) {
          this.wait = -100;
          this.t = 0;
          dog.owner = owner;
          if (this.byYou) stage.thank(owner, 'dog', 5);
          else stage.tell(owner, 'streetDogGot');
        }
        if (this.t > 2 && !owner.gesture && this.t < 3) owner.perform('tie', 1.8);
        if (this.t > 4.4) {
          this.stageNo = 'home';
          this.s = trail.closest(owner.pos.x, owner.pos.z);
        }
        break;
      }
      case 'home': {
        this.s += 1.25 * dt;
        const at = trail.at(this.s);
        const d = Math.hypot(at.x - owner.pos.x, at.z - owner.pos.z);
        // (Back onto the way first.)
        if (d > 0.6) {
          stage.steer(owner, at, 1.5, dt);
          this.s -= 1.25 * dt;
        } else stage.place(owner, at.x, at.z, at.heading, dt);
        if (this.s >= trail.length - 0.5) return true;
      }
    }
    return false;
  }

  override dispose(): void {
    super.dispose();
    this.stage.dogs.letGo(this.dog);
  }
}

interface Fruit {
  mesh: THREE.Object3D;
  vx: number;
  vz: number;
  radius: number;
  taken: boolean;
}

/** A paper bag tears and the oranges roll everywhere. Lend a hand? */
export class Groceries extends Scene {
  private readonly trail: Trail;
  private readonly bag: THREE.Object3D;
  private readonly fruit: Fruit[] = [];
  private readonly tears: number;
  private s = 0;
  private torn = false;
  private yours = 0;
  private pause = 0;
  private left = false;

  constructor(stage: Stage, trail: Trail) {
    super(stage);
    this.trail = trail;
    const me = stage.player.renderPosition;
    this.tears = Math.max(6, trail.closest(me.x, me.z) - 6);
    this.s = Math.max(0, this.tears - 26);
    const at = trail.at(this.s);
    const p = stage.person(at, at.heading);
    p.perform('carry', 1e9);
    this.cast.push(p);
    const bag = new THREE.Group();
    bag.add(mesh(new THREE.BoxGeometry(0.3, 0.36, 0.2), stage.material(0xc49a63, 0.95)));
    for (const [x, c] of [[-0.08, 0xf07830], [0.02, 0xd8322a], [0.1, 0xf07830]] as const) bag.add(mesh(new THREE.SphereGeometry(0.055, 12, 9), stage.material(c, 0.55), x, 0.19, 0));
    this.bag = this.prop(bag);
  }

  private get close(): Fruit | null {
    let best: Fruit | null = null;
    let bestD = 1.7;
    for (const f of this.fruit) {
      const d = f.taken ? Infinity : this.stage.reach(f.mesh.position.x, f.mesh.position.z, f.mesh.position.y);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  get prompt(): string | null {
    return this.torn && this.t > 1 && this.close ? this.stage.t('streetPickUp') : null;
  }

  use(): void {
    const f = this.close;
    if (!f) return;
    this.take(f);
    this.yours++;
  }

  private take(f: Fruit): void {
    f.taken = true;
    const p = f.mesh.position;
    this.stage.engine.events.emit('play:sound', { kind: 'good' });
    this.stage.say(this.cast[0]!, this.stage.rng.pick(['👍', '😊', '🍊']), 1.2);
    p.y = -500;
  }

  protected play(dt: number): boolean {
    const { stage, trail } = this;
    const p = this.cast[0]!;
    hold(this.bag, p, 0, 1.08, 0.3);
    if (!this.torn) {
      this.s += 1.3 * dt;
      const at = trail.at(this.s);
      stage.place(p, at.x, at.z, at.heading, dt);
      if (this.s >= this.tears) this.tear();
      return false;
    }
    let open = 0;
    for (const f of this.fruit) {
      if (f.taken) continue;
      open++;
      const m = f.mesh.position;
      const speed = Math.hypot(f.vx, f.vz);
      if (speed > 0.03) {
        const slow = Math.max(0, 1 - (0.75 / speed) * dt);
        f.vx *= slow;
        f.vz *= slow;
        const [x, z] = [m.x + f.vx * dt, m.z + f.vz * dt];
        if (stage.clear(x, z)) {
          m.x = x;
          m.z = z;
        } else f.vx = f.vz = 0;
        f.mesh.rotateOnWorldAxis(new THREE.Vector3(f.vz / speed, 0, -f.vx / speed), (speed * dt) / f.radius);
      }
      const floor = stage.groundY(m.x, m.z) + f.radius;
      m.y += (floor - m.y) * Math.min(1, dt * 9);
    }
    if (open > 0) {
      // One by one, back into the bag. (Slowly: with two it goes a lot faster.)
      this.pause -= dt;
      if (this.t < 3.2) return false;
      const nearest = this.fruit.filter((f) => !f.taken).sort((a, b) => a.mesh.position.distanceToSquared(p.pos) - b.mesh.position.distanceToSquared(p.pos))[0]!;
      const to = nearest.mesh.position;
      if (Math.hypot(to.x - p.pos.x, to.z - p.pos.z) < 0.65) {
        p.playSpeed = 0;
        if (!p.gesture) {
          p.perform('reach', 1.2);
          this.pause = 0.7;
        } else if (this.pause <= 0 && p.gesture === 'reach') {
          this.take(nearest);
          this.pause = 9;
        }
      } else if (!p.gesture) stage.steer(p, { x: to.x, z: to.z }, 0.75, dt);
      return false;
    }
    if (!this.left) {
      this.left = true;
      this.t = 0;
      p.playSpeed = 0;
      p.perform(null);
      if (this.yours > 0) stage.thank(p, 'groceries', 2 + this.yours);
      else stage.tell(p, 'streetBagDone');
      this.bag.visible = true;
      this.s = trail.closest(p.pos.x, p.pos.z);
    }
    if (this.t < 2.6) return false;
    if (!p.gesture) p.perform('carry', 1e9);
    this.s += 1.3 * dt;
    const at = trail.at(this.s);
    if (Math.hypot(at.x - p.pos.x, at.z - p.pos.z) > 0.6) {
      stage.steer(p, at, 1.4, dt);
      this.s -= 1.3 * dt;
    } else stage.place(p, at.x, at.z, at.heading, dt);
    return this.s >= trail.length - 0.5;
  }

  private tear(): void {
    const { stage } = this;
    const p = this.cast[0]!;
    this.torn = true;
    this.t = 0;
    p.playSpeed = 0;
    p.perform('cheer', 0.8);
    stage.tell(p, 'streetBagTorn', 3);
    this.bag.visible = false;
    for (let i = 0; i < 7; i++) {
      const apple = i % 3 === 1;
      const radius = apple ? 0.06 : 0.068;
      const f = mesh(new THREE.SphereGeometry(radius, 14, 11), stage.material(apple ? 0xd8322a : 0xf07830, 0.5));
      f.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 5), stage.material(0x4a6a2a), 0, radius, 0));
      f.position.set(p.pos.x + Math.sin(p.heading) * 0.35, p.pos.y + 0.9, p.pos.z + Math.cos(p.heading) * 0.35);
      const a = p.heading + stage.rng.range(-1.9, 1.9);
      const v = stage.rng.range(1.2, 2.5);
      this.fruit.push({ mesh: this.prop(f), vx: Math.sin(a) * v, vz: Math.cos(a) * v, radius, taken: false });
    }
  }
}

/** Newlyweds come out of the church: bells, confetti and cheering guests. */
export class Wedding extends Scene {
  private readonly door: Spot;
  private readonly flowers: THREE.Object3D;
  private strokes = 0;
  private toss = 5;

  constructor(stage: Stage, door: Spot) {
    super(stage);
    this.door = door;
    const white = new THREE.Color(0xfbf9f4);
    const black = new THREE.Color(0x1d2026);
    const { rng } = stage;
    this.cast.push(
      stage.person({ x: door.x + 0.35, z: door.z + 0.6 }, 0, 'adult', { top: white, bottom: white, shoes: white, robe: true, gown: true, longSleeves: true, hairStyle: rng.pick([1, 3]) }),
      stage.person({ x: door.x - 0.35, z: door.z + 0.6 }, 0, 'adult', { top: black, bottom: black, shoes: black, longSleeves: true, skirt: false, hairStyle: rng.pick([0, 4]) }),
    );
    this.cast[0]!.perform('carry', 1e9);
    for (let i = 0; i < 8; i++) {
      const side = i % 2 ? 1 : -1;
      const p = stage.person({ x: door.x + side * 1.75, z: door.z + 1.5 + Math.floor(i / 2) * 0.95 }, -side * (Math.PI / 2), rng.chance(0.25) ? 'child' : 'adult');
      p.face = { x: door.x, z: p.pos.z };
      this.cast.push(p);
    }
    const bunch = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const r = 0.025 * Math.sqrt(i) * 1.4;
      bunch.add(mesh(new THREE.SphereGeometry(0.036, 9, 7), stage.material([0xff7eb6, 0xfbf9f4, 0xd8322a][i % 3]!, 0.8), Math.sin(a) * r, 0.04 - r * 0.4, Math.cos(a) * r));
    }
    bunch.add(mesh(new THREE.ConeGeometry(0.03, 0.15, 8).rotateX(Math.PI), stage.material(0x2f8f5b, 0.8), 0, -0.06, 0));
    this.flowers = this.prop(bunch);
  }

  protected play(dt: number): boolean {
    const { stage, door } = this;
    const [bride, groom] = this.cast as [Pedestrian, Pedestrian];
    const guests = this.cast.slice(2);
    if (this.t > this.strokes * 1.6 && this.strokes < 9) {
      this.strokes++;
      const me = stage.player.renderPosition;
      const away = Math.hypot(door.x - me.x, door.z - me.z) || 1;
      const k = Math.min(1, 16 / away);
      stage.engine.events.emit('bell:ring', { x: me.x + (door.x - me.x) * k, y: me.y + 7, z: me.z + (door.z - me.z) * k });
    }
    // Slowly between the guests, then a wave to everybody.
    const front = door.z + 4.6;
    const slow = 0.36;
    if (this.t < 32) {
      const a = stage.steer(bride, { x: door.x + 0.35, z: front }, slow, dt, 0);
      stage.steer(groom, { x: door.x - 0.35, z: front }, slow, dt, 0);
      if (a && groom.waveTimer <= 0 && this.t > 12) {
        groom.waveTimer = 3;
        stage.tell(bride, 'streetWedThanks', 2.6);
      }
      this.toss -= dt;
      if (this.toss <= 0 && bride.pos.z > door.z + 1.3) {
        this.toss = stage.rng.range(1.1, 2);
        const g = stage.rng.pick(guests);
        g.perform('cheer', 1.4);
        stage.confetti.toss(g.pos.x, g.pos.y + 1.6 * g.look.scale, g.pos.z, g.pos.y);
      }
      for (const g of guests) {
        g.playSpeed = 0;
        g.playHeading = Math.atan2(bride.pos.x - g.pos.x, bride.pos.z - g.pos.z);
        if (!g.gesture && g.clapTimer <= 0 && stage.rng.next() < dt * 0.8) g.clapTimer = stage.rng.range(1.5, 3);
        if (stage.rng.next() < dt * 0.06) stage.say(g, stage.rng.pick(['🎉', '💒', '😍', '👏', stage.t('streetWed1'), stage.t('streetWed2')]), 2.2);
      }
      if (stage.rng.next() < dt * 0.5) stage.cheerers(door, 22, 0.4);
      hold(this.flowers, bride, 0, 1.1, 0.34);
      return false;
    }
    // Everybody goes to the party.
    let gone = 0;
    this.cast.forEach((p, i) => {
      if (p.state === 'enter' || p.gone) return void gone++;
      p.clapTimer = 0;
      if (this.t > 32 + i * 0.7 && stage.steer(p, { x: door.x + 14, z: front + (i < 2 ? (i ? -0.4 : 0.4) : (i % 2 ? 0.7 : -0.7)) }, i < 2 ? 1.15 : 1.05, dt)) stage.leave(p);
    });
    if (this.flowers.parent) hold(this.flowers, bride, 0, 1.1, 0.34);
    return gone >= this.cast.length;
  }
}

/** Someone puts down a speaker, and more and more people come and dance. */
export class DanceParty extends Scene {
  private readonly centre: Spot;
  private readonly facing: number;
  private next = 1.4;
  private bar = 0;
  private joined = false;
  private readonly off: () => void;

  constructor(stage: Stage, centre: Spot) {
    super(stage);
    this.centre = centre;
    const me = stage.player.renderPosition;
    this.facing = Math.atan2(me.x - centre.x, me.z - centre.z);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      const from = { x: centre.x + Math.sin(a) * 9, z: centre.z + Math.cos(a) * 9 };
      this.cast.push(stage.person(i > 0 && stage.clear(from.x, from.z) ? from : this.slot(i), a + Math.PI, stage.rng.chance(0.35) ? 'child' : 'adult'));
    }
    const box = new THREE.Group();
    box.add(mesh(new THREE.BoxGeometry(0.46, 0.62, 0.34), stage.material(0x23262d, 0.7), 0, 0.31, 0));
    for (const [y, r] of [[0.2, 0.14], [0.46, 0.09]] as const) box.add(mesh(new THREE.CylinderGeometry(r, r, 0.02, 20).rotateX(Math.PI / 2), stage.material(0x8a8f96, 0.5), 0, y, 0.17));
    box.position.set(centre.x + Math.sin(this.facing + 0.9) * 3.4, stage.groundY(centre.x, centre.z), centre.z + Math.cos(this.facing + 0.9) * 3.4);
    box.rotation.y = this.facing;
    this.prop(box);
    // Dance along and they love it.
    this.off = stage.engine.events.on('player:dance', ({ position }) => {
      if (this.joined || Math.hypot(position.x - centre.x, position.z - centre.z) > 14) return;
      this.joined = true;
      for (const p of this.cast) stage.say(p, stage.rng.pick(['🎉', '😍', '🙌', '👏']), 2);
      stage.confetti.toss(position.x, position.y + 0.8, position.z, stage.groundY(position.x, position.z), 40);
      stage.engine.events.emit('money:reward', { amount: 3, reason: 'moneyRewardHelp' });
      stage.engine.events.emit('street:helped', { kind: 'dance' });
    });
  }

  private slot(i: number): Spot {
    const row = Math.floor(i / 3);
    const col = ((i % 3) - 1) * 1.5 + (row % 2 ? 0.35 : 0);
    const deep = 1.6 - row * 1.5;
    const f = this.facing;
    return { x: this.centre.x + Math.sin(f) * deep - Math.cos(f) * col, z: this.centre.z + Math.cos(f) * deep + Math.sin(f) * col };
  }

  protected play(dt: number): boolean {
    const { stage } = this;
    const end = 36;
    if (this.t < end) {
      this.next -= dt;
      if (this.next <= 0) {
        this.next += 2;
        stage.sound('beat', this.props[0]!.position, this.bar++);
        for (const p of stage.near(this.centre, 13)) if (stage.rng.chance(0.18)) p.danceTimer = 6;
        stage.cheerers(this.centre, 13, 0.15);
      }
      this.cast.forEach((p, i) => {
        // They join one after the other.
        if (this.t > 1 + i * 1.5 && stage.steer(p, this.slot(i), 1.5, dt, this.facing) && !p.gesture) p.danceTimer = 0.8;
      });
      this.chatter(dt, 3, ['🎶', '💃', '🕺', '😄', '🎵']);
      return false;
    }
    if (this.t < end + 2.4) {
      for (const p of this.cast) if (!p.gesture) p.perform('cheer', 2);
      return false;
    }
    let gone = 0;
    this.cast.forEach((p, i) => {
      const a = (i / 9) * TAU;
      if (p.state === 'enter' || p.gone) return void gone++;
      if (stage.steer(p, { x: this.centre.x + Math.sin(a) * 8, z: this.centre.z + Math.cos(a) * 8 }, 1.35, dt)) stage.leave(p);
    });
    return gone >= this.cast.length;
  }

  override dispose(): void {
    this.off();
    super.dispose();
  }
}

/** A child's balloon gets away and sails off over the roofs. */
export class LostBalloon extends Parade {
  private readonly balloon: THREE.Object3D;
  private readonly slips: number;
  private since = -1;

  constructor(stage: Stage, trail: Trail) {
    super(stage, trail);
    const start = trail.at(0);
    this.join(stage.person(start, 0), 0, -0.4);
    this.join(stage.person(start, 0, 'child'), 0.1, 0.4);
    const me = stage.player.renderPosition;
    this.slips = trail.closest(me.x, me.z) - 5;
    const b = new THREE.Group();
    b.add(
      mesh(new THREE.SphereGeometry(0.2, 18, 14).scale(1, 1.18, 1), stage.material(stage.rng.pick([0xd8322a, 0xf2c230, 0x2f6fd6]), 0.3), 0, 1.02, 0),
      mesh(new THREE.ConeGeometry(0.035, 0.05, 8), stage.material(0x8a5a36), 0, 0.77, 0),
      mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.78, 4), stage.material(0xf4f4f0), 0, 0.38, 0),
    );
    this.balloon = this.prop(b);
    this.ready();
  }

  protected play(dt: number): boolean {
    const { stage, balloon } = this;
    const [parent, kid] = this.cast as [Pedestrian, Pedestrian];
    if (this.since < 0) {
      hold(balloon, kid, 0.26, 1.0, 0.12);
      balloon.scale.setScalar(Math.max(0.01, kid.appear));
      balloon.rotation.z = Math.sin(this.t * 1.7) * 0.12;
      if (this.s >= this.slips) {
        this.since = 0;
        stage.tell(kid, 'streetBalloon1', 3);
        kid.perform('cheer', 1.6);
      }
      return this.march(1.1, dt);
    }
    this.since += dt;
    // Up and away on the wind.
    const rise = Math.min(1.9, 0.5 + this.since * 0.5);
    if (balloon.parent) {
      balloon.position.y += rise * dt;
      balloon.position.x += (0.7 + Math.sin(this.since) * 0.4) * dt;
      balloon.position.z += Math.cos(this.since * 0.7) * 0.4 * dt;
      balloon.rotation.z = Math.sin(this.since * 2) * 0.16;
      if (this.since > 28) this.drop(balloon);
    }
    if (this.since < 9.5) {
      parent.playSpeed = kid.playSpeed = 0;
      // They watch it go, and then there's a hug, and a plan.
      if (this.since < 3.4) {
        kid.lookUpTimer = parent.lookUpTimer = 0.3;
        kid.lookAt = parent.lookAt = { x: balloon.position.x, z: balloon.position.z };
        if (this.since > 1.8 && !parent.gesture) parent.perform('point', 1.4);
      } else {
        kid.lookAt = { x: parent.pos.x, z: parent.pos.z };
        parent.lookAt = { x: kid.pos.x, z: kid.pos.z };
        parent.playHeading = Math.atan2(kid.pos.x - parent.pos.x, kid.pos.z - parent.pos.z);
        kid.playHeading = parent.playHeading + Math.PI;
        if (this.since < 4 && parent.gesture !== 'tie') {
          parent.perform('tie', 3);
          stage.tell(parent, 'streetBalloon2', 3.2);
        }
        if (this.since > 7.4 && !kid.gesture && this.since < 8) {
          kid.perform('cheer', 1.6);
          stage.tell(kid, 'streetBalloon3', 2.4);
        }
      }
      return false;
    }
    parent.lookAt = kid.lookAt = null;
    if (!kid.gesture && this.since < 25) kid.perform('skip', 10);
    return this.march(1.2, dt);
  }
}

/** Children throwing snowballs (and missing, mostly). */
export class SnowballFight extends Scene {
  private readonly centre: Spot;
  private readonly balls: Array<{ o: THREE.Object3D; from: THREE.Vector3; to: Pedestrian; u: number; miss: number }> = [];
  private readonly due: number[] = [];

  constructor(stage: Stage, centre: Spot) {
    super(stage);
    this.centre = centre;
    for (let i = 0; i < 4; i++) {
      const at = this.base(i);
      this.cast.push(stage.person(at, (i / 4) * TAU + Math.PI, 'child'));
      this.due.push(stage.rng.range(1, 4));
    }
  }

  private base(i: number): Spot {
    const a = (i / 4) * TAU + 0.6;
    const r = 3.1 + Math.sin(this.t * 0.5 + i * 2) * 0.8;
    return { x: this.centre.x + Math.sin(a + Math.sin(this.t * 0.23 + i) * 0.35) * r, z: this.centre.z + Math.cos(a + Math.sin(this.t * 0.23 + i) * 0.35) * r };
  }

  protected play(dt: number): boolean {
    const { stage } = this;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i]!;
      b.u += dt / 0.75;
      const to = b.to.pos;
      b.o.position.set(b.from.x + (to.x + b.miss - b.from.x) * b.u, b.from.y + (to.y + 0.8 - b.from.y) * b.u + Math.sin(Math.min(1, b.u) * Math.PI) * 0.9, b.from.z + (to.z + b.miss - b.from.z) * b.u);
      if (b.u < 1) continue;
      if (Math.abs(b.miss) < 0.3) {
        b.to.perform('laugh', 1.5);
        stage.say(b.to, stage.rng.pick(['😆', '😂', '❄️😄']), 1.6);
      }
      this.balls.splice(i, 1);
      this.drop(b.o);
    }
    if (this.t > 45) return this.balls.length === 0;
    this.cast.forEach((p, i) => {
      if (p.gesture) return;
      stage.steer(p, this.base(i), 1.1, dt);
      this.due[i]! -= dt;
      if (this.due[i]! > 0) return;
      this.due[i] = stage.rng.range(2.4, 5);
      const to = this.cast[(i + stage.rng.int(1, 3)) % 4]!;
      p.playSpeed = 0;
      p.playHeading = Math.atan2(to.pos.x - p.pos.x, to.pos.z - p.pos.z);
      p.perform('throw', 0.7);
      this.balls.push({ o: this.prop(mesh(new THREE.SphereGeometry(0.055, 10, 8), stage.material(0xf6f9fc, 0.9))), from: new THREE.Vector3(p.pos.x, p.pos.y + 1.15, p.pos.z), to, u: -0.3, miss: stage.rng.chance(0.55) ? 0 : stage.rng.range(0.5, 0.9) });
    });
    return false;
  }
}
