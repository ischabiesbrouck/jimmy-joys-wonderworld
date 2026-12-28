// Retarget CC0 mocap clips (Quaternius UAL, KayKit) onto the explorer's joint rig and write a compact JSON.
// Usage (from the project folder):
//   node scripts/bake-explorer-moves.mjs <UAL1_Standard.glb> <KayKit .../Animations/gltf/Rig_Medium> public/anim/explorer-moves.json
// Sources (CC0): Quaternius "Universal Animation Library" (Unreal-Godot GLB) and Kay Lousberg "KayKit Character
// Animations 1.1". The downloads themselves are not part of the project; only the baked JSON is.
// Method: per source bone, the world-space rotation relative to its T-pose (delta) is applied to the matching
// explorer joint's T-pose world rotation; then converted back to the joint's local rotation (rest = 0).
import fs from 'node:fs';
import path from 'node:path';
import { THREE, loadGlb, poseAt } from './glb-anim.mjs';

const [ualFile, kayDir, outFile] = process.argv.slice(2);
const FPS = 30;
const JOINTS = ['body', 'torso', 'head', 'armL', 'elbowL', 'armR', 'elbowR', 'legL', 'kneeL', 'ankleL', 'legR', 'kneeR', 'ankleR'];
const PARENT = { body: null, torso: 'body', head: 'torso', armL: 'torso', elbowL: 'armL', armR: 'torso', elbowR: 'armR', legL: 'body', kneeL: 'legL', ankleL: 'kneeL', legR: 'body', kneeR: 'legR', ankleR: 'kneeR' };
const Z = new THREE.Vector3(0, 0, 1);
/** The explorer's joints in a T-pose, in world space (its rest pose has the arms hanging down). */
const TREF = {
  armL: new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2),
  elbowL: new THREE.Quaternion().setFromAxisAngle(Z, Math.PI / 2),
  armR: new THREE.Quaternion().setFromAxisAngle(Z, -Math.PI / 2),
  elbowR: new THREE.Quaternion().setFromAxisAngle(Z, -Math.PI / 2),
};
/** The explorer's hip-to-ankle leg length (m). */
const LEG = 0.495;

const RIGS = {
  ual: {
    ref: 'A_TPose',
    map: { body: 'pelvis', torso: 'spine_03', head: 'Head', armL: 'upperarm_l', elbowL: 'lowerarm_l', armR: 'upperarm_r', elbowR: 'lowerarm_r', legL: 'thigh_l', kneeL: 'calf_l', ankleL: 'foot_l', legR: 'thigh_r', kneeR: 'calf_r', ankleR: 'foot_r' },
  },
  kay: {
    ref: 'T-Pose',
    map: { body: 'hips', torso: 'chest', head: 'head', armL: 'upperarm.l', elbowL: 'lowerarm.l', armR: 'upperarm.r', elbowR: 'lowerarm.r', legL: 'upperleg.l', kneeL: 'lowerleg.l', ankleL: 'foot.l', legR: 'upperleg.r', kneeR: 'lowerleg.r', ankleR: 'foot.r' },
  },
};

/** [rig, file, source clip, our name, loop?, locomotion (sync phase)?] */
const CLIPS = [
  ['ual', null, 'Idle_Loop', 'idle', true, false],
  ['ual', null, 'Walk_Loop', 'walk', true, true],
  ['ual', null, 'Jog_Fwd_Loop', 'jog', true, true],
  ['ual', null, 'Sprint_Loop', 'sprint', true, true],
  ['ual', null, 'Jump_Loop', 'jumpAir', true, false],
  ['ual', null, 'Swim_Fwd_Loop', 'swim', true, false],
  ['ual', null, 'Swim_Idle_Loop', 'tread', true, false],
  ['ual', null, 'Sitting_Idle_Loop', 'sit', true, false],
  ['ual', null, 'Dance_Loop', 'dance', true, false],
  ['kay', 'Rig_Medium_Simulation.glb', 'Waving', 'wave', false, false],
  ['kay', 'Rig_Medium_Simulation.glb', 'Cheering', 'cheer', false, false],
  // For the townspeople: other ways of walking, standing about and talking.
  ['ual', null, 'Walk_Formal_Loop', 'stroll', true, true],
  ['kay', 'Rig_Medium_MovementBasic.glb', 'Walking_A', 'walkB', true, true],
  ['kay', 'Rig_Medium_General.glb', 'Idle_B', 'idleB', true, false],
  ['ual', null, 'Idle_Talking_Loop', 'talk', true, false],
  ['ual', null, 'Sitting_Talking_Loop', 'sitTalk', true, false],
];

const cache = {};
const load = (f) => (cache[f] ??= loadGlb(f));
const inv = (q) => q.clone().invert();
const round = (v) => Math.round(v * 10000) / 10000;

/**
 * Posture: the source idles stand with the chest pitched forward (an adult slouch); on the explorer that reads as
 * a hunch. The average torso/head rotation of each rig's idle is taken out of every clip of that rig, so the
 * explorer stands up straight and only the motion is kept.
 */
const POSTURE_FROM = { ual: [null, 'Idle_Loop'], kay: ['Rig_Medium_General.glb', 'Idle_A'] };
const posture = {};

