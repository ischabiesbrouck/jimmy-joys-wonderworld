import * as THREE from 'three';
import { clamp, dampFactor, smoothstep } from '../core/MathUtils';
import type { AvatarMove } from '../net/protocol';
import { MOCAP_JOINTS, MocapLibrary, type MocapClipName, type MocapJoint } from './MocapLibrary';

const mq = new THREE.Quaternion();
const mAcc = new THREE.Quaternion();
const mHip = new THREE.Vector2();
const mAxisX = new THREE.Vector3(1, 0, 0);
const mAxisZ = new THREE.Vector3(0, 0, 1);
const UPPER: readonly MocapJoint[] = ['armL', 'elbowL', 'armR', 'elbowR', 'head'];
const LOCOMOTION = new Set<MocapClipName>(['walk', 'jog', 'sprint']);

export type AvatarPose = 'idle' | 'move' | 'skid' | 'air' | 'jet' | 'climb' | 'swim' | 'ride' | 'glide' | 'sit' | 'tumble' | 'stairsUp' | 'stairsDown' | 'fall' | 'swing' | 'sled' | 'slip';

/** Joint targets (radians, except bodyY in meters). */
interface Joints {
  legL: number; legR: number; kneeL: number; kneeR: number;
  /** Ankles (+ = toes down). */
  ankleL: number; ankleR: number;
  armL: number; armR: number; elbowL: number; elbowR: number;
  spreadL: number; spreadR: number;
  lean: number; twist: number; headX: number; headY: number;
  bodyY: number; roll: number;
  /** Weight shift over the standing foot (m), and the chest tilting against the hips. */
  shiftX: number; chestRoll: number;
}

const zero = (): Joints => ({
  legL: 0, legR: 0, kneeL: 0.05, kneeR: 0.05, ankleL: 0, ankleR: 0, armL: 0, armR: 0, elbowL: -0.15, elbowR: -0.15,
  spreadL: 0.06, spreadR: 0.06, lean: 0, twist: 0, headX: 0, headY: 0, bodyY: 0, roll: 0, shiftX: 0, chestRoll: 0,
});

/**
 * How a foot is pitched in the world over one walk cycle (+ = toes down), for the leg
 * that is furthest forward at phase π/2: heel strike (toes up), flat during the
 * stance, heel lifting and pushing off from the toes, then toes up again before the
 * next heel strike. Shared by the explorer and the pedestrians.
 */
export function footRoll(phase: number, run = 0): number {
  const p = ((phase % TWO_PI) + TWO_PI) % TWO_PI;
  const push = 0.7 + run * 0.35;
  const heel = 0.3 * (1 - run * 0.6);
  if (p >= Math.PI / 2 && p <= Math.PI * 1.5) {
    const u = (p - Math.PI / 2) / Math.PI;
    return -heel * (1 - smoothstep(0, 0.2, u)) + push * smoothstep(0.55, 1, u);
  }
  const w = ((p < Math.PI / 2 ? p + TWO_PI : p) - Math.PI * 1.5) / Math.PI;
  return push * (1 - smoothstep(0, 0.35, w)) - heel * smoothstep(0.65, 1, w);
}

type Idle = 'none' | 'look' | 'stretch' | 'tap' | 'wave' | 'dance' | 'kick' | 'yawn';

/** A damped spring (secondary motion: the backpack swinging, the hair tuft bouncing). */
class Spring {
  x = 0;
  v = 0;
  constructor(private readonly stiffness: number, private readonly damping: number) {}
  step(dt: number, target: number, kick = 0): number {
    this.v += (kick + (target - this.x) * this.stiffness - this.v * this.damping) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}
const TWO_PI = Math.PI * 2;

/**
 * Procedural animation for the explorer. Legs have knees and arms have
 * elbows. The stride is synced to real ground speed (no foot sliding) and
 * blends from walk to run. On top of that come landing squash, jump
 * stretch, double-jump flips, safety rolls, leaning into turns, a glider
 * harness pose and little idle fidgets. Everything is damped so pose
 * changes blend smoothly.
 */
export class AvatarAnimator {
  private readonly nodes: Record<string, THREE.Object3D | undefined> = {};
  private readonly bodyBaseY: number;
  private readonly cur: Joints = zero();
  private phase = 0;
  private time = 0;
  private squash = 0;
  private stretch = 0;
  private flipT = -1;
  /** -1 for a backflip. */
  private flipDir = 1;
  /** Trick layers: a pirouette round the body's own axis, and the superhero dive pose. */
  private spinT = -1;
  private diveT = -1;
  private rollT = -1;
  private idle: Idle = 'none';
  private idleT = 0;
  private idleWait = 5;
  private waveT = 0;
  private danceT = 0;
  private danceClock = 0;
  private tumbleT = -1;
  /** 0..1: out of breath (slumped, panting). Set by the player. */
  tired = 0;
  /** How good the explorer feels (0..1, from the neighbourhood): a small smile when high, a droop when low. */
  mood = 0.6;
  /** Holding something from the backpack in the right hand. */
  holding = false;
  /** Looking at the phone in the right hand. */
  phoning = false;
  private phoneK = 0;
  /** 0..1: the jetpack is firing (legs straighten, arms out like a superhero). */
  thrust = 0;
  /** Where to look, relative to the body (radians; set by the player from what's nearby). */
  lookYaw = 0;
  lookPitch = 0;
  private swingT = -1;
  private saberKind: 'twirl' | 'toss' | 'eight' = 'twirl';
  private saberT = -1;
  private saberLen = 1;
  private blinkT = 2;
  private headYaw = 0;
  private headPitch = 0;
  private surprise = 0;
  private grin = 0;
  private lastSpeed = 0;
  private lastVy = 0;
  private accel = 0;
  private readonly packSpring = new Spring(70, 7);
  private readonly packSide = new Spring(60, 6);
  private readonly tuftSpring = new Spring(120, 6);
  /** On a bike: how far round the cranks are, and where their axle is from the hips (y, z) with the crank length. */
  pedals: { angle: number; y: number; z: number; length: number } | null = null;
  private rideT = 0;
  /** What was last shown (for friends you play with), and who wants to know about one-off moves. */
  readonly shown: { pose: AvatarPose; speed: number; vy: number; turn: number } = { pose: 'idle', speed: 0, vy: 0, turn: 0 };
  onMove: ((move: AvatarMove) => void) | null = null;

  /** Motion capture: per-clip blend weights and clocks, the layer's overall weight, and the upper-body overlays. */
  private readonly moWeights = new Map<MocapClipName, number>();
  private readonly moClock = new Map<MocapClipName, number>();
  private moLayer = 0;
  private turnLean = 0;
  private waveClock = 0;
  private cheerT = -1;

  constructor(root: THREE.Object3D) {
    void MocapLibrary.load();
    this.attach(root);
    this.bodyBaseY = this.nodes.body?.position.y ?? 0.56;
  }

