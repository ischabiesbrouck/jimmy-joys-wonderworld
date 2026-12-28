import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import type { Engine } from '../core/Engine';
import { clamp, damp, wrapAngle } from '../core/MathUtils';
import type { WorldQuery } from '../core/WorldQuery';
import { AvatarAnimator } from '../entities/AvatarAnimator';
import { AvatarFigures, FIGURES } from '../entities/AvatarFigures';
import type { Player } from '../entities/Player';

const FEET = PLAYER.halfHeight + PLAYER.radius;
/** A longer lens than while playing: calmer, and kinder to faces. */
const FOV = { wide: 28, upright: 42 };
/** Seconds for the camera to swing round to the front, and back again. */
const SWING = 0.55;
/** What has to fit in the free part of the screen (m). */
const SHOW = { height: 2.05, pair: 2.1, one: 1.5 };
/** The camera needs at least this much room in front of you, otherwise the ordinary view stays. */
const MIN_ROOM = 2.4;
/** Which way to look from, starting at the front (yaw offsets). */
const SIDES = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI];

/** The part of the screen the menu leaves free (CSS pixels). */
export interface FreeArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Behind the menu: the camera swings round to the front of whoever you play
 * as, right where they are standing, with the other one next to them. If
 * you're driving, swimming, flying or in a tight corner, the ordinary view
 * simply stays.
 */
export class MenuStage {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly world: WorldQuery;
  private readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** The other one, only there while the menu is open. */
  private buddy: { figures: AvatarFigures; animator: AvatarAnimator } | null = null;
  private wanted = false;
  private set = false;
  private instant = false;
  private withBuddy = false;
  private blend = 0;
  private time = 0;
  /** From you to the camera (yaw), how much room there is that way, and which side the other one stands. */
  private yaw = 0;
  private room = 0;
  private side = 1;
  private readonly area = new THREE.Vector4(0, 0, 1, 1);
  private areaKnown = false;
  private readonly ray = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly centre = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();
  private readonly look = new THREE.Object3D();

  constructor(engine: Engine, player: Player, world: WorldQuery) {
    this.engine = engine;
    this.player = player;
    this.world = world;
  }

  /** The scene is set and the camera has arrived. */
  get ready(): boolean {
    return this.set && this.blend >= 1;
  }

  /** @param instant no swing: the camera is simply there (the title screen, behind the loading screen) */
  open(instant: boolean): void {
    this.wanted = true;
    this.instant = instant;
    this.set = false;
    this.areaKnown = false;
  }

  close(): void {
    this.wanted = false;
    this.instant = false;
  }

  /** The other figure takes the place next to you. */
  swap(): void {
    const b = this.buddy;
    const other = FIGURES.find((id) => id !== this.player.figure);
    if (!b || !other) return;
    b.figures.wear(other, this.player.outfitOf(other));
    b.animator.attach(b.figures.root);
  }

  /**
   * After everything else has moved.
   * @param dt real seconds, also while the game stands still
   * @param live the world goes on behind the menu (the title screen)
   */
  update(dt: number, live: boolean, free: FreeArea): void {
    if (this.wanted && !this.set && this.player.standing) this.arrange();
    const target = this.wanted && this.set ? 1 : 0;
    this.blend = clamp(this.blend + Math.sign(target - this.blend) * (this.calm || this.instant ? 1 : dt / SWING), 0, 1);
    const camera = this.engine.camera;
    if (this.blend === 0) {
      if (camera.view?.enabled) camera.clearViewOffset();
      if (this.buddy) this.buddy.figures.root.visible = false;
      return;
    }
    const k = this.blend * this.blend * (3 - 2 * this.blend);
    this.time += dt;
    const { player } = this;
    const mesh = player.mesh;
    player.setHeadHidden(false);
    if (!live && this.wanted) player.pose(dt);
    mesh.rotation.set(0, mesh.rotation.y + wrapAngle(this.yaw - mesh.rotation.y) * k, 0);

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const feet = player.renderPosition.y - FEET;
    const b = this.buddy;
    if (b) {
      const root = b.figures.root;
      root.visible = this.withBuddy && this.blend > 0.35;
      if (root.visible) {
        root.position.copy(this.spot);
        root.rotation.set(0, this.yaw - this.side * 0.16, 0);
        b.animator.update(dt, 'idle', 0, 0);
      }
    }

    // Follow the free part of the screen gently when another page of the menu leaves more or less of it.
    const a = this.area;
    if (!this.areaKnown) {
      a.set(free.x, free.y, free.width, free.height);
      this.areaKnown = true;
    } else {
      a.set(damp(a.x, free.x, 9, dt), damp(a.y, free.y, 9, dt), damp(a.z, free.width, 9, dt), damp(a.w, free.height, 9, dt));
    }
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const fov = width < height ? FOV.upright : FOV.wide;
    const spread = 2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const needs = (wide: number): number => Math.max((SHOW.height * height) / Math.max(80, a.w), (wide * height) / Math.max(80, a.z)) / spread;
    // Not enough room to get both in the picture: then only you.
    const pair = this.withBuddy && needs(SHOW.pair) <= this.room;
    if (b && !pair) b.figures.root.visible = false;
    const distance = Math.min(this.room, needs(pair ? SHOW.pair : SHOW.one));

    // In front of you (or between the two of you), at chest height, drifting a little.
    const mid = pair ? this.side * 0.47 : 0;
    this.centre.set(player.renderPosition.x + cos * mid, feet + 0.8, player.renderPosition.z - sin * mid);
    const drift = this.yaw + (this.calm ? 0 : Math.sin(this.time * 0.22) * 0.07);
    const eye = this.look.position;
    eye.set(this.centre.x + Math.sin(drift) * distance, feet + 0.98, this.centre.z + Math.cos(drift) * distance);
    eye.y = Math.max(eye.y, this.world.heightAt(eye.x, eye.z) + 0.35);
    // (Cameras look along -Z, plain objects along +Z.)
    this.look.lookAt(eye.x * 2 - this.centre.x, eye.y * 2 - this.centre.y, eye.z * 2 - this.centre.z);

    camera.position.lerp(eye, k);
    camera.quaternion.slerp(this.look.quaternion, k);
    camera.fov += (fov - camera.fov) * k;
    camera.setViewOffset(width, height, (width / 2 - (a.x + a.z / 2)) * k, (height / 2 - (a.y + a.w / 2)) * k, width, height);
  }

