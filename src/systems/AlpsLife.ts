import * as THREE from 'three';
import { ALPS, CABLE, PISTE } from '../config/alps';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { Player } from '../entities/Player';
import { BELFRY, ROPE_GAP, type Rope, chapelSpot, chapelYaw, ropeAt, ropeLine } from '../world/city/Alps';
import type { WorldGenerator } from '../world/WorldGenerator';

/** m/s along the rope, and how long the doors stay open. */
const SPEED = 8.5;
const HURRY = 26;
const STOP_S = 7;
/** Floor of the cabin below the rope. */
const DROP = 5.15;
const NEAR = 1400;

interface Cabin {
  root: THREE.Group;
  /** Metres from the valley, and which way it's going. */
  u: number;
  up: boolean;
  side: 1 | -1;
}

/**
 * What moves in the high mountains: the two cabins of the cable car (one
 * goes up while the other comes down; step in at a station and sit), the bell
 * in the chapel tower, and the start of the sledge run.
 */
export class AlpsLife implements GameSystem {
  /** Does the bell hang in the tower? (In the story it doesn't, for a while.) */
  bellHangs = true;
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly group = new THREE.Group();
  private readonly rope: Rope;
  private readonly cabins: Cabin[];
  private readonly yaw = Math.atan2(CABLE.top.x - CABLE.valley.x, CABLE.top.z - CABLE.valley.z);
  private readonly stations: Array<{ x: number; y: number; z: number; turn: number; top: boolean }>;
  private readonly bell: THREE.Group;
  private swing = 0;
  private strike = 0;
  private wait = STOP_S;
  private time = 0;
  private aboard: { cabin: Cabin; target: { renderPosition: THREE.Vector3; velocity: THREE.Vector3; facing: number; collider: Player['collider']; cameraDistance: number; cameraHeight: number; cameraFollowFast: boolean } } | null = null;
  private shown: string | null = null;
  private readonly at = new THREE.Vector3();
  private readonly tilt = new THREE.Euler();
  private readonly guest = { at: new THREE.Vector3(), turn: new THREE.Quaternion() };
  private readonly guestTilt = new THREE.Euler();

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig) {
    this.engine = engine;
    this.player = player;
    this.cameraRig = cameraRig;
    const height = (x: number, z: number): number => world.heightAt(x, z);
    this.rope = ropeLine(height);
    this.group.name = 'AlpsLife';
    this.cabins = ([1, -1] as const).map((side, k) => ({ root: this.cabin(k ? 0x2c62a8 : 0xc4342c), u: k ? this.rope.length : 0, up: k === 0, side }));
    for (const c of this.cabins) this.group.add(c.root);
    this.stations = [
      { ...CABLE.valley, y: height(CABLE.valley.x, CABLE.valley.z) + 0.12, turn: this.yaw, top: false },
      { ...CABLE.top, y: height(CABLE.top.x, CABLE.top.z) + 0.12, turn: this.yaw + Math.PI, top: true },
    ];
    this.bell = makeBell(engine);
    const b = chapelSpot(BELFRY.x, BELFRY.y + 1.15, BELFRY.z);
    this.bell.position.set(b.x, b.y, b.z);
    this.bell.rotation.y = chapelYaw;
    this.group.add(this.bell);
    engine.scene.add(this.group);
  }

  /** Let the bell ring for a while (s). */
  ring(seconds: number): void {
    this.swing = Math.max(this.swing, seconds);
  }

  /** The bench across from you, while you're in a cabin. */
  across(): { at: THREE.Vector3; turn: THREE.Quaternion } | null {
    const a = this.aboard;
    if (!a) return null;
    const forward = a.cabin.up ? 1 : -1;
    const { root } = a.cabin;
    this.guest.at.set(0.35, 0.42, 1.05 * forward).applyEuler(root.rotation).add(root.position);
    this.guest.turn.setFromEuler(this.guestTilt.set(0, this.yaw + (forward > 0 ? Math.PI : 0), 0));
    return this.guest;
  }

  get riding(): boolean {
    return this.aboard !== null;
  }

  update(dt: number): void {
    const p = this.player.renderPosition;
    const near = p.z < ALPS.village.z + NEAR && Math.abs(p.x) < NEAR && !this.player.indoors;
    this.group.visible = near;
    if (!near) {
      this.prompt(null);
      return;
    }
    if (dt <= 0) return;
    this.time += dt;
    this.move(dt, p);
    this.ringing(dt);
    if (this.aboard) this.sit(dt);
    else this.offer(p);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }

  private move(dt: number, p: THREE.Vector3): void {
    const { length } = this.rope;
    if (this.wait > 0) this.wait -= dt;
    else {
      // Nobody likes waiting: when you stand at a station and both cabins are on their way, they come quicker.
      const eager = !this.aboard && this.stations.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < 14 && Math.abs(p.y - s.y) < 6);
      let there = false;
      for (const c of this.cabins) {
        const left = c.up ? length - c.u : c.u;
        const from = c.up ? c.u : length - c.u;
        const v = Math.max(0.5, Math.min(eager ? HURRY : SPEED, 0.6 + left * 0.45, 1 + from * 0.6));
        c.u = THREE.MathUtils.clamp(c.u + (c.up ? 1 : -1) * v * dt, 0, length);
        if (left <= 0.05) there = true;
      }
      if (there) {
        for (const c of this.cabins) c.up = c.u < length / 2;
        this.wait = STOP_S;
        if (this.aboard) this.leave();
      }
    }
    for (const c of this.cabins) {
      this.place(c, this.at);
      c.root.position.copy(this.at);
      const sway = Math.sin(this.time * 0.9 + c.side) * 0.018 * Math.min(1, Math.min(c.u, length - c.u) / 20);
      c.root.rotation.set(sway * 0.6, this.yaw, sway, 'YXZ');
    }
  }

  /** The middle of the cabin's floor. */
  private place(c: Cabin, out: THREE.Vector3): THREE.Vector3 {
    const r = ropeAt(this.rope, c.u);
    return out.set(r.x + Math.cos(this.yaw) * c.side * ROPE_GAP, r.y - DROP, r.z - Math.sin(this.yaw) * c.side * ROPE_GAP);
  }

  private offer(p: THREE.Vector3): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    if (this.player.busy || this.player.driving) {
      this.prompt(null);
      return;
    }
    const station = this.stations.find((s) => Math.hypot(p.x - s.x, p.z - s.z) < 7 && Math.abs(p.y - 0.7 - s.y) < 2.5);
    if (station) {
      const c = this.cabins.find((q) => (station.top ? q.u > this.rope.length - 0.2 : q.u < 0.2));
      const ready = c !== undefined && this.wait > 0;
      this.prompt(t(ready ? (station.top ? 'cableDown' : 'cableUp') : 'cableWait'), 'seat', !ready);
      if (ready && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('game')) this.board(c);
      return;
    }
    const [sx, sz] = PISTE[0]!;
    const top = Math.hypot(p.x - sx, p.z - sz) < 6 && !this.player.sled.on && this.player.onGround;
    this.prompt(top ? t('pisteStart') : null, 'sled');
    if (top && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('game')) {
      this.prompt(null);
      this.toStart();
    }
  }

  /** On the sledge at the top of the run, looking down it. */
  toStart(): void {
    const [a, b] = [PISTE[0]!, PISTE[1]!];
    const facing = Math.atan2(b[0] - a[0], b[1] - a[1]);
    this.player.facing = facing;
    this.player.setSledding(true);
    this.cameraRig.yaw = facing + Math.PI;
  }

  private board(c: Cabin): void {
    this.prompt(null);
    this.wait = Math.min(this.wait, 1.4);
    this.player.beginRide();
    const target = { renderPosition: this.place(c, new THREE.Vector3()), velocity: new THREE.Vector3(), facing: this.yaw + (c.up ? 0 : Math.PI), collider: this.player.collider, cameraDistance: 5.5, cameraHeight: 1.7, cameraFollowFast: false };
    this.aboard = { cabin: c, target };
    this.cameraRig.setTarget(target, true);
    this.cameraRig.yaw = target.facing + Math.PI - 0.5;
    this.engine.events.emit('transit:doors', { kind: 'bus', x: target.renderPosition.x, y: target.renderPosition.y, z: target.renderPosition.z, summoned: false });
    this.engine.events.emit('alps:cable', { up: c.up });
  }

  private sit(dt: number): void {
    const a = this.aboard!;
    const forward = a.cabin.up ? 1 : -1;
    const seat = new THREE.Vector3(0, 0.42, -0.55 * forward).applyEuler(a.cabin.root.rotation).add(a.cabin.root.position);
    this.player.poseRide(dt, seat, this.tilt.set(0, this.yaw + (forward > 0 ? 0 : Math.PI), 0), false);
    a.target.velocity.subVectors(seat, a.target.renderPosition).divideScalar(Math.max(dt, 1e-3));
    a.target.renderPosition.copy(seat);
  }

  private leave(): void {
    const a = this.aboard;
    if (!a) return;
    this.aboard = null;
    const s = this.stations[a.cabin.u > this.rope.length / 2 ? 1 : 0]!;
    // Out at the back of the station, looking away from the ropes.
    const out = s.turn + Math.PI;
    this.player.endRide(new THREE.Vector3(s.x + Math.sin(out) * 4.4, s.y, s.z + Math.cos(out) * 4.4), out);
    this.cameraRig.setTarget(this.player, true);
    this.cameraRig.yaw = out + Math.PI;
    this.engine.events.emit('transit:doors', { kind: 'bus', x: s.x, y: s.y, z: s.z, summoned: false });
  }

  private ringing(dt: number): void {
    this.bell.visible = this.bellHangs;
    if (!this.bellHangs || this.swing <= 0) {
      this.bell.rotation.x *= Math.max(0, 1 - dt * 2);
      return;
    }
    this.swing -= dt;
    this.strike -= dt;
    this.bell.rotation.x = Math.sin(this.time * 3.6) * 0.55 * Math.min(1, this.swing);
    if (this.strike <= 0) {
      this.strike = Math.PI / 3.6;
      const { x, y, z } = this.bell.position;
      this.engine.events.emit('bell:ring', { x, y, z });
    }
  }

  private prompt(text: string | null, icon: 'seat' | 'sled' = 'seat', hint = false): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('game', text, icon, hint);
  }

  /** A cabin with windows all round and two benches, hanging from its arm. The origin is the middle of the floor. */
  private cabin(paint: number): THREE.Group {
    const root = new THREE.Group();
    const a = this.engine.assets;
    const body = a.material(paint, { roughness: 0.35, metalness: 0.15 });
    const steel = a.material(0x9aa4a8, { roughness: 0.4, metalness: 0.7 });
    const wood = a.material(0xb98a52, { roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfdbe6, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = m !== glass;
      mesh.receiveShadow = true;
      root.add(mesh);
    };
    const [w, d, h] = [2.3, 3, 2.35];
    box(steel, w, 0.12, d, 0, -0.02, 0);
    box(body, w + 0.1, 0.16, d + 0.1, 0, h, 0);
    for (const s of [-1, 1]) {
      box(body, 0.08, 0.95, d, s * (w / 2), 0.5, 0);
      box(body, w, 0.95, 0.08, 0, 0.5, s * (d / 2));
      box(glass, 0.03, h - 1, d - 0.2, s * (w / 2), 0.98 + (h - 1) / 2, 0);
      box(glass, w - 0.2, h - 1, 0.03, 0, 0.98 + (h - 1) / 2, s * (d / 2));
      for (const q of [-1, 1]) box(body, 0.12, h, 0.12, s * (w / 2 - 0.02), h / 2, q * (d / 2 - 0.02));
      box(body, 0.1, h, 0.1, s * (w / 2), h / 2, 0);
      box(wood, w - 0.4, 0.08, 0.45, 0, 0.45, s * (d / 2 - 0.35));
      box(steel, 0.06, 0.42, 0.3, 0.7, 0.22, s * (d / 2 - 0.35));
      box(steel, 0.06, 0.42, 0.3, -0.7, 0.22, s * (d / 2 - 0.35));
    }
    box(steel, 0.16, DROP - h, 0.16, 0, (DROP + h) / 2, 0);
    box(steel, 0.2, 0.22, 1.7, 0, DROP - 0.02, 0);
    for (const z of [-0.65, 0, 0.65]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 16).rotateZ(Math.PI / 2), steel);
      wheel.position.set(0, DROP + 0.2, z);
      root.add(wheel);
    }
    return root;
  }
}

/** A bronze church bell hanging from its yoke (the origin is where it turns). */
export function makeBell(engine: Engine): THREE.Group {
  const root = new THREE.Group();
  const profile: Array<[number, number]> = [[0, 0], [0.2, -0.02], [0.27, -0.1], [0.3, -0.3], [0.36, -0.55], [0.5, -0.78], [0.56, -0.86], [0.53, -0.88], [0.44, -0.76], [0.3, -0.5], [0.25, -0.2], [0, -0.1]];
  const bronze = engine.assets.material(0xb98a3e, { roughness: 0.35, metalness: 0.8 });
  const wood = engine.assets.material(0x5e3f28, { roughness: 0.8 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number): void => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.y = y;
    mesh.castShadow = true;
    root.add(mesh);
  };
  add(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 32), bronze, -0.12);
  add(new THREE.BoxGeometry(1.5, 0.2, 0.2), wood, 0);
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), bronze, -0.55);
  add(new THREE.SphereGeometry(0.08, 14, 10), bronze, -0.92);
  return root;
}
