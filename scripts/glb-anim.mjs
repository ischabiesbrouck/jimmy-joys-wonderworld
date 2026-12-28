// Minimal GLB skeleton-animation reader: node rest TRS, animation channels, and a pose evaluator.
import fs from 'node:fs';
import * as THREE from 'three';

export { THREE };

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function loadGlb(file) {
  const buf = fs.readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart);
  const read = (i) => {
    const a = gltf.accessors[i];
    const v = gltf.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type];
    const off = (v.byteOffset || 0) + (a.byteOffset || 0);
    const stride = v.byteStride || n * 4;
    const out = new Float32Array(a.count * n);
    if (a.componentType !== 5126) throw new Error('only float accessors supported');
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = bin.readFloatLE(off + k * stride + c * 4);
    return { data: out, n, count: a.count };
  };
  const nodes = gltf.nodes.map((n, i) => ({
    i,
    name: n.name,
    t: new THREE.Vector3(...(n.translation || [0, 0, 0])),
    r: new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])),
    s: new THREE.Vector3(...(n.scale || [1, 1, 1])),
    parent: -1,
  }));
  gltf.nodes.forEach((n, i) => (n.children || []).forEach((c) => (nodes[c].parent = i)));
  const byName = Object.fromEntries(nodes.map((n) => [n.name, n]));
  const anims = {};
  for (const a of gltf.animations || []) {
    let dur = 0;
    const channels = a.channels.map((ch) => {
      const s = a.samplers[ch.sampler];
      const input = read(s.input);
      const output = read(s.output);
      dur = Math.max(dur, input.data[input.count - 1]);
      return { node: ch.target.node, path: ch.target.path, times: input.data, values: output.data, n: output.n, interp: s.interpolation || 'LINEAR' };
    });
    anims[a.name] = { name: a.name, dur, channels };
  }
  return { nodes, byName, anims };
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/** Local TRS of every node at time t of an animation (rest pose for nodes it doesn't drive). */
export function poseAt(model, anim, t) {
  const local = model.nodes.map((n) => ({ t: n.t.clone(), r: n.r.clone(), s: n.s.clone() }));
  if (anim) {
    for (const ch of anim.channels) {
      const { times, values, n } = ch;
      let k = 0;
      while (k < times.length - 2 && times[k + 1] < t) k++;
      const t0 = times[k];
      const t1 = times[Math.min(k + 1, times.length - 1)];
      const u = ch.interp === 'STEP' || t1 <= t0 ? 0 : THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1);
      const i0 = k * n;
      const i1 = Math.min(k + 1, times.length - 1) * n;
      const dst = local[ch.node];
      if (ch.path === 'rotation') {
        qa.fromArray(values, i0);
        qb.fromArray(values, i1);
        dst.r.copy(qa).slerp(qb, u);
      } else if (ch.path === 'translation') {
        dst.t.set(values[i0] + (values[i1] - values[i0]) * u, values[i0 + 1] + (values[i1 + 1] - values[i0 + 1]) * u, values[i0 + 2] + (values[i1 + 2] - values[i0 + 2]) * u);
      } else if (ch.path === 'scale') {
        dst.s.set(values[i0] + (values[i1] - values[i0]) * u, values[i0 + 1] + (values[i1 + 1] - values[i0 + 1]) * u, values[i0 + 2] + (values[i1 + 2] - values[i0 + 2]) * u);
      }
    }
  }
  // World matrices.
  const world = new Array(model.nodes.length);
  const done = new Array(model.nodes.length).fill(false);
  const calc = (i) => {
    if (done[i]) return world[i];
    const l = local[i];
    const m = new THREE.Matrix4().compose(l.t, l.r, l.s);
    const p = model.nodes[i].parent;
    world[i] = p >= 0 ? calc(p).clone().multiply(m) : m;
    done[i] = true;
    return world[i];
  };
  model.nodes.forEach((_, i) => calc(i));
  return world.map((m) => {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    m.decompose(p, q, s);
    return { p, q };
  });
}
