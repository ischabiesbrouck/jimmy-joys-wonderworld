import * as THREE from 'three';
import type { Random } from '../../core/Random';
import type { PoolSpec } from '../../world/city/Landmarks';

interface Duck {
  pool: PoolSpec;
  x: number;
  z: number;
  heading: number;
  targetX: number;
  targetZ: number;
  timer: number;
  size: number;
  body: THREE.Color;
  head: THREE.Color;
  phase: number;
  /** Ducklings follow their mother in a line. */
  mother: Duck | null;
}

const MAX = 40;
const MALLARD_HEAD = new THREE.Color(0x1f6a3a);
const BROWN = new THREE.Color(0x8a6a4a);
const WHITE = new THREE.Color(0xf4f2ea);
const CHICK = new THREE.Color(0xf6d65a);

/**
 * Ducks paddling on park ponds: mallards, brown ducks and white ducks
 * drifting from spot to spot, some followed by a line of yellow ducklings.
 * Three instanced meshes (body, head, beak).
 */
export class Ducks {
  readonly group = new THREE.Group();
  private readonly ducks: Duck[] = [];
  private readonly body: THREE.InstancedMesh;
  private readonly head: THREE.InstancedMesh;
  private readonly beak: THREE.InstancedMesh;
  private readonly seeded = new Set<PoolSpec>();
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor() {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const make = (g: THREE.BufferGeometry, colored: boolean, color = 0xffffff): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(g, colored ? mat : new THREE.MeshStandardMaterial({ color, roughness: 0.5 }), MAX);
      if (colored) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      return im;
    };
    this.body = make(new THREE.SphereGeometry(0.2, 12, 8).scale(1, 0.7, 1.5).translate(0, 0.06, 0), true);
    this.head = make(new THREE.SphereGeometry(0.1, 10, 8).translate(0, 0.25, 0.22), true);
    this.beak = make(new THREE.ConeGeometry(0.04, 0.12, 6).rotateX(Math.PI / 2).translate(0, 0.23, 0.36), false, 0xf29a2a);
  }

  /** Put ducks on ponds big enough for them (once per pond). */
  seed(pools: readonly PoolSpec[], rng: Random): void {
    for (const pool of pools) {
      if (pool.radius < 4 || this.seeded.has(pool)) continue;
      this.seeded.add(pool);
      const adults = rng.int(2, 4);
      for (let i = 0; i < adults && this.ducks.length < MAX; i++) {
        const kind = rng.int(0, 2);
        const mother = this.add(pool, rng, kind === 0 ? BROWN : kind === 1 ? WHITE : BROWN, kind === 0 ? MALLARD_HEAD : kind === 1 ? WHITE : BROWN, 1, null);
        if (kind === 2) for (let c = 0; c < rng.int(3, 5) && this.ducks.length < MAX; c++) this.add(pool, rng, CHICK, CHICK, 0.5, mother);
      }
    }
  }

  /** Where the ducks are (for quacks). */
  spots(): Array<{ x: number; y: number; z: number; chick: boolean }> {
    return this.ducks.map((d) => ({ x: d.x, y: d.pool.y, z: d.z, chick: d.mother !== null }));
  }

  /** Drop ducks whose pond was unloaded. */
  keep(pools: ReadonlySet<PoolSpec>): void {
    for (let i = this.ducks.length - 1; i >= 0; i--) {
      const d = this.ducks[i] as Duck;
      if (!pools.has(d.pool)) {
        this.seeded.delete(d.pool);
        this.ducks.splice(i, 1);
      }
    }
  }

  update(dt: number, time: number, rng: Random): void {
    const n = this.ducks.length;
    this.ducks.forEach((d, i) => {
      if (d.mother) {
        // Follow in line behind mum.
        const lead = this.ducks[i - 1] && this.ducks[i - 1]!.pool === d.pool ? this.ducks[i - 1]! : d.mother;
        d.targetX = lead.x - Math.sin(lead.heading) * 0.45;
        d.targetZ = lead.z - Math.cos(lead.heading) * 0.45;
      } else {
        d.timer -= dt;
        if (d.timer <= 0) {
          d.timer = rng.range(3, 8);
          const a = rng.range(0, Math.PI * 2);
          const r = Math.sqrt(rng.next()) * (d.pool.radius - 0.9);
          d.targetX = d.pool.x + Math.cos(a) * r;
          d.targetZ = d.pool.z + Math.sin(a) * r;
        }
      }
      const dx = d.targetX - d.x;
      const dz = d.targetZ - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const speed = Math.min(d.mother ? 0.9 : 0.45, dist);
        d.x += (dx / dist) * speed * dt;
        d.z += (dz / dist) * speed * dt;
        const want = Math.atan2(dx, dz);
        d.heading += Math.atan2(Math.sin(want - d.heading), Math.cos(want - d.heading)) * Math.min(1, dt * 3);
      }
      const bob = Math.sin(time * 2 + d.phase) * 0.012;
      this.q.setFromAxisAngle(this.up, d.heading);
      this.s.setScalar(d.size);
      this.m.compose(new THREE.Vector3(d.x, d.pool.y + bob, d.z), this.q, this.s);
      // Now and then a duck dips its head under.
      const dip = Math.max(0, Math.sin(time * 0.7 + d.phase * 3)) > 0.97 ? -0.12 : 0;
      this.t.makeTranslation(0, dip, 0).premultiply(this.m);
      this.body.setMatrixAt(i, this.m);
      this.body.setColorAt(i, d.body);
      this.head.setMatrixAt(i, this.t);
      this.head.setColorAt(i, d.head);
      this.beak.setMatrixAt(i, this.t);
    });
    for (const im of [this.body, this.head, this.beak]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const im of [this.body, this.head, this.beak]) {
      im.geometry.dispose();
      (im.material as THREE.Material).dispose();
    }
    this.group.removeFromParent();
  }

  private add(pool: PoolSpec, rng: Random, body: THREE.Color, head: THREE.Color, size: number, mother: Duck | null): Duck {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, pool.radius - 1);
    const duck: Duck = {
      pool, x: pool.x + Math.cos(a) * r, z: pool.z + Math.sin(a) * r, heading: rng.range(0, 6),
      targetX: pool.x, targetZ: pool.z, timer: 0, size, body, head, phase: rng.range(0, 6), mother,
    };
    this.ducks.push(duck);
    return duck;
  }
}
