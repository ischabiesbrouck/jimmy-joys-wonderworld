import * as THREE from 'three';
import { PET_NAMES } from '../config/decor';
import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampAngle, dampFactor } from '../core/MathUtils';
import type { SaveProvider } from '../core/SaveSystem';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { Vehicle } from '../entities/vehicles/Vehicle';
import { INTERIOR_LAYER } from '../interiors/InteriorKit';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Backpack } from './Backpack';
import type { Interiors } from './Interiors';

type PetKind = 'dog' | 'cat';
type Mode = 'follow' | 'fetch' | 'return' | 'happy' | 'wait';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
const DOG_COATS = [0xc8a070, 0x3a2c22, 0xf4efe6, 0x8a5a36, 0xd9b27a];
const CAT_COATS = [0xff9f43, 0x9aa0a8, 0x2a2c30, 0xf4efe6, 0xc8a070];
/** Food a pet will happily eat. */
const FOOD = ['🦴', '🍎', '🍪', '🍦', '🥖'];

export interface PetModel {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legs: THREE.Object3D[];
  tail: THREE.Object3D;
  /** The ball the dog carries in its mouth (hidden unless fetching). */
  ball: THREE.Object3D;
  materials: THREE.Material[];
}

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

/** A friendly low-poly dog or cat. Origin at the feet, facing +Z. */
export function buildPet(kind: PetKind, coat: number): PetModel {
  const materials: THREE.Material[] = [];
  const mat = (color: number, rough = 0.85): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough });
    materials.push(m);
    return m;
  };
  const fur = mat(coat);
  const light = mat(new THREE.Color(coat).lerp(new THREE.Color(0xffffff), 0.55).getHex());
  const dark = mat(0x1c1c1c, 0.3);
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const root = new THREE.Group();
  root.name = 'pet';
  const body = new THREE.Group();
  root.add(body);
  const head = new THREE.Group();
  const legs: THREE.Object3D[] = [];
  const tail = new THREE.Group();
  const cat = kind === 'cat';
  const h = cat ? 0.27 : 0.34;
  // Body, chest and the collar with a little golden tag.
  add(body, new THREE.CapsuleGeometry(cat ? 0.1 : 0.13, cat ? 0.32 : 0.34, 4, 12).rotateX(Math.PI / 2), fur, 0, h, 0);
  add(body, new THREE.SphereGeometry(cat ? 0.08 : 0.1, 10, 8), light, 0, h - 0.03, cat ? 0.17 : 0.19);
  add(body, new THREE.TorusGeometry(cat ? 0.07 : 0.085, 0.018, 6, 16).rotateX(Math.PI / 2 - 0.5), mat(0xd8322a, 0.5), 0, h + 0.08, cat ? 0.22 : 0.25);
  add(body, new THREE.SphereGeometry(0.022, 8, 6), mat(0xffd23f, 0.3), 0, h + 0.02, cat ? 0.28 : 0.31);
  // Head: dogs get a snout and floppy ears, cats pointy ears and whiskers.
  head.position.set(0, h + (cat ? 0.13 : 0.16), cat ? 0.24 : 0.28);
  body.add(head);
  add(head, new THREE.SphereGeometry(cat ? 0.1 : 0.12, 14, 10), fur, 0, 0, 0);
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(0.024, 8, 6), dark, s * (cat ? 0.045 : 0.05), 0.03, cat ? 0.085 : 0.095);
    if (cat) {
      const ear = add(head, new THREE.ConeGeometry(0.04, 0.08, 4), fur, s * 0.06, 0.1, -0.01);
      ear.rotation.z = -s * 0.25;
      for (const dy of [-0.01, 0.01]) {
        const w = add(head, new THREE.BoxGeometry(0.12, 0.003, 0.003), mat(0xf4f4f0), s * 0.08, -0.02 + dy, 0.09);
        w.rotation.z = s * dy * 8;
      }
    } else {
      const ear = add(head, new THREE.SphereGeometry(0.05, 8, 6).scale(0.45, 1.2, 0.8), light, s * 0.11, 0.0, -0.01);
      ear.rotation.z = s * 0.3;
    }
  }
  if (cat) {
    add(head, new THREE.SphereGeometry(0.035, 8, 6).scale(1.2, 0.8, 0.8), light, 0, -0.03, 0.08);
    add(head, new THREE.SphereGeometry(0.014, 6, 5), mat(0xff8fa8, 0.4), 0, -0.01, 0.1);
  } else {
    add(head, new THREE.CapsuleGeometry(0.055, 0.07, 3, 8).rotateX(Math.PI / 2), light, 0, -0.04, 0.12);
    add(head, new THREE.SphereGeometry(0.028, 8, 6), dark, 0, -0.02, 0.19);
    const tongue = add(head, new THREE.BoxGeometry(0.035, 0.01, 0.05), mat(0xff7a8a, 0.4), 0, -0.085, 0.14);
    tongue.name = 'tongue';
  }
  // The ball, held in the mouth while fetching.
  const ball = add(head, new THREE.SphereGeometry(0.06, 12, 10), mat(0xc8e83a, 0.5), 0, -0.08, 0.2);
  ball.visible = false;
  // Four legs on hip pivots (they swing when walking and fold when sitting).
  for (const [x, z] of [[0.07, 0.15], [-0.07, 0.15], [0.07, -0.15], [-0.07, -0.15]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x * (cat ? 0.9 : 1.1), h - 0.02, z * (cat ? 1 : 1.15));
    add(pivot, new THREE.CapsuleGeometry(cat ? 0.028 : 0.035, h - 0.1, 3, 6), fur, 0, -(h - 0.02) / 2, 0);
    add(pivot, new THREE.SphereGeometry(cat ? 0.033 : 0.042, 8, 6), light, 0, -(h - 0.04), 0.015);
    body.add(pivot);
    legs.push(pivot);
  }
  // Tail: a cat's long curl, a dog's wagger.
  tail.position.set(0, h + 0.06, cat ? -0.2 : -0.22);
  body.add(tail);
  if (cat) {
    const seg1 = add(tail, new THREE.CapsuleGeometry(0.025, 0.16, 3, 6), fur, 0, 0.1, -0.03);
    seg1.rotation.x = -0.4;
    const seg2 = add(tail, new THREE.CapsuleGeometry(0.023, 0.14, 3, 6), fur, 0, 0.25, -0.02);
    seg2.rotation.x = 0.4;
  } else {
    const t = add(tail, new THREE.CapsuleGeometry(0.026, 0.16, 3, 6), fur, 0, 0.09, -0.04);
    t.rotation.x = -0.6;
  }
  return { root, body, head, legs, tail, ball, materials };
}

