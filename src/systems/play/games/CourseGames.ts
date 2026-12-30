import * as THREE from 'three';
import { PISTE } from '../../../config/alps';
import { FIELD, PARKOUR, RINGS } from '../../../config/minigames';
import type { InputSnapshot } from '../../../core/Input';
import type { Vehicle } from '../../../entities/vehicles/Vehicle';
import { G } from '../../../world/city/LandmarkKit';
import { type Cell, Beam, clock } from '../PlayCard';
import { type Gate, GateRun, type Kit, type SmallGame, mesh, paint } from './Kit';

const ORANGE = 0xd96a2b;

/** Up the climbing course as fast as you can. Fall off, and you go on from the last flag. */
export class Parkour implements SmallGame {
  result: number | null = null;
  private time = 0;
  private from = 0;
  private falls = 0;
  private readonly kit: Kit;
  private readonly beam: Beam;
  private readonly flags = PARKOUR.map((p, i) => (p.flag ? i : -1)).filter((i) => i >= 0);

  constructor(kit: Kit) {
    this.kit = kit;
    this.beam = new Beam(kit.group, 6, 0.5);
    this.back();
    this.point();
  }

  /** On the last flag you reached. */
  private back(): void {
    const p = PARKOUR[this.flags[this.from]!]!;
    const n = PARKOUR[this.flags[this.from]! + 1] ?? p;
    this.kit.put(p.x, G + p.y, p.z, Math.atan2(n.x - p.x, n.z - p.z));
  }

  private point(): void {
    const p = PARKOUR[this.flags[this.from + 1]!];
    if (p) this.beam.show(p.x, G + p.y, p.z);
  }

  update(dt: number): void {
    this.time += dt;
    this.beam.update(dt);
    const p = this.kit.player.renderPosition;
    const feet = p.y - 0.7 - G;
    const goal = PARKOUR[this.flags[this.from + 1]!]!;
    if (Math.abs(p.x - goal.x) < goal.w / 2 + 0.2 && Math.abs(p.z - goal.z) < goal.d / 2 + 0.2 && feet > goal.y - 0.25 && feet < goal.y + 0.6) {
      this.from++;
      if (this.from === this.flags.length - 1) {
        this.result = this.time;
        return;
      }
      this.kit.sound('good');
      this.point();
      return;
    }
    if (feet < 0.3) {
      this.falls++;
      this.kit.sound('bad');
      this.back();
    }
  }

  cells(): Cell[] {
    return [[this.kit.t('playTime'), clock(this.time, true)], [this.kit.t('parkourFlags'), `${this.from} / ${this.flags.length - 1}`], [this.kit.t('parkourFalls'), String(this.falls)]];
  }

  away(): boolean {
    return Math.hypot(this.kit.player.renderPosition.x - 628, this.kit.player.renderPosition.z - 1010) > 75;
  }

  end(): void {
    this.beam.dispose();
  }
}

const RING_R = 3.1;

/** Through the rings with the jetpack, one after the other; every ring fills up the tank a bit. */
export class RingFlight implements SmallGame {
  result: number | null = null;
  private time = 0;
  private next = 0;
  private readonly kit: Kit;
  private readonly rings: THREE.Mesh[] = [];
  private readonly normals: THREE.Vector3[] = [];
  private readonly had: boolean;
  private readonly before = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(kit: Kit) {
    this.kit = kit;
    const at = RINGS.map(([x, y, z]) => new THREE.Vector3(x, G + y, z));
    at.forEach((p, i) => {
      const a = at[i - 1] ?? new THREE.Vector3(FIELD.pad.x, G + 2, FIELD.pad.z);
      const n = (at[i + 1] ?? p).clone().sub(a);
      n.y *= 0.4;
      n.normalize();
      const ring = mesh(kit.group, new THREE.TorusGeometry(RING_R, 0.16, 12, 52), paint(0xe8e6e0, { roughness: 0.4 }), p.x, p.y, p.z);
      ring.lookAt(p.clone().add(n));
      this.rings.push(ring);
      this.normals.push(n);
    });
    this.had = kit.player.jetpack.equipped;
    if (!this.had) kit.player.jetpack.toggle();
    kit.player.jetpack.fuel = 1;
    const first = at[0]!;
    kit.put(FIELD.pad.x, G + 0.14, FIELD.pad.z, Math.atan2(first.x - FIELD.pad.x, first.z - FIELD.pad.z));
    this.before.copy(kit.player.renderPosition);
    this.light();
  }

  /** The next ring is orange, the one after that a paler shade, the ones behind you are gone. */
  private light(): void {
    this.rings.forEach((r, i) => {
      r.visible = i >= this.next;
      const m = r.material as THREE.MeshStandardMaterial;
      m.color.setHex(i === this.next ? ORANGE : i === this.next + 1 ? 0xe6c39a : 0xe8e6e0);
      m.emissive.setHex(i === this.next ? 0x7a2f08 : 0x000000);
    });
  }

