import * as THREE from 'three';
import { PLAYER_NAMES } from '../config/playerNames';
import type { ItemId } from '../config/items';
import type { AssetRegistry } from '../core/AssetRegistry';
import type { Lang } from '../core/I18n';
import { INTERIOR_LAYER } from '../interiors/InteriorKit';
import { type AvatarMove, FLAG, type PlayerState, POSES } from '../net/protocol';
import { handPhone } from '../render/PhoneModel';
import { AvatarAnimator } from './AvatarAnimator';
import { AvatarFigures, FIGURES } from './AvatarFigures';
import { GliderRig } from './glider/GliderRig';
import { disposeItemModel, itemModel } from './ItemModels';
import { Jetpack } from './Jetpack';
import { Lightsaber } from './Lightsaber';
import { SABER_TRICK_TIME } from './Player';
import { Sled } from './Sled';
import { VEHICLE_LOOKS, type VehicleLook } from './vehicles/Vehicle';
import { buildVehicle, passengerSeats, vehicleSeat } from './vehicles/VehicleManager';
import type { VehicleModel } from './vehicles/VehicleModels';
import { OUTFITS } from './Wardrobe';

/** We show friends this far in the past, so there is nearly always a next position to move towards. */
const DELAY_MS = 170;
/** A bigger step than this between two positions is a jump to somewhere else (a portal, the map). */
const LEAP = 30;
const HIP_HEIGHT = 0.56;
const TAG_HEIGHT = 0.24;
export const ITEM_IDS: readonly ItemId[] = ['apple', 'water', 'icecream', 'bread', 'cookie', 'ball', 'balloon', 'teddy', 'book', 'flower', 'bone'];

/** A car (or boat, or aircraft) someone is driving. */
export interface DrivenVehicle {
  id: VehicleLook['id'];
  model: VehicleModel;
}

/** The name over a friend's head: a paper label with dark letters. */
function nameTag(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const font = '700 44px "Segoe UI Rounded", "Arial Rounded MT Bold", "Trebuchet MS", "Segoe UI Emoji", sans-serif';
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 48;
  canvas.height = 72;
  ctx.fillStyle = '#fbf9f4';
  ctx.beginPath();
  ctx.roundRect(1, 1, canvas.width - 2, canvas.height - 2, 20);
  ctx.fill();
  ctx.strokeStyle = '#d6cfc0';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = font;
  ctx.fillStyle = '#28251f';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 24, canvas.height / 2 + 3);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 11;
  sprite.userData.aspect = canvas.width / canvas.height;
  return sprite;
}

/**
 * A friend in your city: the same avatar as your own, moved by what their
 * game tells us. Between two messages it glides from one position to the
 * next; the animation is worked out here, from their pose and speed. It has
 * no body in the physics, so friends never block or push each other.
 */
export class RemotePlayer {
  readonly id: number;
  name: number;
  /** The latest news, or null while we haven't heard anything yet. */
  state: PlayerState | null = null;
  /** Seconds since we last heard something. */
  silence = 0;
  /** One of the city's own vehicles was taken, or left somewhere. */
  onVehicle: ((parked: number, left: { ground: THREE.Vector3; facing: number } | null) => void) | null = null;

  private readonly assets: AssetRegistry;
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly figures: AvatarFigures;
  private readonly animator: AvatarAnimator;
  private readonly hand = new THREE.Group();
  private tag: THREE.Sprite;
  // Only made for friends who use them.
  private glider: GliderRig | null = null;
  private jetpack: Jetpack | null = null;
  private saber: Lightsaber | null = null;
  private sled: Sled | null = null;
  private phone: THREE.Group | null = null;
  private item = -1;
  private car: { key: string; parked: number; look: number; model: VehicleModel; seat: THREE.Vector3Like | null } | null = null;
  private readonly heard: Array<{ at: number; s: PlayerState }> = [];
  /** Our clock minus theirs. */
  private offset: number | null = null;
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();

