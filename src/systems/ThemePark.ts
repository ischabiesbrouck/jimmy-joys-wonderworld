import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY } from '../config/city';
import { THEMEPARK } from '../config/sites';
import type { CameraRig, CameraTarget } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { Random } from '../core/Random';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { type NpcLook, type NpcPose, NpcRenderer } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { board } from '../interiors/RoomTextures';
import { flowerRings } from '../world/city/ParkAssets';
import { MeshBuilder } from '../world/city/MeshBuilder';
import { placement } from '../world/Instancing';
import { PropField } from '../world/PropField';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Money } from './Money';

const G = CITY.groundY;
const TOP = G + CITY.curbHeight;
const Z = THEMEPARK.zone;
const CX = (Z.x0 + Z.x1) / 2;
const CZ = (Z.z0 + Z.z1) / 2;
const LOAD = 650;
const UNLOAD = 1000;
const TICKET = 3;
const BRIGHT = [0xff5a4f, 0xffd23f, 0x3fa7ff, 0x6ccf5f, 0xb07bff, 0xff9f43, 0xff7eb6, 0x2ec4b6];

type RideId = 'coaster' | 'ferris' | 'carousel' | 'swing' | 'drop' | 'bumper';

/** Where you get on each ride (feet, facing the ride) and its name. */
const RIDES: Record<RideId, { x: number; z: number; name: StringKey; emoji: string }> = {
  coaster: { x: -716, z: 659, name: 'rideCoaster', emoji: '🎢' },
  ferris: { x: -779, z: 700, name: 'rideFerris', emoji: '🎡' },
  carousel: { x: -682, z: 720, name: 'rideCarousel', emoji: '🎠' },
  swing: { x: -631, z: 745, name: 'rideSwing', emoji: '🪂' },
  drop: { x: -751, z: 775, name: 'rideDrop', emoji: '🗼' },
  bumper: { x: -666, z: 784, name: 'rideBumper', emoji: '🚗' },
};

// ---- a small geometry kit (merged per color, plus physics boxes) -----------------------------------

class Kit {
  private readonly parts = new Map<number, THREE.BufferGeometry[]>();
  private readonly mats = new Map<number, THREE.MeshStandardMaterial>();
  readonly colliders: Array<{ c: ReturnType<Engine['physics']['addStaticBox']> }> = [];
  private readonly m = new THREE.Matrix4();
  constructor(private readonly engine: Engine) {}