  update(dt: number): void {
    this.time += dt;
    const { player } = this.kit;
    if (!player.jetpack.equipped) player.jetpack.toggle();
    const p = player.renderPosition;
    const ring = this.rings[this.next]!;
    const n = this.normals[this.next]!;
    const [a, b] = [this.v.copy(this.before).sub(ring.position).dot(n), this.v.copy(p).sub(ring.position).dot(n)];
    // (Either way through is fine.)
    if (a * b <= 0 && this.v.copy(p).sub(ring.position).length() < RING_R + 0.5) {
      this.next++;
      player.jetpack.fuel = Math.min(1, player.jetpack.fuel + 0.45);
      if (this.next === this.rings.length) {
        this.result = this.time;
        return;
      }
      this.kit.sound('good');
      this.light();
    }
    this.before.copy(p);
    ring.scale.setScalar(1 + Math.sin(this.time * 4) * 0.02);
  }

  cells(): Cell[] {
    return [[this.kit.t('playTime'), clock(this.time, true)], [this.kit.t('playRings'), `${this.next} / ${this.rings.length}`]];
  }

  away(): boolean {
    const p = this.kit.player.renderPosition;
    return Math.hypot(p.x - 630, p.z - 945) > 230 || this.time > 240;
  }

  end(): void {
    const { jetpack } = this.kit.player;
    if (!this.had && jetpack.equipped) jetpack.toggle();
  }
}

/** Down the paddock between the cones and back again. A cone over costs a second, a gate missed three. */
export class ConeSlalom implements SmallGame {
  result: number | null = null;
  private time = 0;
  private extra = 0;
  private readonly kit: Kit;
  private readonly car: Vehicle;
  private readonly gates: Gate[] = [];
  private readonly run: GateRun;
  private readonly over = new Map<THREE.Object3D, { t: number; dx: number; dz: number }>();
  private readonly beam: Beam;

  constructor(kit: Kit) {
    this.kit = kit;
    const body = paint(ORANGE);
    const band = paint(0xf2f2ee);
    const cone = (x: number, z: number): THREE.Object3D => {
      const o = new THREE.Group();
      mesh(o, new THREE.CylinderGeometry(0.06, 0.24, 0.75, 18), body, 0, 0.41, 0);
      mesh(o, new THREE.CylinderGeometry(0.128, 0.176, 0.19, 18), band, 0, 0.42, 0);
      mesh(o, new THREE.BoxGeometry(0.56, 0.05, 0.56), body, 0, 0.03, 0);
      o.position.set(x, G + 0.04, z);
      kit.group.add(o);
      return o;
    };
    const gate = (x: number, z: number, dx: number, dz: number): void => {
      const half = 2.5;
      this.gates.push({ x, y: G, z, dx, dz, half, posts: [cone(x - dz * half, z + dx * half), cone(x + dz * half, z - dx * half)] });
    };
    for (let k = 0; k < 7; k++) gate(346 + k * 21, k % 2 ? 940 : 931, 1, 0);
    gate(492, 936, 0, 1);
    for (let k = 0; k < 5; k++) gate(458 - k * 28, k % 2 ? 931 : 942, -1, 0);
    this.run = new GateRun(this.gates);
    this.beam = new Beam(kit.group, 5, 1);
    kit.player.halt();
    this.car = kit.vehicles.loan('hatchback', 0xe0a72c, new THREE.Vector3(326, G + 0.1, 931), Math.PI / 2, { maxSpeed: 20, turnRate: 1.9, accel: 11 });
    kit.vehicles.takeSeat(this.car);
    kit.cameraRig.setTarget(this.car, true);
    this.show();
  }

  private show(): void {
    this.gates.forEach((g, i) => {
      for (const p of g.posts) p.visible = i >= this.run.next - 1 && i <= this.run.next + 3;
    });
    const g = this.gates[this.run.next];
    if (g) this.beam.show(g.x, G, g.z);
    else this.beam.hide();
  }

  update(dt: number): void {
    this.time += dt;
    this.beam.update(dt);
    const p = this.car.renderPosition;
    const f = this.car.forward();
    this.gates.forEach((g, i) => {
      if (Math.abs(i - this.run.next) > 1) return;
      for (const o of g.posts) {
        if (this.over.has(o) || !o.visible) continue;
        const [dx, dz] = [o.position.x - p.x, o.position.z - p.z];
        if (Math.abs(dx * f.x + dz * f.z) > 2.15 || Math.abs(dx * f.z - dz * f.x) > 1.05) continue;
        this.over.set(o, { t: 0, dx: f.x, dz: f.z });
        this.extra += 1;
        this.kit.sound('bad');
        this.kit.shout(this.kit.t('conesHit'));
      }
    });
    for (const [o, q] of this.over) {
      q.t = Math.min(1, q.t + dt * 3);
      o.position.x += q.dx * dt * 5 * (1 - q.t);
      o.position.z += q.dz * dt * 5 * (1 - q.t);
      o.rotation.set(q.dz * q.t * 1.45, 0, -q.dx * q.t * 1.45);
    }
    const passed = this.run.step(p.x, p.z);
    if (!passed) return;
    if (passed === 'past') {
      this.extra += 3;
      this.kit.sound('bad');
      this.kit.shout(this.kit.t('conesMissed'));
    } else this.kit.sound('good');
    this.show();
    if (this.run.done) this.result = this.time + this.extra;
  }

