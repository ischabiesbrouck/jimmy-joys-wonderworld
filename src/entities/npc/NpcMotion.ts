import * as THREE from 'three';
import { smoothstep } from '../../core/MathUtils';
import { footRoll } from '../AvatarAnimator';
import { MOCAP_JOINTS, MocapLibrary, type MocapClipName, nlerp } from '../MocapLibrary';
import { SHIN, SOLE, THIGH } from './NpcModel';
import type { NpcLook, NpcPose } from './NpcRenderer';

/** Joint indices into a pose (the order of MOCAP_JOINTS). */
export const J = { body: 0, torso: 1, head: 2, armL: 3, elbowL: 4, armR: 5, elbowR: 6, legL: 7, kneeL: 8, ankleL: 9, legR: 10, kneeR: 11, ankleR: 12 } as const;

const TWO_PI = Math.PI * 2;
/** The clips' hip offsets are for the explorer's 0.495 m legs. */
const HIP_SCALE = (THIGH + SHIN) / 0.495;
/** How far a jogger's legs go toward the captured (fast) run: a park jog has shorter strides. */
const JOG_LEGS = 0.4;
const ELDER_STEP = 0.72;

export const fract =(v: number): number => v - Math.floor(v);

/** Everyone moves a little differently: two numbers (0…1) from their colours, so they never change. */
export function personality(look: NpcLook): readonly [number, number] {
  const a = fract(look.top.r * 13.17 + look.bottom.g * 7.31 + look.hair.b * 3.77 + look.skin.r * 5.13 + look.scale * 3.3);
  return [a, fract(a * 7.919 + look.shoes.g * 2.3 + look.top.b * 1.7)];
}

/** A person's own way of walking: one captured walk with some of another mixed in. */
export function gaitOf(look: NpcLook): { a: MocapClipName; b: MocapClipName; mix: number } {
  const [s1, s2] = personality(look);
  // Children have a spring in their step; grown-ups walk naturally or stroll, some a little springier.
  if (look.scale < 0.8) return { a: 'walk', b: 'walkB', mix: 0.12 + s2 * 0.28 };
  if (s1 < 0.7) return { a: 'walk', b: 'stroll', mix: s1 / 0.7 };
  return { a: s1 < 0.85 ? 'walk' : 'stroll', b: 'walkB', mix: s2 * 0.25 };
}

const BINS = 24;
/** Per person: how far they get (m per radian, for an adult) in each part of the walk cycle, walking and jogging. */
const steps = new WeakMap<NpcLook, readonly [walk: Float32Array, jog: Float32Array]>();

/**
 * How fast the walk cycle runs (radians per metre walked) at this point of the step, so the foot on the ground stays
 * put at any speed. Measured once per person from their own gait (see groundCovered).
 */
export function stepRate(look: NpcLook, phase: number, stride: number, stoop: number): number {
  if (!MocapLibrary.ready) return 4.4 / Math.max(0.6, look.scale);
  let own = steps.get(look);
  if (!own) {
    own = [groundCovered(look, 1, stoop), groundCovered(look, 1.6, stoop)];
    steps.set(look, own);
  }
  const run = Math.min(1, Math.max(0, stride - 1) / 0.6);
  const x = fract(phase / TWO_PI) * BINS;
  const i = Math.floor(x) % BINS;
  const n = (i + 1) % BINS;
  const u = x - Math.floor(x);
  const at = (table: Float32Array): number => table[i]! + (table[n]! - table[i]!) * u;
  const metres = at(own[0]) + (at(own[1]) - at(own[0])) * run;
  return 1 / (metres * look.scale * Math.max(0.35, Math.min(1, stride)));
}

