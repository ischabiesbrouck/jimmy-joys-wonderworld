import * as THREE from 'three';

/**
 * Motion-captured animation for the explorer and the townspeople: CC0 clips from the Quaternius Universal Animation Library and
 * KayKit Character Animations (Kay Lousberg), retargeted offline onto the explorer's joints
 * (`public/anim/explorer-moves.json`, made by scripts/bake-explorer-moves.mjs). Each clip holds, per frame, the
 * local rotation of every joint relative to its rest pose (rest = all rotations zero, arms hanging down) and the
 * hip offset (x, y) in metres.
 */
export const MOCAP_JOINTS = ['body', 'torso', 'head', 'armL', 'elbowL', 'armR', 'elbowR', 'legL', 'kneeL', 'ankleL', 'legR', 'kneeR', 'ankleR'] as const;
export type MocapJoint = (typeof MOCAP_JOINTS)[number];

export type MocapClipName = 'idle' | 'walk' | 'jog' | 'sprint' | 'jumpAir' | 'swim' | 'tread' | 'sit' | 'dance' | 'wave' | 'cheer'
  | 'stroll' | 'walkB' | 'idleB' | 'talk' | 'sitTalk';

interface RawClip {
  dur: number;
  loop: boolean;
  frames: number;
  leftForward?: number;
  rot: Record<string, number[]>;
  pos: number[];
}

interface RawFile {
  fps: number;
  joints: string[];
  clips: Record<string, RawClip>;
}

export interface MocapClip {
  readonly name: MocapClipName;
  readonly duration: number;
  readonly loop: boolean;
  /** For walk cycles: the clip time at which the left thigh is furthest forward. */
  readonly leftForward: number;
  readonly frames: number;
  readonly rot: Record<MocapJoint, Float32Array>;
  /** The same rotations, by index into MOCAP_JOINTS. */
  readonly tracks: readonly Float32Array[];
  readonly pos: Float32Array;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/** Turn the quaternion at rot[i…i+3] toward (x, y, z, w) by `k` (0…1), the short way round. */
export function nlerp(rot: Float32Array, i: number, x: number, y: number, z: number, w: number, k: number): void {
  let a = k >= 1 ? 0 : 1 - k;
  const b = Math.min(1, k);
  if (rot[i]! * x + rot[i + 1]! * y + rot[i + 2]! * z + rot[i + 3]! * w < 0) a = -a;
  const qx = rot[i]! * a + x * b;
  const qy = rot[i + 1]! * a + y * b;
  const qz = rot[i + 2]! * a + z * b;
  const qw = rot[i + 3]! * a + w * b;
  const l = 1 / (Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) || 1);
  rot[i] = qx * l;
  rot[i + 1] = qy * l;
  rot[i + 2] = qz * l;
  rot[i + 3] = qw * l;
}

export class MocapLibrary {
  private static loading: Promise<MocapLibrary | null> | null = null;
  /** The loaded library, once ready (null until then, or if it failed to load). */
  static ready: MocapLibrary | null = null;

  private readonly clips = new Map<MocapClipName, MocapClip>();
  readonly fps: number;

  private constructor(raw: RawFile) {
    this.fps = raw.fps;
    for (const [name, c] of Object.entries(raw.clips)) {
      const rot = {} as Record<MocapJoint, Float32Array>;
      for (const j of MOCAP_JOINTS) rot[j] = Float32Array.from(c.rot[j] ?? []);
      this.clips.set(name as MocapClipName, {
        name: name as MocapClipName,
        duration: c.dur,
        loop: c.loop,
        leftForward: c.leftForward ?? 0,
        frames: c.frames,
        rot,
        tracks: MOCAP_JOINTS.map((j) => rot[j]),
        pos: Float32Array.from(c.pos),
      });
    }
  }