/**
 * Your own pet (adopted at the pet shop): a dog or a cat with a name you
 * chose. It trots after you everywhere, into buildings too, sits and wags
 * (or washes) when you stop, and rides along in your car (on the seat
 * next to you), in the bike's basket or on the boat. Press E next to it to
 * stroke it (hearts!); give it a bone or a snack from your backpack; throw
 * your ball and the dog runs after it and brings it back. Saved with the game.
 */
export class Pet implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly backpack: Backpack;
  private readonly interiors: Interiors;
  private readonly bubbles = new SpeechBubbles();
  /** Someone else has the seat next to you: the pet goes in the back. */
  seatTaken: (() => boolean) | null = null;
  private kind: PetKind | null = null;
  private name = '';
  private coat = 0;
  private model: PetModel | null = null;
  private readonly pos = new THREE.Vector3();
  private heading = 0;
  private speed = 0;
  private phase = 0;
  private wag = 0;
  private sit = 0;
  private mode: Mode = 'follow';
  private timer = 0;
  private sniff = 0;
  private chatter = 6;
  private fetching: THREE.Vector3 | null = null;
  private carrying = false;
  private riding: Vehicle | null = null;
  private wasHidden = false;
  private shown: string | null = null;
  private readonly offs: Array<() => void>;
  private readonly tmp = new THREE.Vector3();

  constructor(engine: Engine, world: WorldGenerator, player: Player, backpack: Backpack, interiors: Interiors) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.backpack = backpack;
    this.interiors = interiors;
    this.bubbles.group.traverse((o) => o.layers.enable(INTERIOR_LAYER));
    engine.scene.add(this.bubbles.group);
    interiors.petName = () => (this.kind ? this.name : null);
    this.offs = [
      engine.events.on('pet:adopt', ({ kind, name }) => {
        this.adopt(kind, name, hash(name + kind));
        this.place();
        this.say(`${kind === 'dog' ? '🐶' : '🐱'} ${name} ❤️`, 3);
      }),
      // The dog chases a thrown ball.
      engine.events.on('item:used', ({ id, action }) => {
        if (id === 'ball' && action === 'throw' && this.kind === 'dog' && this.model?.root.visible && !this.riding) {
          this.mode = 'fetch';
          this.timer = 0.4;
          this.fetching = null;
        }
      }),
    ];
  }

  /** Your pet's name (null: no pet yet). */
  get petName(): string | null {
    return this.kind ? this.name : null;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => (this.kind ? { kind: this.kind, name: this.name, coat: this.coat } : null),
      apply: (data) => {
        const d = data as { kind?: unknown; name?: unknown; coat?: unknown } | null;
        if (!d || (d.kind !== 'dog' && d.kind !== 'cat') || typeof d.name !== 'string') return;
        const name = d.name.slice(0, 20) || PET_NAMES[d.kind][0] || 'Pet';
        this.adopt(d.kind, name, typeof d.coat === 'number' ? d.coat : hash(name));
        this.place();
      },
    };
  }

  /** Give the pet something from the backpack: it eats food (true), and ignores the rest. */
  feed(at: THREE.Vector3, emoji: string): boolean {
    const m = this.model;
    if (!m || !m.root.visible || this.riding || !FOOD.includes(emoji)) return false;
    if (Math.hypot(this.pos.x - at.x, this.pos.z - at.z) > 3.5 || Math.abs(this.pos.y - (at.y - CENTER_OFFSET)) > 2) return false;
    this.cheer(`${emoji}😋`);
    return true;
  }

  update(dt: number): void {
    const m = this.model;
    if (!m || dt <= 0) return;
    const player = this.player;
    const feet = this.tmp.copy(player.renderPosition).setY(player.renderPosition.y - CENTER_OFFSET);
    // In a vehicle: sit on the seat next to you (or in the bike basket).
    const v = player.driving;
    if (v !== this.riding) {
      if (v) this.board(v);
      else this.leaveVehicle();
    }
    if (this.riding) {
      if (this.riding.spec.kind === 'car') m.root.position.z = this.seatTaken?.() ? -1 : -0.15;
      this.animate(dt, 0, 1);
      this.prompt(null);
      this.bubbles.update(dt, (_, out) => (m.head.getWorldPosition(out), (out.y += 0.12), true));
      return;
    }
    // On the bus or in a taxi you take it along out of sight; on a fairground ride it waits where it is.
    const hidden = player.actions.riding && !player.mesh.visible;
    m.root.visible = !hidden;
    if (hidden) {
      this.wasHidden = true;
      this.prompt(null);
      return;
    }
    if (this.wasHidden) {
      this.wasHidden = false;
      this.place();
    }
    const waiting = player.actions.riding;
    // Too far (a map trip, a portal, going in or out of a building): it catches up at once.
    const dist = Math.hypot(feet.x - this.pos.x, feet.z - this.pos.z);
    if (!waiting && (dist > 28 || Math.abs(feet.y - this.pos.y) > 4)) this.place();

    let tx = this.pos.x;
    let tz = this.pos.z;
    let run = 0;
    this.timer -= dt;
    if (this.mode === 'happy') {
      if (this.timer <= 0) this.mode = 'follow';
    } else if (this.mode === 'fetch') {
      // Find the ball, run to it, pick it up once it has slowed down.
      if (!this.fetching && this.timer <= 0) {
        const balls = this.backpack.thrownBalls();
        this.fetching = balls.reduce<THREE.Vector3 | null>((best, b) => (!best || b.distanceTo(this.pos) < best.distanceTo(this.pos) ? b : best), null);
        if (!this.fetching) this.mode = 'follow';
      }
      const b = this.fetching;
      if (b) {
        tx = b.x;
        tz = b.z;
        run = 7;
        if (Math.hypot(b.x - this.pos.x, b.z - this.pos.z) < 0.45 && this.backpack.takeBall(b)) {
          this.fetching = null;
          this.carrying = true;
          m.ball.visible = true;
          this.mode = 'return';
        } else if (!this.backpack.thrownBalls().includes(b)) {
          // Someone else (you!) picked it up first.
          this.fetching = null;
          this.mode = 'follow';
        }
      }
    }
    if (this.mode === 'return') {
      tx = feet.x + Math.sin(player.facing) * 0.7;
      tz = feet.z + Math.cos(player.facing) * 0.7;
      run = 6;
      if (dist < 1.1) {
        this.carrying = false;
        m.ball.visible = false;
        this.backpack.putBack('ball');
        this.cheer('⚽❤️');
      }
    } else if (this.mode === 'follow' && !waiting) {
      // Trot along at your side, a little behind; sniff about when you stand still.
      const f = player.facing;
      const side = this.kind === 'cat' ? 1 : -1;
      tx = feet.x + Math.cos(f) * 0.75 * side - Math.sin(f) * 0.7;
      tz = feet.z - Math.sin(f) * 0.75 * side - Math.cos(f) * 0.7;
      const pv = Math.hypot(player.velocity.x, player.velocity.z);
      if (pv < 0.3) {
        this.sniff -= dt;
        if (this.sniff <= 0) {
          this.sniff = 3 + Math.random() * 5;
          if (Math.random() < 0.4) this.timer = 2;
        }
        if (this.timer > 0) {
          tx += Math.sin(this.sniff * 5) * 1.2;
          tz += Math.cos(this.sniff * 5) * 1.2;
        }
      }
      run = pv + 1.5;
    }
    // Move.
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const want = d < 0.25 ? 0 : clamp(Math.max(run, d * 2.2), 0, 9);
    this.speed += (want - this.speed) * dampFactor(6, dt);
    if (d > 0.01 && this.speed > 0.05) {
      const step = Math.min(d, this.speed * dt);
      this.pos.x += (dx / d) * step;
      this.pos.z += (dz / d) * step;
      this.heading = dampAngle(this.heading, Math.atan2(dx, dz), 9, dt);
    } else if (this.mode !== 'happy') {
      // Standing: look at you.
      this.heading = dampAngle(this.heading, Math.atan2(feet.x - this.pos.x, feet.z - this.pos.z), 3, dt);
    }
    this.pos.y += (this.groundY(feet) - this.pos.y) * dampFactor(12, dt);
    const sitting = this.speed < 0.2 && this.mode === 'follow' && this.timer <= 0 ? 1 : 0;
    this.animate(dt, this.speed, sitting);
    m.root.position.copy(this.pos);
    if (this.mode === 'happy') {
      // A happy hop and a spin.
      m.root.position.y += Math.abs(Math.sin(this.timer * 9)) * 0.18;
      m.root.rotation.y = this.heading + (1.4 - this.timer) * 5;
    } else m.root.rotation.y = this.heading;

    // Now and then a woof or a meow, and a bubble.
    this.chatter -= dt;
    if (this.chatter <= 0) {
      this.chatter = 12 + Math.random() * 16;
      if (dist < 12) this.sound();
    }
    this.bubbles.update(dt, (_, out) => (m.head.getWorldPosition(out), (out.y += 0.15), true));
    this.interact(dist);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.unbuild();
    this.bubbles.dispose();
    this.prompt(null);
  }

  // ---- internals ------------------------------------------------------------------------------

  private adopt(kind: PetKind, name: string, seed: number): void {
    this.unbuild();
    this.kind = kind;
    this.name = name;
    const coats = kind === 'dog' ? DOG_COATS : CAT_COATS;
    this.coat = coats.includes(seed) ? seed : (coats[seed % coats.length] ?? coats[0] ?? 0xc8a070);
    const model = buildPet(kind, this.coat);
    model.root.traverse((o) => o.layers.enable(INTERIOR_LAYER));
    this.engine.scene.add(model.root);
    this.model = model;
    this.mode = 'follow';
  }

  private unbuild(): void {
    const m = this.model;
    if (!m) return;
    m.root.removeFromParent();
    m.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    m.materials.forEach((mat) => mat.dispose());
    this.model = null;
  }

  /** Put the pet right behind you (after a jump in place, or on adopting it). */
  private place(): void {
    const p = this.player.renderPosition;
    const f = this.player.facing;
    this.pos.set(p.x - Math.sin(f) * 0.9 + Math.cos(f) * 0.4, p.y - CENTER_OFFSET, p.z - Math.cos(f) * 0.9 - Math.sin(f) * 0.4);
    this.heading = f;
    this.speed = 0;
    this.fetching = null;
    if (this.carrying && this.model) {
      this.carrying = false;
      this.model.ball.visible = false;
      this.backpack.putBack('ball');
    }
    if (this.mode === 'fetch' || this.mode === 'return') this.mode = 'follow';
  }

  /** Where the paws go: the street or grass; indoors (and on roofs, platforms) the floor you stand on. */
  private groundY(feet: THREE.Vector3): number {
    if (this.player.indoors) return feet.y;
    const g = walkY(this.world.map.layout, this.pos.x, this.pos.z, this.world.heightAt(this.pos.x, this.pos.z));
    if (g < this.world.waterLevel - 0.2) return this.world.waterLevel - 0.22;
    return Math.abs(g - feet.y) < 1.2 ? g : feet.y;
  }

  /** Hop into the vehicle next to you. */
  private board(v: Vehicle): void {
    const m = this.model;
    if (!m) return;
    this.riding = v;
    const hy = v.spec.half.y;
    const roof = Math.min(hy * 2 * 1.17, hy * 2 + 0.25);
    const seat: Record<string, [number, number, number, number]> = {
      car: [-v.spec.half.x * 0.4, roof - 0.86, -0.15, 1],
      bike: [0, 1.06, 0.72, 0.55],
      boat: [0.45, 1.4, -0.2, 1],
      helicopter: [-0.35, 1.3, 0.5, 1],
      plane: [-0.24, 1.45, 1.0, 1],
    };
    const [x, y, z, s] = seat[v.spec.kind] ?? [0, 1, 0, 1];
    v.model.root.add(m.root);
    m.root.position.set(x, y, z);
    m.root.rotation.set(0, 0, 0);
    m.root.scale.setScalar(s);
    m.root.visible = true;
    if (this.carrying) {
      this.carrying = false;
      m.ball.visible = false;
      this.backpack.putBack('ball');
    }
    this.mode = 'follow';
  }

  private leaveVehicle(): void {
    const m = this.model;
    this.riding = null;
    if (!m) return;
    this.engine.scene.add(m.root);
    m.root.scale.setScalar(1);
    this.place();
  }

  /** Legs, tail, sitting and the little head tilt. */
  private animate(dt: number, speed: number, sitting: number): void {
    const m = this.model;
    if (!m) return;
    this.sit += (sitting - this.sit) * dampFactor(6, dt);
    this.phase += dt * speed * (this.kind === 'cat' ? 11 : 9);
    const happy = this.mode === 'happy' || this.mode === 'return';
    this.wag += dt * (happy ? 22 : this.kind === 'cat' ? 3 : speed > 0.5 ? 10 : 7);
    const swing = Math.sin(this.phase) * 0.7 * Math.min(1, speed / 2);
    m.legs.forEach((leg, i) => {
      const front = i < 2;
      const sign = i === 0 || i === 3 ? 1 : -1;
      const walk = swing * sign;
      leg.rotation.x = front ? walk * (1 - this.sit) + this.sit * -0.25 : walk * (1 - this.sit) + this.sit * -1.3;
    });
    // Sitting: the back end goes down, the front stays up.
    m.body.rotation.x = -0.38 * this.sit;
    m.body.position.y = -0.04 * this.sit + Math.abs(Math.sin(this.phase)) * 0.02 * Math.min(1, speed / 2);
    m.body.position.z = -0.05 * this.sit;
    m.tail.rotation.z = Math.sin(this.wag) * (this.kind === 'cat' ? 0.25 : happy ? 0.9 : 0.5);
    m.tail.rotation.x = this.kind === 'cat' ? -0.2 + Math.sin(this.wag * 0.5) * 0.15 : 0;
    m.head.rotation.x = 0.38 * this.sit * 0.8;
    m.head.rotation.z = Math.sin(this.wag * 0.21) * 0.12;
    const tongue = m.head.getObjectByName('tongue');
    if (tongue) tongue.visible = speed > 2 || happy;
  }

  /** E next to your pet: stroke it. */
  private interact(dist: number): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const near = dist < 1.7 && !this.player.busy && !this.player.driving && this.mode !== 'happy' && !this.interiors.panelOpen;
    const emoji = this.kind === 'dog' ? '🐶' : '🐱';
    this.prompt(near ? `${emoji} ${t('petStroke')}: ${this.name}` : null);
    if (near && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('pet')) this.cheer('❤️');
  }

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('pet', text, 'hand');
  }

  /** Happy: a hop and a spin, hearts, a woof or a purr. */
  private cheer(text: string): void {
    this.mode = 'happy';
    this.timer = 1.4;
    this.say(text, 2.2);
    this.engine.events.emit('npc:gift', { x: this.pos.x, y: this.pos.y + 0.6, z: this.pos.z });
    this.sound();
  }

  private say(text: string, seconds: number): void {
    this.bubbles.say(1, text, seconds);
  }

  private sound(): void {
    if (!this.kind) return;
    this.engine.events.emit('pet:sound', { x: this.pos.x, y: this.pos.y + 0.4, z: this.pos.z, kind: this.kind, size: this.kind === 'dog' ? 0.9 : 0.6 });
    if (Math.random() < 0.5 && this.mode !== 'happy') this.say(`🐾 ${this.engine.i18n.t(this.kind === 'dog' ? 'petWoof' : 'petMeow')}`, 1.6);
  }
}

