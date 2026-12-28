import * as THREE from 'three';
import type { CameraRig, CameraTarget } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { Player } from '../entities/Player';
import type { Vehicle } from '../entities/vehicles/Vehicle';
import { el } from '../ui/dom';

/** The paint of a vehicle: its glossiest (clear-coated) material's color. */
function paintOf(v: Vehicle): number {
  let color = 0x9aa0a8;
  let best = -1;
  v.model.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
    if (!m || Array.isArray(m) || !('color' in m)) return;
    const coat = m.clearcoat ?? 0;
    if (coat > best) {
      best = coat;
      color = m.color.getHex();
    }
  });
  return color;
}

/** The inside of the vehicle you drive, seen only in first person. */
interface Cockpit {
  vehicle: Vehicle;
  group: THREE.Group;
  /** Driver's eyes (vehicle-local, origin on the ground under the middle). */
  eye: THREE.Vector3;
  /** Turns with the steering (wheel, yoke or stick). */
  wheel: THREE.Object3D | null;
  /** Speedometer / airspeed needle. */
  needle: THREE.Object3D | null;
  materials: THREE.Material[];
  /** Parts of the vehicle hidden while you sit inside (shown again when you leave). */
  hidden: THREE.Object3D[];
}

/**
 * First person (C, the 👁️ button, or zoom all the way in): the camera
 * looks out of the explorer's eyes. On foot that's their real head
 * (hidden from view, its shadow stays): you see your arms, body and
 * feet when you look down, and the view bobs a little as you walk. On a
 * bike, a boat or a fairground ride you look out from the seat. Cars,
 * the helicopter and the plane, which have no visible driver, get a
 * cockpit: a dashboard with lit gauges and a moving speedometer needle,
 * a steering wheel (yoke, stick) with your hands on it that turns as you
 * steer, pillars, a roof liner, door panels and a mirror. A small dot in
 * the middle helps aim at doors and people.
 */