  /** Look up the parts to move (again after the avatar changed into another figure). */
  attach(root: THREE.Object3D): void {
    for (const name of ['body', 'torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'lidL', 'lidR', 'browL', 'browR', 'irisL', 'irisR', 'smile', 'mouthO', 'pack', 'tuft', 'hair']) {
      this.nodes[name] = root.getObjectByName(name);
    }
  }

  /** Touchdown: squash proportional to the impact speed (m/s). */
  land(impact: number): void {
    this.onMove?.('land');
    this.squash = Math.max(this.squash, clamp((impact - 2) / 12, 0.15, 1));
  }

  /** Take-off stretch. */
  jump(): void {
    this.onMove?.('jump');
    this.stretch = 1;
    this.squash = 0;
  }

  /** A forward somersault (double jump). */
  flip(): void {
    this.onMove?.('flip');
    this.flipT = 0;
    this.flipDir = 1;
  }

  /** An air trick: a somersault forward or back, a pirouette, or the superhero dive. */
  trick(kind: 'flip' | 'backflip' | 'spin' | 'superman'): void {
    this.onMove?.(kind);
    if (kind === 'flip' || kind === 'backflip') {
      this.flipT = 0;
      this.flipDir = kind === 'flip' ? 1 : -1;
    } else if (kind === 'spin') this.spinT = 0;
    else this.diveT = 0;
  }

  /** A forward safety roll after a big landing. */
  roll(): void {
    this.onMove?.('roll');
    this.rollT = 0;
    this.squash = 0;
  }

  get rolling(): boolean {
    return this.rollT >= 0;
  }

  /** A big friendly wave with the right arm (layered over anything). */
  wave(seconds: number): void {
    if (this.waveT <= 0) this.onMove?.('wave');
    this.waveT = seconds;
  }

  /** Dance for a while (standing still): moves change every couple of seconds. 0 stops. */
  dance(seconds: number): void {
    this.danceT = seconds;
    this.danceClock = 0;
  }

  get dancing(): boolean {
    return this.danceT > 0;
  }

  /** A big lightsaber swoosh with the right arm, from high up across the body. */
  swing(): void {
    this.onMove?.('swing');
    this.swingT = 0;
  }

  /** The right arm's part in a lightsaber trick (the saber itself twirls or flies on its own). */
  saberTrick(kind: 'twirl' | 'toss' | 'eight', seconds: number): void {
    this.onMove?.(kind);
    this.saberKind = kind;
    this.saberT = 0;
    this.saberLen = seconds;
  }

  /** Bonk! Fall flat on the back, lie there a moment with stars, then get up. */
  tumble(): void {
    this.onMove?.('tumble');
    this.tumbleT = 0;
    this.rollT = -1;
    this.flipT = -1;
  }

  /**
   * @param speed horizontal speed (m/s)
   * @param verticalSpeed m/s, positive when rising
   * @param turnRate yaw rate (rad/s, positive = turning left), for leaning into turns
   */
  update(dt: number, pose: AvatarPose, speed: number, verticalSpeed: number, turnRate = 0): void {
    if (dt <= 0) return;
    this.shown.pose = pose;
    this.shown.speed = speed;
    this.shown.vy = verticalSpeed;
    this.shown.turn = turnRate;
    this.time += dt;
    const t = zero();
    this.idleClock(dt, pose);
    // Acceleration (for leaning and secondary motion), smoothed.
    const acc = clamp((speed - this.lastSpeed) / dt, -25, 25);
    this.lastSpeed = speed;
    this.accel += (acc - this.accel) * dampFactor(6, dt);
    const vAcc = clamp((verticalSpeed - this.lastVy) / dt, -80, 80);
    this.lastVy = verticalSpeed;

    switch (pose) {
      case 'move': this.gait(t, dt, speed, turnRate); break;
      case 'stairsUp': {
        // Climbing stairs: high knees, leaning into the climb, a bigger up-and-down bob.
        this.gait(t, dt, Math.max(speed, 1.6), turnRate);
        const s = Math.sin(this.phase);
        const c = Math.cos(this.phase);
        t.legL = -0.25 - Math.max(0, s) * 1.05 + Math.max(0, -s) * 0.25;
        t.legR = -0.25 - Math.max(0, -s) * 1.05 + Math.max(0, s) * 0.25;
        t.kneeL = 0.25 + Math.max(0, s) * 1.35 + Math.max(0, c) * 0.2;
        t.kneeR = 0.25 + Math.max(0, -s) * 1.35 + Math.max(0, -c) * 0.2;
        t.lean += 0.2;
        t.headX -= 0.12;
        t.bodyY = -0.05 * Math.abs(s);
        break;
      }
      case 'stairsDown': {
        // Going down: careful little steps, leaning back a bit, arms out for balance.
        this.gait(t, dt, Math.max(speed, 1.6), turnRate);
        const s = Math.sin(this.phase);
        t.legL = -s * 0.45 - 0.1;
        t.legR = s * 0.45 - 0.1;
        t.kneeL = 0.35 + Math.max(0, -s) * 0.5;
        t.kneeR = 0.35 + Math.max(0, s) * 0.5;
        t.lean = -0.06;
        t.spreadL = t.spreadR = 0.28;
        t.headX = 0.2;
        t.bodyY = -0.06 - 0.03 * Math.abs(s);
        break;
      }
      case 'fall': {
        // A long fall: windmilling arms, cycling legs, leaning back with a big "O" mouth.
        const w = this.time * 12;
        t.armL = -1.4 + Math.sin(w) * 1.5;
        t.armR = -1.4 + Math.sin(w + Math.PI) * 1.5;
        t.spreadL = t.spreadR = 1.0;
        t.elbowL = t.elbowR = -0.3;
        t.legL = -0.6 + Math.sin(this.time * 10) * 0.6;
        t.legR = -0.6 - Math.sin(this.time * 10) * 0.6;
        t.kneeL = 0.8 + Math.cos(this.time * 10) * 0.4;
        t.kneeR = 0.8 - Math.cos(this.time * 10) * 0.4;
        t.lean = -0.25;
        t.headX = 0.25;
        t.roll = Math.sin(this.time * 3) * 0.12;
        break;
      }
      case 'skid':
        t.lean = -0.35; t.legL = -0.7; t.legR = -0.2; t.kneeL = 0.3; t.kneeR = 0.9;
        t.armL = t.armR = -1.1; t.spreadL = t.spreadR = 0.7; t.bodyY = -0.1;
        break;
      case 'air': this.airborne(t, verticalSpeed); break;
      case 'jet': {
        // Flying: legs together and a little back, leaning into the direction of travel.
        const fast = clamp(speed / 14, 0, 1);
        const k = this.thrust;
        t.legL = t.legR = 0.15 + fast * 0.25;
        t.legL += Math.sin(this.time * 2.3) * 0.06 * (1 - k);
        t.legR -= Math.sin(this.time * 2.3) * 0.06 * (1 - k);
        t.kneeL = t.kneeR = 0.25 - k * 0.15;
        t.armL = t.armR = -0.35 + fast * 0.55;
        t.spreadL = t.spreadR = 0.45 + k * 0.3;
        t.elbowL = t.elbowR = -0.25;
        t.lean = 0.12 + fast * 0.55;
        t.headX = -fast * 0.45;
        t.roll = clamp(-turnRate * 0.25, -0.3, 0.3);
        t.bodyY = Math.sin(this.time * 3) * 0.02;
        break;
      }
      case 'glide': {
        // Sitting in the harness, hands up on the brake toggles; bank into turns.
        t.legL = t.legR = -1.35; t.kneeL = t.kneeR = 1.35;
        t.armL = t.armR = -2.75; t.spreadL = t.spreadR = 0.28; t.elbowL = t.elbowR = -0.35;
        t.armL += clamp(turnRate, -1, 1) * 0.3; t.armR -= clamp(turnRate, -1, 1) * 0.3;
        t.lean = -0.1; t.roll = clamp(-turnRate * 0.15, -0.13, 0.13);
        t.legL += Math.sin(this.time * 0.9) * 0.025; t.legR += Math.sin(this.time + 1) * 0.025;
        break;
      }
      case 'climb': {
        const s = Math.sin(this.time * 14);
        t.armL = -2.7 + s * 0.2; t.armR = -2.7 - s * 0.2; t.elbowL = t.elbowR = -0.6;
        t.legL = -0.9 + s * 0.3; t.legR = -0.4 - s * 0.3; t.kneeL = 1.2; t.kneeR = 0.7;
        t.lean = 0.25;
        break;
      }
      case 'ride': {
        // Hands on the handlebar, slight forward lean; on a bike the feet go round with the pedals.
        t.armL = t.armR = -1.05; t.elbowL = t.elbowR = -0.4; t.spreadL = t.spreadR = 0.1;
        t.lean = 0.3;
        if (this.pedals) this.pedal(t, this.pedals);
        else { t.legL = t.legR = -1.25; t.kneeL = t.kneeR = 1.35; }
        break;
      }
      case 'swim': {
        // Front crawl-ish strokes and flutter kicks; faster when moving.
        this.phase = (this.phase + dt * (4 + speed * 1.2)) % TWO_PI;
        const s = Math.sin(this.phase);
        t.armL = -2.0 + s * 1.0; t.armR = -2.0 - s * 1.0; t.elbowL = -0.5 - Math.max(0, s) * 0.6; t.elbowR = -0.5 - Math.max(0, -s) * 0.6;
        t.spreadL = t.spreadR = 0.3;
        t.legL = 0.35 + Math.sin(this.phase * 2) * 0.35; t.legR = 0.35 - Math.sin(this.phase * 2) * 0.35;
        t.kneeL = t.kneeR = 0.35;
        t.lean = 0.4; t.headX = -0.35; t.bodyY = Math.sin(this.time * 2.5) * 0.03;
        break;
      }
      case 'idle': this.idlePose(t); break;
      case 'sit': {
        // On a bench: thighs forward, shins down, hands resting on the knees, legs swinging a little.
        t.bodyY = -0.1;
        t.legL = t.legR = -1.45;
        t.kneeL = 1.45 + Math.sin(this.time * 1.6) * 0.12;
        t.kneeR = 1.45 + Math.sin(this.time * 1.6 + 2) * 0.12;
        t.armL = t.armR = -0.75; t.elbowL = t.elbowR = -0.5;
        t.lean = -0.05; t.headY = Math.sin(this.time * 0.5) * 0.35;
        break;
      }
      case 'swing': {
        // Hanging from the web line: right arm up the line, left arm out, knees tucked, swaying with the swing.
        const sway = Math.sin(this.time * 2.2) * 0.1;
        t.armR = -2.95; t.spreadR = 0.25; t.elbowR = -0.08;
        t.armL = -1.1 + sway; t.spreadL = 1.1; t.elbowL = -0.5;
        t.legL = -0.75 + sway; t.legR = -0.25 - sway; t.kneeL = 1.0; t.kneeR = 0.5;
        t.lean = -0.15; t.headX = -0.2; t.roll = clamp(-turnRate * 0.2, -0.3, 0.3);
        break;
      }
      case 'sled': {
        // Sitting on the sled: legs out to the front, hands on the rope, leaning into the turn.
        const fast = clamp(speed / 14, 0, 1);
        t.bodyY = -0.29;
        t.legL = t.legR = -1.38; t.kneeL = t.kneeR = 0.42;
        t.spreadL = t.spreadR = 0.1;
        t.armL = t.armR = -0.95; t.elbowL = t.elbowR = -0.45;
        t.lean = -0.1 - fast * 0.18; t.headX = 0.08 + fast * 0.1;
        t.roll = clamp(-turnRate * 0.14, -0.2, 0.2);
        break;
      }
      case 'slip': {
        // Whoa! Feet shooting out, arms going round to stay up.
        const w = this.time * 15;
        t.armL = -1.3 + Math.sin(w) * 1.2; t.armR = -1.3 - Math.sin(w) * 1.2;
        t.spreadL = t.spreadR = 0.95; t.elbowL = t.elbowR = -0.25;
        t.legL = -0.55 + Math.sin(this.time * 9) * 0.3; t.legR = 0.15 - Math.sin(this.time * 9) * 0.35;
        t.kneeL = 0.35; t.kneeR = 0.5;
        t.lean = -0.2 + Math.sin(this.time * 8) * 0.12; t.roll = Math.sin(this.time * 7) * 0.17;
        t.bodyY = -0.07;
        break;
      }
      case 'tumble': break; // handled by the spin layer
    }
    // Feet: flat on the ground when standing, on steps when climbing stairs, toes pointed in the air.
    if (pose === 'idle' || pose === 'skid' || pose === 'slip' || pose === 'stairsUp' || pose === 'stairsDown') {
      const k = pose === 'idle' || pose === 'skid' || pose === 'slip' ? 1 : 0.85;
      t.ankleL = -(t.legL + t.kneeL) * k;
      t.ankleR = -(t.legR + t.kneeR) * k;
    } else if (pose === 'air' || pose === 'fall' || pose === 'swing') {
      t.ankleL = t.ankleR = 0.35;
    } else if (pose === 'jet' || pose === 'swim' || pose === 'glide') {
      t.ankleL = t.ankleR = 0.55;
    }

    // Dancing (B): four moves in turn — bounce, disco point, the twist and the robot.
    this.danceT = pose === 'idle' ? Math.max(0, this.danceT - dt) : 0;
    if (this.danceT > 0) {
      this.danceClock += dt;
      const u = this.danceClock;
      const k = Math.min(1, u / 0.3, this.danceT / 0.3);
      const move = Math.floor(u / 2.4) % 4;
      const beat = Math.sin(u * 11);
      const half = Math.sin(u * 5.5);
      const d = zero();
      d.bodyY = -Math.abs(beat) * 0.05;
      d.kneeL = d.kneeR = 0.12 + Math.abs(beat) * 0.4;
      switch (move) {
        case 0: // bounce with arms pumping in turn
          d.roll = half * 0.12;
          d.armL = -1.6 + half * 0.9; d.armR = -1.6 - half * 0.9;
          d.elbowL = d.elbowR = -1.2; d.spreadL = d.spreadR = 0.4;
          d.headY = half * 0.25;
          break;
        case 1: // disco: right hand points up high, then down low across the body
          d.armR = half > 0 ? -2.9 : -0.6; d.spreadR = half > 0 ? 0.5 : -0.3; d.elbowR = -0.1;
          d.armL = -0.4; d.elbowL = -1.4; d.spreadL = 0.3;
          d.roll = half * 0.16; d.twist = half * 0.25; d.headX = half > 0 ? -0.25 : 0.2;
          break;
        case 2: // the twist: knees bent, hips and shoulders twisting opposite ways
          d.bodyY = -0.1 - Math.abs(beat) * 0.03;
          d.kneeL = d.kneeR = 0.7; d.legL = d.legR = -0.35;
          d.twist = Math.sin(u * 9) * 0.55;
          d.armL = d.armR = -0.9; d.elbowL = d.elbowR = -1.3; d.spreadL = d.spreadR = 0.5;
          d.headY = -d.twist * 0.6;
          break;
        default: { // the robot: stiff elbows at right angles, jerky head and arms on the beat
          const step = Math.floor(u * 4) % 4;
          d.armL = step % 2 ? -1.55 : -0.1; d.armR = step % 2 ? -0.1 : -1.55;
          d.elbowL = d.elbowR = -1.57; d.spreadL = d.spreadR = 0.15;
          d.headY = [0.5, 0, -0.5, 0][step] ?? 0;
          d.kneeL = d.kneeR = 0.15; d.bodyY = 0;
          break;
        }
      }
      for (const key of Object.keys(t) as Array<keyof Joints>) t[key] = t[key] * (1 - k) + d[key] * k;
    }

    // Superhero dive: arms stretched out ahead, legs straight back, body flat out.
    if (this.diveT >= 0) {
      this.diveT += dt / 0.9;
      const u = Math.min(1, this.diveT);
      const k = Math.min(1, u / 0.2, (1 - u) / 0.2);
      const d = zero();
      d.armL = d.armR = -3.0; d.spreadL = d.spreadR = 0.12; d.elbowL = d.elbowR = -0.05;
      d.legL = 0.25; d.legR = 0.35; d.kneeL = d.kneeR = 0.05;
      d.lean = 1.15; d.headX = -0.7;
      for (const key of Object.keys(t) as Array<keyof Joints>) t[key] = t[key] * (1 - k) + d[key] * k;
      if (this.diveT >= 1) this.diveT = -1;
    }

    // Lean into speeding up, lean back when braking.
    if (pose === 'move' || pose === 'idle') t.lean += clamp(this.accel * 0.012, -0.12, 0.12);
    // Look at what's nearby (head first, the eyes do the rest).
    const lookable = pose === 'idle' || pose === 'move' || pose === 'sit' || pose === 'ride' || pose === 'stairsUp' || pose === 'stairsDown';
    this.headYaw += ((lookable ? clamp(this.lookYaw, -1.1, 1.1) : 0) - this.headYaw) * dampFactor(4, dt);
    this.headPitch += ((lookable ? clamp(this.lookPitch, -0.4, 0.4) : 0) - this.headPitch) * dampFactor(4, dt);
    t.headY += this.headYaw * 0.75;
    t.twist += this.headYaw * 0.15;
    t.headX += this.headPitch * 0.8;
    // Breathing (stronger when out of breath).
    t.bodyY += Math.sin(this.time * (2 + this.tired * 5)) * (0.004 + this.tired * 0.01);

    // Out of breath: slump forward; standing still, hands on the knees, puffing.
    if (this.tired > 0 && (pose === 'idle' || pose === 'move')) {
      const k = this.tired;
      const puff = Math.sin(this.time * 7) * 0.03;
      if (pose === 'idle') {
        t.lean += (0.55 + puff) * k; t.bodyY -= 0.08 * k;
        t.legL -= 0.35 * k; t.legR -= 0.2 * k; t.kneeL += 0.45 * k; t.kneeR += 0.4 * k;
        t.armL = t.armL * (1 - k) - 0.55 * k; t.armR = t.armR * (1 - k) - 0.55 * k;
        t.elbowL = t.elbowL * (1 - k) - 0.2 * k; t.elbowR = t.elbowR * (1 - k) - 0.2 * k;
        t.headX -= 0.35 * k;
      } else {
        t.lean += (0.18 + puff) * k; t.headX -= 0.15 * k;
        t.armL *= 1 - 0.5 * k; t.armR *= 1 - 0.5 * k;
      }
    }
    // Feeling low (people were left without help): shoulders and head droop a little.
    const low = clamp((0.35 - this.mood) * 2.5, 0, 0.6);
    if (low > 0 && (pose === 'idle' || pose === 'move') && this.tired < 0.3) {
      t.lean += 0.08 * low; t.headX -= 0.22 * low;
      t.armL *= 1 - 0.3 * low; t.armR *= 1 - 0.3 * low;
    }
    // Holding an item: right forearm up in front.
    if (this.holding && pose !== 'swim' && pose !== 'climb' && pose !== 'glide') {
      t.armR = -0.55; t.elbowR = -1.25; t.spreadR = 0.12;
    }
    // The phone: held up in front of the chest, head bent over it.
    this.phoneK += ((this.phoning && pose !== 'swim' && pose !== 'climb' && pose !== 'glide' ? 1 : 0) - this.phoneK) * dampFactor(9, dt);
    if (this.phoneK > 0.01) {
      const k = this.phoneK;
      t.armR += (-0.7 - t.armR) * k;
      t.elbowR += (-1.6 - t.elbowR) * k;
      t.spreadR += (-0.14 - t.spreadR) * k;
      t.headX += (0.3 - t.headX) * k;
      t.headY *= 1 - k * 0.8;
    }
    // Lightsaber swoosh: wind up high behind the shoulder, then sweep down and across.
    if (this.swingT >= 0 && pose !== 'swim' && pose !== 'glide') {
      this.swingT += dt / 0.42;
      const u = Math.min(1, this.swingT);
      const e = u * u * (3 - 2 * u);
      const k = Math.sin(u * Math.PI);
      t.armR = -2.9 + e * 2.6;
      t.spreadR = 0.9 - e * 1.2;
      t.elbowR = -0.25 - k * 0.3;
      t.twist += 0.45 - e * 0.9;
      t.lean += k * 0.12;
      if (this.swingT >= 1) this.swingT = -1;
    }
    // Lightsaber tricks.
    if (this.saberT >= 0 && pose !== 'swim' && pose !== 'glide') {
      this.saberT += dt / this.saberLen;
      const u = Math.min(1, this.saberT);
      const k = Math.sin(u * Math.PI);
      if (this.saberKind === 'twirl') {
        // Fist out in front at chest height, the wrist rolling a little as the saber spins.
        t.armR = -1.05 * k + t.armR * (1 - k);
        t.elbowR = -0.75 * k + t.elbowR * (1 - k);
        t.spreadR = 0.3 * k + Math.sin(u * Math.PI * 8) * 0.06 * k;
        t.headX += 0.15 * k;
      } else if (this.saberKind === 'toss') {
        // Throw from the hip to straight up, watch it fly (head back), reach up and catch, then down again.
        const throwUp = THREE.MathUtils.smoothstep(u, 0.02, 0.2);
        const catchUp = THREE.MathUtils.smoothstep(u, 0.62, 0.82);
        const down = THREE.MathUtils.smoothstep(u, 0.86, 1);
        const up = Math.max(throwUp * (1 - THREE.MathUtils.smoothstep(u, 0.24, 0.45)) , catchUp) * (1 - down);
        t.armR = -2.95 * up + -0.6 * (1 - up);
        t.elbowR = -0.2 * up + -0.9 * (1 - up);
        t.spreadR = 0.15;
        t.headX -= 0.55 * Math.sin(Math.min(1, u * 1.1) * Math.PI);
        t.lean -= 0.08 * k;
        t.armL = -0.5 * k + t.armL * (1 - k);
      } else {
        // A figure of eight in front: up-left, down, up-right, down, with the body turning along.
        const a = u * Math.PI * 2;
        t.armR = -1.35 + 0.55 * Math.sin(a * 2);
        t.spreadR = 0.15 + 0.7 * Math.sin(a);
        t.elbowR = -0.35;
        t.twist += 0.3 * Math.sin(a) * k;
        t.lean += 0.06 * k;
      }
      if (this.saberT >= 1) this.saberT = -1;
    }
    // Wave overlay (right arm high, hand waving).
    this.waveT = Math.max(0, this.waveT - dt);
    if (this.waveT > 0 && pose !== 'swim' && pose !== 'glide' && !MocapLibrary.ready) {
      const k = Math.min(1, this.waveT / 0.25, 1);
      t.armR = t.armR * (1 - k) - 0.3 * k;
      t.spreadR = t.spreadR * (1 - k) + 2.55 * k;
      t.elbowR = -0.4 * k + Math.sin(this.time * 13) * 0.45 * k;
      t.headY += 0.15 * k;
    }

    // One-shot layers: landing squash, take-off stretch.
    this.squash = Math.max(0, this.squash - dt * 3.2);
    this.stretch = Math.max(0, this.stretch - dt * 4);
    const sq = this.squash * this.squash;
    t.bodyY -= 0.16 * sq;
    t.kneeL += 1.1 * sq; t.kneeR += 1.1 * sq; t.legL -= 0.55 * sq; t.legR -= 0.55 * sq;
    t.lean += 0.3 * sq; t.armL -= 0.5 * sq; t.armR -= 0.5 * sq;

    this.apply(t, dt);
    this.mocap(dt, pose, speed);
    this.spins(dt);
    this.face(dt, pose, verticalSpeed);
    this.secondary(dt, pose, speed, vAcc, turnRate);
  }

  /** Arms up, cheering (after finishing a quest; layered over standing or walking). */
  cheer(): void {
    this.onMove?.('cheer');
    this.cheerT = 0;
  }

  /**
   * Which captured clips this pose plays (with weights), how strongly the capture layer covers the procedural
   * pose, and whether the hips follow the clip's up-and-down motion.
   */
  private mocapTargets(pose: AvatarPose, speed: number): { clips: Partial<Record<MocapClipName, number>>; layer: number; hipsY: boolean } {
    if (this.tumbleT >= 0) return { clips: {}, layer: 0, hipsY: false };
    switch (pose) {
      case 'idle': {
        if (this.danceT > 0 || this.idle === 'dance') return { clips: { dance: 1 }, layer: 1, hipsY: true };
        // The little fidgets (stretch, tap, kick, yawn, look about) stay hand-made.
        const fidget = this.idle !== 'none' && this.idle !== 'wave';
        return { clips: { idle: 1 }, layer: fidget ? 0 : 1 - this.tired * 0.85, hipsY: true };
      }
      case 'move': {
        const run = smoothstep(3.5, 8, speed);
        const sprint = smoothstep(8.6, 11, speed);
        const still = 1 - smoothstep(0.15, 0.7, speed);
        return {
          clips: { walk: (1 - run) * (1 - still), jog: run * (1 - sprint) * (1 - still), sprint: run * sprint * (1 - still), idle: still },
          layer: 1 - this.tired * 0.5,
          hipsY: true,
        };
      }
      case 'air': return { clips: { jumpAir: 1 }, layer: 0.55, hipsY: false };
      case 'swim': return { clips: speed > 0.8 ? { swim: 1 } : { tread: 1 }, layer: 1, hipsY: false };
      case 'sit': return { clips: { sit: 1 }, layer: 1, hipsY: false };
      default: return { clips: {}, layer: 0, hipsY: false };
    }
  }

  /** Blend the motion-captured clips over the procedural pose (which still drives everything they don't cover). */
  private mocap(dt: number, pose: AvatarPose, speed: number): void {
    const lib = MocapLibrary.ready;
    if (!lib) return;
    const { clips, layer, hipsY } = this.mocapTargets(pose, speed);
    const fade = dampFactor(9, dt);
    this.moLayer += (layer - this.moLayer) * fade;
    const names = new Set<MocapClipName>([...this.moWeights.keys(), ...(Object.keys(clips) as MocapClipName[])]);
    const active: Array<[MocapClipName, number, number]> = [];
    for (const name of names) {
      const w = (this.moWeights.get(name) ?? 0) + ((clips[name] ?? 0) - (this.moWeights.get(name) ?? 0)) * fade;
      if (w < 0.002 && !clips[name]) {
        this.moWeights.delete(name);
        this.moClock.delete(name);
        continue;
      }
      this.moWeights.set(name, w);
      const clip = lib.clip(name);
      if (!clip) continue;
      // Walk cycles follow the stride (left thigh forward at phase π/2), so feet keep pace with the ground.
      const time = LOCOMOTION.has(name) ? clip.leftForward + ((this.phase - Math.PI / 2) / TWO_PI) * clip.duration : (this.moClock.get(name) ?? 0) + dt;
      this.moClock.set(name, time);
      if (w > 0.002) active.push([name, w, time]);
    }
    const n = this.nodes;
    const L = this.moLayer;
    if (L > 0.002 && active.length > 0) {
      // Hold an item, swing the saber or wave by hand: those arms stay procedural.
      const holdR = ((this.holding || this.phoneK > 0.2) && pose !== 'swim') || this.swingT >= 0;
      for (const j of MOCAP_JOINTS) {
        const node = n[j];
        if (!node) continue;
        let total = 0;
        for (const [name, w, time] of active) {
          const clip = lib.clip(name);
          if (!clip) continue;
          lib.rotation(clip, j, time, mq);
          if (total === 0) mAcc.copy(mq);
          else mAcc.slerp(mq, w / (total + w));
          total += w;
        }
        if (total === 0) continue;
        const mask = holdR && (j === 'armR' || j === 'elbowR') ? 0 : (this.swingT >= 0 || this.saberT >= 0) && j === 'torso' ? 0.3 : 1;
        node.quaternion.slerp(mAcc, L * mask);
      }
      const body = n.body;
      if (body && hipsY) {
        let total = 0;
        let hx = 0;
        let hy = 0;
        for (const [name, w, time] of active) {
          const clip = lib.clip(name);
          if (!clip) continue;
          lib.hips(clip, time, mHip);
          hx += mHip.x * w;
          hy += mHip.y * w;
          total += w;
        }
        if (total > 0) {
          const sq = this.squash * this.squash;
          body.position.x += (hx / total - body.position.x) * L;
          body.position.y += (this.bodyBaseY + hy / total - 0.16 * sq - body.position.y) * L;
        }
      }
      // Layered on the capture: leaning into turns and into speeding up, and the head looking about.
      if (body && pose === 'move') body.quaternion.premultiply(mq.setFromAxisAngle(mAxisZ, this.turnLean * L));
      if (n.torso && (pose === 'move' || pose === 'idle')) n.torso.quaternion.multiply(mq.setFromAxisAngle(mAxisX, clamp(this.accel * 0.012, -0.12, 0.12) * L));
      if (n.head) {
        n.head.rotateY(this.headYaw * 0.75 * L);
        n.head.rotateX(this.headPitch * 0.8 * L);
      }
    }
    this.overlays(dt, pose, lib);
  }

  /** Upper-body overlays from captured clips: waving (also the idle wave) and cheering. */
  private overlays(dt: number, pose: AvatarPose, lib: MocapLibrary): void {
    const canWave = pose !== 'swim' && pose !== 'glide' && pose !== 'climb' && pose !== 'swing' && this.tumbleT < 0;
    const idleWave = pose === 'idle' && this.idle === 'wave';
    const waving = canWave && (this.waveT > 0 || idleWave);
    this.waveClock = waving ? this.waveClock + dt : 0;
    let clipName: MocapClipName | null = null;
    let t = 0;
    let k = 0;
    if (this.cheerT >= 0 && canWave) {
      this.cheerT += dt;
      const clip = lib.clip('cheer');
      if (!clip || this.cheerT >= clip.duration) this.cheerT = -1;
      else {
        clipName = 'cheer';
        t = this.cheerT;
        k = Math.min(1, this.cheerT / 0.2, (clip.duration - this.cheerT) / 0.25);
      }
    } else if (waving) {
      const clip = lib.clip('wave');
      if (clip) {
        // Raise the hand, then keep waving through the middle of the clip for as long as needed.
        const d = clip.duration;
        t = this.waveClock < d * 0.75 ? this.waveClock : d * 0.25 + ((this.waveClock - d * 0.25) % (d * 0.5));
        clipName = 'wave';
        const left = idleWave ? 2.2 - this.idleT : this.waveT;
        k = Math.min(1, this.waveClock / 0.25, Math.max(0, left) / 0.25);
      }
    }
    if (!clipName || k <= 0) return;
    const clip = lib.clip(clipName);
    if (!clip) return;
    for (const j of UPPER) {
      const node = this.nodes[j];
      if (!node) continue;
      lib.rotation(clip, j, t, mq);
      node.quaternion.slerp(mq, k * (j === 'head' ? 0.5 : 1));
    }
  }

  /** Blinking, eyes following the look target, and expressions: surprise, a big grin, droopy when tired. */
  private face(dt: number, pose: AvatarPose, vy: number): void {
    const n = this.nodes;
    const surprised = (pose === 'air' && vy < -7) || pose === 'fall' || pose === 'slip' || this.tumbleT >= 0 || (pose === 'jet' && this.thrust > 0.6) || this.idle === 'yawn';
    const grinning = this.waveT > 0 || this.danceT > 0 || this.idle === 'dance' || pose === 'glide' || this.swingT >= 0 || this.saberT >= 0;
    // Feeling good after helping people: a little smile all the time.
    const content = clamp((this.mood - 0.65) * 1.6, 0, 0.45);
    this.surprise += ((surprised ? 1 : 0) - this.surprise) * dampFactor(10, dt);
    this.grin += ((grinning ? 1 : content) - this.grin) * dampFactor(8, dt);
    this.blinkT -= dt;
    if (this.blinkT < -0.13) this.blinkT = Math.random() < 0.15 ? 0.22 : 2 + Math.random() * 4;
    const closed = this.blinkT < 0 || (this.tumbleT > 0.4 && this.tumbleT < 1.1);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const lid = n[`lid${side}`];
      if (lid) lid.rotation.x = closed ? 0.64 : -0.75 - this.surprise * 0.35 + this.tired * 0.45;
      const brow = n[`brow${side}`];
      if (brow) {
        brow.position.y = 0.075 + this.surprise * 0.022 + this.grin * 0.008 - this.tired * 0.006;
        brow.rotation.z = s * (0.15 - this.surprise * 0.2 + this.tired * 0.25);
      }
      // The eyes look a little further than the head turns.
      const iris = n[`iris${side}`];
      if (iris) iris.rotation.set(clamp(-this.headPitch * 0.5, -0.3, 0.3), clamp((this.lookYaw - this.headYaw) * 0.6, -0.45, 0.45), 0);
    }
    const smile = n.smile;
    if (smile) smile.scale.set((1 + this.grin * 0.35) * (1 - this.surprise * 0.9) + 0.001, (1 + this.grin * 0.6) * (1 - this.surprise * 0.9) + 0.001, 1);
    const o = n.mouthO;
    if (o) o.scale.setScalar(Math.max(0.001, this.surprise * (this.idle === 'yawn' ? 1.4 : 1)));
  }