/** How fast the shoe that carries the weight moves back under the hips, through the cycle (m per radian, for an adult). */
function groundCovered(look: NpcLook, stride: number, stoop: number): Float32Array {
  const m = new NpcMotion();
  const q = new THREE.Quaternion();
  const k = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const N = BINS * 2;
  const moved = new Float32Array(N);
  let before: Array<[y: number, z: number]> = [];
  let standing = 0;
  for (let i = 0; i <= N; i++) {
    m.evaluate(look, { phase: (i / N) * TWO_PI, stride, sit: 0, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: 0, stoop });
    // Heel and toe of both shoes, below the hips.
    const points: Array<[y: number, z: number]> = [];
    for (let side = 0; side < 2; side++) {
      q.fromArray(m.rot, J.body * 4).multiply(k.fromArray(m.rot, (J.legL + side * 3) * 4));
      const ankle = new THREE.Vector3(0, -THIGH, 0).applyQuaternion(q);
      q.multiply(k.fromArray(m.rot, (J.kneeL + side * 3) * 4));
      ankle.add(v.set(0, -SHIN, 0).applyQuaternion(q));
      q.multiply(k.fromArray(m.rot, (J.ankleL + side * 3) * 4));
      for (const z of [SOLE.heel, SOLE.toe]) {
        v.set(0, SOLE.y, z).applyQuaternion(q).add(ankle);
        points.push([v.y, v.z]);
      }
    }
    if (i > 0) moved[i - 1] = before[standing]![1] - points[standing]![1];
    standing = points.reduce((low, p, n) => (p[0] < points[low]![0] ? n : low), 0);
    before = points;
  }
  // Smoothed a little, and kept near the average: the rhythm of the step stays natural.
  const mean = Math.max(0.5 / N, moved.reduce((a, b) => a + b, 0) / N);
  const table = new Float32Array(BINS);
  for (let b = 0; b < BINS; b++) {
    const c = b * 2;
    const local = (moved[(c + N - 2) % N]! + 2 * moved[(c + N - 1) % N]! + 2 * moved[c]! + moved[(c + 1) % N]!) / 6;
    table[b] = (THREE.MathUtils.clamp(local, mean * 0.55, mean * 1.6) * N) / TWO_PI;
  }
  return table;
}