function localsAt(rigName, model, refModel, anim, t) {
  const rig = RIGS[rigName];
  const ref = poseAt(refModel, refModel.anims[rig.ref], 0);
  const w = poseAt(model, anim, t);
  const W = {};
  for (const j of JOINTS) {
    const delta = w[model.byName[rig.map[j]].i].q.clone().multiply(inv(ref[refModel.byName[rig.map[j]].i].q));
    W[j] = delta.multiply(TREF[j] ?? new THREE.Quaternion());
  }
  const L = {};
  for (const j of JOINTS) L[j] = PARENT[j] ? inv(W[PARENT[j]]).multiply(W[j]) : W[j].clone();
  return L;
}

for (const rigName of ['ual', 'kay']) {
  const [file, clipName] = POSTURE_FROM[rigName];
  const model = load(rigName === 'ual' ? ualFile : path.join(kayDir, file));
  const anim = model.anims[clipName];
  const sum = { torso: new THREE.Vector4(), head: new THREE.Vector4() };
  const n = 20;
  for (let k = 0; k < n; k++) {
    const L = localsAt(rigName, model, model, anim, (k / n) * anim.dur);
    for (const j of ['torso', 'head']) {
      const q = L[j];
      if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      sum[j].add(new THREE.Vector4(q.x, q.y, q.z, q.w));
    }
  }
  posture[rigName] = Object.fromEntries(['torso', 'head'].map((j) => {
    const v = sum[j].normalize();
    return [j, inv(new THREE.Quaternion(v.x, v.y, v.z, v.w))];
  }));
  const e = (q) => new THREE.Euler().setFromQuaternion(inv(q)).toArray().slice(0, 3).map((x) => x.toFixed(2)).join(',');
  console.log('posture', rigName, 'torso', e(posture[rigName].torso), 'head', e(posture[rigName].head));
}

const out = { fps: FPS, joints: JOINTS, source: 'Quaternius Universal Animation Library (CC0) and KayKit Character Animations by Kay Lousberg (CC0)', clips: {} };
for (const [rigName, file, src, name, loop, loco] of CLIPS) {
  const rig = RIGS[rigName];
  const model = load(rigName === 'ual' ? ualFile : path.join(kayDir, file));
  const anim = model.anims[src];
  if (!anim) throw new Error(`missing clip ${src}`);
  // Reference pose: the T-pose clip of the same rig (from the same file when it has one).
  const refModel = model.anims[rig.ref] ? model : load(rigName === 'ual' ? ualFile : path.join(kayDir, 'Rig_Medium_General.glb'));
  const ref = poseAt(refModel, refModel.anims[rig.ref], 0);
  const idx = Object.fromEntries(JOINTS.map((j) => [j, model.byName[rig.map[j]].i]));
  const refIdx = Object.fromEntries(JOINTS.map((j) => [j, refModel.byName[rig.map[j]].i]));
  const refInv = Object.fromEntries(JOINTS.map((j) => [j, inv(ref[refIdx[j]].q)]));
  const hipRef = ref[refIdx.body].p;
  const legSrc = ref[refIdx.legL].p.y - ref[refIdx.ankleL].p.y;
  const scale = LEG / legSrc;
  const frames = Math.max(1, Math.round(anim.dur * FPS) + (loop ? 0 : 1));
  const rot = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const pos = [];
  let bestFwd = -Infinity;
  let leftFwdT = 0;
  for (let f = 0; f < frames; f++) {
    const t = Math.min(anim.dur, f / FPS);
    const w = poseAt(model, anim, t);
    const W = {};
    for (const j of JOINTS) {
      const delta = w[idx[j]].q.clone().multiply(refInv[j]);
      W[j] = delta.multiply(TREF[j] ?? new THREE.Quaternion());
    }
    for (const j of JOINTS) {
      const p = PARENT[j];
      const local = p ? inv(W[p]).multiply(W[j]) : W[j].clone();
      if (posture[rigName][j]) local.premultiply(posture[rigName][j]);
      local.normalize();
      rot[j].push(...local.toArray().map(round));
    }
    const hp = w[idx.body].p;
    pos.push(round((hp.x - hipRef.x) * scale), round((hp.y - hipRef.y) * scale));
    if (loco) {
      // Where the left thigh points furthest forward (to sync the cycle with the explorer's stride).
      const knee = w[idx.kneeL].p;
      const hip = w[idx.legL].p;
      const fwd = (knee.z - hip.z) / Math.max(0.001, hip.distanceTo(knee));
      if (fwd > bestFwd) { bestFwd = fwd; leftFwdT = t; }
    }
  }
  out.clips[name] = { src: `${rigName === 'ual' ? 'UAL' : 'KayKit'}:${src}`, dur: round(anim.dur), loop, frames, leftForward: loco ? round(leftFwdT) : undefined, rot, pos };
  console.log(name.padEnd(11), src.padEnd(20), anim.dur.toFixed(2) + 's', frames + 'f', loco ? 'leftFwd@' + leftFwdT.toFixed(2) : '');
}
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('wrote', outFile, (fs.statSync(outFile).size / 1024).toFixed(0) + ' KB');
