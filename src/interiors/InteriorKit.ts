import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Physics } from '../core/Physics';
import { board } from './RoomTextures';

/** Render layer for interiors: while inside, the camera sees only this layer. */
export const INTERIOR_LAYER = 5;

/**
 * Where the sun shines from inside a room with windows (direction the light travels): from the right-hand
 * (+X) wall, about 36° high, a little from the door side, so it comes in through the right-hand windows.
 */
export const ROOM_SUN = new THREE.Vector3(-0.62, -0.5, -0.28).normalize();

/** Colour of a light of this temperature (Kelvin, 1000–12000; Tanner Helland's fit), as a hex number. */
export function kelvinHex(k: number): number {
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

export interface MatOptions {
  rough?: number;
  metal?: number;
  emissive?: number;
  emissiveIntensity?: number;
  map?: THREE.Texture;
  opacity?: number;
}

/** Room shell description (sizes in meters; the door is in the middle of the +Z wall). */
export interface Shell {
  width: number;
  depth: number;
  height: number;
  floor: THREE.Texture;
  /** Floor texture repeats every this many meters. */
  floorTile: number;
  wall: number;
  ceiling: number;
  /** Tall windows on the side walls (bright by day). */
  windows: boolean;
  /** Ceiling lamps: columns × rows. */
  lamps: [number, number];
  lampColor?: number;
  /** Upper floors have no way out to the street (false: the front wall is closed). */
  door?: boolean;
}

/**
 * Builds one interior: boxes, cylinders, textured panels and lights in room
 * coordinates (origin on the floor at the room's center), with a static
 * physics collider for every solid. Meshes are merged per material and
 * placed on the interior render layer.
 */
export class InteriorKit {
  readonly group = new THREE.Group();
  readonly origin: THREE.Vector3;
  /** Room size, known once the shell is built. */
  size = { width: 0, depth: 0, height: 0 };
  private readonly physics: Physics;
  private readonly env: THREE.Texture;
  private readonly colliders: Collider[] = [];
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly pending = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly textures: THREE.Texture[] = [];
  private readonly m = new THREE.Matrix4();
  /** 0 = day … 1 = night (window glow). */
  readonly night: number;
  /** A 360° snapshot of the street outside (cube map), for windows you can look through. */
  readonly outside: THREE.CubeTexture | null;
  private glassMat: THREE.Material | null = null;
  /** Graphics quality (set before building): decides the daylight extras. */
  quality: 'low' | 'medium' | 'high' | 'ultra' = 'high';
  /** The windows the shell cut into its side walls (room coordinates, bottom-centre; `side` = which wall). */
  readonly windows: Array<{ x: number; y: number; z: number; w: number; h: number; side: -1 | 1 }> = [];
  /** The shell's description, once built (other code reads its floor and windows). */
  shellInfo: Shell | null = null;

  /** Which world direction the room's +Z (door side) faces, so the view out of each window is the right one. */
  private readonly outsideYaw: number;

  constructor(physics: Physics, env: THREE.Texture, origin: THREE.Vector3, night: number, outside: THREE.CubeTexture | null = null, outsideYaw = 0) {
    this.physics = physics;
    this.env = env;
    this.origin = origin.clone();
    this.night = night;
    this.outside = outside;
    this.outsideYaw = outsideYaw;
    this.group.position.copy(origin);
  }

  /**
   * Window glass: with a snapshot of the outside, a view through the pane in
   * whatever direction you look (refraction with a ratio of ~1 bends the view
   * ray almost not at all); without one, a softly glowing daylight pane.
   */
  windowMat(): THREE.Material {
    if (this.glassMat) return this.glassMat;
    if (this.outside) {
      this.outside.mapping = THREE.CubeRefractionMapping;
      const glass = new THREE.MeshBasicMaterial({ envMap: this.outside, refractionRatio: 0.995, color: 0xf4fbff, fog: false });
      glass.envMapRotation.set(0, this.outsideYaw, 0);
      this.glassMat = glass;
    } else {
      const day = 1 - this.night;
      this.glassMat = this.mat(0xcfe8ff, { rough: 0.1, emissive: day > 0.2 ? 0xdff0ff : 0x1c2a4a, emissiveIntensity: 0.4 + day * 0.8 });
    }
    return this.glassMat;
  }

  mat(color: number, o: MatOptions = {}): THREE.MeshStandardMaterial {
    const key = `${color}|${o.rough ?? 0.7}|${o.metal ?? 0}|${o.emissive ?? 0}|${o.emissiveIntensity ?? 0}|${o.map?.uuid ?? ''}|${o.opacity ?? 1}`;
    let m = this.materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color, roughness: o.rough ?? 0.7, metalness: o.metal ?? 0, map: o.map ?? null,
        emissive: o.emissive ?? 0x000000, emissiveIntensity: o.emissiveIntensity ?? 1,
        envMap: this.env, envMapIntensity: 0.7,
        transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1,
        // Outdoor fog (misty weather) must not drift into rooms.
        fog: false,
      });
      if (o.emissive !== undefined && o.emissive !== 0) m.toneMapped = true;
      this.materials.set(key, m);
    }
    return m;
  }

  /**
   * How much the neutral studio reflection lights this room's materials
   * (dim, high rooms like churches want little, so the real light sources
   * carry the scene); metals keep more for their shine.
   */
  setEnvIntensity(base: number, metal = base * 2): void {
    for (const m of this.materials.values()) m.envMapIntensity = m.metalness > 0.5 ? metal : base;
  }

  /** Keep a texture alive until the room is disposed. */
  own<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  /** Any geometry, placed at (x, y, z) with a yaw, merged by material. */
  geo(g: THREE.BufferGeometry, x: number, y: number, z: number, material: THREE.Material, rotY = 0): void {
    const geometry = (g.index ? g.toNonIndexed() : g) as THREE.BufferGeometry;
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') geometry.deleteAttribute(name);
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
    this.m.makeRotationY(rotY).setPosition(x, y, z);
    geometry.applyMatrix4(this.m);
    const list = this.pending.get(material) ?? [];
    list.push(geometry);
    this.pending.set(material, list);
  }

  /** An axis-aligned box from corner to corner; solid unless told otherwise. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number | THREE.Material, solid = true, o: MatOptions = {}): void {
    const material = typeof color === 'number' ? this.mat(color, o) : color;
    this.geo(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, material);
    if (solid) this.solid(x0, y0, z0, x1, y1, z1);
  }

  /** Upright cylinder standing on y; solid as a square post of its radius. */
  cylinder(x: number, y: number, z: number, radius: number, height: number, color: number | THREE.Material, solid = true, radiusTop = radius, o: MatOptions = {}): void {
    const material = typeof color === 'number' ? this.mat(color, o) : color;
    this.geo(new THREE.CylinderGeometry(radiusTop, radius, height, 20), x, y + height / 2, z, material);
    if (solid) this.solid(x - radius, y, z - radius, x + radius, y + height, z + radius);
  }

  sphere(x: number, y: number, z: number, radius: number, color: number | THREE.Material, o: MatOptions = {}): void {
    const material = typeof color === 'number' ? this.mat(color, o) : color;
    this.geo(new THREE.SphereGeometry(radius, 18, 12), x, y, z, material);
  }

  /** A flat textured picture/board facing +Z before rotation. */
  panel(texture: THREE.Texture, x: number, y: number, z: number, w: number, h: number, rotY: number, glow = 0): void {
    this.own(texture);
    z = this.clearOfWindows(x, y, z, w, h, rotY);
    const material = this.mat(0xffffff, { map: texture, rough: 0.6, emissive: glow > 0 ? 0xffffff : 0, emissiveIntensity: glow });
    if (glow > 0) material.emissiveMap = texture;
    this.geo(new THREE.PlaneGeometry(w, h), x, y, z, material, rotY);
  }

  /** Side-wall decor that had to move off a window (so the next piece doesn't land on it). */
  private moved: Array<{ side: number; z0: number; z1: number; y0: number; y1: number }> = [];

  /**
   * Keep wall decor (paintings, notices) out of the window openings: a piece on a side wall that would cover a
   * window slides along the wall to the nearest free stretch. Returns the z to use.
   */
  private clearOfWindows(x: number, y: number, z: number, w: number, h: number, rotY: number): number {
    const s = this.shellInfo;
    if (!s?.windows || this.windows.length === 0) return z;
    const hw = s.width / 2;
    const hd = s.depth / 2;
    if (Math.abs(Math.abs(x) - hw) > 0.35 || Math.abs(Math.abs(Math.sin(rotY)) - 1) > 0.01) return z;
    const side = Math.sign(x);
    const y0 = y - h / 2;
    const y1 = y + h / 2;
    const open = this.windows.filter((win) => win.side === side && y1 > win.y && y0 < win.y + win.h);
    const hitsWindow = (zz: number) => open.some((win) => zz + w / 2 > win.z - win.w / 2 - 0.12 && zz - w / 2 < win.z + win.w / 2 + 0.12);
    const hitsMoved = (zz: number) => this.moved.some((m) => m.side === side && y1 > m.y0 && y0 < m.y1 && zz + w / 2 > m.z0 - 0.1 && zz - w / 2 < m.z1 + 0.1);
    if (!hitsWindow(z) && !hitsMoved(z)) return z;
    for (let d = 0.2; d <= 5; d += 0.2) {
      for (const zz of [z + d, z - d]) {
        if (zz - w / 2 < -hd + 0.2 || zz + w / 2 > hd - 0.2 || hitsWindow(zz) || hitsMoved(zz)) continue;
        this.moved.push({ side, z0: zz - w / 2, z1: zz + w / 2, y0, y1 });
        return zz;
      }
    }
    return z;
  }

  /** A solid for physics only. */
  solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const o = this.origin;
    this.colliders.push(this.physics.addStaticBox(
      { x: o.x + (x0 + x1) / 2, y: o.y + (y0 + y1) / 2, z: o.z + (z0 + z1) / 2 },
      { x: Math.max(0.02, Math.abs(x1 - x0) / 2), y: Math.max(0.02, Math.abs(y1 - y0) / 2), z: Math.max(0.02, Math.abs(z1 - z0) / 2) },
    ));
  }

  /**
   * An invisible sloped floor (physics only) from (zA, yA) to (zB, yB),
   * between x0 and x1: under a staircase, so you walk up smoothly instead
   * of hopping from step to step.
   */
  ramp(x0: number, x1: number, zA: number, yA: number, zB: number, yB: number): void {
    const o = this.origin;
    const dz = zB - zA;
    const dy = yB - yA;
    const len = Math.hypot(dz, dy);
    const angle = Math.atan2(-dy, dz);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
    // Lower the box by half its thickness along its normal, so its top runs along the step edges.
    const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const t = 0.06;
    this.colliders.push(this.physics.addStaticBox(
      { x: o.x + (x0 + x1) / 2 - normal.x * t, y: o.y + (yA + yB) / 2 - normal.y * t, z: o.z + (zA + zB) / 2 - normal.z * t },
      { x: Math.abs(x1 - x0) / 2, y: t, z: len / 2 },
      q,
    ));
  }

  light(x: number, y: number, z: number, color: number, intensity: number, distance: number): void {
    // Physically based falloff (inverse square); the intensity is raised to match the old softer falloff.
    const l = new THREE.PointLight(color, intensity * 1.8, distance, 2);
    l.position.set(x, y, z);
    this.group.add(l);
  }

  /** Floor, walls with the entrance, ceiling with lamps, windows, lights and the exit door. */
  shell(s: Shell, exitLabel: string): void {
    this.size = { width: s.width, depth: s.depth, height: s.height };
    this.shellInfo = s;
    const hw = s.width / 2;
    const hd = s.depth / 2;
    const h = s.height;
    const t = 0.3;
    const floor = this.own(s.floor);
    floor.repeat.set(s.width / s.floorTile, s.depth / s.floorTile);
    this.box(-hw, -0.5, -hd, hw, 0, hd, this.mat(0xffffff, { map: floor, rough: 0.55 }));
    const wall = this.mat(s.wall, { rough: 0.9 });
    this.box(-hw - t, 0, -hd - t, hw + t, h, -hd, wall);
    if (s.windows) {
      // Side walls with real openings for the windows, so the sun can come in through them.
      const count = Math.max(1, Math.floor(s.depth / 5));
      const wh = Math.min(2.6, h - 1.6);
      const sill = 1.1;
      for (const side of [-1, 1] as const) {
        const x0 = side < 0 ? -hw - t : hw;
        const x1 = side < 0 ? -hw : hw + t;
        this.box(x0, 0, -hd, x1, sill, hd, wall);
        this.box(x0, sill + wh, -hd, x1, h, hd, wall);
        let z = -hd;
        for (let i = 0; i < count; i++) {
          const zc = -hd + (i + 0.5) * (s.depth / count);
          this.box(x0, sill, z, x1, sill + wh, zc - 1.1, wall);
          // (The opening is closed to walkers and climbers; only light gets through.)
          this.solid(x0, sill, zc - 1.1, x1, sill + wh, zc + 1.1);
          z = zc + 1.1;
          this.windows.push({ x: side * hw, y: sill, z: zc, w: 2.2, h: wh, side });
        }
        this.box(x0, sill, z, x1, sill + wh, hd, wall);
      }
    } else {
      this.box(-hw - t, 0, -hd, -hw, h, hd, wall);
      this.box(hw, 0, -hd, hw + t, h, hd, wall);
    }
    const skirt = this.mat(0xf4f1ea, { rough: 0.6 });
    if (s.door === false) {
      this.box(-hw - t, 0, hd, hw + t, h, hd + t, wall);
      this.box(-hw, 0, hd - 0.04, hw, 0.12, hd, skirt, false);
    } else this.doorway(s, wall, exitLabel);
    this.box(-hw, 0, -hd, hw, 0.12, -hd + 0.04, skirt, false);
    this.box(-hw, 0, -hd, -hw + 0.04, 0.12, hd, skirt, false);
    this.box(hw - 0.04, 0, -hd, hw, 0.12, hd, skirt, false);
    this.ceilingAndLights(s);
  }

  /** The front wall with the glass entrance doors and the glowing EXIT sign. */
  private doorway(s: Shell, wall: THREE.Material, exitLabel: string): void {
    const hw = s.width / 2;
    const hd = s.depth / 2;
    const h = s.height;
    const t = 0.3;
    // Front wall with the doorway (2.4 m wide) and a lintel.
    this.box(-hw - t, 0, hd, -1.2, h, hd + t, wall);
    this.box(1.2, 0, hd, hw + t, h, hd + t, wall);
    this.box(-1.2, 2.6, hd, 1.2, h, hd + t, wall);
    // Glass doors, closed behind you (the exit is a prompt, not a hole into the sky).
    this.box(-1.2, 0, hd + 0.05, 1.2, 2.6, hd + 0.2, 0x9fd0e8, true, { rough: 0.05, metal: 0.3, opacity: 0.55, emissive: 0x9fd0e8, emissiveIntensity: 0.4 * (1 - this.night) });
    this.box(-1.35, 0, hd - 0.05, -1.2, 2.75, hd + 0.05, 0x4a5058, false);
    this.box(1.2, 0, hd - 0.05, 1.35, 2.75, hd + 0.05, 0x4a5058, false);
    this.box(-1.35, 2.6, hd - 0.05, 1.35, 2.75, hd + 0.05, 0x4a5058, false);
    this.panel(board(exitLabel, [], '#1f8f4a', '#ffffff', 512, 160), 0, 3.05, hd - 0.02, 1.4, 0.44, Math.PI, 1.2);
    // Door mat.
    this.box(-1.1, 0, hd - 1.6, 1.1, 0.02, hd - 0.1, 0x6b4a34, false, { rough: 1 });
  }

  private ceilingAndLights(s: Shell): void {
    const hw = s.width / 2;
    const hd = s.depth / 2;
    const h = s.height;
    const t = 0.3;
    // Ceiling. With windows the sun comes in through them, so the ceiling blocks it; without, it lets the
    // "skylight" key light through.
    // (A faint glow of its own stands in for the many bounces that keep real ceilings light.)
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(s.width + 2 * t, 0.3, s.depth + 2 * t), this.mat(s.ceiling, { rough: 0.95, emissive: s.ceiling, emissiveIntensity: 0.1 }));
    ceiling.position.set(0, h + 0.15, 0);
    ceiling.receiveShadow = true;
    ceiling.castShadow = s.windows;
    this.group.add(ceiling);
    this.solid(-hw, h, -hd, hw, h + 0.3, hd);

    // Windows: glowing daylight panes along both side walls.
    if (s.windows) {
      const pane = this.windowMat();
      const frame = this.mat(0xf4f1ea, { rough: 0.5 });
      const count = Math.max(1, Math.floor(s.depth / 5));
      for (let i = 0; i < count; i++) {
        const z = -hd + (i + 0.5) * (s.depth / count);
        for (const side of [-1, 1]) {
          const x = side * (hw - 0.02);
          this.geo(new THREE.PlaneGeometry(2.2, Math.min(2.6, h - 1.6)), x, 1.1 + Math.min(2.6, h - 1.6) / 2, z, pane, side < 0 ? Math.PI / 2 : -Math.PI / 2);
          this.box(x - 0.06, 0.95, z - 1.2, x + 0.06, 1.1, z + 1.2, frame, false);
        }
      }
    }

    // Ceiling lamps (glowing panels) with a few point lights (warm 3000 K unless the room says otherwise).
    const day = 1 - this.night;
    const [cols, rows] = s.lamps;
    const lampColor = s.lampColor ?? kelvinHex(3000);
    const lamp = this.mat(0xffffff, { emissive: lampColor, emissiveIntensity: 2.2 });
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const x = -hw + (c + 0.5) * (s.width / cols);
        const z = -hd + (r + 0.5) * (s.depth / rows);
        this.box(x - 0.7, h - 0.08, z - 0.35, x + 0.7, h, z + 0.35, lamp, false);
        // (By day the window light carries the room and the lamps help; at night they do the work.)
        // In a room with windows the lamps are barely on by day, so the sun patches read; at night they carry it.
        const lit = s.windows ? 7 + 11 * this.night : 11 + 7 * this.night;
        if ((c + r) % 2 === 0) this.light(x, h - 0.6, z, lampColor, lit, Math.max(s.width, s.depth) * 0.8);
      }
    }
    // Soft fill: lower than before, so real light sources shape the room.
    // (The ground colour is the light the floor throws up: it is what lights the ceiling, so not too dark.)
    const hemi = new THREE.HemisphereLight(kelvinHex(6500), 0xa89a88,s.windows ? 0.26 + 0.2 * day : 0.28 + 0.22 * day);
    this.group.add(hemi);
    const r = Math.max(hw, hd) + 1.5;
    if (s.windows && day > 0.05) {
      // The sun through the windows: low, from the right-hand wall, so it paints window-shaped patches on the
      // floor (walls and ceiling cast shadows; the panes don't).
      const sun = new THREE.DirectionalLight(kelvinHex(5600), 8 * day);
      sun.position.copy(ROOM_SUN).multiplyScalar(-h * 8);
      sun.target.position.set(0, 0, 0);
      sun.castShadow = true;
      const cam = sun.shadow.camera;
      cam.left = cam.bottom = -r - h;
      cam.right = cam.top = r + h;
      cam.near = 0.5;
      cam.far = h * 16;
      cam.updateProjectionMatrix();
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.03;
      this.group.add(sun, sun.target);
      // Bounce: the sunlit floor patches throw warm light back up onto the ceiling and walls.
      const reach = 1.1 + Math.min(2.6, h - 1.6) / 2;
      const sunny = this.windows.filter((w) => w.side > 0);
      const step = Math.max(1, Math.ceil(sunny.length / 4));
      for (const w of sunny.filter((_, i) => i % step === 0)) {
        const bounce = new THREE.PointLight(kelvinHex(4200), 5 * day * Math.min(step, 2), 12 + step * 3, 2);
        bounce.position.set(hw - reach * 1.24, 0.5, w.z - reach * 0.56);
        this.group.add(bounce);
      }
      // Soft sky light from the windows (area lights; a few, on medium and up).
      if (this.quality !== 'low') {
        RectAreaLightUniformsLib.init();
        const max = this.quality === 'medium' ? 2 : 4;
        const picks = this.windows.filter((_, i) => i % Math.max(1, Math.ceil(this.windows.length / max)) === 0).slice(0, max);
        for (const w of picks) {
          const area = new THREE.RectAreaLight(kelvinHex(7000), 4.2 * day, w.w, w.h);
          area.position.set(w.side * (hw - 0.05), w.y + w.h / 2, w.z);
          area.lookAt(0, w.y + w.h / 2, w.z);
          this.group.add(area);
        }
      }
    } else {
      // No windows: a high, soft key through the ceiling (neutral 4000 K) for furniture shadows.
      const key = new THREE.DirectionalLight(kelvinHex(4000), 1.0 + 0.2 * day);
      key.position.set(s.width * 0.25, h * 4, s.depth * 0.15);
      key.target.position.set(0, 0, 0);
      key.castShadow = true;
      const cam = key.shadow.camera;
      cam.left = cam.bottom = -r;
      cam.right = cam.top = r;
      cam.near = 0.5;
      cam.far = h * 6;
      cam.updateProjectionMatrix();
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = 0.03;
      this.group.add(key, key.target);
    }
  }

  /** Merge everything and put it on the interior layer. */
  finish(): void {
    for (const [material, list] of this.pending) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      // Glass (see-through, or the window panes with the view outside) lets the light through.
      const glass = (material instanceof THREE.MeshStandardMaterial && material.transparent) || material === this.glassMat;
      mesh.castShadow = !glass;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.pending.clear();
    this.group.traverse((o) => o.layers.set(INTERIOR_LAYER));
  }

  dispose(): void {
    for (const c of this.colliders) this.physics.removeCollider(c);
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const light = o as THREE.DirectionalLight;
      if (light.isDirectionalLight) light.shadow.map?.dispose();
    });
    for (const m of this.materials.values()) m.dispose();
    if (this.outside) this.glassMat?.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