  /** The backpack swings and bounces, the hair tuft springs about. */
  private secondary(dt: number, pose: AvatarPose, speed: number, vAcc: number, turnRate: number): void {
    const n = this.nodes;
    const step = Math.abs(Math.sin(this.phase)) * Math.min(1, speed / 6);
    const swing = this.packSpring.step(dt, 0, this.accel * 0.9 - vAcc * 0.05 + step * 2);
    const sway = this.packSide.step(dt, 0, -turnRate * speed * 0.25);
    if (n.pack) n.pack.rotation.set(clamp(swing, -0.5, 0.6), 0, clamp(sway, -0.35, 0.35));
    const bob = this.tuftSpring.step(dt, pose === 'glide' || pose === 'jet' ? 0.6 : 0, -vAcc * 0.18 - this.accel * 0.6);
    if (n.tuft) n.tuft.rotation.set(clamp(bob, -0.9, 0.9), 0, clamp(sway * 1.5, -0.6, 0.6));
    // Long hair swings from under the crown: it trails behind, never into the face.
    if (n.hair) {
      n.hair.rotation.set(clamp(swing * 0.3 + bob * 0.12, -0.03, 0.2), 0, clamp(sway * 0.5, -0.12, 0.12));
      n.hair.scale.y = 1 - clamp(bob * 0.16, -0.05, 0.12);
    }
  }

