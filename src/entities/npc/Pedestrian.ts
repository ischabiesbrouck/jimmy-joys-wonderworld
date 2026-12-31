import * as THREE from 'three';
import { clamp, dampAngle, dampFactor, wrapAngle } from '../../core/MathUtils';
import { isElder } from './CrowdPlanner';
import type { Poi } from '../../world/city/Poi';
import { GESTURES, type Gesture } from './Gestures';
import { stepRate } from './NpcMotion';
import type { NpcLook, NpcPose } from './NpcRenderer';
import type { Waypoint } from './SidewalkNav';

export type NpcState =
  | 'walk' // following a route
  | 'crossWait' // waiting at the curb for a car to pass
  | 'sit' // on a bench
  | 'wait' // bus stop, standing around
  | 'browse' // window-shopping
  | 'look' // admiring a sight (sometimes taking a photo)
  | 'chat' // talking with others
  | 'enter' // walking into a door (or a bus, a taxi); disappears inside
  | 'play' // in a game (catch, tag): moved by the game itself
  | 'fallen'; // knocked over by a bump (cartoon), getting back up

/** A moving vehicle pedestrians keep clear of. */
export interface Hazard {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
}

/** What a pedestrian needs from the crowd around them. */
export interface CrowdContext {
  readonly hazards: readonly Hazard[];
  groundY(x: number, z: number): number;
  /** Reached the end of the route: start the activity for `p.target`. */
  arrive(p: Pedestrian): void;
  /** Activity over: pick the next destination (or go home). */
  finished(p: Pedestrian): void;
  /** Plan a new route to the current target from where they stand now. */
  reroute(p: Pedestrian): void;
}

/** A group of people chatting (shared by its members). */
export interface ChatGroup {
  members: Pedestrian[];
  x: number;
  z: number;
  timer: number;
  nextLine: number;
  speaker: number;
}

/** Is it raining or hailing outside? (Set by the crowd; people with an umbrella put it up.) */
export const skies = { wet: false };

const TWO_PI = Math.PI * 2;

/**
 * One pedestrian: position, route, current activity and animation blend.
 * Movement is kinematic along sidewalk routes; the crowd system decides
 * where to go next, who chats and who waves.
 */
export class Pedestrian {
  readonly id: number;
  readonly look: NpcLook;
  readonly pos = new THREE.Vector3();
  heading = 0;
  state: NpcState = 'walk';
  path: Waypoint[] = [];
  wp = 0;
  target: Poi | null = null;
  timer = 0;
  /** Walking speed (m/s); joggers go faster. */
  readonly walkSpeed: number;
  jog = false;
  /** Looking at something else than the walking direction (player, chat partner). */
  face: { x: number; z: number } | null = null;
  /** Something nearby to glance at with the head only (the explorer walking past); set by the crowd. */
  lookAt: { x: number; z: number } | null = null;
  private blinkTimer = 1 + Math.random() * 4;
  private readonly elder: boolean;
  waveTimer = 0;
  waveCooldown = 0;
  chatCooldown = 0;
  photoTimer = 0;
  /** Saying something (seconds left): the mouth moves. */
  speakTimer = 0;
  /** Has an umbrella along, and how long it has been wet outside (not everybody puts it up at the same moment). */
  umbrella = false;
  private wetFor = 0;
  /** Clapping (seconds left). */
  clapTimer = 0;
  /** Dancing along with the explorer (seconds left). */
  danceTimer = 0;
  /** Looking up at the web hero swinging overhead (seconds left), and when they may react again. */
  lookUpTimer = 0;
  heroCooldown = 0;
  /** In church: hands folded, arms opened (the priest), on the knees (each 0 or 1; the pose follows). */
  pray = 0;
  orans = 0;
  kneel = 0;
  /** Doing something with their hands (seconds left): phoning, stretching, tying a lace (see Gestures). */
  gesture: Gesture | null = null;
  private gestureTimer = 0;
  group: ChatGroup | null = null;
  /** Walking a dog (the dog system follows this person). */
  dog = false;
  /** While playing: speed and direction set by the game each frame. */
  playSpeed = 0;
  playHeading = 0;
  /** 0 → 1 while appearing, 1 → 0 while going inside. */
  appear = 0;
  gone = false;
  /** Separation push from neighbors (set by the crowd each frame). */
  readonly push = new THREE.Vector2();
  readonly pose: NpcPose = { phase: 0, stride: 0, sit: 0, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: 0, headYaw: 0, headPitch: 0, blink: 0, mouth: 0, stoop: 0, clap: 0 };
  private crossChecked = false;
  private dodgeTimer = 0;
  private readonly dodge = new THREE.Vector2();