export class FirstPersonView implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly rig: CameraRig;
  private readonly dot: HTMLDivElement;
  private cockpit: Cockpit | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly off: () => void;

  constructor(engine: Engine, player: Player, rig: CameraRig) {
    this.engine = engine;
    this.player = player;
    this.rig = rig;
    this.dot = el('div', 'fp-dot', engine.uiRoot);
    this.dot.hidden = true;
    rig.eyeSource = (target, out) => this.eye(target, out);
    const offs = [
      engine.events.on('camera:mode', ({ firstPerson }) => {
        engine.events.emit('ui:toast', { icon: 'look', text: firstPerson ? 'fpOn' : 'fpOff' });
      }),
      // Someone else at the wheel: other hands and sleeves (the cockpit comes back next frame).
      engine.events.on('player:figure', () => this.removeCockpit()),
    ];
    this.off = () => offs.forEach((off) => off());
  }

  update(dt: number): void {
    const inEyes = this.rig.inEyes;
    const v = this.player.driving;
    // The explorer's own head disappears (from view only) whenever we look out of it.
    this.player.setHeadHidden(inEyes && this.player.mesh.visible && !(v && !v.spec.seat));
    // A cockpit for vehicles without a visible driver.
    const wantCockpit = inEyes && v !== null && !v.spec.seat ? v : null;
    if (this.cockpit && this.cockpit.vehicle !== wantCockpit) this.removeCockpit();
    if (wantCockpit && !this.cockpit) this.cockpit = this.buildCockpit(wantCockpit);
    const c = this.cockpit;
    if (c && dt > 0) {
      if (c.wheel) c.wheel.rotation.z += (-c.vehicle.steer * 1.6 - c.wheel.rotation.z) * Math.min(1, dt * 12);
      if (c.needle) c.needle.rotation.z = -Math.min(1, Math.abs(c.vehicle.speed) / c.vehicle.spec.maxSpeed) * 4.2 + 2.1;
    }
    this.dot.hidden = !(inEyes && !v && !this.player.actions.riding && this.engine.states.is('playing'));
  }

  dispose(): void {
    this.removeCockpit();
    this.dot.remove();
    this.off();
  }

  /** Eyes for the camera: the cockpit seat, else the explorer's head. */
  private eye(target: CameraTarget, out: THREE.Vector3): boolean {
    const c = this.cockpit;
    if (c && target === (c.vehicle as CameraTarget)) {
      c.vehicle.model.root.updateMatrixWorld(true);
      c.vehicle.model.root.localToWorld(out.copy(c.eye));
      return true;
    }
    const v = this.player.driving;
    if (v && !v.spec.seat) {
      // (The cockpit appears next frame; meanwhile look from roughly the driver's seat.)
      out.copy(v.renderPosition).setY(v.renderPosition.y + v.spec.half.y * 0.9);
      return true;
    }
    return this.player.eyePosition(out);
  }

  private removeCockpit(): void {
    const c = this.cockpit;
    if (!c) return;
    c.group.removeFromParent();
    for (const o of c.hidden) o.visible = true;
    c.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of c.materials) m.dispose();
    this.cockpit = null;
  }

  private buildCockpit(v: Vehicle): Cockpit {
    const group = new THREE.Group();
    group.name = 'cockpit';
    const materials: THREE.Material[] = [];
    const hidden: THREE.Object3D[] = [];
    const mat = (color: number, opts: { rough?: number; metal?: number; emissive?: number } = {}): THREE.MeshStandardMaterial => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.7, metalness: opts.metal ?? 0, emissive: opts.emissive ?? 0, emissiveIntensity: opts.emissive ? 1 : 0 });
      materials.push(m);
      return m;
    };
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    /** A bar from a to b (pillars, frames). */
    const bar = (a: THREE.Vector3, b: THREE.Vector3, thick: number, m: THREE.Material): void => {
      const len = a.distanceTo(b);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, len), m);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
      group.add(mesh);
    };
    const skinSource = this.player.mesh.getObjectByName('elbowR')?.children.find((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh | undefined;
    const skin = (skinSource?.material as THREE.Material | undefined) ?? mat(0xf2c9a0);
    // Sleeves in the explorer's own shirt color.
    const shirtSource = this.player.mesh.getObjectByName('torso')?.children.find((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh | undefined;
    const shirt = (shirtSource?.material as THREE.Material | undefined) ?? mat(0x3fa7ff);
    const dark = mat(0x2a2c30, { rough: 0.8 });
    const trim = mat(0x3a3f45, { rough: 0.6 });
    const liner = mat(0xd8d2c6, { rough: 0.9 });
    const glow = mat(0x0d1520, { emissive: 0x7fd0ff });
    const red = mat(0xff5a4f, { emissive: 0xff3a2a });
    const hx = v.spec.half.x;
    const kind = v.spec.kind;
    let eye: THREE.Vector3;
    let wheel: THREE.Object3D | null = null;
    let needle: THREE.Object3D | null = null;

    /** A round gauge facing the driver with a needle on a pivot. */
    const gauge = (x: number, y: number, z: number, r: number, withNeedle: boolean): void => {
      const face = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateY(Math.PI), glow);
      face.position.set(x, y, z);
      group.add(face);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.12, 6, 24), trim);
      ring.position.set(x, y, z - 0.002);
      group.add(ring);
      if (withNeedle) {
        const pivot = new THREE.Group();
        pivot.position.set(x, y, z - 0.006);
        box(0.008, r * 0.85, 0.004, red, 0, r * 0.4, 0, pivot);
        group.add(pivot);
        needle = pivot;
      }
    };
    /** Two hands holding a wheel or yoke (children of it, so they turn along). */
    const hands = (parent: THREE.Object3D, spread: number): void => {
      for (const s of [-1, 1]) {
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10).scale(1, 1.25, 0.9), skin);
        hand.position.set(s * spread, 0.02, -0.02);
        parent.add(hand);
        // The forearm (bare, like the explorer's T-shirt arms), with a cuff of the shirt color at the elbow end.
        const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.3, 10).rotateX(Math.PI / 2 - 0.5), skin);
        forearm.position.set(s * (spread + 0.03), -0.05, -0.16);
        parent.add(forearm);
        const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.08, 10).rotateX(Math.PI / 2 - 0.5), shirt);
        sleeve.position.set(s * (spread + 0.05), -0.12, -0.3);
        parent.add(sleeve);
      }
    };

    if (kind === 'car') {
      // A whole car interior, sized from the car (the outside shell is hidden meanwhile, see below).
      const W = hx * 2;
      const L = v.spec.half.z;
      const roof = Math.min(v.spec.half.y * 2 * 1.17, v.spec.half.y * 2 + 0.25);
      const belt = roof - 0.5;
      const ey = roof - 0.2;
      eye = new THREE.Vector3(hx * 0.4, ey, -0.15);
      const dashZ = eye.z + 0.9;
      const shieldZ = eye.z + 1.12;
      const roofFront = eye.z + 0.4;
      const rearZ = -L * 0.72;
      const paint = mat(paintOf(v), { rough: 0.35, metal: 0.3 });
      const seat = mat(0x3a3f45, { rough: 0.9 });
      const glass = new THREE.MeshStandardMaterial({ color: 0xcfe4f2, transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.4, depthWrite: false, side: THREE.DoubleSide });
      materials.push(glass);
      // The hood ahead, sloping gently down to the front, and the cowl under the windscreen.
      const hood = box(W * 0.94, 0.08, L - shieldZ + 0.1, paint, 0, belt - 0.06, (L + shieldZ) / 2);
      hood.rotation.x = Math.atan2(0.14, L - shieldZ);
      box(W * 0.94, 0.05, 0.25, dark, 0, belt - 0.06, shieldZ + 0.1);
      // Roof (paint outside, a pale liner inside), with pillars at the windscreen, the doors and the back.
      box(W * 0.9, 0.04, roofFront - rearZ, paint, 0, roof + 0.02, (roofFront + rearZ) / 2);
      box(W * 0.86, 0.02, roofFront - rearZ - 0.1, liner, 0, roof - 0.01, (roofFront + rearZ) / 2);
      for (const s of [-1, 1]) {
        bar(new THREE.Vector3(s * W * 0.46, belt, shieldZ), new THREE.Vector3(s * W * 0.44, roof, roofFront), 0.08, paint);
        bar(new THREE.Vector3(s * W * 0.47, belt, eye.z - 0.5), new THREE.Vector3(s * W * 0.45, roof, eye.z - 0.5), 0.09, paint);
        bar(new THREE.Vector3(s * W * 0.47, belt, rearZ + 0.15), new THREE.Vector3(s * W * 0.45, roof, rearZ + 0.35), 0.16, paint);
        // Door panels with an armrest, the window sill, and the side windows' glass.
        box(0.06, 0.5, shieldZ - rearZ, trim, s * W * 0.47, belt - 0.25, (shieldZ + rearZ) / 2);
        box(0.06, 0.03, shieldZ - rearZ, paint, s * W * 0.47, belt + 0.01, (shieldZ + rearZ) / 2);
        box(0.1, 0.05, 0.5, dark, s * W * 0.44, belt - 0.2, eye.z + 0.1);
        box(0.01, roof - belt, shieldZ - rearZ, glass, s * W * 0.465, (roof + belt) / 2, (shieldZ + rearZ) / 2);
      }
      // Windscreen and rear window glass.
      const shieldLen = Math.hypot(roof - belt, shieldZ - roofFront);
      const shield = box(W * 0.88, shieldLen, 0.01, glass, 0, (roof + belt) / 2, (shieldZ + roofFront) / 2);
      shield.rotation.x = -Math.atan2(shieldZ - roofFront, roof - belt);
      box(W * 0.88, roof - belt, 0.01, glass, 0, (roof + belt) / 2, rearZ + 0.2);
      // Seats: yours, the passenger's, the back bench, and a console between the front ones.
      for (const x of [eye.x, -eye.x]) {
        box(0.5, 0.12, 0.5, seat, x, belt - 0.42, eye.z - 0.05);
        const back = box(0.5, 0.6, 0.1, seat, x, belt - 0.05, eye.z - 0.35);
        back.rotation.x = -0.12;
        box(0.28, 0.14, 0.08, seat, x, belt + 0.32, eye.z - 0.4);
      }
      box(0.22, 0.28, 0.7, dark, 0, belt - 0.4, eye.z + 0.1);
      box(W * 0.84, 0.12, 0.5, seat, 0, belt - 0.42, rearZ + 0.7);
      box(W * 0.84, 0.55, 0.1, seat, 0, belt - 0.1, rearZ + 0.45);
      box(W * 0.9, 0.03, shieldZ - rearZ, mat(0x2a2c30, { rough: 1 }), 0, belt - 0.55, (shieldZ + rearZ) / 2);
      // Dashboard.
      box(W * 0.92, 0.22, 0.45, dark, 0, belt - 0.19, dashZ);
      box(W * 0.92, 0.04, 0.12, trim, 0, belt - 0.07, dashZ - 0.2);
      // Instrument hood with a speedometer and a second dial in front of the driver.
      box(0.46, 0.1, 0.22, dark, eye.x, belt - 0.05, dashZ - 0.12);
      gauge(eye.x - 0.1, belt - 0.11, dashZ - 0.235, 0.06, true);
      gauge(eye.x + 0.1, belt - 0.11, dashZ - 0.235, 0.045, false);
      // A little screen in the middle of the dashboard.
      const screen = box(0.24, 0.13, 0.02, glow, -hx * 0.05, belt - 0.16, dashZ - 0.235);
      screen.rotation.x = 0.25;
      // The steering wheel (turns with the steering) with both hands on it.
      const column = new THREE.Group();
      column.position.set(eye.x, belt - 0.13, eye.z + 0.45);
      column.rotation.x = -0.35;
      group.add(column);
      const w = new THREE.Group();
      column.add(w);
      w.add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 28), dark));
      box(0.3, 0.03, 0.02, trim, 0, -0.02, 0.005, w);
      box(0.03, 0.12, 0.02, trim, 0, -0.08, 0.005, w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 14).rotateX(Math.PI / 2), trim);
      w.add(hub);
      hands(w, 0.165);
      wheel = w;
      // The rear-view mirror.
      box(0.22, 0.07, 0.03, dark, 0, roof - 0.12, roofFront + 0.12);
      box(0.2, 0.055, 0.005, mat(0x9fb8c8, { rough: 0.05, metal: 0.9 }), 0, roof - 0.12, roofFront + 0.1);
      box(0.02, 0.1, 0.02, dark, 0, roof - 0.06, roofFront + 0.12);
      // Inside, the car's own outer shell would block the view: hide it while you sit in the cockpit.
      for (const o of v.model.root.children) {
        if (o.visible) hidden.push(o);
        o.visible = false;
      }
    } else if (kind === 'helicopter') {
      eye = new THREE.Vector3(0.35, 1.85, 0.95);
      box(1.7, 0.3, 0.45, dark, 0, 1.3, 1.75);
      for (const gx of [-0.45, -0.15, 0.2, 0.5]) gauge(gx, 1.36, 1.52, 0.07, gx === 0.2);
      const screen = box(0.3, 0.16, 0.02, glow, -0.35, 1.24, 1.51);
      screen.rotation.x = 0.2;
      // The cyclic stick between your knees, tilting with the steering.
      const stick = new THREE.Group();
      stick.position.set(eye.x, 1.05, eye.z + 0.45);
      group.add(stick);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.55, 8), dark);
      shaft.position.y = 0.27;
      stick.add(shaft);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 10), trim);
      grip.position.y = 0.58;
      stick.add(grip);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), skin);
      hand.position.set(0, 0.58, -0.03);
      stick.add(hand);
      wheel = stick;
      // The frame between the bubble windows.
      bar(new THREE.Vector3(0, 1.45, 1.95), new THREE.Vector3(0, 2.6, 0.7), 0.035, dark);
      for (const s of [-1, 1]) {
        bar(new THREE.Vector3(s * 1.05, 1.3, 1.2), new THREE.Vector3(s * 0.75, 2.55, 0.3), 0.05, dark);
        bar(new THREE.Vector3(s * 1.15, 1.2, -0.4), new THREE.Vector3(s * 0.85, 2.5, -0.4), 0.06, dark);
        box(0.5, 0.12, 0.5, mat(0x3a3f45, { rough: 0.9 }), s * 0.35, 1.2, 0.5);
      }
      // The cabin roof round the rotor mast, and the floor.
      box(1.2, 0.06, 1.0, dark, 0, 2.6, 0.0);
      box(2.0, 0.04, 2.4, mat(0x2a2c30, { rough: 1 }), 0, 0.98, 0.6);
    } else {
      // The little plane: panel, yoke and the struts up to the high wing.
      eye = new THREE.Vector3(0.24, 1.95, 1.05);
      box(1.2, 0.3, 0.3, dark, 0, 1.62, 1.75);
      for (const gx of [-0.32, -0.08, 0.16, 0.4]) gauge(gx, 1.68, 1.59, 0.06, gx === 0.16);
      const yoke = new THREE.Group();
      yoke.position.set(eye.x, 1.55, 1.45);
      group.add(yoke);
      box(0.32, 0.035, 0.035, dark, 0, 0, 0, yoke);
      for (const s of [-1, 1]) box(0.035, 0.12, 0.035, dark, s * 0.16, 0.05, 0, yoke);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8).rotateX(Math.PI / 2), trim);
      shaft.position.z = 0.15;
      yoke.add(shaft);
      hands(yoke, 0.16);
      wheel = yoke;
      for (const s of [-1, 1]) bar(new THREE.Vector3(s * 0.62, 1.7, 1.9), new THREE.Vector3(s * 0.55, 2.35, 1.0), 0.05, dark);
    }
    for (const o of group.children) o.traverse((m) => {
      m.castShadow = false;
      m.receiveShadow = true;
    });
    v.model.root.add(group);
    return { vehicle: v, group, eye, wheel, needle, materials, hidden };
  }
}
