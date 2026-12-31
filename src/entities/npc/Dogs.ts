import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dampAngle, dampFactor } from '../../core/MathUtils';
import type { Random } from '../../core/Random';
import type { Pedestrian } from './Pedestrian';

interface Dog {
  /** On the leash with someone, or (null) off on its own towards `goal`. */
  owner: Pedestrian | null;
  goal: { x: number; z: number };
  run: number;
  pos: THREE.Vector3;
  heading: number;
  speed: number;
  phase: number;
  scale: number;
  color: THREE.Color;
  /** Sniffing spot while the owner stands still. */
  sniffX: number;
  sniffZ: number;
  sniffTimer: number;
  wag: number;
}

/** A dog that got loose: whoever let it out says where it runs. */
export type StrayDog = Pick<Dog, 'owner' | 'goal' | 'run' | 'pos' | 'scale'>;

const MAX_DOGS = 10;
const LEASH = 1.7;
const COATS = [0xc8a070, 0x3a2c22, 0xf4efe6, 0x8a5a36, 0x1e1e1e, 0xd9b27a];

function part(g: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  const n = (g.index ? g.toNonIndexed() : g) as THREE.BufferGeometry;
  n.deleteAttribute('uv');
  return n.translate(x, y, z);
}

/** Body + head + ears + snout (legs and tail animate separately). Origin at the feet, facing +Z. */
function dogBody(): THREE.BufferGeometry {
  const g = mergeGeometries([
    part(new THREE.CapsuleGeometry(0.13, 0.36, 4, 10).rotateX(Math.PI / 2), 0, 0.36, 0),
    part(new THREE.SphereGeometry(0.12, 12, 10), 0, 0.5, 0.3),
    part(new THREE.CapsuleGeometry(0.055, 0.08, 3, 8).rotateX(Math.PI / 2), 0, 0.47, 0.42),
    part(new THREE.SphereGeometry(0.03, 6, 5), 0, 0.48, 0.5),
    part(new THREE.CapsuleGeometry(0.035, 0.08, 3, 6).rotateZ(0.5), 0.08, 0.58, 0.27),
    part(new THREE.CapsuleGeometry(0.035, 0.08, 3, 6).rotateZ(-0.5), -0.08, 0.58, 0.27),
  ], false);
  if (!g) throw new Error('dog merge failed');
  return g;
}

/**
 * Dogs out for a walk: each trots beside its owner on a leash, sniffs
 * around when the owner stops, and wags its tail. Four instanced meshes
 * (body, front legs, back legs, tail) plus one line set for the leashes.
 */
export class Dogs {
  readonly group = new THREE.Group();
  private readonly dogs: Dog[] = [];
  private readonly body: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  private readonly tail: THREE.InstancedMesh;
  private readonly leashes: THREE.LineSegments;
  private readonly leashPos = new Float32Array(MAX_DOGS * 6);
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly e = new THREE.Euler();