  constructor(id: number, look: NpcLook, walkSpeed: number) {
    this.id = id;
    this.look = look;
    // Older people take it easy.
    this.elder = isElder(look);
    this.walkSpeed = this.elder ? walkSpeed * 0.75 : walkSpeed;
    this.pose.stoop = this.elder ? 1 : 0;
    this.pose.phase = Math.random() * TWO_PI;
    this.pose.time = Math.random() * 100;
    // Not everyone stops to chat right away.
    this.chatCooldown = Math.random() * 30;
  }

  get busy(): boolean {
    return this.state === 'sit' || this.state === 'chat' || this.state === 'enter' || this.state === 'play' || this.state === 'fallen' || this.dodgeTimer > 0;
  }

  /** Do something for `seconds` (null: stop). */
  perform(g: Gesture | null, seconds = 0): void {
    if (g !== this.gesture) this.pose.actT = 0;
    this.gesture = g;
    this.gestureTimer = seconds;
  }

  setRoute(path: Waypoint[], target: Poi): void {
    this.path = path;
    this.wp = 0;
    this.target = target;
    this.state = 'walk';
    this.crossChecked = false;
  }

  update(dt: number, ctx: CrowdContext): void {
    this.pose.time += dt;
    this.waveTimer = Math.max(0, this.waveTimer - dt);
    this.waveCooldown -= dt;
    this.chatCooldown -= dt;
    this.photoTimer = Math.max(0, this.photoTimer - dt);
    this.speakTimer = Math.max(0, this.speakTimer - dt);
    this.clapTimer = Math.max(0, this.clapTimer - dt);
    this.danceTimer = Math.max(0, this.danceTimer - dt);
    this.lookUpTimer = Math.max(0, this.lookUpTimer - dt);
    this.heroCooldown -= dt;
    if (this.gesture) {
      this.gestureTimer -= dt;
      const stop = this.gestureTimer <= 0 || this.state === 'fallen' || this.state === 'enter' || this.dodgeTimer > 0 || this.danceTimer > 0;
      if (stop) {
        if (this.gesture === 'point' && this.state !== 'chat' && this.waveTimer <= 0) this.face = null;
        this.gesture = null;
      }
    }
    const busyHere = this.gesture !== null && GESTURES[this.gesture].stands;
    this.appear = this.state === 'enter' ? this.appear - dt * 1.6 : Math.min(1, this.appear + dt * 2.5);
    if (this.appear <= 0 && this.state === 'enter') this.gone = true;

    let speed = 0;
    let desired = this.heading;

    this.avoid(ctx.hazards);
    if (this.dodgeTimer > 0) {
      // Hop out of the way of a vehicle, then find the way again.
      this.dodgeTimer -= dt;
      this.pos.x += this.dodge.x * 3.4 * dt;
      this.pos.z += this.dodge.y * 3.4 * dt;
      speed = 3.4;
      desired = Math.atan2(this.dodge.x, this.dodge.y);
      if (this.dodgeTimer <= 0 && this.target) ctx.reroute(this);
    } else if (this.state === 'walk' && this.waveTimer <= 0 && this.danceTimer <= 0 && !busyHere) {
      const wp = this.path[this.wp];
      if (!wp) {
        ctx.arrive(this);
      } else if (wp.crossing && !this.crossChecked && this.carComing(ctx.hazards)) {
        this.state = 'crossWait';
        this.timer = 8;
      } else {
        this.crossChecked = this.crossChecked || wp.crossing;
        const dx = wp.x - this.pos.x;
        const dz = wp.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        speed = this.jog ? this.walkSpeed * 2 : this.walkSpeed;
        const step = Math.min(d, speed * dt);
        if (d > 1e-3) {
          this.pos.x += (dx / d) * step;
          this.pos.z += (dz / d) * step;
          desired = Math.atan2(dx, dz);
        }
        if (d < 0.35) {
          this.wp++;
          this.crossChecked = false;
        }
        // Keep a little personal space.
        this.pos.x += this.push.x * dt;
        this.pos.z += this.push.y * dt;
      }
    } else if (this.state === 'crossWait') {
      this.timer -= dt;
      const wp = this.path[this.wp];
      if (wp) desired = Math.atan2(wp.x - this.pos.x, wp.z - this.pos.z);
      if (this.timer <= 0 || !this.carComing(ctx.hazards)) {
        this.state = 'walk';
        this.crossChecked = true;
      }
    } else if (this.state === 'play') {
      speed = this.playSpeed;
      desired = this.playHeading;
    } else if (this.state === 'enter') {
      if (this.target) {
        // `facing` points from the street into the building (or vehicle): step through the door.
        const dx = this.target.x + Math.sin(this.target.facing) * 1.4 - this.pos.x;
        const dz = this.target.z + Math.cos(this.target.facing) * 1.4 - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          speed = this.walkSpeed * 0.8;
          this.pos.x += (dx / d) * Math.min(d, speed * dt);
          this.pos.z += (dz / d) * Math.min(d, speed * dt);
          desired = Math.atan2(dx, dz);
        }
      }
    } else if (this.state !== 'walk') {
      this.timer -= dt;
      if (this.target && this.state !== 'chat' && this.state !== 'fallen') desired = this.target.facing;
      if (this.timer <= 0 && this.state !== 'chat') ctx.finished(this);
      // Standing people shuffle apart too (gently), so nobody stands inside someone else.
      if (this.state === 'wait' || this.state === 'look' || this.state === 'browse') {
        this.pos.x += this.push.x * 0.6 * dt;
        this.pos.z += this.push.y * 0.6 * dt;
      }
    }