  /** Load once (shared by every explorer); the game runs on procedural animation until it's there. */
  static load(): Promise<MocapLibrary | null> {
    MocapLibrary.loading ??= fetch(`${import.meta.env.BASE_URL}anim/explorer-moves.json`)
      .then((r) => (r.ok ? (r.json() as Promise<RawFile>) : Promise.reject(new Error(String(r.status)))))
      .then((raw) => (MocapLibrary.ready = new MocapLibrary(raw)))
      .catch((err: unknown) => {
        console.warn('Explorer animations could not be loaded; using procedural animation.', err);
        return null;
      });
    return MocapLibrary.loading;
  }

  clip(name: MocapClipName): MocapClip | undefined {
    return this.clips.get(name);
  }

  /** Wrap or clamp a clip time. */
  time(clip: MocapClip, t: number): number {
    return clip.loop ? ((t % clip.duration) + clip.duration) % clip.duration : THREE.MathUtils.clamp(t, 0, clip.duration);
  }

  /** The joint's local rotation at clip time `t` (interpolated between frames). */
  rotation(clip: MocapClip, joint: MocapJoint, t: number, out: THREE.Quaternion): THREE.Quaternion {
    const [f0, f1, u] = this.frames(clip, t);
    const data = clip.rot[joint];
    qa.fromArray(data, f0 * 4);
    qb.fromArray(data, f1 * 4);
    return out.copy(qa).slerp(qb, u);
  }

  /** The hip offset (x, y) at clip time `t`. */
  hips(clip: MocapClip, t: number, out: THREE.Vector2): THREE.Vector2 {
    const [f0, f1, u] = this.frames(clip, t);
    const p = clip.pos;
    return out.set(p[f0 * 2]! + (p[f1 * 2]! - p[f0 * 2]!) * u, p[f0 * 2 + 1]! + (p[f1 * 2 + 1]! - p[f0 * 2 + 1]!) * u);
  }

  /**
   * Blend a whole pose toward this clip at time `t` by `w`, for joints `from`…`to` (indices into MOCAP_JOINTS).
   * `rot` holds a quaternion per joint, `hips` the hip offset. Cheap enough to run for a whole crowd.
   */
  mix(clip: MocapClip, t: number, w: number, rot: Float32Array, hips: Float32Array, from = 0, to: number = MOCAP_JOINTS.length): void {
    if (w <= 0) return;
    const x = this.time(clip, t) * this.fps;
    const f0 = Math.min(clip.frames - 1, Math.floor(x));
    const f1 = clip.loop ? (f0 + 1) % clip.frames : Math.min(clip.frames - 1, f0 + 1);
    const u = x - Math.floor(x);
    for (let j = from; j < to; j++) {
      const d = clip.tracks[j]!;
      const a = f0 * 4;
      const b = f1 * 4;
      const s = d[a]! * d[b]! + d[a + 1]! * d[b + 1]! + d[a + 2]! * d[b + 2]! + d[a + 3]! * d[b + 3]! < 0 ? -u : u;
      const v = 1 - u;
      nlerp(rot, j * 4, d[a]! * v + d[b]! * s, d[a + 1]! * v + d[b + 1]! * s, d[a + 2]! * v + d[b + 2]! * s, d[a + 3]! * v + d[b + 3]! * s, w);
    }
    if (from === 0) {
      const p = clip.pos;
      for (let k = 0; k < 2; k++) hips[k]! += (p[f0 * 2 + k]! + (p[f1 * 2 + k]! - p[f0 * 2 + k]!) * u - hips[k]!) * Math.min(1, w);
    }
  }

  private frames(clip: MocapClip, t: number): [number, number, number] {
    const x = this.time(clip, t) * this.fps;
    const f0 = Math.min(clip.frames - 1, Math.floor(x));
    const f1 = clip.loop ? (f0 + 1) % clip.frames : Math.min(clip.frames - 1, f0 + 1);
    return [f0, f1, x - Math.floor(x)];
  }
}
