import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Per-bird animation inputs, written each frame. */
export interface BirdInstance {
  position: THREE.Vector3;
  heading: number;
  /** Nose-down tilt (pecking, diving). */
  pitch: number;
  bank: number;
  scale: number;
  color: THREE.Color;
  /** Flap phase offset (radians). */
  phase: number;
  /** 0 = gliding / still, 1 = full flapping. */
  flap: number;
  /** 0 = wings spread, 1 = folded (standing). */
  fold: number;
}

/** A small low-poly bird (~0.6 m wingspan at scale 1); wing vertices carry their span in `aWing`. */
function birdGeometry(): THREE.BufferGeometry {
  const part = (g: THREE.BufferGeometry, wing: boolean): THREE.BufferGeometry => {
    const n = (g.index ? g.toNonIndexed() : g) as THREE.BufferGeometry;
    n.deleteAttribute('uv');
    const pos = n.getAttribute('position');
    const w = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) w[i] = wing ? pos.getX(i) : 0;
    n.setAttribute('aWing', new THREE.BufferAttribute(w, 1));
    return n;
  };
  const body = new THREE.SphereGeometry(0.1, 8, 6).scale(0.8, 0.8, 1.6);
  const head = new THREE.SphereGeometry(0.065, 8, 6).translate(0, 0.05, 0.16);
  const beak = new THREE.ConeGeometry(0.02, 0.06, 5).rotateX(Math.PI / 2).translate(0, 0.045, 0.24);
  const tail = new THREE.BoxGeometry(0.1, 0.012, 0.12).translate(0, 0.01, -0.2);
  // Wings: tapered flat shapes on both sides.
  const wingShape = (side: 1 | -1): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const v = [
      0.04 * side, 0.02, 0.07, 0.34 * side, 0.02, -0.02, 0.04 * side, 0.02, -0.09,
      0.34 * side, 0.02, -0.02, 0.26 * side, 0.02, -0.1, 0.04 * side, 0.02, -0.09,
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  };
  const merged = mergeGeometries([part(body, false), part(head, false), part(beak, false), part(tail, false), part(wingShape(1), true), part(wingShape(-1), true)], false);
  if (!merged) throw new Error('bird merge failed');
  merged.computeBoundingSphere();
  return merged;
}

/**
 * All birds of one kind in one instanced mesh. Wing flapping happens in the
 * vertex shader (phase and amplitude per instance), so a sky full of birds
 * costs one draw call.
 */
export class BirdMesh {
  readonly mesh: THREE.InstancedMesh;
  private readonly time = { value: 0 };
  private readonly phase: THREE.InstancedBufferAttribute;
  private readonly flap: THREE.InstancedBufferAttribute;
  private readonly fold: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly s = new THREE.Vector3();
  private count = 0;

  constructor(capacity: number) {
    const geometry = birdGeometry();
    this.phase = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    this.flap = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    this.fold = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iPhase', this.phase);
    geometry.setAttribute('iFlap', this.flap);
    geometry.setAttribute('iFold', this.fold);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aWing;\nattribute float iPhase;\nattribute float iFlap;\nattribute float iFold;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
float span = abs(aWing);
float beat = sin(uTime * 15.0 + iPhase);
transformed.y += beat * span * 1.3 * iFlap;
transformed.x *= mix(1.0, 0.28, iFold * step(0.001, span));
transformed.y -= iFold * span * 0.12;`,
        );
    };
    material.customProgramCacheKey = () => 'bird-flap';
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin(time: number): void {
    this.time.value = time;
    this.count = 0;
  }

  add(b: BirdInstance): void {
    const i = this.count++;
    this.e.set(b.pitch, b.heading, b.bank);
    this.q.setFromEuler(this.e);
    this.s.setScalar(b.scale);
    this.m.compose(b.position, this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(i, b.color);
    this.phase.setX(i, b.phase);
    this.flap.setX(i, b.flap);
    this.fold.setX(i, b.fold);
  }

  commit(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.phase.needsUpdate = true;
    this.flap.needsUpdate = true;
    this.fold.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