    // Sitters stay facing forward on the bench; everyone else turns to whoever they talk or wave to.
    if (this.face && this.state !== 'sit' && (this.waveTimer > 0 || this.danceTimer > 0 || this.state === 'chat' || this.gesture === 'point')) {
      desired = Math.atan2(this.face.x - this.pos.x, this.face.z - this.pos.z);
    }
    this.heading = dampAngle(this.heading, desired, speed > 2.5 ? 12 : 7, dt);

    const ground = ctx.groundY(this.pos.x, this.pos.z);
    this.pos.y += (ground - this.pos.y) * dampFactor(14, dt);
    this.animate(dt, speed);
  }

  /** Leave the chat group (if any). */
  leaveGroup(): void {
    if (!this.group) return;
    this.group.members = this.group.members.filter((m) => m !== this);
    this.group = null;
    this.face = null;
  }

  private animate(dt: number, speed: number): void {
    const k = dampFactor(8, dt);
    const pose = this.pose;
    const strideTarget = speed <= 0 ? 0 : Math.min(1.6, speed / this.walkSpeed);
    pose.stride += (strideTarget - pose.stride) * k;
    // The walk cycle keeps pace with the ground (at their own step length), so feet don't slide.
    pose.phase = (pose.phase + dt * speed * stepRate(this.look, pose.phase, Math.max(pose.stride, strideTarget * 0.6), pose.stoop ?? 0)) % TWO_PI;
    // Settle feet together when stopping.
    if (speed <= 0) pose.phase += (Math.round(pose.phase / Math.PI) * Math.PI - pose.phase) * k;
    pose.sit += ((this.state === 'sit' ? 1 : 0) - pose.sit) * k;
    pose.wave += ((this.waveTimer > 0.2 ? 1 : 0) - pose.wave) * dampFactor(10, dt);
    pose.clap = (pose.clap ?? 0) + ((this.clapTimer > 0.2 && this.state !== 'fallen' ? 1 : 0) - (pose.clap ?? 0)) * dampFactor(10, dt);
    pose.photo += ((this.photoTimer > 0.2 ? 1 : 0) - pose.photo) * k;
    pose.talk += ((this.state === 'chat' ? 1 : 0) - pose.talk) * k;
    pose.dance = (pose.dance ?? 0) + ((this.danceTimer > 0.3 && this.state !== 'sit' && this.state !== 'fallen' ? 1 : 0) - (pose.dance ?? 0)) * k;
    pose.pray = (pose.pray ?? 0) + (this.pray - (pose.pray ?? 0)) * dampFactor(5, dt);
    pose.orans = (pose.orans ?? 0) + (this.orans - (pose.orans ?? 0)) * dampFactor(4, dt);
    pose.kneel = (pose.kneel ?? 0) + (this.kneel - (pose.kneel ?? 0)) * dampFactor(5, dt);
    // One gesture makes way for the next.
    const act = this.gesture !== null && this.waveTimer <= 0 && this.clapTimer <= 0 ? this.gesture : null;
    if (act && act !== pose.act && (pose.actW ?? 0) < 0.06) {
      pose.act = act;
      pose.actT = 0;
    }
    pose.actT = (pose.actT ?? 0) + dt;
    pose.actW = (pose.actW ?? 0) + ((act !== null && act === pose.act ? 1 : 0) - (pose.actW ?? 0)) * dampFactor(act === 'throw' || act === 'sneeze' ? 14 : 6.5, dt);
    const joy = pose.act === 'cheer' ? Math.abs(Math.sin(pose.actT * 5.5)) * 0.13 : pose.act === 'skip' ? Math.abs(Math.sin(pose.phase)) * 0.1 * Math.min(1, pose.stride) : 0;
    pose.hop = this.state === 'sit' ? 0 : joy * pose.actW;
    // Umbrella up (at a bus stop you stand under the shelter).
    if (this.umbrella) {
      this.wetFor = clamp(this.wetFor + (skies.wet ? dt : -dt), 0, 5);
      const sheltered = this.state === 'wait' && this.target?.kind === 'busstop';
      const up = this.wetFor > 0.5 + (this.id % 9) * 0.4 && !sheltered && !this.jog && this.state !== 'enter' && this.state !== 'play' && this.state !== 'fallen';
      pose.umbrella = clamp((pose.umbrella ?? 0) + (up ? dt : -dt) * 1.8, 0, 1);
    }
    // Tip over fast, get up at a steadier pace (the last half second of the timer).
    const down = this.state === 'fallen' && this.timer > 0.6 ? 1 : 0;
    pose.fall += (down - pose.fall) * dampFactor(down ? 12 : 5, dt);

    // Head: toward whoever they talk or wave to, else a glance at the explorer nearby, else idle looking around.
    const target = this.face ?? this.lookAt;
    let yaw = 0;
    let pitch = 0;
    if (target) {
      yaw = wrapAngle(Math.atan2(target.x - this.pos.x, target.z - this.pos.z) - this.heading);
      // Too far behind to turn the head: just look ahead.
      yaw = Math.abs(yaw) > 2 ? 0 : clamp(yaw, -1.1, 1.1);
      // Grown-ups look down at the (child-sized) explorer; everyone looks up at a web hero overhead.
      if (this.look.scale > 0.8) pitch = 0.18;
      if (this.lookUpTimer > 0) pitch = -0.6;
    } else if (speed < 0.5 && this.state !== 'sit') {
      yaw = Math.sin(pose.time * 0.37 + this.id) * 0.45 * (Math.sin(pose.time * 0.11 + this.id * 2) > 0 ? 1 : 0.2);
    } else if (this.state === 'sit') {
      pitch = Math.sin(pose.time * 0.2 + this.id) * 0.15;
      yaw = Math.sin(pose.time * 0.31 + this.id) * 0.3;
    }
    pose.headYaw = (pose.headYaw ?? 0) + (yaw - (pose.headYaw ?? 0)) * dampFactor(5, dt);
    pose.headPitch = (pose.headPitch ?? 0) + (pitch - (pose.headPitch ?? 0)) * dampFactor(5, dt);
    // Blinking every few seconds (closed for ~0.12 s; sometimes twice).
    this.blinkTimer -= dt;
    if (this.blinkTimer < -0.12) this.blinkTimer = Math.random() < 0.2 ? 0.25 : 2 + Math.random() * 4;
    pose.blink = this.state === 'fallen' && this.timer > 0.6 ? 1 : this.blinkTimer < 0 ? 1 : 0;
    // Talking moves the mouth; a wave comes with a little open smile.
    const speaking = Math.max(pose.talk > 0.3 ? pose.talk * 0.6 : 0, Math.min(1, this.speakTimer * 5));
    const chatter = (0.5 + 0.5 * Math.sin(pose.time * 13 + this.id)) * speaking;
    const open = pose.act === 'laugh' ? 0.5 + 0.3 * Math.sin(pose.time * 17) : pose.act === 'yawn' ? Math.sin(clamp((pose.actT - 0.2) / 2, 0, 1) * Math.PI) : pose.act === 'cheer' ? 0.6 : 0;
    pose.mouth = Math.max(chatter, open * pose.actW, pose.wave * 0.35, (pose.dance ?? 0) * 0.4, (pose.clap ?? 0) * 0.35);
  }

  /** A car within ~18 m heading this way (used before stepping onto a crosswalk). */
  private carComing(hazards: readonly Hazard[]): boolean {
    for (const h of hazards) {
      const rx = this.pos.x - h.x;
      const rz = this.pos.z - h.z;
      const d = Math.hypot(rx, rz);
      if (d > 20 || Math.abs(this.pos.y - h.y) > 4) continue;
      const sp = Math.hypot(h.vx, h.vz);
      if (sp < 1.2) continue;
      if (rx * h.vx + rz * h.vz > 0 || d < 7) return true;
    }
    return false;
  }

  /** Bumped by a vehicle: fall over backwards (away from `from`), lie a moment, get up. */
  knockOver(fromX: number, fromZ: number): void {
    this.leaveGroup();
    this.dodgeTimer = 0;
    this.heading = Math.atan2(fromX - this.pos.x, fromZ - this.pos.z);
    this.state = 'fallen';
    this.timer = 2.6;
    this.waveTimer = 0;
  }

  /** Bumped by someone on foot: a startled hop back, then a look at who it was. */
  startle(fromX: number, fromZ: number): void {
    const away = Math.atan2(this.pos.x - fromX, this.pos.z - fromZ);
    this.dodge.set(Math.sin(away), Math.cos(away));
    this.dodgeTimer = 0.25;
    this.face = { x: fromX, z: fromZ };
    this.waveTimer = 0;
  }

  /** Called by the crowd with the hazard list; sidestep if a vehicle is heading at us. */
  avoid(hazards: readonly Hazard[]): void {
    if (this.state === 'sit' || this.dodgeTimer > 0 || this.state === 'enter' || this.state === 'fallen') return;
    for (const h of hazards) {
      if (Math.abs(this.pos.y - h.y) > 3) continue;
      const sp = Math.hypot(h.vx, h.vz);
      if (sp < 2) continue;
      const rx = this.pos.x - h.x;
      const rz = this.pos.z - h.z;
      const along = (rx * h.vx + rz * h.vz) / sp;
      if (along < -1 || along > sp * 1.4 + 3) continue;
      const nx = h.vz / sp;
      const nz = -h.vx / sp;
      const lateral = rx * nx + rz * nz;
      if (Math.abs(lateral) > 2.4) continue;
      const side = lateral >= 0 ? 1 : -1;
      this.dodge.set(nx * side, nz * side);
      this.dodgeTimer = 0.85;
      this.leaveGroup();
      if (this.state === 'chat') this.state = 'wait';
      return;
    }
  }
}
