import * as THREE from 'three';

const BLADE = 0.95;

/**
 * A toy lightsaber held in the right fist: a metal hilt and a glowing blade
 * (a bright core inside a soft colored glow) that slides out when switched
 * on and back in when switched off, plus a little light that colors the
 * surroundings. Purely for fun: it never hurts anything.
 */
export class Lightsaber {
  readonly group = new THREE.Group();
  private readonly blade = new THREE.Group();
  private readonly core: THREE.MeshBasicMaterial;
  private readonly glow: THREE.MeshBasicMaterial;
  private readonly light = new THREE.PointLight(0xffffff, 0, 6, 2);
  private readonly materials: THREE.Material[] = [];
  private extend = 0;
  private time = 0;
  on = false;
  color = 0x3fa7ff;
  private readonly hand: THREE.Object3D;
  /** Where the saber rests in the fist (followed while it is up in the air). */
  private readonly anchor = new THREE.Object3D();
  private twirlT = -1;
  private twirlLen = 1;
  private tossT = -1;
  private tossLen = 1;
  private readonly tmpQ = new THREE.Quaternion();
  private readonly spinQ = new THREE.Quaternion();
  private readonly xAxis = new THREE.Vector3(1, 0, 0);

  /** `lit`: also light up the surroundings (only your own does: every extra light slows the whole picture down). */
  constructor(hand: THREE.Object3D, lit = true) {
    this.hand = hand;
    this.light.visible = lit;
    const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.25, metalness: 0.9 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.6, metalness: 0.3 });
    const button = new THREE.MeshStandardMaterial({ color: 0xd8322a, roughness: 0.4, emissive: 0xd8322a, emissiveIntensity: 0.4 });
    this.core = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.glow = new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.materials.push(metal, grip, button, this.core, this.glow);

    const hilt = new THREE.Group();
    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, y: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.y = y;
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    add(hilt, new THREE.CylinderGeometry(0.03, 0.03, 0.26, 14), metal, 0);
    for (let i = 0; i < 4; i++) add(hilt, new THREE.CylinderGeometry(0.034, 0.034, 0.025, 14), grip, -0.09 + i * 0.045);
    add(hilt, new THREE.CylinderGeometry(0.042, 0.032, 0.05, 14), metal, 0.14);
    add(hilt, new THREE.BoxGeometry(0.02, 0.03, 0.02), button, 0.05).position.z = 0.032;
    this.group.add(hilt);

    // Blade: base at y = 0 so it can grow out of the emitter.
    const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, BLADE, 4, 10).translate(0, BLADE / 2 + 0.02, 0), this.core);
    const glow = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, BLADE, 4, 12).translate(0, BLADE / 2 + 0.02, 0), this.glow);
    this.blade.add(core, glow);
    this.blade.position.y = 0.16;
    this.blade.scale.set(1, 0.001, 1);
    this.blade.visible = false;
    this.light.position.y = 0.16 + BLADE / 2;
    this.group.add(this.blade, this.light);

    // In the fist, the blade points along the forearm's forward (+Z of the elbow).
    this.group.position.set(0, -0.3, 0.05);
    this.group.rotation.x = Math.PI / 2;
    this.group.visible = false;
    hand.add(this.group);
    this.anchor.position.copy(this.group.position);
    this.anchor.rotation.copy(this.group.rotation);
    hand.add(this.anchor);
  }

  /** In the middle of a twirl or a toss (no new trick until it's back in the fist). */
  get busy(): boolean {
    return this.twirlT >= 0 || this.tossT >= 0;
  }

  /** Spin it twice round in the fist, like a baton. */
  twirl(seconds: number): void {
    this.twirlT = 0;
    this.twirlLen = seconds;
  }

  /** Throw it up, spinning end over end, and catch it again. */
  toss(seconds: number): void {
    if (this.tossT >= 0) return;
    let top: THREE.Object3D = this.hand;
    while (top.parent) top = top.parent;
    top.attach(this.group);
    this.tossT = 0;
    this.tossLen = seconds;
  }

  /** Back in the fist, in its resting place. */
  private catchIt(): void {
    this.hand.add(this.group);
    this.group.position.copy(this.anchor.position);
    this.group.quaternion.copy(this.anchor.quaternion);
    this.tossT = -1;
  }

  setColor(color: number): void {
    this.color = color;
    this.glow.color.setHex(color);
    this.light.color.setHex(color);
  }

  /** Switch on (the blade slides out) or off (it slides back in, then the hilt is put away). */
  set(on: boolean): void {
    this.on = on;
    if (on) this.group.visible = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.extend += ((this.on ? 1 : 0) - this.extend) * Math.min(1, dt * (this.on ? 9 : 12));
    if (!this.on && this.extend < 0.02) {
      this.extend = 0;
      this.group.visible = false;
    }
    this.blade.visible = this.extend > 0.01;
    this.blade.scale.set(1, Math.max(0.001, this.extend), 1);
    // A gentle shimmer, like it hums.
    const shimmer = 0.9 + Math.sin(this.time * 31) * 0.05 + Math.sin(this.time * 13) * 0.05;
    this.glow.opacity = 0.5 * shimmer;
    this.light.intensity = this.extend * 2.2 * shimmer;
    // Twirl: two turns round the middle of the hilt, fast in the middle.
    if (this.twirlT >= 0) {
      this.twirlT += dt / this.twirlLen;
      const u = Math.min(1, this.twirlT);
      this.group.rotation.x = Math.PI / 2 + Math.PI * 4 * (u * u * (3 - 2 * u));
      if (this.twirlT >= 1) {
        this.twirlT = -1;
        this.group.rotation.x = Math.PI / 2;
      }
    }
    // Toss: up about 2.4 m over the fist and down again, turning end over end (three turns); it follows the hand,
    // so walking on while it's up still ends in a catch.
    if (this.tossT >= 0) {
      this.tossT += dt / this.tossLen;
      const u = Math.min(1, this.tossT);
      this.anchor.updateWorldMatrix(true, false);
      this.anchor.matrixWorld.decompose(this.group.position, this.tmpQ, this.group.scale);
      this.group.position.y += 2.4 * 4 * u * (1 - u);
      this.spinQ.setFromAxisAngle(this.xAxis, Math.PI * 6 * u);
      this.group.quaternion.copy(this.tmpQ).multiply(this.spinQ);
      if (this.tossT >= 1 || !this.on) this.catchIt();
    }
  }

  dispose(): void {
    this.anchor.removeFromParent();
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.materials.forEach((m) => m.dispose());
    this.group.removeFromParent();
  }
}