  /** Both feet flat on their pedals: hip and knee angles from where each pedal is (thigh 0.26 m, shin 0.235 m). */
  private pedal(t: Joints, p: { angle: number; y: number; z: number; length: number }): void {
    const thigh = 0.26;
    const shin = 0.235;
    for (const side of ['L', 'R'] as const) {
      const a = p.angle + (side === 'L' ? 0 : Math.PI);
      // The ankle, above the sole.
      const y = p.y + Math.cos(a) * p.length + 0.088;
      const z = p.z + Math.sin(a) * p.length - 0.03;
      const d = clamp(Math.hypot(y, z), 0.1, thigh + shin - 0.002);
      const knee = Math.PI - Math.acos(clamp((thigh * thigh + shin * shin - d * d) / (2 * thigh * shin), -1, 1));
      const hip = Math.atan2(z, -y) + Math.acos(clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
      t[`leg${side}`] = -hip;
      t[`knee${side}`] = knee;
      t[`ankle${side}`] = hip - knee;
    }
  }

  /** Walk → run → sprint, synced to distance travelled. */
  private gait(t: Joints, dt: number, speed: number, turnRate: number): void {
    const run = smoothstep(3.5, 8, speed);
    const sprint = smoothstep(8.6, 11, speed);
    // One cycle = two steps; strides lengthen as the explorer speeds up.
    const cycle = 1.5 + run * 1.1 + sprint * 0.5;
    this.phase = (this.phase + (dt * speed * TWO_PI) / cycle) % TWO_PI;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const hip = 0.42 + run * 0.4 + sprint * 0.12;
    t.legL = -s * hip;
    t.legR = s * hip;
    // Knees fold while each leg swings forward, and stay soft on landing.
    const kneeAmp = 0.55 + run * 0.9;
    t.kneeL = 0.08 + run * 0.2 + kneeAmp * Math.max(0, c) ** 1.4;
    t.kneeR = 0.08 + run * 0.2 + kneeAmp * Math.max(0, -c) ** 1.4;
    const arm = 0.35 + run * 0.55;
    t.armL = s * arm - run * 0.15;
    t.armR = -s * arm - run * 0.15;
    // Elbows bend more as each arm swings forward and open up behind (follow-through).
    t.elbowL = -0.2 - run * 1.15 - Math.max(0, -s) * (0.22 + run * 0.3);
    t.elbowR = -0.2 - run * 1.15 - Math.max(0, s) * (0.22 + run * 0.3);
    t.spreadL = t.spreadR = 0.08 + run * 0.06;
    t.bodyY = -(0.025 + run * 0.045) * Math.abs(s) + run * 0.02;
    t.lean = 0.04 + run * 0.16 + sprint * 0.08;
    t.twist = -s * (0.08 + run * 0.1);
    t.headX = -t.lean * 0.6;
    t.headY = -t.twist * 0.7;
    // The hips drop a little towards the swinging leg and the weight moves over the standing
    // foot; the chest tilts the other way so the head stays level.
    const walkOnly = 1 - run * 0.6;
    this.turnLean = clamp(-turnRate * speed * 0.035, -0.32, 0.32);
    t.roll = this.turnLean - c * 0.04 * walkOnly;
    t.chestRoll = c * 0.035 * walkOnly;
    t.shiftX = -c * 0.014 * walkOnly;
    // Feet roll from heel to toe (ankle = wanted foot pitch minus what hip and knee already give).
    t.ankleL = clamp(footRoll(this.phase, run) - (t.legL + t.kneeL), -0.7, 1.0);
    t.ankleR = clamp(footRoll(this.phase + Math.PI, run) - (t.legR + t.kneeR), -0.7, 1.0);
  }

  /** Rising: tucked and reaching up; falling: arms out for balance, legs ready to land. */
  private airborne(t: Joints, vy: number): void {
    const up = smoothstep(-2, 3, vy);
    t.legL = -0.9 * up - 0.25 * (1 - up);
    t.legR = 0.2 * up - 0.1 * (1 - up);
    t.kneeL = 1.4 * up + 0.35 * (1 - up);
    t.kneeR = 0.5 * up + 0.5 * (1 - up);
    t.armL = t.armR = -2.5 * up - 1.1 * (1 - up);
    t.elbowL = t.elbowR = -0.3;
    t.spreadL = t.spreadR = 0.25 * up + 1.1 * (1 - up);
    t.lean = 0.1 * up - 0.05;
    t.headX = 0.15 * (1 - up);
    const flail = Math.sin(this.time * 9) * 0.15 * (1 - up) * smoothstep(-6, -12, vy);
    t.armL += flail; t.armR -= flail;
  }

  private idleClock(dt: number, pose: AvatarPose): void {
    if (pose !== 'idle') {
      this.idle = 'none';
      this.idleWait = 4 + Math.random() * 4;
      return;
    }
    if (this.idle !== 'none') {
      this.idleT += dt;
      if (this.idleT > (this.idle === 'look' ? 3.2 : 2.2)) {
        this.idle = 'none';
        this.idleWait = 5 + Math.random() * 6;
      }
      return;
    }
    this.idleWait -= dt;
    if (this.idleWait <= 0) {
      const options: Idle[] = ['look', 'look', 'stretch', 'tap', 'wave', 'dance', 'kick', 'yawn'];
      this.idle = options[Math.floor(Math.random() * options.length)] ?? 'look';
      this.idleT = 0;
    }
  }

  private idlePose(t: Joints): void {
    const breathe = Math.sin(this.time * 2);
    t.bodyY = breathe * 0.006;
    t.spreadL = t.spreadR = 0.07 + breathe * 0.02;
    t.headY = Math.sin(this.time * 0.7) * 0.1;
    t.kneeL = 0.06; t.kneeR = 0.1;
    // Weight shift from foot to foot.
    t.roll = Math.sin(this.time * 0.5) * 0.025;
    const k = Math.sin(Math.min(1, this.idleT / 0.35) * Math.PI * 0.5) * Math.min(1, (2.2 - this.idleT) / 0.35);
    switch (this.idle) {
      case 'look': t.headY = Math.sin(this.idleT * 1.9) * 0.75; t.twist = Math.sin(this.idleT * 1.9) * 0.2; break;
      case 'stretch': t.armL = t.armR = -2.9 * k; t.spreadL = t.spreadR = 0.35 * k; t.lean = -0.18 * k; t.headX = -0.3 * k; break;
      case 'tap': t.legR = -0.12 * k; t.kneeR = 0.15 + Math.max(0, Math.sin(this.idleT * 14)) * 0.25 * k; break;
      case 'wave': t.armR = -0.3 * k; t.spreadR = 2.5 * k; t.elbowR = -0.5 * k + Math.sin(this.idleT * 12) * 0.3 * k; break;
      case 'dance': {
        // A happy little dance: bounce, hips swaying, arms pumping in turn.
        const b = Math.sin(this.idleT * 11);
        t.bodyY = -Math.abs(b) * 0.05 * k;
        t.roll = Math.sin(this.idleT * 5.5) * 0.12 * k;
        t.kneeL = t.kneeR = 0.1 + Math.abs(b) * 0.4 * k;
        t.armL = (-1.6 + Math.sin(this.idleT * 5.5) * 0.9) * k;
        t.armR = (-1.6 - Math.sin(this.idleT * 5.5) * 0.9) * k;
        t.elbowL = t.elbowR = -1.2 * k;
        t.spreadL = t.spreadR = 0.4 * k;
        t.headY = Math.sin(this.idleT * 5.5) * 0.25 * k;
        break;
      }
      case 'kick': {
        // Kicking a pebble: wind up, swing, follow through.
        const u = Math.min(1, this.idleT / 1.2);
        const kickAng = u < 0.4 ? (u / 0.4) * 0.5 : u < 0.6 ? 0.5 - ((u - 0.4) / 0.2) * 1.5 : -1.0 + (u - 0.6) * 2.5;
        t.legR = kickAng * k;
        t.kneeR = (u < 0.45 ? 0.9 * (u / 0.45) : 0.2) * k;
        t.armL = -kickAng * 0.6 * k;
        t.armR = kickAng * 0.4 * k;
        t.lean = -0.08 * k;
        t.headX = 0.25 * k;
        break;
      }
      case 'yawn': t.armL = t.armR = -2.6 * k; t.spreadL = t.spreadR = 0.5 * k; t.elbowL = t.elbowR = -0.9 * k; t.headX = -0.35 * k; t.lean = -0.1 * k; break;
    }
  }

  private apply(t: Joints, dt: number): void {
    const k = dampFactor(18, dt);
    const c = this.cur;
    for (const key of Object.keys(t) as Array<keyof Joints>) c[key] += (t[key] - c[key]) * k;
    // Feet stay exactly on turning pedals (the easing above would trail behind them), once they've got there.
    this.rideT = this.pedals ? Math.min(1, this.rideT + dt * 3) : 0;
    if (this.rideT > 0) for (const key of ['legL', 'legR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'] as const) c[key] += (t[key] - c[key]) * this.rideT;
    const n = this.nodes;
    // Every axis is set each frame (the motion-capture layer below may have turned any of them).
    const set = (node: THREE.Object3D | undefined, x: number, y: number, z: number): void => {
      node?.rotation.set(x, y, z);
    };
    set(n.legL, c.legL, 0, 0); set(n.legR, c.legR, 0, 0);
    set(n.kneeL, c.kneeL, 0, 0); set(n.kneeR, c.kneeR, 0, 0);
    set(n.ankleL, c.ankleL, 0, 0); set(n.ankleR, c.ankleR, 0, 0);
    set(n.armL, c.armL, 0, c.spreadL); set(n.armR, c.armR, 0, -c.spreadR);
    set(n.elbowL, c.elbowL, 0, 0); set(n.elbowR, c.elbowR, 0, 0);
    set(n.torso, c.lean, c.twist, c.chestRoll);
    set(n.head, c.headX, c.headY, 0);
    const body = n.body;
    if (body) {
      body.position.y = this.bodyBaseY + c.bodyY;
      body.position.x = c.shiftX;
      body.rotation.set(0, 0, c.roll);
      const sq = this.squash * this.squash;
      const st = this.stretch;
      body.scale.set(1 + 0.1 * sq - 0.04 * st, 1 - 0.14 * sq + 0.1 * st, 1 + 0.1 * sq - 0.04 * st);
    }
    // Breathing: the chest fills and empties (deeper and faster when out of breath).
    const br = Math.sin(this.time * (2 + this.tired * 5)) * (0.008 + this.tired * 0.02);
    n.torso?.scale.set(1 + br * 0.5, 1, 1 + br);
  }

  /** Somersault and roll rotate the whole body around the hips (overriding the damped lean). */
  private spins(dt: number): void {
    const body = this.nodes.body;
    let angle = 0;
    let tuck = 0;
    if (this.tumbleT >= 0) {
      // Fall onto the back (0–0.35 s), lie there with arms and legs out, then hop back up.
      this.tumbleT += dt;
      const t = this.tumbleT;
      const down = t < 0.35 ? t / 0.35 : t < 1.15 ? 1 : Math.max(0, 1 - (t - 1.15) / 0.5);
      const e = down * down * (3 - 2 * down);
      if (body) {
        body.rotation.x = -1.45 * e;
        body.position.y -= 0.36 * e;
      }
      const n = this.nodes;
      const wobble = Math.sin(t * 10) * 0.15 * e;
      if (n.legL) n.legL.rotation.x = -0.9 * e + wobble;
      if (n.legR) n.legR.rotation.x = -0.6 * e - wobble;
      if (n.armL) n.armL.rotation.z = 1.4 * e;
      if (n.armR) n.armR.rotation.z = -1.4 * e;
      if (t > 1.65) this.tumbleT = -1;
      return;
    }
    if (this.flipT >= 0) {
      this.flipT += dt / 0.5;
      const u = Math.min(1, this.flipT);
      angle = TWO_PI * (u * u * (3 - 2 * u)) * this.flipDir;
      tuck = Math.sin(u * Math.PI);
      if (this.flipT >= 1) this.flipT = -1;
    } else if (this.rollT >= 0) {
      this.rollT += dt / 0.6;
      const u = Math.min(1, this.rollT);
      angle = TWO_PI * (u * u * (3 - 2 * u));
      tuck = Math.sin(u * Math.PI);
      if (body) body.position.y -= 0.3 * tuck;
      if (this.rollT >= 1) this.rollT = -1;
    }
    // (Only while flipping or rolling: otherwise the hips keep the captured motion.)
    if (body && angle !== 0) body.rotation.x = angle;
    // Pirouette: a full turn round the body's own axis, arms pulled in.
    let twirl = 0;
    if (this.spinT >= 0) {
      this.spinT += dt / 0.6;
      const u = Math.min(1, this.spinT);
      twirl = TWO_PI * (u * u * (3 - 2 * u));
      const n = this.nodes;
      const k = Math.sin(u * Math.PI);
      if (n.armL) n.armL.rotation.z = n.armL.rotation.z * (1 - k) + 0.05 * k;
      if (n.armR) n.armR.rotation.z = n.armR.rotation.z * (1 - k) - 0.05 * k;
      if (this.spinT >= 1) this.spinT = -1;
    }
    if (body && twirl !== 0) body.rotation.y = twirl;
    if (tuck > 0) {
      const n = this.nodes;
      const tk = (node: THREE.Object3D | undefined, v: number): void => {
        if (node) node.rotation.x += (v - node.rotation.x) * tuck;
      };
      tk(n.legL, -1.7); tk(n.legR, -1.7); tk(n.kneeL, 2.2); tk(n.kneeR, 2.2);
      tk(n.armL, -1.2); tk(n.armR, -1.2); tk(n.elbowL, -1.6); tk(n.elbowR, -1.6); tk(n.torso, 0.5);
    }
  }
}
