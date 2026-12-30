import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampAngle, dampFactor } from '../core/MathUtils';
import type { SaveProvider } from '../core/SaveSystem';
import { AvatarAnimator, type AvatarPose } from '../entities/AvatarAnimator';
import { AvatarFigures, FIGURES, type FigureId } from '../entities/AvatarFigures';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import type { Vehicle } from '../entities/vehicles/Vehicle';
import { passengerSeats } from '../entities/vehicles/VehicleManager';
import { INTERIOR_LAYER } from '../interiors/InteriorKit';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
/** How far behind you they stay (m along the way you walked). */
const GAP = 1.7;
/** Further back than this they are simply there again when you look round. */
const LOST = 26;

/**
 * Joy when you play as Jimmy, and Jimmy when you play as Joy. Ask them along
 * with the phone and they walk where you walked (so never through a wall), and
 * take the seat next to you when you drive.
 */
export class Buddy implements GameSystem {
  /** Playing with real friends: then the seats are for them. */
  crowded: (() => boolean) | null = null;
  /** A seat across from you (in the cable car). */
  across: (() => { at: THREE.Vector3; turn: THREE.Quaternion } | null) | null = null;
  private readonly engine: Engine;
  private readonly player: Player;
  private wasBeside = false;
  private figures: AvatarFigures | null = null;
  private animator: AvatarAnimator | null = null;
  private wanted = false;
  /** Where you walked, oldest first (feet). */
  private readonly trail: THREE.Vector3[] = [];
  private readonly pos = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private facing = 0;
  private speed = 0;
  private seatedFor = 0;
  private car: Vehicle | null = null;
  private readonly bubbles = new SpeechBubbles();
  private readonly offs: Array<() => void>;

  constructor(engine: Engine, player: Player) {
    this.engine = engine;
    this.player = player;
    this.bubbles.group.traverse((o) => o.layers.enable(INTERIOR_LAYER));
    engine.scene.add(this.bubbles.group);
    this.offs = [
      engine.events.on('player:figure', () => this.dress()),
      engine.events.on('player:wave', () => this.animator?.wave(2)),
      engine.events.on('quest:done', () => this.animator?.cheer()),
      engine.events.on('player:dance', () => this.animator?.dance(10)),
      engine.events.on('drive:tidy', ({ kind }) => {
        const line = { speed: 'buddyFast', red: 'buddyRed', bump: 'buddyBump', side: 'buddySide', road: null, waited: 'buddyGood', rank: 'buddyGood' } as const;
        const key = line[kind];
        if (key && this.inCar) this.say(engine.i18n.t(key), 2.4);
      }),
    ];
  }

  /** Who it is: the one you're not. */
  get who(): FigureId {
    return FIGURES.find((f) => f !== this.player.figure) ?? 'joy';
  }

  get along(): boolean {
    return this.wanted;
  }

  /** Sitting in your car right now. */
  get inCar(): boolean {
    return this.car !== null && this.visible;
  }

  get visible(): boolean {
    return this.figures?.root.visible ?? false;
  }