  mat(color: number, opts: { rough?: number; metal?: number; emissive?: number } = {}): THREE.MeshStandardMaterial {
    const key = color * 7 + (opts.metal ? 1 : 0) + (opts.emissive ? 3 : 0);
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.55, metalness: opts.metal ?? 0.1, emissive: opts.emissive ?? 0, emissiveIntensity: opts.emissive ? 0.8 : 0 });
      this.mats.set(key, m);
    }
    return m;
  }

  geo(g: THREE.BufferGeometry, matrix: THREE.Matrix4, color: number, opts: { rough?: number; metal?: number; emissive?: number } = {}): void {
    const geometry = (g.index ? g.toNonIndexed() : g) as THREE.BufferGeometry;
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    geometry.applyMatrix4(matrix);
    const key = color * 7 + (opts.metal ? 1 : 0) + (opts.emissive ? 3 : 0);
    this.mat(color, opts);
    const list = this.parts.get(key) ?? [];
    list.push(geometry);
    this.parts.set(key, list);
  }

  at(x: number, y: number, z: number, rotY = 0): THREE.Matrix4 {
    return this.m.clone().makeRotationY(rotY).setPosition(x, y, z);
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, solid = true, opts = {}): void {
    this.geo(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), this.at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color, opts);
    if (solid) this.solid(x0, y0, z0, x1, y1, z1);
  }

  cyl(x: number, y: number, z: number, r: number, h: number, color: number, solid = true, rTop = r, opts = {}): void {
    this.geo(new THREE.CylinderGeometry(rTop, r, h, 16), this.at(x, y + h / 2, z), color, opts);
    if (solid) this.solid(x - r * 0.8, y, z - r * 0.8, x + r * 0.8, y + h, z + r * 0.8);
  }

  solid(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.colliders.push({ c: this.engine.physics.addStaticBox({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 }, { x: Math.abs(x1 - x0) / 2, y: Math.abs(y1 - y0) / 2, z: Math.abs(z1 - z0) / 2 }) });
  }

  finish(group: THREE.Group): void {
    for (const [key, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      const mat = this.mats.get(key);
      if (!merged || !mat) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.parts.clear();
  }

  dispose(): void {
    for (const { c } of this.colliders) this.engine.physics.removeCollider(c);
    for (const m of this.mats.values()) m.dispose();
  }
}

// ---- rides --------------------------------------------------------------------------------------

interface Seat {
  pos: THREE.Vector3;
  rot: THREE.Euler;
}

/** Riders shown in a ride's seats (random visitors), refreshed each cycle. */
interface Riders {
  looks: Array<NpcLook | null>;
  pose: NpcPose;
}

function pose(): NpcPose {
  return { phase: 0, stride: 0, sit: 1, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: 0, headYaw: 0, headPitch: 0, blink: 0, mouth: 0, stoop: 0 };
}

/**
 * The theme park south-west of Wonder City: a gate with ticket booths, a
 * flagged avenue, a roller coaster (lift hill, drops, a big turn), a Ferris
 * wheel, a carousel with bobbing horses, a swing ride, a drop tower, bumper
 * cars, food stands (popcorn, ice cream, candy floss), benches, flowers and
 * visitors walking round, queuing and riding (arms up on the drops!). Press
 * E at a ride to get on (3 coins): the camera follows you round; on the
 * bumper cars you steer yourself. Built when you come near, packed away
 * when you leave.
 */
export class ThemePark implements GameSystem, CrowdContext {
  /** Trees and lamps: collected while building, then drawn as instances. */
  private readonly plants = new Map<string, THREE.Matrix4[]>();
  private props: PropField | null = null;
  readonly hazards: Hazard[] = [];
  money: Money | null = null;
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly rng = new Random(0x7a7a);
  private group: THREE.Group | null = null;
  private kit: Kit | null = null;
  private readonly renderer = new NpcRenderer(110);
  private readonly bubbles = new SpeechBubbles();
  private readonly visitors: Pedestrian[] = [];
  private time = 0;
  private shown: string | null = null;
  private jet: THREE.Mesh | null = null;
  // Rides (built with the park).
  private coaster: { curve: THREE.CatmullRomCurve3; pts: THREE.Vector3[]; len: number; s: number; v: number; phase: 'station' | 'lift' | 'free' | 'brake'; timer: number; cars: THREE.Group[]; liftStart: number; liftEnd: number; stationS: number; riders: Riders } | null = null;
  private ferris: { wheel: THREE.Group; gondolas: THREE.Group[]; hub: THREE.Vector3; angle: number; riders: Riders } | null = null;
  private carousel: { platform: THREE.Group; horses: THREE.Object3D[]; angle: number; riders: Riders } | null = null;
  private swing: { top: THREE.Group; chairs: THREE.Group[]; angle: number; speed: number; cycle: number; riders: Riders } | null = null;
  private drop: { car: THREE.Group; cycle: number; y: number; riders: Riders } | null = null;
  private bumper: { cars: Array<{ g: THREE.Group; x: number; z: number; vx: number; vz: number; h: number; look: NpcLook }>; mine: number } | null = null;
  /** The explorer on a ride. */
  private riding: { ride: RideId; t: number; seat: number; duration: number; target: CameraTarget & { renderPosition: THREE.Vector3; velocity: THREE.Vector3; facing: number } } | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cameraRig = cameraRig;
    this.bubbles.onSay = (id, text) => {
      const p = this.visitors.find((v) => v.id === id);
      if (p) engine.events.emit('npc:say', { x: p.pos.x, y: p.pos.y + 1.5 * p.look.scale, z: p.pos.z, kid: p.look.scale < 0.8, text, id });
    };
  }

  // ---- CrowdContext -----------------------------------------------------------------------

  groundY(): number {
    return TOP;
  }

  arrive(p: Pedestrian): void {
    p.state = this.rng.chance(0.3) ? 'look' : 'wait';
    p.timer = this.rng.range(4, 14);
    if (p.state === 'look' && this.rng.chance(0.4)) p.photoTimer = 2.5;
  }

  finished(p: Pedestrian): void {
    this.wander(p);
  }

  reroute(p: Pedestrian): void {
    this.wander(p);
  }

  // ---- per frame ----------------------------------------------------------------------------

  update(dt: number): void {
    const p = this.player.renderPosition;
    const d = Math.hypot(p.x - CX, p.z - CZ);
    if (!this.group && d < LOAD && !this.player.indoors) this.build();
    if (this.group && d > UNLOAD && !this.riding) this.unbuild();
    if (!this.group || dt <= 0) return;
    this.time += dt;
    this.props?.update(p.x, p.z);
    this.animateCoaster(dt);
    this.animateFerris(dt);
    this.animateCarousel(dt);
    this.animateSwing(dt);
    this.animateDrop(dt);
    this.animateBumper(dt);
    if (this.jet) this.jet.scale.set(1 + Math.sin(this.time * 7) * 0.08, 1 + Math.sin(this.time * 3.1) * 0.12, 1 + Math.cos(this.time * 7) * 0.08);
    for (const v of this.visitors) v.update(dt, this);
    if (this.riding) this.ride(dt);
    else this.offerRides();
    this.draw();
    this.bubbles.update(dt, (id, out) => {
      const v = this.visitors.find((q) => q.id === id);
      return v ? (this.renderer.headTop(v.pos, v.look, v.pose.sit, out), true) : false;
    });
  }

  dispose(): void {
    this.unbuild();
    this.renderer.dispose();
    this.bubbles.dispose();
  }

  // ---- building the park ------------------------------------------------------------------

  /** A tree or lamp (an asset) on the lawn. */
  private plant(id: string, x: number, z: number, rotY = 0, scale = 1): void {
    const list = this.plants.get(id) ?? [];
    list.push(placement(x, G, z, rotY, scale));
    this.plants.set(id, list);
  }

  private build(): void {
    const group = new THREE.Group();
    group.name = 'ThemePark';
    group.add(this.renderer.group, this.bubbles.group);
    const kit = new Kit(this.engine);
    this.scenery(kit, group);
    this.buildCoaster(kit, group);
    this.buildFerris(kit, group);
    this.buildCarousel(kit, group);
    this.buildSwing(kit, group);
    this.buildDrop(kit, group);
    this.buildBumper(kit, group);
    this.greenery(kit, group);
    kit.finish(group);
    this.props = new PropField(this.engine.assets);
    for (const [id, list] of this.plants) this.props.add(id, list);
    this.plants.clear();
    group.add(this.props.group);
    this.engine.scene.add(group);
    this.group = group;
    this.kit = kit;
    for (let i = 0; i < 28; i++) this.spawnVisitor();
  }

  /**
   * Fills the lawns between the rides: trees, hedges, a fountain, lamp
   * posts, a picnic corner and balloon arches, keeping clear of the paths,
   * the rides and the coaster track.
   */
  private greenery(kit: Kit, group: THREE.Group): void {
    const rng = new Random(0x9a7c);
    const busy: Array<[number, number, number]> = [
      [RIDES.carousel.x - 8, RIDES.carousel.z, 13], [RIDES.swing.x - 9, RIDES.swing.z, 15], [RIDES.drop.x - 9, RIDES.drop.z, 10],
      [-790, 700, 12], [RIDES.bumper.x - 14, RIDES.bumper.z, 16], [-620, 720, 7],
      [-620, 705, 5], [-620, 665, 5], [-722, 735, 5], [-760, 660, 5],
    ];
    const onPath = (x: number, z: number): boolean =>
      Math.abs(z - CZ) < 10 || (x < Z.x0 + 26) || Math.abs(z - (Z.z1 - 16)) < 9 || Math.abs(z - (Z.z0 + 98)) < 9 || (Math.abs(x - (Z.x1 - 36)) < 9 && z > CZ);
    const nearTrack = (x: number, z: number): boolean => (this.coaster?.pts ?? []).some((p, i) => i % 6 === 0 && Math.hypot(p.x - x, p.z - z) < 7);
    const free = (x: number, z: number): boolean => !onPath(x, z) && !busy.some(([bx, bz, r]) => Math.hypot(x - bx, z - bz) < r) && !nearTrack(x, z) && x > Z.x0 + 4 && x < Z.x1 - 6 && z > Z.z0 + 4 && z < Z.z1 - 4;
    for (let k = 0; k < 160; k++) {
      const x = rng.range(Z.x0, Z.x1);
      const z = rng.range(Z.z0, Z.z1);
      if (!free(x, z)) continue;
      const h = rng.range(2.4, 4.2);
      const r = rng.range(1.4, 2.4);
      // (The round tree is 5.4 m tall, the pine 6.2 m.)
      const pine = rng.chance(0.3);
      const size = pine ? (h + r * 2) / 6.2 : (h + r * 1.6) / 5.4;
      this.plant(pine ? 'prop.tree.pine' : rng.chance(0.35) ? 'veg.tree.birch' : 'prop.tree.round', x, z, rng.range(0, Math.PI * 2), size);
      kit.solid(x - 0.25, G, z - 0.25, x + 0.25, G + h, z + 0.25);
    }
    // Low hedges with flowers along the avenue.
    for (let x = Z.x0 + 30; x < Z.x1 - 12; x += 9) {
      if (Math.abs(x - (Z.x1 - 36)) < 8) continue;
      for (const s of [-1, 1]) {
        for (const o of [-2, 0, 2]) this.plant('park.hedge', x + o, CZ + s * 6.6);
      }
    }
    // Lamp posts with round lamps along the avenue.
    for (let x = Z.x1 - 20; x > Z.x0 + 20; x -= 20) {
      this.plant('city.parklamp', x, CZ + 9);
    }
    // A fountain with a splashing jet (the jet is animated with the park).
    const fx = -620;
    const fz = 720;
    kit.cyl(fx, G, fz, 4.2, 0.7, 0xc8c0b0);
    kit.geo(new THREE.CylinderGeometry(3.8, 3.8, 0.1, 24), kit.at(fx, G + 0.62, fz), 0x4fa8e0, { rough: 0.1 });
    kit.cyl(fx, G, fz, 0.6, 1.8, 0xc8c0b0, false);
    kit.geo(new THREE.CylinderGeometry(1.6, 1.2, 0.3, 16), kit.at(fx, G + 1.8, fz), 0xc8c0b0);
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.5, 3, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.6, roughness: 0.1 }));
    jet.position.set(fx, G + 3.6, fz);
    jet.rotation.x = Math.PI;
    jet.name = 'jet';
    group.add(jet);
    this.jet = jet;
    // Picnic tables on the lawn by the fountain.
    for (const [px, pz] of [[-604, 712], [-604, 728], [-636, 712]] as const) {
      this.plant('park.picnic', px, pz);
      kit.solid(px - 1, G, pz - 0.9, px + 1, G + 0.78, pz + 0.9);
      kit.geo(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 4), kit.at(px, G + 2, pz), 0x9aa0a8);
      kit.geo(new THREE.ConeGeometry(1.4, 0.6, 8), kit.at(px, G + 3.2, pz), BRIGHT[Math.abs(px + pz) & 7] ?? 0xff5a4f);
    }
    // Balloon arches over the side paths.
    for (const [ax, az, rot] of [[Z.x0 + 16, CZ + 30, 0], [Z.x1 - 36, CZ + 30, 0], [-700, Z.z1 - 16, Math.PI / 2]] as const) {
      for (let b = 0; b <= 14; b++) {
        const a = (b / 14) * Math.PI;
        const lx = Math.cos(a) * 6;
        const ly = Math.sin(a) * 5;
        const ox = rot ? 0 : lx;
        const oz = rot ? lx : 0;
        kit.geo(new THREE.SphereGeometry(0.42, 8, 6), kit.at(ax + ox, G + ly + 0.3, az + oz), BRIGHT[b & 7] ?? 0xff5a4f);
      }
    }
  }

  private unbuild(): void {
    if (!this.group) return;
    this.props?.dispose();
    this.props = null;
    this.group.remove(this.renderer.group, this.bubbles.group);
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.group.removeFromParent();
    this.kit?.dispose();
    this.group = null;
    this.kit = null;
    this.jet = null;
    this.coaster =this.ferris = this.carousel = this.swing = this.drop = this.bumper = null;
    for (const v of this.visitors) this.bubbles.release(v.id);
    this.visitors.length = 0;
  }

  private sign(group: THREE.Group, text: string, x: number, y: number, z: number, w: number, rotY: number, bg = '#ff5a4f', fg = '#ffffff'): void {
    const tex = board(text, [], bg, fg, 1024, 220);
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.6 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.215), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
  }

  /** Paths, fence, the gate, food stands, benches, trees, flowers, flags and string lights. */
  private scenery(kit: Kit, group: THREE.Group): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    // Paving: the avenue from the gate, a ring path, plazas under the rides.
    const pave = new MeshBuilder();
    for (const [x0, z0, x1, z1] of THEMEPARK.paths) pave.box(x0, G, z0, x1, TOP, z1, 0xf0dcb8, 3);
    THEMEPARK.plazas.forEach(([x, z, r], k) => {
      const g = new THREE.CylinderGeometry(r, r, TOP - G + 0.01 * k, 48);
      const [pos, uv] = [g.getAttribute('position'), g.getAttribute('uv') as THREE.BufferAttribute];
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (x + pos.getX(i)) / 3, (z + pos.getZ(i)) / 3);
      pave.geometry(g, new THREE.Matrix4().makeTranslation(x, (G + TOP) / 2, z), 0xf6e6c8);
    });
    const paving = new THREE.Mesh(pave.build() ?? undefined, this.world.city.cityMaterials.concrete);
    paving.receiveShadow = true;
    group.add(paving);
    // Little red-and-white curbs along the avenue.
    for (const s of [-1, 1]) kit.box(Z.x0 + 10, G, CZ + s * 6 - 0.15, Z.x1, TOP + 0.08, CZ + s * 6 + 0.15, 0xc8463c, false);
    // Fence round the park, with the gate gap on the east side.
    const fence = 0x2f6fd6;
    const fenceAt = (x0: number, z0: number, x1: number, z1: number): void => {
      kit.box(x0 - 0.06, G, z0 - 0.06, x1 + 0.06, G + 1.4, z1 + 0.06, fence);
    };
    fenceAt(Z.x0, Z.z0, Z.x1, Z.z0);
    fenceAt(Z.x0, Z.z1, Z.x1, Z.z1);
    fenceAt(Z.x0, Z.z0, Z.x0, Z.z1);
    fenceAt(Z.x1, Z.z0, Z.x1, CZ - 8);
    fenceAt(Z.x1, CZ + 8, Z.x1, Z.z1);
    // The gate: two striped towers with a big arch and the park's name.
    const gx = Z.x1;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) kit.cyl(gx, G + k * 2, CZ + s * 8, 1.4, 2, k % 2 ? 0xffffff : 0xff5a4f);
      kit.geo(new THREE.ConeGeometry(1.8, 2.6, 12), kit.at(gx, G + 11.3, CZ + s * 8), 0xffd23f);
      kit.box(gx - 0.05, G + 12.6, CZ + s * 8 - 0.02, gx + 0.05, G + 14, CZ + s * 8 + 0.02, 0x9aa0a8, false);
    }
    kit.geo(new THREE.TorusGeometry(8, 0.5, 10, 32, Math.PI).rotateY(Math.PI / 2), kit.at(gx, G + 8.5, CZ), 0x3fa7ff);
    this.sign(group, `🎢 ${t('placeThemePark')} 🎡`, gx + 0.6, G + 13.2, CZ, 12, Math.PI / 2, '#ff5a4f');
    // Ticket booths by the gate, with turnstiles.
    for (const s of [-1, 1]) {
      kit.box(gx + 2, G, CZ + s * 12 - 1.5, gx + 5, G + 2.8, CZ + s * 12 + 1.5, 0xffd23f);
      kit.geo(new THREE.ConeGeometry(2.6, 1.4, 4).rotateY(Math.PI / 4), kit.at(gx + 3.5, G + 3.5, CZ + s * 12), 0xff5a4f);
    }
    for (let k = -2; k <= 2; k++) kit.box(gx - 3, G, CZ + k * 1.6 - 0.1, gx - 2.2, G + 1, CZ + k * 1.6 + 0.1, 0x9aa0a8, false);
    // Flags along the avenue and string lights between the poles.
    for (let x = Z.x1 - 14; x > Z.x0 + 30; x -= 14) {
      for (const s of [-1, 1]) {
        kit.cyl(x, G, CZ + s * 7, 0.08, 6, 0xf4f4f0, false);
        kit.box(x, G + 4.9, CZ + s * 7 - 0.02, x + 1.4, G + 5.8, CZ + s * 7 + 0.02, BRIGHT[Math.abs(Math.round(x)) % BRIGHT.length] ?? 0xff5a4f, false);
      }
      for (let b = 0; b < 6; b++) kit.geo(new THREE.SphereGeometry(0.12, 6, 4), kit.at(x - b * 2.3, G + 5.6 - Math.sin((b / 5) * Math.PI) * 0.5, CZ - 7), BRIGHT[b % BRIGHT.length] ?? 0xffd23f, { emissive: BRIGHT[b % BRIGHT.length] });
    }
    // Food stands: popcorn, ice cream, candy floss (striped roofs).
    const stands: Array<[number, number, string, number]> = [[-620, 705, '🍿', 0xff5a4f], [-620, 665, '🍦', 0x7fd8ff], [-722, 735, '🍭', 0xff7eb6], [-760, 660, '🌭', 0xffd23f]];
    for (const [x, z, emoji, color] of stands) {
      kit.box(x - 2, G, z - 1.5, x + 2, G + 1.1, z + 1.5, 0xf4f4f0);
      for (let k = 0; k < 4; k++) kit.box(x - 2.2 + k * 1.1, G + 2.6, z - 1.8, x - 1.1 + k * 1.1, G + 2.75, z + 1.8, k % 2 ? 0xffffff : color, false);
      for (const [px, pz] of [[-1.9, -1.4], [1.9, -1.4], [-1.9, 1.4], [1.9, 1.4]] as const) kit.box(x + px - 0.05, G + 1.1, z + pz - 0.05, x + px + 0.05, G + 2.6, z + pz + 0.05, 0x9aa0a8, false);
      this.sign(group, emoji, x, G + 3.3, z + 1.85, 1.4, 0, '#ffffff', '#1d2a44');
    }
    // Benches, trees and flower beds.
    for (let k = 0; k < 10; k++) {
      const x = Z.x0 + 30 + k * 22;
      // (Facing the avenue.)
      this.plant('city.bench', x, CZ + 9.4, Math.PI);
      kit.solid(x - 0.9, G, CZ + 9.1, x + 0.9, G + 0.45, CZ + 9.7);
      this.plant('city.tree.lawn', x + 6, CZ - 11, k * 1.7, 0.95);
      kit.geo(new THREE.SphereGeometry(1.2, 20, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.16, 1), kit.at(x + 6, G, CZ + 14), 0x4f3a2b, { rough: 1 });
      kit.geo(new THREE.TorusGeometry(1.22, 0.09, 6, 28).rotateX(Math.PI / 2), kit.at(x + 6, G + 0.05, CZ + 14), 0xb9b3a7, { rough: 0.9 });
      for (const f of flowerRings(1.15, this.rng)) this.plant(f.id, x + 6 + f.x, CZ + 14 + f.z, f.rot, f.scale);
    }
    // A toilet block and a balloon seller's bunch near the gate.
    kit.box(Z.x0 + 2, G, Z.z1 - 32, Z.x0 + 10, G + 3, Z.z1 - 24, 0x8ad0c8);
    this.sign(group, '🚻', Z.x0 + 10.06, G + 2.4, Z.z1 - 28, 1.4, Math.PI / 2, '#ffffff', '#1d2a44');
    for (let b = 0; b < 8; b++) kit.geo(new THREE.SphereGeometry(0.35, 10, 8), kit.at(gx - 8 + Math.cos(b) * 0.5, G + 3.6 + (b % 3) * 0.4, CZ - 9 + Math.sin(b) * 0.5), BRIGHT[b % BRIGHT.length] ?? 0xff5a4f);
    // Ride name boards by each entrance.
    for (const r of Object.values(RIDES)) this.sign(group, `${r.emoji} ${t(r.name)}`, r.x + 1.2, G + 2.6, r.z - 1.4, 3.4, Math.PI / 2, '#1d2a44', '#ffd23f');
  }

  // ---- the roller coaster ---------------------------------------------------------------------

  private buildCoaster(kit: Kit, group: THREE.Group): void {
    const y = (h: number): number => G + h;
    const pts = [
      [-740, 2.4, 655], [-700, 2.4, 655], [-668, 4, 655], [-628, 22, 648], [-604, 21, 628], [-610, 15, 604], [-628, 4, 592],
      [-662, 12, 584], [-698, 3.5, 588], [-736, 15, 586], [-772, 7, 594], [-800, 11, 612], [-806, 6, 636], [-784, 3.2, 652],
    ].map(([x, h, z]) => new THREE.Vector3(x as number, y(h as number), z as number));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.4);
    const N = 900;
    const sampled = curve.getSpacedPoints(N);
    const len = curve.getLength();
    const up = new THREE.Vector3(0, 1, 0);
    // Rails, crossties and supports.
    const left: THREE.Vector3[] = [];
    const right: THREE.Vector3[] = [];
    for (let i = 0; i < N; i++) {
      const p = sampled[i]!;
      const q = sampled[(i + 1) % N]!;
      const tan = q.clone().sub(p).normalize();
      const side = new THREE.Vector3().crossVectors(tan, up).normalize();
      left.push(p.clone().addScaledVector(side, -0.55));
      right.push(p.clone().addScaledVector(side, 0.55));
      if (i % 3 === 0) {
        const m = new THREE.Matrix4().makeBasis(side, new THREE.Vector3().crossVectors(side, tan), tan).setPosition(p.x, p.y - 0.12, p.z);
        kit.geo(new THREE.BoxGeometry(1.5, 0.1, 0.25), m, 0x8a5a36);
      }
      if (i % 10 === 0 && p.y - G > 1.5) {
        kit.geo(new THREE.CylinderGeometry(0.2, 0.28, p.y - G - 0.4, 8), kit.at(p.x, (p.y + G - 0.4) / 2, p.z), 0xffd23f, { metal: 0.4 });
        kit.geo(new THREE.CylinderGeometry(0.6, 0.6, 0.3, 10), kit.at(p.x, G + 0.15, p.z), 0x9aa0a8);
      }
    }
    for (const rail of [left, right]) kit.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail, true), N, 0.13, 6, true), new THREE.Matrix4(), 0xd8322a, { metal: 0.6 });
    const spine = sampled.slice(0, N).map((p) => p.clone().setY(p.y - 0.35));
    kit.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spine, true), N, 0.24, 8, true), new THREE.Matrix4(), 0xd8322a, { metal: 0.6 });
    // The station: a platform with a roof.
    kit.box(-744, G, 657, -696, G + 1.6, 661, 0xd8c8a8);
    // Steps up from the path, with a queue rail.
    for (let k = 0; k < 4; k++) kit.box(-722, G, 661 + k * 0.9, -710, G + 1.6 - k * 0.4, 661.9 + k * 0.9, k % 2 ? 0xc8b898 : 0xd8c8a8);
    for (const x of [-722.2, -709.8]) kit.box(x - 0.05, G + 0.9, 661, x + 0.05, G + 2.6, 668, 0xc8463c, false);
    for (let x = -742; x <= -698; x += 11) kit.cyl(x, G + 1.6, 660.4, 0.15, 3.2, 0xf4f4f0, false);
    kit.box(-746, G + 4.8, 656.8, -694, G + 5.1, 662, 0x3fa7ff, false);
    for (let x = -744; x < -696; x += 4) kit.box(x, G + 4.4, 656.7, x + 2, G + 4.8, 656.9, 0xffffff, false);
    // The train: four cars, two seats each.
    const cars: THREE.Group[] = [];
    for (let c = 0; c < 4; c++) {
      const car = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 2.0), new THREE.MeshStandardMaterial({ color: BRIGHT[c] ?? 0xffd23f, roughness: 0.35, metalness: 0.3 }));
      body.position.y = 0.35;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x2a2c30 }));
      bar.position.set(0, 1.0, 0.3);
      car.add(body, bar);
      // Seat backs, and a rounded nose on the front car.
      for (const z of [-0.75, 0.2]) {
        const back = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.6, 0.12), new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.8 }));
        back.position.set(0, 0.95, z);
        car.add(back);
      }
      if (c === 0) {
        const nose = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 0.5, 0.8), body.material);
        nose.position.set(0, 0.35, 1.0);
        const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.05), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffcc, emissiveIntensity: 0.8 }));
        eyes.position.set(0, 0.5, 1.55);
        car.add(nose, eyes);
      }
      car.traverse((o) => (o.castShadow = true));
      group.add(car);
      cars.push(car);
    }
    // The lift hill: from the foot of the climb up to the highest point.
    let top = 0;
    sampled.forEach((p, i) => {
      if (p.y > (sampled[top]?.y ?? 0)) top = i;
    });
    let foot = top;
    while (foot > 0 && (sampled[foot - 1]?.y ?? 0) > G + 4.2) foot--;
    const stationS = 0;
    this.coaster = {
      curve, pts: sampled.slice(0, N), len, s: stationS, v: 0, phase: 'station', timer: 4, cars,
      liftStart: (foot / N) * len, liftEnd: (top / N) * len, stationS, riders: { looks: this.someLooks(8, 0.6), pose: pose() },
    };
  }

  private pointAt(s: number, out: THREE.Vector3): THREE.Vector3 {
    const c = this.coaster;
    if (!c) return out;
    const n = c.pts.length;
    const f = ((((s / c.len) * n) % n) + n) % n;
    const i = Math.floor(f);
    const a = c.pts[i]!;
    const b = c.pts[(i + 1) % n]!;
    return out.lerpVectors(a, b, f - i);
  }

  private animateCoaster(dt: number): void {
    const c = this.coaster;
    if (!c) return;
    const p = new THREE.Vector3();
    const height = (s: number): number => this.pointAt(s, p).y;
    switch (c.phase) {
      case 'station':
        c.timer -= dt;
        c.v = 0;
        if (c.timer <= 0) {
          c.phase = 'lift';
          c.v = 3;
          c.riders.looks = this.someLooks(8, 0.6);
          if (this.riding?.ride === 'coaster') c.riders.looks[0] = null;
        }
        break;
      case 'lift':
        c.v = c.s < c.liftStart ? Math.min(6, c.v + dt * 2) : 4.5;
        if (c.s > c.liftEnd) c.phase = 'free';
        break;
      case 'free': {
        // Energy: speed from how far below the top of the lift hill the train is.
        const top = height(c.liftEnd);
        c.v = Math.max(5, Math.sqrt(4.5 * 4.5 + 2 * 9.8 * 0.85 * Math.max(0, top - height(c.s))));
        if (c.s > c.len * 0.94) c.phase = 'brake';
        break;
      }
      case 'brake':
        c.v = Math.max(1.2, c.v - dt * 6);
        if (c.s >= c.len) {
          c.s = 0;
          c.phase = 'station';
          c.timer = 6;
          if (this.riding?.ride === 'coaster') this.endRide();
        }
        break;
    }
    c.s = Math.min(c.len, c.s + c.v * dt);
    if (c.phase === 'station') c.s = 0;
    // Place the cars along the track, each looking along it.
    const q = new THREE.Vector3();
    c.cars.forEach((car, k) => {
      const s = c.s - k * 2.3;
      this.pointAt(s, car.position);
      this.pointAt(s + 0.6, q);
      car.lookAt(q);
    });
    // Arms up (and a whoop) on the way down.
    const falling = c.phase === 'free' && height(c.s + 2) < height(c.s) - 0.3;
    c.riders.pose.wave = falling ? 1 : 0;
    c.riders.pose.mouth = falling ? 1 : 0.2;
    if (falling && Math.random() < dt * 0.6) this.engine.events.emit('npc:say', { x: c.cars[0]!.position.x, y: c.cars[0]!.position.y + 1.5, z: c.cars[0]!.position.z, kid: true, text: '😆', id: 99001 });
  }

  /** Coaster seat k (car k/2, left or right). */
  private coasterSeat(k: number, out: Seat): void {
    const car = this.coaster?.cars[Math.floor(k / 2)];
    if (!car) return;
    const side = k % 2 === 0 ? -0.35 : 0.35;
    // Right against the seat back, so the knees fit behind the board in front.
    out.pos.set(side, 0.35, -0.44).applyQuaternion(car.quaternion).add(car.position);
    out.rot.setFromQuaternion(car.quaternion, 'YXZ');
  }

  // ---- the Ferris wheel -----------------------------------------------------------------------

  private buildFerris(kit: Kit, group: THREE.Group): void {
    const hub = new THREE.Vector3(-790, G + 17, 700);
    // One A-frame behind the wheel (west); the gondolas hang on the open east side, so riders see the park.
    for (const dz of [-6, 6]) {
      const leg = new THREE.CylinderGeometry(0.35, 0.45, 18.5, 8).rotateX((dz / 6) * 0.33);
      kit.geo(leg, kit.at(hub.x - 2.2, G + 8.6, hub.z + dz * 0.5), 0xf4f4f0, { metal: 0.5 });
    }
    kit.geo(new THREE.CylinderGeometry(0.35, 0.35, 4.4, 10).rotateZ(Math.PI / 2), kit.at(hub.x - 0.2, hub.y, hub.z), 0xf4f4f0, { metal: 0.5 });
    kit.box(hub.x - 3, G, hub.z - 8, hub.x + 3, G + 0.4, hub.z + 8, 0x9aa0a8);
    const wheel = new THREE.Group();
    wheel.position.copy(hub);
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, metalness: 0.5, roughness: 0.3 });
    const lights = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffb020, emissiveIntensity: 1.2 });
    for (const x of [-1.2, 1.2]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(14, 0.22, 8, 64).rotateY(Math.PI / 2), white);
      rim.position.x = x;
      wheel.add(rim);
      const glow = new THREE.Mesh(new THREE.TorusGeometry(14.3, 0.08, 6, 64).rotateY(Math.PI / 2), lights);
      glow.position.x = x;
      wheel.add(glow);
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 14, 5), white);
      spoke.position.set(0, Math.sin(a) * 7, Math.cos(a) * 7);
      spoke.rotation.x = -a + Math.PI / 2;
      wheel.add(spoke);
    }
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 3, 16).rotateZ(Math.PI / 2), white));
    group.add(wheel);
    const gondolas: THREE.Group[] = [];
    for (let k = 0; k < 12; k++) {
      const g = new THREE.Group();
      // An open basket: floor, low sides, four posts and a pointy roof, so you see who's riding.
      const paint = new THREE.MeshStandardMaterial({ color: BRIGHT[k % BRIGHT.length] ?? 0xff5a4f, roughness: 0.4 });
      const floor = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 1.8), paint);
      floor.position.y = -2.2;
      g.add(floor);
      for (const [w, d, x, z] of [[1.6, 0.08, 0, -0.86], [1.6, 0.08, 0, 0.86], [0.08, 1.8, -0.76, 0], [0.08, 1.8, 0.76, 0]] as const) {
        const side = new THREE.Mesh(new THREE.BoxGeometry(w, 0.55, d), paint);
        side.position.set(x, -1.9, z);
        g.add(side);
      }
      for (const [x, z] of [[-0.74, -0.84], [0.74, -0.84], [-0.74, 0.84], [0.74, 0.84]] as const) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.5, 5), white);
        post.position.set(x, -1.4, z);
        g.add(post);
      }
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.6, 4).rotateY(Math.PI / 4), new THREE.MeshStandardMaterial({ color: 0xf4f4f0 }));
      roof.position.y = -0.45;
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.12), white);
      hanger.position.x = -0.9;
      g.add(roof, hanger);
      g.traverse((o) => (o.castShadow = true));
      group.add(g);
      gondolas.push(g);
    }
    this.ferris = { wheel, gondolas, hub, angle: 0, riders: { looks: this.someLooks(12, 0.5), pose: pose() } };
  }

  private animateFerris(dt: number): void {
    const f = this.ferris;
    if (!f) return;
    f.angle += dt * ((Math.PI * 2) / 70);
    f.wheel.rotation.x = f.angle;
    f.gondolas.forEach((g, k) => {
      const a = f.angle + (k / f.gondolas.length) * Math.PI * 2;
      g.position.set(f.hub.x + 2.4, f.hub.y - Math.cos(a) * 14, f.hub.z + Math.sin(a) * 14);
      g.rotation.z = Math.sin(this.time * 0.8 + k) * 0.05;
    });
  }

  private ferrisSeat(k: number, out: Seat): void {
    const g = this.ferris?.gondolas[k];
    if (!g) return;
    // Facing the wheel: the camera behind you hangs in the open air with the whole park around.
    out.pos.set(g.position.x + 0.3, g.position.y - 2.1, g.position.z);
    out.rot.set(0, -Math.PI / 2, 0);
  }

  // ---- the carousel ---------------------------------------------------------------------------

  private buildCarousel(kit: Kit, group: THREE.Group): void {
    const { x: rx, z } = RIDES.carousel;
    const x = rx - 8;
    kit.cyl(x, G, z, 7, 0.6, 0xd8b050, true);
    // An invisible lid under the canopy keeps the follow camera underneath it.
    kit.solid(x - 5.2, G + 4.0, z - 5.2, x + 5.2, G + 7.4, z + 5.2);
    const platform = new THREE.Group();
    platform.position.set(x, G + 0.6, z);
    const gold = new THREE.MeshStandardMaterial({ color: 0xd8b050, metalness: 0.8, roughness: 0.3 });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 6.6, 0.2, 32), new THREE.MeshStandardMaterial({ color: 0xf8f0d0 }));
    platform.add(floor);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(7.4, 2.8, 24), new THREE.MeshStandardMaterial({ color: 0xff7eb6, roughness: 0.5 }));
    canopy.position.y = 5.4;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 0.7, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xffd23f, side: THREE.DoubleSide, emissive: 0x6a4a00, emissiveIntensity: 0.4 }));
    stripe.position.y = 3.8;
    const center = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 4, 16), new THREE.MeshStandardMaterial({ color: 0x3fa7ff }));
    center.position.y = 2;
    platform.add(canopy, stripe, center);
    const horses: THREE.Object3D[] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.6, 6), gold);
      pole.position.set(Math.cos(a) * 5, 2, Math.sin(a) * 5);
      platform.add(pole);
      const horse = new THREE.Group();
      const color = k % 2 ? 0xffffff : 0x8a5a36;
      const hb = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.9, 4, 8).rotateX(Math.PI / 2), hb);
      const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.5, 4, 8), hb);
      neck.position.set(0, 0.35, 0.55);
      neck.rotation.x = 0.5;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.25, 0.45), hb);
      head.position.set(0, 0.65, 0.75);
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.4), new THREE.MeshStandardMaterial({ color: BRIGHT[k % BRIGHT.length] ?? 0xff5a4f }));
      saddle.position.y = 0.3;
      horse.add(body, neck, head, saddle);
      horse.position.set(Math.cos(a) * 5, 1.2, Math.sin(a) * 5);
      horse.rotation.y = -a;
      platform.add(horse);
      horses.push(horse);
    }
    platform.traverse((o) => (o.castShadow = true));
    group.add(platform);
    this.carousel = { platform, horses, angle: 0, riders: { looks: this.someLooks(10, 0.75), pose: pose() } };
  }

  private animateCarousel(dt: number): void {
    const c = this.carousel;
    if (!c) return;
    c.angle += dt * 0.55;
    c.platform.rotation.y = -c.angle;
    c.horses.forEach((h, k) => (h.position.y = 1.1 + Math.sin(this.time * 2.2 + k * 1.3) * 0.35));
  }

  private carouselSeat(k: number, out: Seat): void {
    const c = this.carousel;
    const h = c?.horses[k];
    if (!c || !h) return;
    h.updateWorldMatrix(true, false);
    out.pos.setFromMatrixPosition(h.matrixWorld);
    out.pos.y += 0.05;
    out.rot.set(0, -c.angle - (k / 10) * Math.PI * 2, 0);
  }

  // ---- the swing ride -------------------------------------------------------------------------

  private buildSwing(kit: Kit, group: THREE.Group): void {
    const x = RIDES.swing.x - 9;
    const z = RIDES.swing.z;
    kit.cyl(x, G, z, 1.1, 12, 0xffd23f);
    const top = new THREE.Group();
    top.position.set(x, G + 12, z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2, 24), new THREE.MeshStandardMaterial({ color: 0x3fa7ff, roughness: 0.4 }));
    cap.position.y = 0.8;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.5, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xff5a4f, side: THREE.DoubleSide }));
    top.add(cap, ring);
    group.add(top);
    const chairs: THREE.Group[] = [];
    const chain = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.8 });
    for (let k = 0; k < 16; k++) {
      const c = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.6), new THREE.MeshStandardMaterial({ color: BRIGHT[k % BRIGHT.length] ?? 0xff5a4f }));
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 5, 4), chain);
      line.position.y = 2.5;
      c.add(seat, line);
      group.add(c);
      chairs.push(c);
    }
    this.swing = { top, chairs, angle: 0, speed: 0, cycle: 0, riders: { looks: this.someLooks(16, 0.5), pose: pose() } };
  }

  private animateSwing(dt: number): void {
    const s = this.swing;
    if (!s) return;
    // A 30 s cycle: speed up, whirl, slow down, stop to let people on and off.
    s.cycle = (s.cycle + dt) % 30;
    const target = s.cycle < 4 ? s.cycle / 4 : s.cycle < 18 ? 1 : s.cycle < 23 ? (23 - s.cycle) / 5 : 0;
    s.speed += (target - s.speed) * Math.min(1, dt * 2);
    s.angle += dt * s.speed * 1.4;
    s.top.rotation.y = s.angle;
    s.riders.pose.wave = s.speed > 0.8 ? 1 : 0;
    const out = 4 + s.speed * 4;
    const swingOut = s.speed * 0.9;
    s.chairs.forEach((c, k) => {
      const a = s.angle + (k / s.chairs.length) * Math.PI * 2;
      const r = out;
      c.position.set(s.top.position.x + Math.cos(a) * r, s.top.position.y - 5 + swingOut * 2.2, s.top.position.z - Math.sin(a) * r);
      c.rotation.set(0, a, -swingOut * 0.9);
    });
  }

  private swingSeat(k: number, out: Seat): void {
    const c = this.swing?.chairs[k];
    if (!c) return;
    out.pos.copy(c.position).add(new THREE.Vector3(0, 0.05, 0));
    out.rot.set(0, c.rotation.y - Math.PI / 2, 0);
  }

  // ---- the drop tower -------------------------------------------------------------------------

  private buildDrop(kit: Kit, group: THREE.Group): void {
    const x = RIDES.drop.x - 9;
    const z = RIDES.drop.z;
    kit.cyl(x, G, z, 1.3, 42, 0xb07bff);
    for (let h = 4; h < 42; h += 4) kit.geo(new THREE.TorusGeometry(1.35, 0.08, 6, 24).rotateX(Math.PI / 2), kit.at(x, G + h, z), 0xffd23f, { emissive: 0xffd23f });
    kit.geo(new THREE.ConeGeometry(2, 3, 16), kit.at(x, G + 43.5, z), 0xff5a4f);
    const car = new THREE.Group();
    car.position.set(x, G + 1, z);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.35, 8, 24).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff9f43, metalness: 0.4 }));
    car.add(ring);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.0, 0.3), new THREE.MeshStandardMaterial({ color: 0x2a2c30 }));
      seat.position.set(Math.cos(a) * 2.4, 0.2, Math.sin(a) * 2.4);
      seat.rotation.y = -a + Math.PI / 2;
      car.add(seat);
    }
    group.add(car);
    this.drop = { car, cycle: 0, y: 0, riders: { looks: this.someLooks(8, 0.4), pose: pose() } };
  }

  private animateDrop(dt: number): void {
    const d = this.drop;
    if (!d) return;
    // Wait 6 s, up slowly for 12 s, a breathless pause, then whoosh down and bounce.
    d.cycle = (d.cycle + dt) % 26;
    const t = d.cycle;
    const top = 36;
    let y = 0;
    if (t < 6) y = 0;
    else if (t < 18) y = ((t - 6) / 12) * top;
    else if (t < 21) y = top;
    else if (t < 22.6) y = top * (1 - ((t - 21) / 1.6) ** 2);
    else y = Math.abs(Math.sin((t - 22.6) * 3)) * Math.max(0, 1.5 - (t - 22.6) * 0.45);
    if (t >= 21 && t - dt < 21) this.engine.events.emit('npc:say', { x: d.car.position.x, y: G + top, z: d.car.position.z, kid: true, text: '😱', id: 99002 });
    d.y = y;
    d.car.position.y = G + 1 + y;
    d.riders.pose.wave = t >= 21 && t < 23 ? 1 : 0;
    d.riders.pose.mouth = t >= 21 && t < 23 ? 1 : 0.2;
    if (t < dt) d.riders.looks = this.someLooks(8, 0.4);
  }

  private dropSeat(k: number, out: Seat): void {
    const d = this.drop;
    if (!d) return;
    const a = (k / 8) * Math.PI * 2;
    out.pos.set(d.car.position.x + Math.cos(a) * 2.75, d.car.position.y - 0.25, d.car.position.z + Math.sin(a) * 2.75);
    out.rot.set(0, -a + Math.PI / 2, 0);
  }

  // ---- bumper cars ------------------------------------------------------------------------------

  private buildBumper(kit: Kit, group: THREE.Group): void {
    const cx = RIDES.bumper.x - 14;
    const cz = RIDES.bumper.z;
    kit.box(cx - 12, G, cz - 7, cx + 12, G + 0.3, cz + 7, 0x3a3f45);
    for (const [x0, z0, x1, z1] of [[cx - 12.3, cz - 7.3, cx + 12.3, cz - 7], [cx - 12.3, cz + 7, cx + 12.3, cz + 7.3], [cx - 12.3, cz - 7, cx - 12, cz + 7], [cx + 12, cz - 7, cx + 12.3, cz + 4]] as const) {
      kit.box(x0, G, z0, x1, G + 0.9, z1, 0xffd23f);
    }
    kit.box(cx - 12.5, G + 4.2, cz - 7.5, cx + 12.5, G + 4.4, cz + 7.5, 0x1d2a44, false);
    for (const [px, pz] of [[-12, -7], [12, -7], [-12, 7], [12, 7]] as const) kit.cyl(cx + px, G, cz + pz, 0.2, 4.2, 0xf4f4f0, false);
    const cars: NonNullable<ThemePark['bumper']>['cars'] = [];
    for (let k = 0; k < 7; k++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 1.8), new THREE.MeshStandardMaterial({ color: BRIGHT[k % BRIGHT.length] ?? 0xff5a4f, roughness: 0.3, metalness: 0.3 }));
      body.position.y = 0.45;
      const bumper = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.12, 6, 20).rotateX(Math.PI / 2).scale(0.85, 1, 1.15), new THREE.MeshStandardMaterial({ color: 0x1c1c1c }));
      bumper.position.y = 0.3;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 4), new THREE.MeshStandardMaterial({ color: 0x9aa0a8 }));
      pole.position.set(0, 2.1, -0.7);
      g.add(body, bumper, pole);
      group.add(g);
      const a = this.rng.range(0, Math.PI * 2);
      cars.push({ g, x: cx + this.rng.range(-9, 9), z: cz + this.rng.range(-5, 5), vx: Math.cos(a) * 3, vz: Math.sin(a) * 3, h: a, look: randomLook(this.rng) });
    }
    this.bumper = { cars, mine: -1 };
  }

  private animateBumper(dt: number): void {
    const b = this.bumper;
    if (!b) return;
    const cx = RIDES.bumper.x - 14;
    const cz = RIDES.bumper.z;
    const input = this.engine.input.snapshot;
    b.cars.forEach((c, k) => {
      if (k === b.mine) {
        // You drive: stick forward/back and left/right.
        c.h -= input.moveX * dt * 2.4;
        const thrust = input.moveY * 6;
        c.vx += Math.sin(c.h) * thrust * dt;
        c.vz += Math.cos(c.h) * thrust * dt;
      } else {
        // Everyone else wanders about, steering now and then.
        if (Math.random() < dt * 0.6) c.h += this.rng.range(-1.5, 1.5);
        c.vx += Math.sin(c.h) * 3 * dt;
        c.vz += Math.cos(c.h) * 3 * dt;
      }
      c.vx *= 1 - dt * 0.8;
      c.vz *= 1 - dt * 0.8;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      if (Math.abs(c.x - cx) > 11) {
        c.x = cx + Math.sign(c.x - cx) * 11;
        c.vx = -c.vx * 0.8;
        if (k !== b.mine) c.h = Math.atan2(-Math.sin(c.h), Math.cos(c.h));
      }
      if (Math.abs(c.z - cz) > 6) {
        c.z = cz + Math.sign(c.z - cz) * 6;
        c.vz = -c.vz * 0.8;
        if (k !== b.mine) c.h = Math.PI - c.h;
      }
    });
    // Bump!
    for (let i = 0; i < b.cars.length; i++) {
      for (let j = i + 1; j < b.cars.length; j++) {
        const p = b.cars[i]!;
        const q = b.cars[j]!;
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.9 || d < 1e-3) continue;
        const nx = dx / d;
        const nz = dz / d;
        const push = (1.9 - d) / 2;
        p.x -= nx * push;
        p.z -= nz * push;
        q.x += nx * push;
        q.z += nz * push;
        const rel = (q.vx - p.vx) * nx + (q.vz - p.vz) * nz;
        if (rel < 0) {
          p.vx += nx * rel;
          p.vz += nz * rel;
          q.vx -= nx * rel;
          q.vz -= nz * rel;
          if (Math.abs(rel) > 1.2) {
            this.engine.events.emit('vehicle:bump', { x: (p.x + q.x) / 2, y: G + 0.6, z: (p.z + q.z) / 2, strength: Math.min(3, Math.abs(rel)) });
            if (i === b.mine || j === b.mine) this.engine.events.emit('npc:say', { x: q.x, y: G + 2, z: q.z, kid: true, text: this.rng.pick(['😂', '💥', 'Boem!', '😆']), id: 99003 });
          }
        }
      }
    }
    for (const c of b.cars) {
      c.g.position.set(c.x, G + 0.3, c.z);
      c.g.rotation.y = c.h;
    }
  }

  // ---- visitors -------------------------------------------------------------------------------

  private someLooks(n: number, fill: number): Array<NpcLook | null> {
    return Array.from({ length: n }, () => (this.rng.chance(fill) ? randomLook(this.rng) : null));
  }

  private spawnVisitor(): void {
    const look = randomLook(this.rng);
    const p = new Pedestrian(99100 + this.visitors.length, look, look.scale < 0.8 ? 1.15 : 1.3);
    const x = this.rng.range(Z.x0 + 16, Z.x1 - 10);
    const z = this.rng.pick([CZ, Z.z1 - 16, Z.z0 + 98, CZ + this.rng.range(-4, 4)]);
    p.pos.set(x, TOP, z);
    p.appear = 1;
    this.visitors.push(p);
    this.wander(p);
  }

  /** Off to somewhere fun: a ride's entrance, a food stand, the avenue. */
  private wander(p: Pedestrian): void {
    const spots = [...Object.values(RIDES).map((r) => ({ x: r.x + this.rng.range(0.5, 3), z: r.z + this.rng.range(-2, 2) })), { x: -616, z: 705 }, { x: -616, z: 665 }, { x: -718, z: 738 }, { x: this.rng.range(Z.x0 + 20, Z.x1 - 10), z: CZ + this.rng.range(-4, 4) }];
    const to = this.rng.pick(spots);
    p.setRoute([{ x: to.x, z: to.z, crossing: false }], { kind: 'look', x: to.x, y: TOP, z: to.z, facing: Math.atan2(to.x - p.pos.x, to.z - p.pos.z) });
    if (this.rng.chance(0.15)) this.bubbles.say(p.id, this.rng.pick(['🎢!', '🍦', '😄', '🎡', '🍿', '🤩']), 2);
  }

  private draw(): void {
    const r = this.renderer;
    r.begin();
    for (const v of this.visitors) r.add(v.pos, v.heading, v.look, v.pose);
    // Riders in the seats (everyone sitting; arms up when it gets exciting).
    const seat: Seat = { pos: new THREE.Vector3(), rot: new THREE.Euler() };
    const put = (rd: Riders | undefined, n: number, at: (k: number, out: Seat) => void, skip: number): void => {
      if (!rd) return;
      rd.pose.time = this.time;
      for (let k = 0; k < n; k++) {
        const look = rd.looks[k];
        if (!look || k === skip) continue;
        at(k, seat);
        r.add(seat.pos, seat.rot.y, look, rd.pose);
      }
    };
    const mine = (id: RideId): number => (this.riding?.ride === id ? this.riding.seat : -1);
    put(this.coaster?.riders, 8, (k, o) => this.coasterSeat(k, o), mine('coaster'));
    put(this.ferris?.riders, 12, (k, o) => this.ferrisSeat(k, o), mine('ferris'));
    put(this.carousel?.riders, 10, (k, o) => this.carouselSeat(k, o), mine('carousel'));
    put(this.swing?.riders, 16, (k, o) => this.swingSeat(k, o), mine('swing'));
    put(this.drop?.riders, 8, (k, o) => this.dropSeat(k, o), mine('drop'));
    if (this.bumper) {
      const bp = pose();
      this.bumper.cars.forEach((c, k) => {
        if (k === this.bumper?.mine) return;
        r.add(new THREE.Vector3(c.x, G + 0.35, c.z), c.h, c.look, bp);
      });
    }
    r.commit();
  }

  // ---- riding -----------------------------------------------------------------------------------

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('park', text, 'hand');
  }

  /** Near a ride's entrance: "E Ride the roller coaster (🪙3)". */
  private offerRides(): void {
    const p = this.player.renderPosition;
    if (this.player.driving || this.player.indoors || this.player.busy) {
      this.prompt(null);
      return;
    }
    let near: RideId | null = null;
    for (const [id, r] of Object.entries(RIDES) as Array<[RideId, (typeof RIDES)[RideId]]>) {
      if (Math.hypot(p.x - r.x, p.z - r.z) < 2.6) near = id;
    }
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    // The coaster boards while the train is in the station; the swing ride and drop tower while they stand still.
    const away =
      (near === 'coaster' && this.coaster?.phase !== 'station') ||
      (near === 'drop' && (this.drop?.cycle ?? 0) > 5) ||
      (near === 'swing' && (this.swing?.cycle ?? 0) < 23 && (this.swing?.cycle ?? 0) > 1.5);
    this.prompt(near ? (away ? `⏳ ${t('rideWait')}` : `${RIDES[near].emoji} ${t('rideOn')}: ${t(RIDES[near].name)} · 🪙${TICKET}`) : null);
    if (near && !away && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('park')) this.board(near);
  }

  private board(id: RideId): void {
    // A ticket (short of coins? the ride operator lets you on anyway, just this once).
    const m = this.money;
    if (m && m.canAfford(TICKET)) m.spend(TICKET, 'moneyRide');
    else this.engine.events.emit('ui:toast', { icon: 'hand', text: 'rideFree' });
    const seat = id === 'ferris' ? this.bottomGondola() : id === 'carousel' ? this.rng.int(0, 9) : 0;
    this.player.beginRide();
    this.prompt(null);
    const extra: Record<RideId, number> = { coaster: 1, ferris: 6, carousel: 2, swing: 3, drop: 5, bumper: 2 };
    const target = { renderPosition: this.player.renderPosition.clone(), velocity: new THREE.Vector3(), facing: 0, collider: this.player.collider, cameraDistance: extra[id], cameraHeight: 1.2, cameraFollowFast: true };
    // How long you stay on: one full turn of the wheel, until the swing ride or drop tower stops, a round of bumper cars.
    const swingLeft = this.swing ? ((23 - this.swing.cycle + 30) % 30) + 0.5 : 20;
    const dropLeft = this.drop ? 25 - this.drop.cycle : 20;
    const duration: Record<RideId, number> = { coaster: 999, ferris: 70, carousel: 30, swing: swingLeft, drop: dropLeft, bumper: 45 };
    this.riding = { ride: id, t: 0, seat, target, duration: duration[id] };
    if (id === 'bumper' && this.bumper) this.bumper.mine = 0;
    this.cameraRig.setTarget(target, true);
    this.engine.events.emit('ui:toast', { icon: 'hand', text: id === 'bumper' ? 'rideBumperHelp' : 'rideEnjoy' });
    this.engine.events.emit('building:door', { revolving: true });
    this.engine.events.emit('park:ride', { ride: id });
  }

  private bottomGondola(): number {
    const f = this.ferris;
    if (!f) return 0;
    let best = 0;
    let lowest = Infinity;
    f.gondolas.forEach((g, k) => {
      if (g.position.y < lowest) {
        lowest = g.position.y;
        best = k;
      }
    });
    return best;
  }

  private ride(dt: number): void {
    const r = this.riding;
    if (!r) return;
    r.t += dt;
    const seat: Seat = { pos: new THREE.Vector3(), rot: new THREE.Euler() };
    let cheer = false;
    switch (r.ride) {
      case 'coaster':
        this.coasterSeat(r.seat, seat);
        cheer = (this.coaster?.riders.pose.wave ?? 0) > 0.5;
        break;
      case 'ferris':
        this.ferrisSeat(r.seat, seat);
        cheer = r.t > 30 && r.t < 40; // waving from the very top
        break;
      case 'carousel':
        this.carouselSeat(r.seat, seat);
        break;
      case 'swing':
        this.swingSeat(r.seat, seat);
        cheer = (this.swing?.speed ?? 0) > 0.8;
        break;
      case 'drop':
        this.dropSeat(r.seat, seat);
        cheer = (this.drop?.riders.pose.wave ?? 0) > 0.5;
        break;
      case 'bumper': {
        const c = this.bumper?.cars[0];
        if (c) {
          seat.pos.set(c.x, G + 0.35, c.z);
          seat.rot.set(0, c.h, 0);
        }
        break;
      }
    }
    this.player.poseRide(dt, seat.pos, seat.rot, cheer);
    r.target.velocity.subVectors(seat.pos, r.target.renderPosition).divideScalar(Math.max(dt, 1e-3));
    r.target.renderPosition.copy(seat.pos);
    // On the carousel the camera looks outward from under the canopy instead of along the ride.
    r.target.facing = r.ride === 'carousel' ? Math.atan2(seat.pos.x - (RIDES.carousel.x - 8), seat.pos.z - RIDES.carousel.z) : seat.rot.y;
    // Slow rides never swing the camera round by themselves: start it right behind you.
    if (r.t <= dt + 1e-4) this.cameraRig.yaw = r.target.facing + Math.PI;
    // The gentle rides (carousel, bumper cars) let you hop off whenever you like.
    const hopOff = r.ride === 'carousel' || r.ride === 'bumper';
    this.prompt(hopOff ? this.engine.i18n.t('getOut') : null);
    if (r.t > r.duration || (hopOff && r.t > 1 && this.engine.input.snapshot.interactPressed)) this.endRide();
  }

  private endRide(): void {
    const r = this.riding;
    if (!r) return;
    this.riding = null;
    if (this.bumper) this.bumper.mine = -1;
    this.prompt(null);
    const exit = RIDES[r.ride];
    this.player.endRide(new THREE.Vector3(exit.x + 1.5, r.ride === 'coaster' ? G + 1.6 : TOP, exit.z), Math.PI / 2);
    this.cameraRig.setTarget(this.player, true);
    this.engine.events.emit('ui:toast', { icon: 'hand', text: 'rideDone' });
  }
}