  cells(): Cell[] {
    const c: Cell[] = [[this.kit.t('playTime'), clock(this.time, true)], [this.kit.t('playGates'), `${this.run.next} / ${this.gates.length}`]];
    if (this.extra) c.push([this.kit.t('playExtra'), `+${this.extra}`, true]);
    return c;
  }

  away(): boolean {
    const p = this.kit.player.renderPosition;
    return this.kit.player.driving !== this.car || Math.abs(p.x - 410) > 150 || Math.abs(p.z - 938) > 60;
  }

  end(): void {
    const { kit } = this;
    const mine = kit.player.driving === this.car;
    this.beam.dispose();
    kit.vehicles.giveUp(this.car);
    if (!mine) return;
    kit.player.halt();
    kit.put(398, G + 0.05, 955, 0.4);
    kit.cameraRig.setTarget(kit.player, true);
  }
}

/** Down the mountain on the sledge, between the flags. Every gate you miss costs three seconds. */
export class SledSlalom implements SmallGame {
  readonly atOnce = true;
  result: number | null = null;
  private time = 0;
  private readonly kit: Kit;
  private readonly gates: Gate[] = [];
  private readonly run: GateRun;
  private off = 0;

  constructor(kit: Kit) {
    this.kit = kit;
    const red = paint(0xc4342c, { side: THREE.DoubleSide });
    const blue = paint(0x2c62a8, { side: THREE.DoubleSide });
    // Along the run, a gate every 33 metres, now left, now right.
    let [walked, due] = [0, 42];
    for (let i = 0; i + 1 < PISTE.length; i++) {
      const [[ax, az], [bx, bz]] = [PISTE[i]!, PISTE[i + 1]!];
      const len = Math.hypot(bx - ax, bz - az);
      const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
      while (due <= walked + len) {
        const k = this.gates.length;
        const s = due - walked;
        const shift = k % 2 ? 3.6 : -3.6;
        const [x, z] = [ax + dx * s - dz * shift, az + dz * s + dx * shift];
        const half = 3;
        const posts = [-1, 1].map((q) => {
          const [px, pz] = [x - dz * half * q, z + dx * half * q];
          const o = new THREE.Group();
          mesh(o, new THREE.CylinderGeometry(0.05, 0.05, 2.9, 8), k % 2 ? blue : red, 0, 1.35, 0);
          mesh(o, new THREE.PlaneGeometry(1.1, 0.8), k % 2 ? blue : red, -q * 0.55, 2.4, 0);
          o.position.set(px, kit.world.heightAt(px, pz), pz);
          o.rotation.y = Math.atan2(-dx, -dz);
          kit.group.add(o);
          return o;
        });
        this.gates.push({ x, y: 0, z, dx, dz, half, posts });
        due += 33;
      }
      walked += len;
    }
    this.run = new GateRun(this.gates);
    const [x, z] = PISTE[0]!;
    kit.put(x, kit.world.heightAt(x, z), z, Math.atan2(PISTE[1]![0] - x, PISTE[1]![1] - z));
    kit.alps.toStart();
  }

  update(dt: number): void {
    this.time += dt;
    const p = this.kit.player.renderPosition;
    this.off = this.kit.player.sled.on ? 0 : this.off + dt;
    const passed = this.run.step(p.x, p.z);
    if (passed === 'through') this.kit.sound('good');
    if (passed === 'past') {
      this.kit.sound('bad');
      this.kit.shout(this.kit.t('conesMissed'));
    }
    if (passed) for (const o of this.gates[this.run.next - 1]!.posts) o.visible = false;
    if (this.run.done) this.result = this.time + this.run.missed * 3;
  }

  cells(): Cell[] {
    const c: Cell[] = [[this.kit.t('playTime'), clock(this.time, true)], [this.kit.t('playGates'), `${this.run.next} / ${this.gates.length}`]];
    if (this.run.missed) c.push([this.kit.t('playExtra'), `+${this.run.missed * 3}`, true]);
    return c;
  }

  hold(input: InputSnapshot): void {
    // (E would take you off the sledge; stopping is what it does during the game.)
    if (this.kit.player.sled.on) input.sledPressed = false;
  }

  away(): boolean {
    const g = this.gates[Math.min(this.run.next, this.gates.length - 1)]!;
    const p = this.kit.player.renderPosition;
    return this.off > 6 || Math.hypot(p.x - g.x, p.z - g.z) > 110 || this.time > 240;
  }

  end(): void {
    this.kit.player.setSledding(false);
  }
}
