import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Engine } from '../core/Engine';
import { clamp, damp } from '../core/MathUtils';
import type { Player } from '../entities/Player';
import { buildPhone, type PhoneModel } from './PhoneModel';

/** Eye to screen, in CSS pixels: the page and the 3D picture use the same, so they fit on each other exactly. */
const EYE = 1250;
const OPEN_S = 0.6;
const CLOSE_S = 0.24;
const SCREEN = { width: 376, height: 784 };
/** In a low window (a real phone on its side) this one lies on its side too. */
const LOW = { below: 560, width: 660 };
/** From this width on the phone goes to the right, so you still see yourself holding it. */
const WIDE = 820;
const SHOWROOM = 0xcfd9d6;

/** Shade with soft edges. */
function softPatch(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const image = g.createImageData(64, 64);
  for (let i = 0; i < 64 * 64; i++) {
    const x = Math.abs(((i % 64) + 0.5) / 32 - 1);
    const y = Math.abs((Math.floor(i / 64) + 0.5) / 32 - 1);
    image.data[i * 4 + 3] = 125 * (1 - THREE.MathUtils.smoothstep(x, 0.55, 1)) * (1 - THREE.MathUtils.smoothstep(y, 0.75, 1));
  }
  g.putImageData(image, 0, 0);
  return new THREE.CanvasTexture(c);
}

/**
 * Your phone in 3D over the game: it comes up out of your pocket, turns
 * round, and leans a little towards the mouse. One unit is one CSS pixel, so
 * the page with the buttons (`face`) can lie exactly on its glass. A car from
 * the dealer stands on that glass as a real model.
 */