  dispose(): void {
    this.buddy?.figures.root.removeFromParent();
    this.buddy?.figures.dispose();
    this.engine.camera.clearViewOffset();
  }

  /** Room (m) in a direction, at height y. */
  private clear(x: number, z: number, yaw: number, y: number, max: number): number {
    this.from.set(x, y, z);
    this.ray.set(Math.sin(yaw), 0, Math.cos(yaw));
    return this.engine.physics.raycast(this.from, this.ray, max, this.player.collider)?.distance ?? max;
  }

  /** Choose where to look from: near the front, with room for the camera and something to see behind you. */
  private arrange(): void {
    const p = this.player.renderPosition;
    const chest = p.y - FEET + 0.95;
    let best = -Infinity;
    for (const offset of SIDES) {
      const yaw = wrapAngle(this.player.facing + offset);
      const sx = Math.cos(yaw) * 0.6;
      const sz = -Math.sin(yaw) * 0.6;
      // (Also low down: a little wall or a flower box would hide your legs.)
      const room = Math.min(...[chest, chest - 0.55].flatMap((y) => [0, 1, -1].map((i) => this.clear(p.x + sx * i, p.z + sz * i, yaw, y, 9)))) - 0.35;
      if (room < MIN_ROOM) continue;
      const view = this.clear(p.x, p.z, yaw + Math.PI, chest + 0.6, 40);
      const score = Math.min(room, 5) * 1.2 + view * 0.06 - Math.abs(offset) * 0.7;
      if (score <= best) continue;
      best = score;
      this.yaw = yaw;
      this.room = room;
    }
    // Nowhere to stand: leave the camera where it is.
    if (best === -Infinity) return;
    this.set = true;
    this.withBuddy = !this.player.indoors && (this.place(1) || this.place(-1));
    if (this.withBuddy && !this.buddy) {
      const other = FIGURES.find((id) => id !== this.player.figure) ?? 'joy';
      const figures = new AvatarFigures(this.engine.assets, other, this.player.outfitOf(other));
      this.engine.scene.add(figures.root);
      this.buddy = { figures, animator: new AvatarAnimator(figures.root) };
    }
    this.swap();
  }

  /** Is there level, empty ground next to you on this side (1 = right on the screen)? */
  private place(side: number): boolean {
    const p = this.player.renderPosition;
    const feet = p.y - FEET;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const x = p.x + cos * side * 0.95 - sin * 0.3;
    const z = p.z - sin * side * 0.95 - cos * 0.3;
    if (this.clear(p.x, p.z, Math.atan2(x - p.x, z - p.z), feet + 0.6, 1.5) < 1.4) return false;
    this.from.set(x, feet + 1.2, z);
    const ground = this.engine.physics.raycast(this.from, this.ray.set(0, -1, 0), 2, this.player.collider);
    if (!ground || Math.abs(ground.point.y - feet) > 0.3) return false;
    this.side = side;
    this.spot.set(x, ground.point.y, z);
    return true;
  }
}