  constructor(assets: AssetRegistry, scene: THREE.Scene, id: number, name: number, lang: Lang) {
    this.assets = assets;
    this.scene = scene;
    this.id = id;
    this.name = name;
    this.figures = new AvatarFigures(assets);
    this.animator = new AvatarAnimator(this.figures.root);
    this.hand.position.set(0, -0.3, 0.05);
    this.joint('elbowR').add(this.hand);
    const n = PLAYER_NAMES[name];
    this.tag = nameTag(n ? `${n.emoji} ${n[lang]}` : '?');
    this.root.add(this.figures.root, this.tag);
    this.root.visible = false;
    this.indoorsToo(this.root);
    scene.add(this.root);
  }

  /** Where they can be found from outside. */
  get spot(): { x: number; z: number } | null {
    return this.state ? { x: this.state.outX, z: this.state.outZ } : null;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  /** What they're driving, and how fast. */
  get vehicle(): (DrivenVehicle & { speed: number }) | null {
    const id = this.car && VEHICLE_LOOKS[this.car.look];
    return id && this.car ? { id, model: this.car.model, speed: this.state?.drive ?? 0 } : null;
  }

  /** Just above their head (for a speech bubble). */
  head(out: THREE.Vector3): boolean {
    if (!this.root.visible || !this.tag.visible) return false;
    out.copy(this.tag.position).y += this.tag.scale.y;
    return true;
  }

  hear(s: PlayerState): void {
    const now = performance.now();
    // Messages take a varying time; the quickest ones tell how the clocks differ.
    const offset = now - s.t;
    this.offset = this.offset === null || Math.abs(offset - this.offset) > 5000 ? offset : Math.min(offset, this.offset + 1);
    if (this.state && s.t <= this.state.t && offset - this.offset < 5000) return; // overtaken by a later one
    this.state = s;
    this.silence = 0;
    this.heard.push({ at: s.t + this.offset, s });
    if (this.heard.length > 24) this.heard.shift();
  }

  /** Something they do once. */
  move(kind: AvatarMove): void {
    const a = this.animator;
    switch (kind) {
      case 'land': a.land(6); break;
      case 'jump': a.jump(); break;
      case 'roll': a.roll(); break;
      case 'wave': a.wave(2); break;
      case 'swing': a.swing(); break;
      case 'tumble': a.tumble(); break;
      case 'cheer': a.cheer(); break;
      case 'twirl':
      case 'toss':
      case 'eight':
        a.saberTrick(kind, SABER_TRICK_TIME[kind]);
        if (kind === 'twirl') this.saber?.twirl(SABER_TRICK_TIME.twirl);
        // (Thrown up, it hangs in the scene for a moment: only while it can be seen.)
        if (kind === 'toss' && this.root.visible) this.saber?.toss(SABER_TRICK_TIME.toss);
        break;
      default: a.trick(kind);
    }
  }

  /**
   * `room`: where you are yourself; friends in another room (or outside) aren't drawn. `carOf`: what somebody is
   * driving, for a friend who rides along with them.
   */
  update(dt: number, room: number, camera: THREE.Vector3, carOf: (id: number) => DrivenVehicle | null): void {
    this.silence += dt;
    const time = performance.now() - DELAY_MS;
    while (this.heard.length > 2 && this.heard[1]!.at <= time) this.heard.shift();
    const a = this.heard[0];
    if (!a) return;
    const b = this.heard[1] ?? a;
    const s = time >= b.at ? b.s : a.s;
    const far = Math.hypot(b.s.x - a.s.x, b.s.y - a.s.y, b.s.z - a.s.z) > LEAP || a.s.room !== b.s.room || a.s.car !== b.s.car || a.s.rider !== b.s.rider;
    const u = b === a ? 0 : far ? (time >= b.at ? 1 : 0) : Math.min(1, Math.max(0, (time - a.at) / Math.max(1, b.at - a.at)));
    this.position.set(a.s.x, a.s.y, a.s.z).lerp(this.v.set(b.s.x, b.s.y, b.s.z), u);
    this.rotation.set(a.s.qx, a.s.qy, a.s.qz, a.s.qw).normalize().slerp(this.q.set(b.s.qx, b.s.qy, b.s.qz, b.s.qw).normalize(), u);

    this.ride(s);
    const lift = s.rider >= 0 && !this.car ? carOf(s.rider) : null;
    const place = lift && passengerSeats(lift.id, lift.model)[s.seat];
    const seen = s.room === room && !(s.flags & FLAG.hidden) && (s.rider < 0 || Boolean(place && !place.hidden && lift?.model.root.visible));
    this.root.visible = seen;
    if (this.car) this.car.model.root.visible = s.room === room;
    if (!seen && !this.car) return;

    this.dress(s);
    const body = this.figures.root;
    const car = this.car;
    if (car) this.drive(dt, s, car);
    else if (lift && place) {
      const { root } = lift.model;
      body.position.set(place.at.x, place.at.y, place.at.z).applyQuaternion(root.quaternion).add(root.position);
      body.quaternion.copy(root.quaternion);
      body.scale.setScalar(lift.model.driverScale ?? 1);
    }
    else {
      body.position.copy(this.position);
      body.quaternion.copy(this.rotation);
      body.scale.setScalar(1);
    }
    const dancing = (s.flags & FLAG.dancing) !== 0;
    if (dancing !== this.animator.dancing || dancing) {
      if (!dancing) this.animator.dance(0);
      else if (!this.animator.dancing) this.animator.dance(10);
    }
    this.animator.tired = s.flags & FLAG.tired ? 1 : 0;
    this.animator.thrust = this.jetpack?.thrust ?? 0;
    this.animator.holding = (this.item >= 0 && this.hand.visible) || (s.flags & FLAG.saber) !== 0;
    this.animator.update(dt, POSES[s.pose] ?? 'idle', s.speed, s.vy, s.turn);
    this.glider?.update(dt, s.turn);
    this.jetpack?.update(dt);
    this.saber?.update(dt);
    this.sled?.update(dt);
    // Held things stay upright, as they do in your own hand.
    const held = this.hand.children[0];
    if (held) held.quaternion.copy(this.hand.getWorldQuaternion(this.q).invert());

    // The name stays readable from far away, without covering anything close by.
    const top = car ? (car.seat ? 1.45 : car.look >= VEHICLE_LOOKS.indexOf('boat') ? 3.1 : 1.9) : 1.42;
    this.tag.position.copy(body.position);
    if (car && !car.seat) this.tag.position.copy(this.position);
    this.tag.position.y += top;
    const d = this.tag.position.distanceTo(camera);
    // (Right in front of the camera it would only be in the way.)
    this.tag.visible = d > 1.8;
    const h = TAG_HEIGHT * Math.min(9, Math.max(1, d / 7));
    this.tag.scale.set(h * (this.tag.userData.aspect as number), h, 1);
  }

  dispose(): void {
    if (this.car) this.leave(this.car);
    this.root.removeFromParent();
    if (this.hand.children[0]) disposeItemModel(this.hand.children[0]);
    this.glider?.dispose();
    this.jetpack?.dispose();
    this.saber?.dispose();
    this.sled?.dispose();
    this.figures.dispose();
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }

  private joint(name: string): THREE.Object3D {
    return this.figures.root.getObjectByName(name) ?? this.figures.root;
  }

  private indoorsToo(o: THREE.Object3D): void {
    o.traverse((n) => n.layers.enable(INTERIOR_LAYER));
  }

  /** Clothes, and whatever they have on them. */
  private dress(s: PlayerState): void {
    const figure = FIGURES[s.figure] ?? 'explorer';
    const outfit = OUTFITS[s.outfit] ?? 'own';
    if (figure !== this.figures.current || outfit !== this.figures.outfit) {
      this.figures.wear(figure, outfit);
      this.animator.attach(this.figures.root);
      this.indoorsToo(this.figures.root);
    }
    const on = (flag: number): boolean => (s.flags & flag) !== 0;
    const root = this.figures.root;
    if (on(FLAG.glider) && !this.glider) this.made((this.glider = new GliderRig(this.assets, root)));
    this.glider?.setOpen(on(FLAG.glider));
    if (on(FLAG.jetpack) && !this.jetpack) this.made((this.jetpack = new Jetpack(this.assets, this.joint('torso'))));
    if (this.jetpack) {
      if (this.jetpack.equipped !== on(FLAG.jetpack)) this.jetpack.toggle();
      this.jetpack.firing = on(FLAG.thrust);
    }
    if (on(FLAG.saber) && !this.saber) this.made((this.saber = new Lightsaber(this.joint('elbowR'), false)));
    if (this.saber) {
      if (this.saber.on !== on(FLAG.saber)) this.saber.set(on(FLAG.saber));
      if (this.saber.color !== s.saber) this.saber.setColor(s.saber);
    }
    if (on(FLAG.sled) && !this.sled) this.made((this.sled = new Sled(root)));
    if (this.sled) this.sled.on = on(FLAG.sled);
    if (s.item !== this.item) {
      const old = this.hand.children[0];
      if (old) {
        old.removeFromParent();
        disposeItemModel(old);
      }
      this.item = s.item;
      const id = ITEM_IDS[s.item];
      if (id) {
        this.hand.add(itemModel(id));
        this.indoorsToo(this.hand);
      }
    }
    if (on(FLAG.phone) && !this.phone) {
      this.joint('elbowR').add((this.phone = handPhone(figure)));
      this.made(this.phone);
    }
    if (this.phone) this.phone.visible = on(FLAG.phone) && !on(FLAG.saber);
    this.animator.phoning = on(FLAG.phone);
    this.hand.visible = !on(FLAG.saber) && !on(FLAG.phone);
  }

  /** (Something new hangs on the avatar: it has to show indoors too.) */
  private made(_: unknown): void {
    this.indoorsToo(this.figures.root);
  }

  /** Get into another vehicle, or out. */
  private ride(s: PlayerState): void {
    const id = VEHICLE_LOOKS[s.car];
    const key = id ? `${id} ${s.paint} ${s.parked}` : '';
    if (key === (this.car?.key ?? '')) return;
    if (this.car) this.leave(this.car);
    this.car = null;
    this.animator.pedals = null;
    if (!id) return;
    const model = buildVehicle(this.assets, { id, paint: s.paint });
    this.scene.add(model.root);
    this.car = { key, parked: s.parked, look: s.car, model, seat: vehicleSeat(id) };
    if (s.parked >= 0) this.onVehicle?.(s.parked, null);
  }

  private leave(car: NonNullable<RemotePlayer['car']>): void {
    const { root } = car.model;
    if (car.parked >= 0) {
      const ahead = this.v.set(0, 0, 1).applyQuaternion(root.quaternion);
      this.onVehicle?.(car.parked, { ground: root.position.clone(), facing: Math.atan2(ahead.x, ahead.z) });
    }
    root.removeFromParent();
    root.traverse((n) => {
      if (n instanceof THREE.Mesh) (n.geometry as THREE.BufferGeometry).dispose();
    });
  }

  private drive(dt: number, s: PlayerState, car: NonNullable<RemotePlayer['car']>): void {
    const { model, seat } = car;
    const body = this.figures.root;
    model.root.position.copy(this.position);
    model.root.quaternion.copy(this.rotation);
    const spin = (s.drive * dt) / model.wheelRadius;
    for (const w of model.wheels) w.rotation.x += spin;
    for (const p of model.frontPivots) p.rotation.y = -s.steer * 0.45;
    for (const r of model.rotors) r.node.rotation[r.axis] += r.speed * dt;
    const { crank } = model;
    if (crank) {
      crank.node.rotation.x = (crank.node.rotation.x + Math.max(0, spin) * 0.3) % (Math.PI * 2);
      for (const p of crank.pedals) p.rotation.x = -crank.node.rotation.x;
      if (seat) this.animator.pedals = { angle: crank.node.rotation.x, y: crank.node.position.y - seat.y - HIP_HEIGHT, z: crank.node.position.z - seat.z, length: crank.length };
    }
    const place = seat ?? model.driver;
    body.visible = place !== undefined && place !== null;
    if (place) body.position.set(place.x, place.y, place.z).applyQuaternion(this.rotation).add(this.position);
    body.quaternion.copy(this.rotation);
    body.scale.setScalar(model.driverScale ?? 1);
  }
}
