import * as THREE from 'three';
import { CITY } from '../config/city';
import { PLAYER } from '../config/gameplay';
import { PLAYER_NAMES } from '../config/playerNames';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp } from '../core/MathUtils';
import type { SaveProvider } from '../core/SaveSystem';
import { FIGURES } from '../entities/AvatarFigures';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { type DrivenVehicle, ITEM_IDS, RemotePlayer } from '../entities/RemotePlayer';
import { VEHICLE_LOOKS } from '../entities/vehicles/Vehicle';
import type { VehicleManager } from '../entities/vehicles/VehicleManager';
import { OUTFITS } from '../entities/Wardrobe';
import { INTERIOR_LAYER } from '../interiors/InteriorKit';
import { FLAG, hash, isIndex, type Member, type PlayerState, POSES, type Sky } from '../net/protocol';
import { HOST_ID, Session } from '../net/Session';
import { el, notices } from '../ui/dom';
import type { LoadingScreen } from '../ui/LoadingScreen';
import type { MapGoal } from '../ui/map/MapGoals';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';
import type { Backpack } from './Backpack';
import type { Interiors } from './Interiors';
import { RideAlong } from './RideAlong';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
/** How often the others hear where you are. */
const SEND_MS = 80;
const SKY_MS = 4000;
/** Someone we haven't heard from for this long isn't drawn any more. */
const GONE_S = 12;
const NOTICE_S = 4;

interface Parts {
  vehicles: VehicleManager;
  interiors: Interiors;
  atmosphere: Atmosphere;
  backpack: Backpack;
  cameraRig: CameraRig;
  loading: LoadingScreen;
}

/**
 * Playing together: puts your friends in your city and tells their games
 * what you do. The island is the same for everyone, so only the players,
 * what they drive, and the time and weather are shared; the townspeople,
 * traffic, coins and quests are your own.
 */