  /** Come along, or go home. */
  invite(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on) {
      this.dress();
      this.place();
      this.animator?.wave(2);
    } else if (this.figures) this.figures.root.visible = false;
    void this.engine.save.saveAll();
  }

  say(text: string, seconds = 3): void {
    if (this.visible) this.bubbles.say(1, text, seconds);
  }

  cheer(): void {
    this.animator?.cheer();
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ along: this.wanted }),
      apply: (data) => {
        this.wanted = (data as { along?: unknown } | null)?.along === true;
        if (this.wanted) this.dress();
      },
    };
  }

  update(dt: number): void {
    const { figures, animator, player } = this;
    if (!figures || !animator || !this.wanted || dt <= 0) return;
    const body = figures.root;
    const v = player.driving;
    const hide = (this.crowded?.() ?? false) || (player.actions.riding && !player.mesh.visible);
    if (hide) {
      body.visible = false;
      this.trail.length = 0;
      return;
    }
    if (v !== this.car) {
      this.car = v;
      this.seatedFor = 0;
      this.from.copy(this.pos);
      if (!v) this.place();
    }
    const across = this.across?.() ?? null;
    if (v) this.sit(dt, v);
    else if (across || player.sled.on) {
      // In the cabin on the other bench; on the sledge behind you.
      body.visible = true;
      if (across) {
        body.position.copy(across.at);
        body.quaternion.copy(across.turn);
      } else {
        body.quaternion.copy(player.mesh.quaternion);
        body.position.set(0, 0.03, -0.42).applyQuaternion(body.quaternion).add(player.mesh.position);
      }
      body.scale.setScalar(1);
      animator.update(dt, across ? 'sit' : 'sled', across ? 0 : player.cameraBoost, 0);
      this.wasBeside = true;
    } else {
      if (this.wasBeside) this.place();
      this.wasBeside = false;
      this.walk(dt);
    }
    this.bubbles.update(dt, (_, out) => {
      out.copy(body.position).y += v ? 1.35 : 1.45;
      return body.visible;
    });
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.figures?.root.removeFromParent();
    this.figures?.dispose();
    this.bubbles.group.removeFromParent();
    this.bubbles.dispose();
  }

  /** The passenger seat (there's none on a bike: they catch up with you afterwards). */
  private sit(dt: number, v: Vehicle): void {
    const { figures, animator } = this;
    const body = figures!.root;
    const seat = v.look && passengerSeats(v.look.id, v.model)[0];
    body.visible = Boolean(seat && !seat.hidden && v.model.root.visible);
    if (!seat || !body.visible) return;
    const { root, driverScale } = v.model;
    this.seatedFor += dt;
    const u = clamp(this.seatedFor / 0.55, 0, 1);
    this.pos.set(seat.at.x, seat.at.y, seat.at.z).applyQuaternion(root.quaternion).add(root.position);
    body.position.lerpVectors(this.from, this.pos, u * u * (3 - 2 * u));
    body.quaternion.copy(root.quaternion);
    body.scale.setScalar(1 + ((driverScale ?? 1) - 1) * u);
    animator!.update(dt, 'sit', 0, 0);
  }

  /** Along the way you went, at your pace. */
  private walk(dt: number): void {
    const { player, trail, pos } = this;
    const body = this.figures!.root;
    const feet = this.from.copy(player.renderPosition);
    feet.y -= CENTER_OFFSET;
    const down = player.onGround || player.isSwimming;
    const last = trail[trail.length - 1];
    if (down && !player.actions.riding && (!last || last.distanceTo(feet) > 0.35)) {
      // (A portal, a door, the map: no footprints in between.)
      if (last && last.distanceTo(feet) > 6) this.place();
      else trail.push(feet.clone());
      if (trail.length > 160) trail.shift();
    }
    // How far they still have to go.
    let left = 0;
    let at = pos;
    for (const p of trail) {
      left += at.distanceTo(p);
      at = p;
    }
    left += at.distanceTo(feet);
    if (left > LOST) {
      // You flew off: they wait out of sight until you're on the ground again.
      body.visible = false;
      if (!down) return;
      this.place();
      left = 0;
    }
    body.visible = true;
    const pace = Math.hypot(player.velocity.x, player.velocity.z);
    const want = left > GAP ? clamp(Math.max(pace, (left - GAP) * 1.8), 0.6, 9.5) : 0;
    this.speed += (want - this.speed) * dampFactor(8, dt);
    let step = Math.min(this.speed * dt, Math.max(0, left - GAP * 0.8));
    const before = this.facing;
    while (step > 1e-5 && trail.length > 0) {
      const next = trail[0]!;
      const d = pos.distanceTo(next);
      if (d > 0.02) this.facing = dampAngle(this.facing, Math.atan2(next.x - pos.x, next.z - pos.z), 10, dt);
      if (d > step) {
        pos.lerp(next, step / d);
        break;
      }
      pos.copy(next);
      trail.shift();
      step -= d;
    }
    // Standing still: they look at you.
    if (this.speed < 0.3) this.facing = dampAngle(this.facing, Math.atan2(feet.x - pos.x, feet.z - pos.z), 3, dt);
    const pose: AvatarPose = player.isSwimming ? 'swim' : this.speed > 0.25 ? 'move' : 'idle';
    body.position.copy(pos);
    body.rotation.set(0, this.facing, 0);
    body.scale.setScalar(1);
    this.animator!.update(dt, pose, this.speed, 0, clamp((this.facing - before) / dt, -6, 6));
  }

  /** Right behind you. */
  private place(): void {
    const p = this.player.renderPosition;
    const f = this.player.facing;
    this.trail.length = 0;
    this.pos.set(p.x - Math.sin(f) * 0.9 - Math.cos(f) * 0.7, p.y - CENTER_OFFSET, p.z - Math.cos(f) * 0.9 + Math.sin(f) * 0.7);
    this.facing = f;
    this.speed = 0;
  }

  /** (Made the first time they come along; they wear what you last gave them.) */
  private dress(): void {
    if (!this.wanted) return;
    const id = this.who;
    const outfit = this.player.outfitOf(id);
    if (!this.figures) {
      this.figures = new AvatarFigures(this.engine.assets, id, outfit);
      this.animator = new AvatarAnimator(this.figures.root);
      this.engine.scene.add(this.figures.root);
      this.place();
    } else {
      this.figures.wear(id, outfit);
      this.animator?.attach(this.figures.root);
    }
    this.figures.root.traverse((o) => o.layers.enable(INTERIOR_LAYER));
  }
}