  constructor() {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const mesh = (g: THREE.BufferGeometry, count: number): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(g, material, count);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      im.castShadow = true;
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      return im;
    };
    this.body = mesh(dogBody(), MAX_DOGS);
    this.legs = mesh(new THREE.CapsuleGeometry(0.035, 0.18, 3, 6).translate(0, -0.12, 0), MAX_DOGS * 4);
    this.tail = mesh(new THREE.CapsuleGeometry(0.025, 0.16, 3, 6).translate(0, 0.1, 0), MAX_DOGS);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.leashPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.leashes = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xd83a3a }));
    this.leashes.frustumCulled = false;
    this.group.add(this.leashes);
  }

  get count(): number {
    return this.dogs.length;
  }

  /** Give an adult a dog (if there is room). */
  adopt(owner: Pedestrian, rng: Random): void {
    if (this.dogs.length >= MAX_DOGS || owner.dog) return;
    owner.dog = true;
    this.make(owner, owner.pos.clone().add(new THREE.Vector3(0.8, 0, -0.4)), owner.heading, rng);
  }

  /** A dog without a leash. */
  stray(x: number, y: number, z: number, rng: Random): StrayDog {
    return this.make(null, new THREE.Vector3(x, y, z), 0, rng);
  }

  letGo(dog: StrayDog): void {
    const i = this.dogs.indexOf(dog as Dog);
    if (i >= 0) this.dogs.splice(i, 1);
  }

  private make(owner: Pedestrian | null, pos: THREE.Vector3, heading: number, rng: Random): Dog {
    const dog: Dog = {
      owner, pos, heading, speed: 0, phase: 0, goal: { x: pos.x, z: pos.z }, run: 4,
      scale: rng.range(0.75, 1.3), color: new THREE.Color(rng.pick(COATS)), sniffX: 0, sniffZ: 0, sniffTimer: 0, wag: rng.range(0, 6),
    };
    this.dogs.push(dog);
    return dog;
  }

  update(dt: number, groundY: (x: number, z: number) => number, rng: Random): void {
    for (let i = this.dogs.length - 1; i >= 0; i--) if ((this.dogs[i] as Dog).owner?.gone) this.dogs.splice(i, 1);
    const n = this.dogs.length;
    this.dogs.forEach((d, i) => this.step(d, i, dt, groundY, rng));
    this.body.count = this.tail.count = n;
    this.legs.count = n * 4;
    for (const im of [this.body, this.legs, this.tail]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    this.leashes.geometry.setDrawRange(0, n * 2);
    (this.leashes.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** A random dog (for the occasional woof). */
  randomDog(): { x: number; y: number; z: number; size: number } | null {
    const d = this.dogs[Math.floor(Math.random() * this.dogs.length)];
    return d ? { x: d.pos.x, y: d.pos.y + 0.5, z: d.pos.z, size: d.scale } : null;
  }

  forget(owner: Pedestrian): void {
    const i = this.dogs.findIndex((d) => d.owner === owner);
    if (i >= 0) this.dogs.splice(i, 1);
  }

  dispose(): void {
    for (const im of [this.body, this.legs, this.tail]) im.geometry.dispose();
    (this.body.material as THREE.Material).dispose();
    this.leashes.geometry.dispose();
    (this.leashes.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }

  private step(d: Dog, i: number, dt: number, groundY: (x: number, z: number) => number, rng: Random): void {
    const o = d.owner;
    const moving = o ? o.pose.stride > 0.2 : Math.hypot(d.goal.x - d.pos.x, d.goal.z - d.pos.z) > 0.3;
    // Walk at heel (to the owner's right, a little ahead); sniff about when they stop.
    let tx: number;
    let tz: number;
    if (!o) {
      tx = d.goal.x;
      tz = d.goal.z;
    } else if (moving) {
      tx = o.pos.x + Math.sin(o.heading) * 0.5 - Math.cos(o.heading) * 0.75;
      tz = o.pos.z + Math.cos(o.heading) * 0.5 + Math.sin(o.heading) * 0.75;
    } else {
      d.sniffTimer -= dt;
      if (d.sniffTimer <= 0) {
        const a = rng.range(0, Math.PI * 2);
        d.sniffX = o.pos.x + Math.sin(a) * rng.range(0.6, LEASH - 0.2);
        d.sniffZ = o.pos.z + Math.cos(a) * rng.range(0.6, LEASH - 0.2);
        d.sniffTimer = rng.range(1.5, 4);
      }
      tx = d.sniffX;
      tz = d.sniffZ;
    }
    const dx = tx - d.pos.x;
    const dz = tz - d.pos.z;
    const dist = Math.hypot(dx, dz);
    const want = dist < 0.15 ? 0 : Math.min(o ? 4 : d.run, dist * 3);
    d.speed += (want - d.speed) * dampFactor(6, dt);
    if (dist > 0.01) {
      const step = Math.min(dist, d.speed * dt);
      d.pos.x += (dx / dist) * step;
      d.pos.z += (dz / dist) * step;
      if (d.speed > 0.2) d.heading = dampAngle(d.heading, Math.atan2(dx, dz), 8, dt);
    }
    // Never further than the leash allows.
    if (o) {
      const lx = d.pos.x - o.pos.x;
      const lz = d.pos.z - o.pos.z;
      const l = Math.hypot(lx, lz);
      if (l > LEASH) {
        d.pos.x = o.pos.x + (lx / l) * LEASH;
        d.pos.z = o.pos.z + (lz / l) * LEASH;
      }
    }
    d.pos.y += (groundY(d.pos.x, d.pos.z) - d.pos.y) * dampFactor(12, dt);
    d.phase += dt * d.speed * 9;
    d.wag += dt * (moving ? 10 : 16);

    const s = d.scale;
    const bob = Math.abs(Math.sin(d.phase)) * 0.025 * Math.min(1, d.speed);
    const sniff = moving ? 0 : 0.12;
    this.e.set(sniff, d.heading, 0, 'YXZ');
    this.m.makeRotationFromEuler(this.e).scale(new THREE.Vector3(s, s, s)).setPosition(d.pos.x, d.pos.y + bob, d.pos.z);
    this.body.setMatrixAt(i, this.m);
    this.body.setColorAt(i, d.color);
    const swing = Math.sin(d.phase) * 0.6 * Math.min(1, d.speed);
    [[0.08, 0.2, swing], [-0.08, 0.2, -swing], [0.08, -0.2, -swing], [-0.08, -0.2, swing]].forEach(([lx2, lz2, a], k) => {
      this.t.makeTranslation(lx2 as number, 0.3, lz2 as number).multiply(new THREE.Matrix4().makeRotationX(a as number));
      this.legs.setMatrixAt(i * 4 + k, this.m.clone().multiply(this.t));
      this.legs.setColorAt(i * 4 + k, d.color);
    });
    this.t.makeTranslation(0, 0.42, -0.3).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.7, 0, Math.sin(d.wag) * 0.6)));
    this.tail.setMatrixAt(i, this.m.clone().multiply(this.t));
    this.tail.setColorAt(i, d.color);

    // Leash: owner's hand to the dog's collar.
    const p = this.leashPos;
    if (!o) {
      for (let k = 0; k < 6; k++) p[i * 6 + k] = [d.pos.x, d.pos.y + 0.3, d.pos.z][k % 3]!;
      return;
    }
    const hand = o.look.scale;
    p[i * 6] = o.pos.x - Math.cos(o.heading) * 0.3 * hand;
    p[i * 6 + 1] = o.pos.y + 0.85 * hand;
    p[i * 6 + 2] = o.pos.z + Math.sin(o.heading) * 0.3 * hand;
    p[i * 6 + 3] = d.pos.x + Math.sin(d.heading) * 0.25 * s;
    p[i * 6 + 4] = d.pos.y + 0.45 * s;
    p[i * 6 + 5] = d.pos.z + Math.cos(d.heading) * 0.25 * s;
  }
}