export class Multiplayer implements GameSystem {
  readonly session = new Session();
  /** The page in the menu redraws itself on this. */
  onChange: (() => void) | null = null;
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly with: Parts;
  private readonly friends = new Map<number, RemotePlayer>();
  private readonly bubbles = new SpeechBubbles();
  /** Sitting next to a friend who drives. */
  readonly lift: RideAlong;
  private readonly notice: HTMLElement;
  private noticeFor = 0;
  private known: Member[] = [];
  private readonly timers: number[];
  private readonly offPage: () => void;
  /** The sky as everyone last agreed on it, and when that was. */
  private agreed: { sky: Sky; at: number } | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player, parts: Parts) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.with = parts;
    this.lift = new RideAlong(engine, world, player, parts.cameraRig, this.friends, (f) => this.nameOf(f.name));
    this.bubbles.group.traverse((o) => o.layers.enable(INTERIOR_LAYER));
    engine.scene.add(this.bubbles.group);
    this.notice = el('div', 'toast toast--together', notices(engine.uiRoot));
    this.notice.setAttribute('role', 'status');

    const s = this.session;
    s.onChange = () => this.changed();
    s.onState = (id, state) => this.friends.get(id)?.hear(state);
    s.onMove = (id, move) => {
      this.friends.get(id)?.move(move);
      if (move === 'wave') this.bubbles.say(id, '👋', 2.2);
      if (move === 'cheer') this.bubbles.say(id, '🎉', 2.2);
    };
    s.onSky = (sky) => this.takeSky(sky);
    player.onMove = (move) => {
      if (s.together) s.sendMove(move);
    };
    // On a clock of their own, because the picture stands still in a tab you can't see.
    this.timers = [window.setInterval(() => this.tell(), SEND_MS), window.setInterval(() => this.tellSky(), SKY_MS)];
    const leave = (): void => {
      if (s.phase !== 'off') s.stop();
    };
    window.addEventListener('pagehide', leave);
    this.offPage = () => window.removeEventListener('pagehide', leave);
  }

  /** What a member is called. */
  nameOf(name: number): string {
    const n = PLAYER_NAMES[name];
    return n ? `${n.emoji} ${n[this.engine.i18n.lang]}` : '';
  }

  /** A different name (not while others already know you by this one). */
  rename(): void {
    if (this.session.phase !== 'off') return;
    this.session.name = (this.session.name + 1 + Math.floor(Math.random() * (PLAYER_NAMES.length - 1))) % PLAYER_NAMES.length;
    void this.engine.save.saveAll();
    this.onChange?.();
  }

  goals(): MapGoal[] {
    const out: MapGoal[] = [];
    for (const f of this.friends.values()) {
      const spot = f.spot;
      if (spot) out.push({ ...spot, kind: 'friend', emoji: PLAYER_NAMES[f.name]?.emoji ?? '🙂' });
    }
    return out;
  }

  /** On your own feet, so you can go to a friend in a flash. */
  get canTravel(): boolean {
    return !this.player.driving && !this.player.busy && !this.player.actions.seat && !this.with.loading.active;
  }

  hasSpot(id: number): boolean {
    return Boolean(this.friends.get(id)?.spot);
  }

  /** Go to where a friend is (to the door, if they're inside). */
  async visit(id: number): Promise<void> {
    const friend = this.friends.get(id);
    const spot = friend?.spot;
    if (!friend || !spot || !this.canTravel) return;
    const { interiors, cameraRig, loading } = this.with;
    this.engine.setPaused(false);
    await loading.run(this.nameOf(friend.name), 'people', async () => {
      interiors.leaveNow();
      const near = friend.spot ?? spot;
      await this.world.preload(near.x, near.z);
      const at = this.freeSpot(near.x, near.z);
      this.player.teleport(at, Math.atan2(near.x - at.x, near.z - at.z));
      cameraRig.setTarget(this.player, true);
    }, 1500);
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({ name: this.session.name }),
      apply: (data) => {
        const name = (data as { name?: unknown } | null)?.name;
        if (isIndex(name, PLAYER_NAMES.length)) this.session.name = name;
      },
    };
  }

  /** (Real time, not game time. While the menu is open the stage there is for you alone.) */
  update(): void {
    const dt = this.engine.frameTime;
    if (this.noticeFor > 0) {
      this.noticeFor -= dt;
      if (this.noticeFor <= 0 && !this.askAttention()) this.notice.classList.remove('is-visible');
    }
    if (this.friends.size > 0) this.bubbles.update(dt, (id, out) => this.friends.get(id)?.head(out) ?? false);
  }

  /** Friends move first, then you if you sit next to one of them, and only then the camera. */
  beforeCamera(dt: number): void {
    if (this.friends.size > 0) {
      const real = this.engine.frameTime;
      const room = this.room();
      const eye = this.engine.camera.position;
      // (Drivers before the people in their car.)
      for (const riders of [false, true]) {
        for (const f of this.friends.values()) {
          if ((f.state?.rider ?? -1) >= 0 === riders) f.update(real, f.silence > GONE_S || this.engine.states.is('paused') ? -1 : room, eye, this.carOf);
        }
      }
    }
    this.lift.me = this.session.me;
    this.lift.update(dt);
  }

  private readonly carOf = (id: number): DrivenVehicle | null => {
    if (id !== this.session.me) return this.friends.get(id)?.vehicle ?? null;
    const v = this.player.driving;
    return v?.look ? { id: v.look.id, model: v.model } : null;
  };

  /** Is somebody sitting in your car? */
  get hasPassenger(): boolean {
    for (const f of this.friends.values()) if (f.state?.rider === this.session.me) return true;
    return false;
  }

  dispose(): void {
    this.timers.forEach((t) => window.clearInterval(t));
    this.offPage();
    this.player.onMove = null;
    this.session.stop();
    this.bubbles.group.removeFromParent();
    this.bubbles.dispose();
    this.notice.remove();
  }

  /** Someone came or went, asked something, or the game opened or closed. */
  private changed(): void {
    const s = this.session;
    const others = s.members.filter((m) => m.id !== s.me);
    for (const [id, f] of this.friends) {
      if (others.some((m) => m.id === id && m.name === f.name)) continue;
      this.friends.delete(id);
      this.bubbles.release(id);
      f.dispose();
    }
    for (const m of others) {
      if (this.friends.has(m.id)) continue;
      const f = new RemotePlayer(this.engine.assets, this.engine.scene, m.id, m.name, this.engine.i18n.lang);
      f.onVehicle = (parked, left) => {
        if (left) this.with.vehicles.giveBack(parked, left.ground, left.facing);
        else this.with.vehicles.lend(parked);
      };
      this.friends.set(m.id, f);
    }
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const came = others.find((m) => !this.known.some((k) => k.id === m.id));
    const left = this.known.find((k) => !others.some((m) => m.id === k.id));
    this.known = others;
    if (s.note === 'ended') this.say(t('togetherNote_ended'));
    else if (came) this.say(`${this.nameOf(came.name)} ${t('togetherIn')}`);
    else if (left) this.say(`${this.nameOf(left.name)} ${t('togetherOut')}`);
    else if (!this.askAttention() && this.noticeFor <= 0) this.notice.classList.remove('is-visible');

    // The one who opened the game decides when the weather turns.
    this.with.atmosphere.weather.led = s.phase === 'guest';
    if (!s.together) this.agreed = null;
    else if (s.phase === 'host' && came) this.shareSky();
    this.onChange?.();
  }

  private say(text: string): void {
    this.notice.textContent = text;
    this.notice.classList.add('is-visible');
    this.noticeFor = NOTICE_S;
  }

  /** Somebody is at the door: that stays on the screen until you've answered. */
  private askAttention(): boolean {
    const first = this.session.waiting[0];
    if (!first) return false;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.notice.textContent = `${this.nameOf(first.name)} ${t('togetherWants')}. ${t('togetherOpenMenu')}`;
    this.notice.classList.add('is-visible');
    return true;
  }

  /** The room you're in as a number (0: outside); every floor is a room of its own. */
  private room(): number {
    const room = this.with.interiors.room;
    return room ? hash(`${room.key}:${room.floor}`) || 1 : 0;
  }

  // ---- telling the others ----------------------------------------------------------------------

  private tell(): void {
    if (this.session.together && this.session.members.length > 1) this.session.sendState(this.describe());
  }

  private describe(): PlayerState {
    const p = this.player;
    const v = p.driving;
    const show = p.showing;
    const lift = this.lift.riding;
    const body = v ? v.model.root : p.mesh;
    const door = p.saveOverride;
    const held = this.with.backpack.holding;
    const flag = (on: boolean, value: number): number => (on ? value : 0);
    const hidden = v ? false : !p.mesh.visible;
    return {
      t: performance.now(),
      figure: FIGURES.indexOf(p.figure), outfit: OUTFITS.indexOf(p.outfit),
      room: this.room(),
      outX: clamp(door?.x ?? body.position.x, -6000, 6000), outZ: clamp(door?.z ?? body.position.z, -6000, 6000),
      x: clamp(body.position.x, -6000, 6000), y: clamp(body.position.y, -500, 6000), z: clamp(body.position.z, -6000, 6000),
      qx: clamp(body.quaternion.x, -1, 1), qy: clamp(body.quaternion.y, -1, 1), qz: clamp(body.quaternion.z, -1, 1), qw: clamp(body.quaternion.w, -1, 1),
      pose: Math.max(0, POSES.indexOf(show.pose)), speed: clamp(show.speed, 0, 120), vy: clamp(show.vy, -120, 120), turn: clamp(show.turn, -30, 30),
      flags:
        flag(hidden, FLAG.hidden) | flag(p.isGliding, FLAG.glider) | flag(p.jetpack.equipped, FLAG.jetpack) | flag(p.jetpack.firing, FLAG.thrust) |
        flag(p.sled.on, FLAG.sled) | flag(p.saber.on, FLAG.saber) | flag(show.dancing, FLAG.dancing) | flag(p.actions.tired, FLAG.tired) | flag(p.phoneOut, FLAG.phone),
      saber: p.saber.color, item: held && !p.quiet ? ITEM_IDS.indexOf(held) : -1,
      car: v?.look ? VEHICLE_LOOKS.indexOf(v.look.id) : -1, paint: v?.look?.paint ?? 0, parked: v ? this.with.vehicles.parkedIndex(v) : -1,
      drive: clamp(v?.speed ?? 0, -120, 120), steer: clamp(v?.steer ?? 0, -1.5, 1.5),
      rider: lift ? lift.id : -1, seat: lift ? lift.seat : 0,
    };
  }

  // ---- one sky for everyone ----------------------------------------------------------------------

  private sky(): Sky {
    const { hour, cycle, weather } = this.with.atmosphere;
    return { hour: clamp(hour, 0, 23.999), cycle, weather: weather.kind, cover: clamp(weather.cover, 0, 1) };
  }

  private shareSky(): void {
    const sky = this.sky();
    this.agreed = { sky, at: performance.now() };
    this.session.sendSky(sky);
  }

  /** The host repeats it now and then; a guest speaks up only after changing something (N, L or T). */
  private tellSky(): void {
    const s = this.session;
    if (!s.together || s.members.length < 2) return;
    if (s.phase === 'host') this.shareSky();
    else if (this.agreed && this.skyTouched(this.agreed.sky)) this.shareSky();
  }

  private skyTouched(old: Sky): boolean {
    const now = this.sky();
    const turned = Math.abs(((now.hour - old.hour + 36) % 24) - 12);
    return now.weather !== old.weather || now.cycle !== old.cycle || turned > 1;
  }

  private takeSky(sky: Sky): void {
    const { atmosphere } = this.with;
    const isGuest = this.session.phase === 'guest';
    // Just changed it yourself, and the host doesn't know yet: yours goes first.
    if (isGuest && this.agreed && this.skyTouched(this.agreed.sky)) {
      this.shareSky();
      return;
    }
    const w = atmosphere.weather;
    if (w.kind !== sky.weather) w.set(sky.weather);
    atmosphere.cycle = sky.cycle;
    const off = Math.abs(((sky.hour - atmosphere.hour + 36) % 24) - 12);
    if (off > 0.03) atmosphere.hour = sky.hour;
    if (isGuest && Math.abs(w.cover - sky.cover) > 0.1) w.cover = sky.cover;
    this.agreed = { sky, at: performance.now() };
    if (this.session.phase === 'host') this.session.sendSky(sky);
  }

  /** A place to stand near (x, z) that isn't inside a building. */
  private freeSpot(x: number, z: number): THREE.Vector3 {
    const at = new THREE.Vector3();
    for (let i = 0; i < 80; i++) {
      // Round in a widening spiral, starting a step and a half away.
      const r = 1.5 + i * 0.45;
      const a = i * 2.4;
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      const kind = this.world.map.layout.groundAt(px, pz);
      const ground = kind === 'sidewalk' || kind === 'paved' ? CITY.groundY + CITY.curbHeight : Math.max(this.world.heightAt(px, pz), this.world.waterLevel);
      at.set(px, ground + CENTER_OFFSET + 0.3, pz);
      if (!this.world.city.isInsideSolid(px, ground + 0.9, pz)) return at;
    }
    return at;
  }
}

export { HOST_ID };
