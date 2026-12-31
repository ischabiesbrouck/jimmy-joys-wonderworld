import * as THREE from 'three';

const COUNT = 140;
const COLORS = [0xd8322a, 0xf2c230, 0x2f6fd6, 0x2f8f5b, 0xff7eb6, 0xffffff];

/** Paper confetti: thrown up, it flutters down and lies there for a moment. */
export class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private readonly pos = Array.from({ length: COUNT }, () => new THREE.Vector3());
  private readonly vel = Array.from({ length: COUNT }, () => new THREE.Vector3());
  private readonly life = new Float32Array(COUNT);
  private readonly floor = new Float32Array(COUNT);
  private next = 0;
  private alive = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.055, 0.085), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const c = new THREE.Color();
    for (let i = 0; i < COUNT; i++) this.mesh.setColorAt(i, c.setHex(COLORS[i % COLORS.length]!));
  }

  /** A handful thrown up from here. */
  toss(x: number, y: number, z: number, floor: number, count = 24): void {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % COUNT;
      this.pos[i]!.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.7;
      this.vel[i]!.set(Math.sin(a) * r, 2.4 + Math.random() * 2, Math.cos(a) * r);
      this.life[i] = 5 + Math.random() * 3;
      this.floor[i] = floor + 0.012 + Math.random() * 0.01;
    }
    this.alive = this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.alive) return;
    this.alive = false;
    for (let i = 0; i < COUNT; i++) {
      const life = (this.life[i] = Math.max(0, this.life[i]! - dt));
      const p = this.pos[i]!;
      const v = this.vel[i]!;
      if (life > 0) {
        this.alive = true;
        if (p.y > this.floor[i]!) {
          // Paper soon falls at its own slow speed, swaying.
          v.x *= 1 - dt * 1.6;
          v.z *= 1 - dt * 1.6;
          v.y = Math.max(v.y - 9 * dt, -0.95);
          p.addScaledVector(v, dt);
          p.x += Math.sin(life * 5 + i) * 0.5 * dt;
          p.y = Math.max(p.y, this.floor[i]!);
        }
      }
      const down = p.y <= this.floor[i]!;
      this.e.set(down ? -Math.PI / 2 : life * 7 + i, i * 1.3 + (down ? 0 : life * 3), 0, 'YXZ');
      this.m.compose(p, this.q.setFromEuler(this.e), this.s.setScalar(Math.min(1, life * 1.5)));
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.alive;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