/** One person's pose this frame: a rotation per joint and the hips' offset (m, for an adult). */
export class NpcMotion {
  readonly rot = new Float32Array(MOCAP_JOINTS.length * 4);
  private readonly gait = new Float32Array(MOCAP_JOINTS.length * 4);
  readonly hips = new Float32Array(2);
  private readonly gaitHips = new Float32Array(2);
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'ZYX');

  evaluate(look: NpcLook, pose: NpcPose): void {
    const [s1, s2] = personality(look);
    // (People sharing a pose object, like riders, still move at their own time.)
    const t = pose.time * (0.9 + s1 * 0.2) + s2 * 20;
    const stride = Math.min(pose.stride, 1.6);
    const run = Math.max(0, stride - 1) / 0.6;
    const stoop = pose.stoop ?? 0;
    const dance = pose.dance ?? 0;
    const clap = pose.clap ?? 0;
    const seated = Math.max(pose.sit, pose.ride);
    const lib = MocapLibrary.ready;
    this.hips.fill(0);
    if (lib) this.captured(lib, look, pose, t, stride, run, stoop, dance);
    else this.byHand(pose, stride, run, stoop, dance, t);
    this.hips[0]! *= HIP_SCALE;
    this.hips[1]! *= HIP_SCALE;

    // Arms hang a little free of the body.
    const free = Math.max(0, (look.build ?? 1) - 0.95) * 0.25 * (1 - seated) * (1 - clap);
    this.pre(J.armL, 0, 0, free);
    this.pre(J.armR, 0, 0, -free);
    // The captured idles stand with the feet wide apart; townspeople stand more relaxed.
    const narrow = 0.13 * (1 - Math.min(1, stride)) * (1 - seated) * (1 - dance);
    if (lib && narrow > 0) {
      for (let side = 0; side < 2; side++) {
        const s = side ? -1 : 1;
        this.pre(J.legL + side * 3, 0, 0, -s * narrow);
        this.pre(J.ankleL + side * 3, 0, 0, s * narrow);
      }
    }
    if (stoop > 0) {
      this.pre(J.torso, stoop * 0.17, 0, 0);
      this.pre(J.head, -stoop * 0.1, 0, 0);
    }
    // Children on a bench swing their legs.
    if (pose.sit > 0.01 && look.scale < 0.8) {
      this.pre(J.kneeL, Math.sin(t * 2.6) * 0.25 * pose.sit, 0, 0);
      this.pre(J.kneeR, Math.sin(t * 2.6 + 2.4) * 0.25 * pose.sit, 0, 0);
    }
    if (pose.ride > 0) {
      const r = pose.ride;
      // Upright, as on a city bike, with the hands on the grips.
      const lean = 0.12;
      this.to(J.body, lean, 0, 0, r);
      this.to(J.torso, 0.05, 0, 0, r);
      this.to(J.head, -0.12, 0, 0, r);
      for (let side = 0; side < 2; side++) {
        const pedal = pose.phase + side * Math.PI;
        const thigh = -0.8 - lean + Math.sin(pedal) * 0.42;
        const knee = 1.35 + Math.cos(pedal) * 0.45;
        this.to(J.legL + side * 3, thigh, 0, 0, r);
        this.to(J.kneeL + side * 3, knee, 0, 0, r);
        // The foot stays level on the pedal, the heel dropping a touch at the bottom.
        this.to(J.ankleL + side * 3, -(lean + thigh + knee) + 0.12 * Math.sin(pedal), 0, 0, r);
        this.to(J.armL + side * 2, -0.72, 0, side ? -0.08 : 0.08, r);
        this.to(J.elbowL + side * 2, -0.6, 0, 0, r);
      }
    }
    // Hands at work in front: a camera, a tool, a ball to catch.
    if (pose.photo > 0) {
      for (let side = 0; side < 2; side++) {
        const s = side ? -1 : 1;
        const busy = Math.sin(t * 2.3 + side * 1.7) * 0.05;
        this.to(J.armL + side * 2, -1.0 + busy, -s * 0.24, s * 0.06, pose.photo);
        this.to(J.elbowL + side * 2, -1.15 - busy * 1.5, 0, 0, pose.photo);
      }
    }
    // On the knees: upright from the knees, the toes behind.
    const kneel = pose.kneel ?? 0;
    if (kneel > 0) {
      this.to(J.body, 0.02, 0, 0, kneel);
      this.to(J.torso, 0.04, 0, 0, kneel);
      for (let side = 0; side < 2; side++) {
        this.to(J.legL + side * 3, 0.02, 0, 0, kneel);
        this.to(J.kneeL + side * 3, 1.5, 0, 0, kneel);
        this.to(J.ankleL + side * 3, 0.75, 0, 0, kneel);
      }
    }
    // Hands folded in front of the chest, the head a little bowed.
    const pray = pose.pray ?? 0;
    if (pray > 0) {
      for (let side = 0; side < 2; side++) {
        const s = side ? -1 : 1;
        this.to(J.armL + side * 2, -0.5, -s * 0.5, s * 0.02, pray);
        this.to(J.elbowL + side * 2, -1.62, 0, 0, pray);
      }
      this.post(J.head, 0.22 * pray);
    }
    // The priest's open arms.
    const orans = pose.orans ?? 0;
    if (orans > 0) {
      for (let side = 0; side < 2; side++) {
        const s = side ? -1 : 1;
        this.to(J.armL + side * 2, -0.42, s * 0.25, s * 0.62, orans);
        this.to(J.elbowL + side * 2, -1.75, 0, 0, orans);
      }
    }
    if (pose.wave > 0) this.wave(lib, t, pose.wave);
    if (clap > 0) this.clapping(t, clap, 2.3 + s1 * 0.9);
    // The left hand holds the umbrella up in front of the shoulder.
    const umbrella = pose.umbrella ?? 0;
    if (umbrella > 0) {
      const w = smoothstep(0, 0.35, umbrella);
      this.to(J.armL, -0.38, 0, 0.1, w);
      this.to(J.elbowL, -1.85, 0, 0, w);
    }
    if (pose.fall > 0) {
      const f = pose.fall;
      this.to(J.body, 0, 0, 0, f);
      this.to(J.torso, 0.05, 0, 0, f);
      for (let side = 0; side < 2; side++) {
        const s = side ? -1 : 1;
        this.to(J.armL + side * 2, 0, 0, s * 1.4, f);
        this.to(J.elbowL + side * 2, -0.3, 0, 0, f);
        this.to(J.legL + side * 3, -0.4 - side * 0.35, 0, s * 0.08, f);
        this.to(J.kneeL + side * 3, 0.3 + side * 0.4, 0, 0, f);
        this.to(J.ankleL + side * 3, 0.1, 0, 0, f);
      }
    }
    // The head turns to whoever they look at, nods along in a chat.
    const nod = Math.sin(t * 5.3) * 0.07 * pose.talk;
    this.pre(J.head, 0, (pose.headYaw ?? 0) * 0.85, 0);
    this.post(J.head, (pose.headPitch ?? 0) + nod);
    this.pre(J.torso, 0, (pose.headYaw ?? 0) * 0.15, 0);
  }

  private captured(lib: MocapLibrary, look: NpcLook, pose: NpcPose, t: number, stride: number, run: number, stoop: number, dance: number): void {
    const { rot, hips, gait, gaitHips } = this;
    const [s1, s2] = personality(look);
    const mix = (name: MocapClipName, time: number, w: number, into = rot, h = hips, from = 0, to: number = MOCAP_JOINTS.length): void => {
      const clip = lib.clip(name);
      if (clip) lib.mix(clip, time, w, into, h, from, to);
    };
    // Standing: two captured idles, drifting from one to the other.
    mix('idle', t, 1);
    mix('idleB', t, smoothstep(-0.3, 0.7, Math.sin(t * 0.21 + s1 * 9)) * 0.85);
    const moving = Math.min(1, stride) * (1 - pose.sit) * (1 - pose.ride) * (1 - pose.fall);
    if (moving > 0.002) {
      const g = gaitOf(look);
      const at = (name: MocapClipName): number => {
        const c = lib.clip(name);
        return c ? c.leftForward + ((pose.phase - Math.PI / 2) / TWO_PI) * c.duration : 0;
      };
      mix(g.a, at(g.a), 1, gait, gaitHips);
      mix(g.b, at(g.b), g.mix, gait, gaitHips);
      if (run > 0) {
        mix('jog', at('jog'), run, gait, gaitHips, 0, J.legL);
        mix('jog', at('jog'), run * JOG_LEGS, gait, gaitHips, J.legL);
      }
      // Some people hardly swing their arms, others a lot; older people take smaller steps.
      const step = moving * (1 - stoop * (1 - ELDER_STEP));
      const arms = step * (1 - (1 - run) * s2 * 0.45);
      for (let j = 0; j < MOCAP_JOINTS.length; j++) {
        const k = j * 4;
        nlerp(rot, k, gait[k]!, gait[k + 1]!, gait[k + 2]!, gait[k + 3]!, j >= J.armL && j <= J.elbowR ? arms : step);
      }
      hips[0]! += (gaitHips[0]! - hips[0]!) * step;
      hips[1]! += (gaitHips[1]! - hips[1]!) * step;
    }
    // Talking with the hands, now and then resting to listen.
    const gesture = pose.talk * (0.3 + 0.7 * smoothstep(-0.4, 0.4, Math.sin(t * 0.55 + s2 * 6)));
    if (gesture > 0 && pose.sit < 1) mix('talk', t, gesture * (1 - pose.sit), rot, hips, 0, J.legL);
    if (dance > 0) mix('dance', t, dance);
    if (pose.sit > 0) {
      mix('sit', t, pose.sit);
      if (gesture > 0) mix('sitTalk', t, gesture * pose.sit, rot, hips, 0, J.legL);
    }
  }

  /** Until the captured clips are in (or if they can't be loaded): the walk cycle, sitting and talking by hand. */
  private byHand(pose: NpcPose, stride: number, run: number, stoop: number, dance: number, t: number): void {
    const sinP = Math.sin(pose.phase);
    const cosP = Math.cos(pose.phase);
    const walk = sinP * stride;
    const lean = 0.05 * stride + 0.07 * run + 0.04 * pose.sit;
    const beat = Math.abs(Math.sin(t * 6));
    const lerp = THREE.MathUtils.lerp;
    this.to(J.body, lean, -walk * 0.12, -cosP * 0.04 * Math.min(1, stride), 1);
    this.to(J.torso, 0, walk * 0.22, cosP * 0.03 * Math.min(1, stride), 1);
    this.to(J.head, -lean * 0.6, -walk * 0.08, 0, 1);
    for (let side = 0; side < 2; side++) {
      const s = side ? -1 : 1;
      let thigh = -0.5 * walk * s * (1 - stoop * 0.3);
      let knee = stride * (0.08 + (0.75 + run * 0.36) * Math.max(0, s * cosP) ** 1.5);
      thigh = lerp(lerp(thigh, -1.45, pose.sit), -0.25 * beat, dance);
      knee = lerp(lerp(knee, 1.45, pose.sit), 0.5 * beat, dance);
      const walkW = Math.min(1, stride) * (1 - pose.sit) * (1 - dance);
      this.to(J.legL + side * 3, thigh, 0, 0, 1);
      this.to(J.kneeL + side * 3, knee, 0, 0, 1);
      this.to(J.ankleL + side * 3, THREE.MathUtils.clamp(-(lean + thigh + knee) + footRoll(pose.phase + side * Math.PI, run * 0.6) * walkW, -0.8, 1.1), 0, 0, 1);
      const g = pose.talk * (0.5 + 0.5 * Math.sin(t * 0.9 + side * 2)) * (side ? 1 : 0.5);
      let ax = (0.42 + run * 0.18) * walk * s * (1 - pose.sit) - 0.55 * pose.sit;
      let elbow = lerp(-0.18 - stride * 0.15 - run * 0.54, -0.9, pose.sit);
      ax = lerp(lerp(ax, -0.55 - 0.3 * Math.sin(t * (3.1 + side)), g), -1.7 + Math.sin(t * 3 + side * Math.PI) * 0.8, dance);
      elbow = lerp(lerp(elbow, -1.2 - 0.25 * Math.sin(t * 4.3 + side), g), -1.1, dance);
      this.to(J.armL + side * 2, ax, 0, s * (0.06 + 0.4 * dance), 1);
      this.to(J.elbowL + side * 2, elbow, 0, 0, 1);
    }
  }

  /** Waving with the right hand, for as long as it takes: back and forth through the middle of the captured wave. */
  private wave(lib: MocapLibrary | null, t: number, w: number): void {
    const clip = lib?.clip('wave');
    if (lib && clip) {
      const span = clip.duration * 0.4;
      const u = (t * 1.1) % (span * 2);
      lib.mix(clip, clip.duration * 0.3 + (u < span ? u : span * 2 - u), w, this.rot, this.hips, J.armR, J.elbowR + 1);
      // (Up high, where everyone can see it.)
      this.pre(J.armR, 0, 0, -0.42 * w);
      return;
    }
    this.to(J.armR, 0, 0, -2.6, w);
    this.to(J.elbowR, -0.35 + 0.5 * Math.sin(t * 9), 0, 0, w);
  }

  /** Clapping: forearms up in front, the palms meeting `rate` times a second. */
  private clapping(t: number, w: number, rate: number): void {
    const open = Math.abs(Math.sin(t * rate * Math.PI));
    for (let side = 0; side < 2; side++) {
      const s = side ? -1 : 1;
      this.to(J.armL + side * 2, -0.62, -s * (0.5 - open * 0.3), 0, w);
      this.to(J.elbowL + side * 2, -1.35, 0, 0, w);
    }
  }

  /** Turn a joint toward an angle (applied X, then Y, then Z) by `w`. */
  private to(j: number, x: number, y: number, z: number, w: number): void {
    const q = this.q.setFromEuler(this.e.set(x, y, z, 'ZYX'));
    nlerp(this.rot, j * 4, q.x, q.y, q.z, q.w, w);
  }

  /** Turn a joint further in its parent's space. */
  private pre(j: number, x: number, y: number, z: number): void {
    this.p.fromArray(this.rot, j * 4).premultiply(this.q.setFromEuler(this.e.set(x, y, z, 'ZYX'))).toArray(this.rot, j * 4);
  }

  /** Nod a joint about its own X axis. */
  private post(j: number, x: number): void {
    this.p.fromArray(this.rot, j * 4).multiply(this.q.setFromEuler(this.e.set(x, 0, 0, 'ZYX'))).toArray(this.rot, j * 4);
  }
}