export class PhoneStage {
  private readonly engine: Engine;
  private readonly face: HTMLElement;
  private readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 150, 5000);
  private readonly shade: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private phone: PhoneModel | null = null;
  private environment: THREE.WebGLRenderTarget | null = null;
  private paint = 0;
  private built = '';
  private wanted = false;
  private open01 = 0;
  private time = 0;
  private ringing = 0;
  private centreX = 0;
  private mouse: { x: number; y: number } | null = null;
  private readonly tilt = { x: 0, y: 0 };
  // The picture you take of yourself when you pick it up.
  private readonly selfie = new THREE.PerspectiveCamera(66, 0.5, 0.05, 900);
  private photo: THREE.WebGLRenderTarget | null = null;
  private hasPhoto = false;
  // The car in the dealer's shop.
  private readonly show = new THREE.Group();
  private readonly turntable = new THREE.Group();
  private readonly patch = new THREE.MeshBasicMaterial({ map: softPatch(), transparent: true, depthWrite: false, toneMapped: false });
  private hole: HTMLElement | null = null;
  private readonly off: () => void;

  constructor(engine: Engine, face: HTMLElement) {
    this.engine = engine;
    this.face = face;
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x14110c, transparent: true, depthWrite: false, toneMapped: false }));
    this.shade.position.z = -900;
    this.show.add(this.turntable);
    this.show.rotation.x = 0.3;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.75, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xeef0ec, roughness: 0.6 }));
    floor.position.y = -0.01;
    this.show.add(floor);
    this.scene.add(this.shade);
    const move = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') this.mouse = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', move);
    this.off = () => window.removeEventListener('pointermove', move);
  }

  /** Take it out (`paint`: the colour of its back), and take a picture of its owner for the home screen. */
  open(paint: number, player: Player): void {
    this.wanted = true;
    this.paint = paint;
    if (!this.environment) {
      const pmrem = new THREE.PMREMGenerator(this.engine.renderer);
      const room = new RoomEnvironment();
      this.environment = pmrem.fromScene(room, 0.03);
      this.scene.environment = this.environment.texture;
      this.scene.environmentIntensity = 0.75;
      room.dispose();
      pmrem.dispose();
    }
    this.layout();
    this.hasPhoto = !player.driving && player.mesh.visible;
    if (this.hasPhoto) this.takePhoto(player);
    this.engine.graphics.overlay = this.draw;
    this.place();
  }

  close(): void {
    this.wanted = false;
    this.ringing = 0;
    this.showCar(null, null);
    if (this.open01 === 0) this.engine.graphics.overlay = null;
  }

  /** It buzzes in your hand while it rings. */
  ring(seconds: number): void {
    this.ringing = seconds;
  }

  /** Put a car on the glass, in the part of the page that `hole` leaves open (null: take it away). */
  showCar(car: THREE.Object3D | null, hole: HTMLElement | null): void {
    for (const old of [...this.turntable.children]) {
      old.removeFromParent();
      old.traverse((o) => {
        if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
      });
    }
    this.hole = hole;
    if (car) {
      // (A soft dark patch under it, or it seems to float.)
      const patch = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.2).rotateX(-Math.PI / 2), this.patch);
      patch.position.y = 0.01;
      this.turntable.add(car, patch);
      this.phone?.root.add(this.show);
    } else this.show.removeFromParent();
    this.background();
  }

  /** @param dt real seconds (the game itself stands still) */
  update(dt: number): void {
    if (!this.wanted && this.open01 === 0) return;
    const step = this.calm ? 1 : dt / (this.wanted ? OPEN_S : CLOSE_S);
    this.open01 = clamp(this.open01 + (this.wanted ? step : -step), 0, 1);
    this.time += dt;
    this.ringing = Math.max(0, this.ringing - dt);
    if (this.open01 === 0) {
      this.engine.graphics.overlay = null;
      return;
    }
    this.layout();
    this.lean(dt);
    this.turntable.rotation.y += this.calm ? 0 : dt * 0.55;
    this.place();
  }

  dispose(): void {
    this.off();
    this.engine.graphics.overlay = null;
    this.showCar(null, null);
    this.phone?.dispose();
    this.environment?.dispose();
    this.photo?.dispose();
    this.shade.geometry.dispose();
    this.shade.material.dispose();
    this.patch.map?.dispose();
    this.patch.dispose();
  }

  /** Fit the phone to the window; a new one is only built when its size or colour changes. */
  private layout(): void {
    const W = Math.max(1, window.innerWidth);
    const H = Math.max(1, window.innerHeight);
    const w = Math.round(Math.min(H <= LOW.below ? LOW.width : SCREEN.width, W - 38));
    const h = Math.round(Math.min(SCREEN.height, H - 60));
    this.centreX = W >= WIDE && H > LOW.below ? Math.round(Math.min(W * 0.23, W / 2 - w / 2 - 44)) : 0;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(H / 2 / EYE));
    this.camera.aspect = W / H;
    this.camera.position.z = EYE;
    this.camera.updateProjectionMatrix();
    const k = (EYE + 900) / EYE;
    this.shade.scale.set(W * k * 1.02, H * k * 1.02, 1);
    const key = `${w} ${h} ${this.paint}`;
    if (key === this.built) return;
    this.built = key;
    this.show.removeFromParent();
    this.phone?.dispose();
    this.phone = buildPhone(w, h, this.paint);
    this.scene.add(this.phone.root);
    if (this.hole) this.phone.root.add(this.show);
    this.face.style.width = `${w}px`;
    this.face.style.height = `${h}px`;
    this.background();
  }

  /** What shines through where the page is open: your picture, or the floor of the shop. */
  private background(): void {
    const m = this.phone?.screen.material;
    if (!m) return;
    const photo = !this.hole && this.hasPhoto && this.photo;
    m.map = photo ? photo.texture : null;
    m.toneMapped = Boolean(photo);
    m.color.set(photo ? 0xffffff : SHOWROOM);
    m.needsUpdate = true;
  }

  /** Lean towards the mouse; straight as soon as the mouse is on the phone, so the letters are sharp. */
  private lean(dt: number): void {
    let x = 0;
    let y = 0;
    const phone = this.phone;
    if (this.mouse && phone && !this.calm) {
      const dx = this.mouse.x - window.innerWidth / 2 - this.centreX;
      const dy = this.mouse.y - window.innerHeight / 2;
      const beside = Math.max(0, Math.abs(dx) - phone.width / 2);
      const above = Math.max(0, Math.abs(dy) - phone.height / 2);
      y = clamp((Math.sign(dx) * beside) / 900, -0.34, 0.34);
      x = clamp((Math.sign(dy) * above) / 500, -0.14, 0.14);
    }
    this.tilt.x = damp(this.tilt.x, x, 7, dt);
    this.tilt.y = damp(this.tilt.y, y, 7, dt);
    if (Math.abs(this.tilt.x - x) + Math.abs(this.tilt.y - y) < 0.002) [this.tilt.x, this.tilt.y] = [x, y];
  }

  /** Move the model, and lay the page on its glass. */
  private place(): void {
    const phone = this.phone;
    if (!phone) return;
    const e = 1 - (1 - this.open01) ** 3;
    const away = 1 - e;
    const { root } = phone;
    // Out of your pocket it shows its back first; it goes back in without turning.
    const turn = this.wanted ? 1 : 0.12;
    const buzz = this.ringing > 0 && !this.calm && this.time % 1.1 < 0.62 ? 1 : 0;
    root.position.set(this.centreX + Math.sin(this.time * 95) * 1.6 * buzz, -5 - away * (window.innerHeight / 2 + phone.height * 0.62), 0);
    root.rotation.set(this.tilt.x + away * 0.5 * turn, this.tilt.y - away * 3 * turn, away * 0.4 * turn + Math.sin(this.time * 78) * 0.004 * buzz);
    root.updateMatrixWorld(true);
    this.shade.material.opacity = 0.42 * e;

    const hole = this.hole;
    if (hole) {
      const s = Math.min(hole.offsetWidth * 0.62, hole.offsetHeight * 1.25) / 4.6;
      this.show.scale.setScalar(s);
      // It stands in front of the glass, so nearer to your eye: slide it along the line of sight to the middle of the hole.
      const z = phone.front + 2.9 * s;
      const x = hole.offsetLeft + hole.offsetWidth / 2 - this.face.offsetWidth / 2;
      const y = this.face.offsetHeight / 2 - hole.offsetTop - hole.offsetHeight * 0.62;
      const near = 1 - z / EYE;
      this.show.position.set((root.position.x + x) * near - root.position.x, (root.position.y + y) * near - root.position.y, z);
    }

    // (Down is up in CSS: every number that has to do with one y changes its sign.)
    const m = root.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, phone.front)).elements;
    const flat = this.open01 === 1 && this.tilt.x === 0 && this.tilt.y === 0 && !buzz;
    const css = [m[0], -m[1]!, m[2], 0, -m[4]!, m[5], -m[6]!, 0, m[8], -m[9]!, m[10], 0, m[12], -m[13]!, m[14], 1].map((v) => (flat ? Math.round(v! * 1e4) / 1e4 : v!.toFixed(6)));
    this.face.style.transform = `translate(-50%, -50%) matrix3d(${css.join(',')})`;
  }

  /** Drawn straight over the finished game picture. */
  private readonly draw = (): void => {
    const r = this.engine.renderer;
    const before = { auto: r.autoClear, exposure: r.toneMappingExposure };
    r.setRenderTarget(null);
    r.autoClear = false;
    r.toneMappingExposure = 0.95;
    r.clearDepth();
    r.render(this.scene, this.camera);
    r.autoClear = before.auto;
    r.toneMappingExposure = before.exposure;
  };

  /** A picture of you at arm's length, with the city behind you. */
  private takePhoto(player: Player): void {
    const { engine, selfie } = this;
    const w = this.face.offsetWidth || SCREEN.width;
    const h = this.face.offsetHeight || SCREEN.height;
    if (this.photo?.width !== Math.round(w * 1.5) || this.photo.height !== Math.round(h * 1.5)) {
      this.photo?.dispose();
      this.photo = new THREE.WebGLRenderTarget(Math.round(w * 1.5), Math.round(h * 1.5), { samples: 4, type: THREE.HalfFloatType });
    }
    const at = player.mesh.position;
    const yaw = player.mesh.rotation.y + 0.16;
    const head = new THREE.Vector3(at.x, at.y + 1.12, at.z);
    const out = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const room = engine.physics.raycast(head, out, 1.9, player.collider)?.distance ?? 1.9;
    const d = clamp(room - 0.15, 0.6, 1.55);
    selfie.aspect = w / h;
    selfie.updateProjectionMatrix();
    selfie.layers.mask = engine.camera.layers.mask;
    // The page covers the lower part, so the face goes in the upper part.
    const low = 0.27 * 2 * d * Math.tan(THREE.MathUtils.degToRad(selfie.fov / 2));
    selfie.position.copy(head).addScaledVector(out, d);
    selfie.position.y += 0.06 - low;
    selfie.lookAt(head.x, head.y - low, head.z);

    const r = engine.renderer;
    const hidden = player.isHeadHidden;
    player.setHeadHidden(false);
    const before = { target: r.getRenderTarget(), shadows: r.shadowMap.autoUpdate };
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.photo);
    r.clear();
    r.render(engine.scene, selfie);
    r.setRenderTarget(before.target);
    r.shadowMap.autoUpdate = before.shadows;
    player.setHeadHidden(hidden);
    this.background();
  }
}
