import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { Random } from '../../core/Random';
import { SoftPoints } from '../../effects/SoftPoints';
import { INTERIOR_LAYER, type InteriorKit } from '../InteriorKit';

/**
 * The light inside a church, in layers (cheapest first; the costly ones
 * only on higher graphics settings):
 *
 * 1. colour temperature: every light is given in kelvin (candles ~1900 K,
 *    oil lamps 2700 K, picture lights 3000 K, sunlight 5600 K, skylight 7000 K);
 * 2. stained glass: generated windows (lancets with medallions, round roses)
 *    that glow by day and go deep blue at night;
 * 3. light shafts: soft beams from the sunny windows down to the floor, with
 *    slowly drifting dust motes in them;
 * 4. coloured light on the floor where the beams land (the glass's colours,
 *    blurred, added on top);
 * 5. candles that flicker (each stand with its own small light);
 * 6. a polished marble floor that really reflects the church (high/ultra),
 *    softened so it reads as stone, not a mirror.
 */

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** Colour of a black body at `k` kelvin (Tanner Helland's fit), as a linear THREE.Color. */
export function kelvin(k: number): THREE.Color {
  const t = k / 100;
  const clamp = (v: number): number => Math.max(0, Math.min(255, v)) / 255;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return new THREE.Color().setRGB(clamp(r), clamp(g), clamp(b), THREE.SRGBColorSpace);
}

/** The light rig (also listed in DECISIONS.md). */
export const LIGHT_K = { candle: 1900, lamp: 2700, picture: 3000, sun: 5600, sky: 7000 } as const;

// ---- stained glass ----------------------------------------------------------------------------

const GLASS_COLORS = ['#1d3f9e', '#1d3f9e', '#2557c4', '#1a2f7a', '#b3202a', '#c8362a', '#e0a526', '#2f7d3a', '#6b2f86', '#f1e6c8'];

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

function finishTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A tall lancet window: little panes of coloured glass in lead, a border and three story medallions. */
export function lancetGlass(seed: number): HTMLCanvasElement {
  const rng = new Random(seed);
  const [c, ctx] = canvas(128, 384);
  const w = c.width;
  const h = c.height;
  ctx.fillStyle = '#16110c';
  ctx.fillRect(0, 0, w, h);
  // Jittered grid of panes.
  const cols = 5;
  const rows = 16;
  const pts: Array<Array<[number, number]>> = [];
  for (let j = 0; j <= rows; j++) {
    const row: Array<[number, number]> = [];
    for (let i = 0; i <= cols; i++) {
      const edge = i === 0 || i === cols || j === 0 || j === rows;
      row.push([(i / cols) * w + (edge ? 0 : rng.range(-7, 7)), (j / rows) * h + (edge ? 0 : rng.range(-7, 7))]);
    }
    pts.push(row);
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const p = [pts[j]![i]!, pts[j]![i + 1]!, pts[j + 1]![i + 1]!, pts[j + 1]![i]!];
      ctx.fillStyle = rng.pick(GLASS_COLORS);
      ctx.globalAlpha = rng.range(0.82, 1);
      ctx.beginPath();
      p.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Medallions: a red or blue ring with a little figure (a head with a halo, a robe).
  for (const fy of [0.2, 0.47, 0.74]) {
    const cx = w / 2;
    const cy = h * fy;
    const r = w * 0.36;
    ctx.fillStyle = rng.next() < 0.5 ? '#b3202a' : '#2557c4';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rng.pick(['#1a2f7a', '#7a1a22', '#2f7d3a']);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0a526';
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.35, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3dcc0';
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.35, r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rng.pick(['#f1e6c8', '#2f7d3a', '#c8362a', '#6b2f86']);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.3, cy + r * 0.55);
    ctx.lineTo(cx + r * 0.3, cy + r * 0.55);
    ctx.lineTo(cx + r * 0.12, cy - r * 0.2);
    ctx.lineTo(cx - r * 0.12, cy - r * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#16110c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Lead lines between the panes.
  ctx.strokeStyle = '#16110c';
  ctx.lineWidth = 2.5;
  for (let j = 0; j <= rows; j++) {
    ctx.beginPath();
    pts[j]!.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }
  for (let i = 0; i <= cols; i++) {
    ctx.beginPath();
    for (let j = 0; j <= rows; j++) {
      const [x, y] = pts[j]![i]!;
      if (j === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Border of small red and white squares.
  for (let y = 0; y < h; y += 8) {
    for (const x of [0, w - 7]) {
      ctx.fillStyle = (y / 8) % 2 === 0 ? '#b3202a' : '#f1e6c8';
      ctx.fillRect(x + 1, y + 1, 6, 6);
    }
  }
  return c;
}

/** A round rose window: Mary and the Child in the middle, petals, rings of medallions. */
export function roseGlass(seed: number): HTMLCanvasElement {
  const rng = new Random(seed);
  const [c, ctx] = canvas(512, 512);
  const cx = 256;
  const cy = 256;
  ctx.fillStyle = '#16110c';
  ctx.fillRect(0, 0, 512, 512);
  const ring = (r0: number, r1: number, n: number, colors: string[], offset = 0): void => {
    for (let i = 0; i < n; i++) {
      const a0 = ((i + offset) / n) * Math.PI * 2;
      const a1 = ((i + 1 + offset) / n) * Math.PI * 2;
      ctx.fillStyle = colors[i % colors.length] ?? '#1d3f9e';
      ctx.beginPath();
      ctx.arc(cx, cy, r1, a0, a1);
      ctx.arc(cx, cy, r0, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    }
  };
  ring(200, 254, 32, ['#1d3f9e', '#b3202a', '#2557c4', '#e0a526']);
  ring(130, 200, 16, ['#2557c4', '#1a2f7a']);
  ring(60, 130, 12, ['#b3202a', '#1d3f9e', '#6b2f86', '#1d3f9e']);
  // Medallions in the middle ring and petals in the inner ring.
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    const r = 165;
    ctx.fillStyle = rng.pick(['#b3202a', '#e0a526', '#2f7d3a', '#c8362a']);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3dcc0';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r - 6, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    ctx.fillStyle = rng.pick(['#e0a526', '#f1e6c8', '#2f7d3a']);
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * 95, cy + Math.sin(a) * 95, 30, 12, a, 0, Math.PI * 2);
    ctx.fill();
  }
  // The centre: Mary in blue with the Child, both with golden halos.
  ctx.fillStyle = '#e0a526';
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1d3f9e';
  ctx.beginPath();
  ctx.moveTo(cx - 32, cy + 48);
  ctx.lineTo(cx + 32, cy + 48);
  ctx.lineTo(cx + 12, cy - 18);
  ctx.lineTo(cx - 12, cy - 18);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f7d774';
  ctx.beginPath();
  ctx.arc(cx, cy - 28, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f3dcc0';
  ctx.beginPath();
  ctx.arc(cx, cy - 28, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f1e6c8';
  ctx.beginPath();
  ctx.arc(cx + 10, cy + 6, 11, 0, Math.PI * 2);
  ctx.fill();
  // Lead: rings and spokes.
  ctx.strokeStyle = '#16110c';
  ctx.lineWidth = 5;
  for (const r of [58, 60, 130, 200, 254]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 4;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r0 = i % 2 === 0 ? 60 : 130;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * 254, cy + Math.sin(a) * 254);
    ctx.stroke();
  }
  return c;
}

/** Clear (slightly warm) glass in small diamond panes: St Peter's and the Lateran. */
export function clearGlass(): HTMLCanvasElement {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = '#f6efd8';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(60,50,35,0.55)';
  ctx.lineWidth = 2;
  for (let i = -128; i < 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.moveTo(i, 128);
    ctx.lineTo(i + 128, 0);
    ctx.stroke();
  }
  return c;
}

/** A blurred, smaller copy (for the coloured light falling on the floor). */
function blurred(src: HTMLCanvasElement, w: number, h: number, px: number): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  ctx.filter = `blur(${px}px)`;
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}

/** Give a ShapeGeometry UVs that stretch the texture over its bounding box. */
export function fitUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeBoundingBox();
  const box = g.boundingBox as THREE.Box3;
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - box.min.x) / Math.max(1e-6, box.max.x - box.min.x);
    uv[i * 2 + 1] = (pos.getY(i) - box.min.y) / Math.max(1e-6, box.max.y - box.min.y);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---- the light shafts ------------------------------------------------------------------------

const SHAFT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const SHAFT_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uStrength;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vWorld;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  void main() {
    float along = vUv.y;
    float nearWindow = smoothstep(1.0, 0.9, along);
    float toFloor = smoothstep(0.0, 0.45, along);
    vec3 view = normalize(cameraPosition - vWorld);
    float edge = pow(abs(dot(normalize(vN), view)), 1.8);
    float n = noise(vec2(vUv.x * 7.0 + uTime * 0.04, along * 5.0 - uTime * 0.07)) * 0.55
            + noise(vec2(vUv.x * 19.0 - uTime * 0.02, along * 13.0 + uTime * 0.05)) * 0.3 + 0.35;
    float near = smoothstep(0.6, 3.5, distance(cameraPosition, vWorld));
    float a = uStrength * nearWindow * toFloor * edge * n * near;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

interface Shaft {
  from: THREE.Vector3;
  dir: THREE.Vector3;
  length: number;
  w: number;
  h: number;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

interface Flame {
  mesh: THREE.Mesh;
  phase: number;
  base: number;
}

interface CandleStand {
  light: THREE.PointLight;
  flames: Flame[];
  spare: THREE.Mesh[];
  base: number;
}

/**
 * Everything that glows, shines or moves in the light of a church. Create
 * it in the room builder, call `update` from the room's animate, `dispose`
 * when the room goes.
 */
export class ChurchLight {
  readonly quality: Quality;
  /** 0 = day … 1 = night. */
  readonly night: number;
  /** Direction the sunlight travels (into the room, downward). */
  readonly sunDir: THREE.Vector3;
  private readonly kit: InteriorKit;
  private readonly camera: THREE.PerspectiveCamera | undefined;
  private readonly viewportHeight: number;
  private readonly owned: Array<THREE.Material | THREE.Texture | THREE.BufferGeometry> = [];
  private readonly shafts: Shaft[] = [];
  private readonly shaftMaterial: THREE.ShaderMaterial;
  private dust: SoftPoints | null = null;
  private dustState: Array<{ shaft: number; u: number; ox: number; oy: number; phase: number; speed: number; size: number }> = [];
  private readonly stands: CandleStand[] = [];
  private readonly flameMaterial: THREE.MeshBasicMaterial;
  private readonly glassCache = new Map<string, THREE.CanvasTexture>();
  private reflector: Reflector | null = null;
  private time = 0;

  constructor(kit: InteriorKit, quality: Quality, camera: THREE.PerspectiveCamera | undefined, viewportHeight: number, sunDir: THREE.Vector3) {
    this.kit = kit;
    this.quality = quality;
    this.night = kit.night;
    this.camera = camera;
    this.viewportHeight = viewportHeight;
    this.sunDir = sunDir.clone().normalize();
    const sun = kelvin(LIGHT_K.sun);
    this.shaftMaterial = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: sun.multiplyScalar(1.0) }, uTime: { value: 0 }, uStrength: { value: 0.16 * this.day } },
      vertexShader: SHAFT_VERTEX,
      fragmentShader: SHAFT_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.owned.push(this.shaftMaterial);
    this.flameMaterial = new THREE.MeshBasicMaterial({ color: kelvin(LIGHT_K.candle).multiplyScalar(4) });
    this.owned.push(this.flameMaterial);
  }

  /** How much daylight comes in (0 at night). */
  get day(): number {
    return Math.max(0, 1 - this.night * 1.15);
  }

  private get rich(): boolean {
    return this.quality === 'high' || this.quality === 'ultra';
  }

  private own<T extends THREE.Material | THREE.Texture | THREE.BufferGeometry>(x: T): T {
    this.owned.push(x);
    return x;
  }

  /** A shared stained-glass texture by kind and variant. */
  private glassTexture(kind: 'lancet' | 'rose' | 'clear', seed: number, blur = false): THREE.CanvasTexture {
    const key = `${kind}:${seed}:${blur}`;
    let t = this.glassCache.get(key);
    if (!t) {
      const src = kind === 'rose' ? roseGlass(seed) : kind === 'clear' ? clearGlass() : lancetGlass(seed);
      t = this.own(finishTexture(blur ? blurred(src, kind === 'rose' ? 96 : 48, kind === 'rose' ? 96 : 144, 5) : src));
      this.glassCache.set(key, t);
    }
    return t;
  }

  /** The glass material: glows by day (bloom picks it up), deep and dim at night. */
  glassMaterial(kind: 'lancet' | 'rose' | 'clear', seed: number): THREE.MeshBasicMaterial {
    const bright = kind === 'clear' ? 1.1 + this.day * 2.6 : 0.25 + this.day * 2.4;
    const m = new THREE.MeshBasicMaterial({ map: this.glassTexture(kind, seed), color: new THREE.Color(1, 1, 1).multiplyScalar(bright), fog: false });
    if (this.night > 0.5) m.color.multiply(new THREE.Color(0.35, 0.45, 0.85));
    return this.own(m);
  }

  /** A window pane of `shape` (ShapeGeometry in its own XY plane, facing +Z), set into the room at (x, y, z) facing `ry`. */
  window(shape: THREE.BufferGeometry, kind: 'lancet' | 'rose' | 'clear', seed: number, x: number, y: number, z: number, ry: number): void {
    const mesh = new THREE.Mesh(this.own(fitUv(shape)), this.glassMaterial(kind, seed));
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    this.kit.group.add(mesh);
  }

  /**
   * Sunlight through a window: a soft beam from (window center) along the
   * sun's direction to the floor, the glass's colours where it lands, and
   * dust motes floating in it. `w`, `h`: the window's size.
   */
  shaft(from: THREE.Vector3, w: number, h: number, kind: 'lancet' | 'rose' | 'clear', seed: number): void {
    if (this.day < 0.15) return;
    const dir = this.sunDir;
    const length = Math.min(60, (from.y - 0.05) / Math.max(0.2, -dir.y));
    const geo = this.own(new THREE.CylinderGeometry(0.5, 0.62, 1, 4, 1, true, Math.PI / 4));
    const beam = new THREE.Mesh(geo, this.shaftMaterial);
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(right, dir).normalize();
    // Orient the prism: local +Y back toward the window, X across the window's width, Z along its height.
    // (right, −dir, −up) is right-handed: right × (−dir) = −(right × dir) = −up.
    const basis = new THREE.Matrix4().makeBasis(right, dir.clone().negate(), up.clone().negate());
    beam.quaternion.setFromRotationMatrix(basis);
    beam.scale.set(w * 0.9, length, h * 0.7);
    beam.position.copy(from).addScaledVector(dir, length / 2);
    beam.renderOrder = 6;
    beam.frustumCulled = false;
    this.kit.group.add(beam);
    this.shafts.push({ from: from.clone(), dir: dir.clone(), length, w, h, right, up });
    // Where it lands: the window's colours, blurred, on the floor.
    const hit = from.clone().addScaledVector(dir, length);
    const flat = new THREE.Vector2(dir.x, dir.z);
    const stretch = 1 + Math.min(2.5, flat.length() / Math.max(0.25, -dir.y));
    const pool = new THREE.Mesh(this.own(new THREE.PlaneGeometry(w * 1.1, h * 0.55 * stretch)), this.own(new THREE.MeshBasicMaterial({
      map: this.glassTexture(kind, seed, true), color: kelvin(LIGHT_K.sun).multiplyScalar(kind === 'clear' ? 0.55 * this.day : 0.85 * this.day),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -2,
    })));
    pool.rotation.set(-Math.PI / 2, 0, Math.atan2(flat.x, -flat.y) * -1 + Math.PI);
    pool.position.set(hit.x, 0.015, hit.z);
    this.kit.group.add(pool);
  }

  /** Dust motes in every shaft (call once, after the shafts). */
  dustInShafts(): void {
    if (this.shafts.length === 0 || this.quality === 'low') return;
    const count = this.rich ? 520 : 240;
    const dust = new SoftPoints(count, true);
    const rng = new Random(77);
    const warm = kelvin(LIGHT_K.sun);
    for (let i = 0; i < count; i++) {
      this.dustState.push({ shaft: i % this.shafts.length, u: rng.next(), ox: rng.range(-0.45, 0.45), oy: rng.range(-0.45, 0.45), phase: rng.range(0, 6.28), speed: rng.range(0.006, 0.02), size: rng.range(0.012, 0.035) });
      dust.color(i, warm);
    }
    dust.points.layers.set(INTERIOR_LAYER);
    this.kit.group.add(dust.points);
    this.dust = dust;
  }

  /**
   * A stand of votive candles: `count` candles in tiers, `lit` of them burning,
   * one small warm light. Returns its index (for lighting one more).
   */
  candles(x: number, z: number, ry: number, count = 15, lit = 8, seed = 1): number {
    const kit = this.kit;
    const rng = new Random(seed);
    const brass = kit.mat(0x9a7a3a, { metal: 0.85, rough: 0.35 });
    // Tiered iron/brass stand.
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    kit.group.add(g);
    kit.geo(new THREE.CylinderGeometry(0.05, 0.08, 0.8, 8), x, 0.4, z, brass);
    const tiers = 3;
    const per = Math.ceil(count / tiers);
    const flames: Flame[] = [];
    const spare: THREE.Mesh[] = [];
    const wax = kit.mat(0xf4ecd8, { rough: 0.6 });
    let n = 0;
    for (let t = 0; t < tiers; t++) {
      const y = 0.8 + t * 0.16;
      const depth = 0.28 - t * 0.07;
      kit.geo(new THREE.BoxGeometry(1.1, 0.04, depth + 0.06), x, y, z, brass, ry);
      for (let i = 0; i < per && n < count; i++, n++) {
        const lx = -0.48 + (i + 0.5) * (0.96 / per);
        const lz = (rng.next() - 0.5) * depth * 0.6;
        const wx = x + Math.cos(ry) * lx + Math.sin(ry) * lz;
        const wz = z - Math.sin(ry) * lx + Math.cos(ry) * lz;
        kit.cylinder(wx, y + 0.02, wz, 0.022, 0.07, wax, false);
        const flame = new THREE.Mesh(this.flameGeometry(), this.flameMaterial);
        flame.position.set(wx, y + 0.115, wz);
        if (n < lit) flames.push({ mesh: flame, phase: rng.range(0, 6.28), base: 1 });
        else {
          flame.visible = false;
          spare.push(flame);
        }
        kit.group.add(flame);
      }
    }
    const light = new THREE.PointLight(kelvin(LIGHT_K.candle), 0, 7, 2);
    light.position.set(x, 1.35, z);
    kit.group.add(light);
    const base = 1.4 + lit * 0.18;
    this.stands.push({ light, flames, spare, base });
    return this.stands.length - 1;
  }

  private flameGeo: THREE.BufferGeometry | null = null;
  private flameGeometry(): THREE.BufferGeometry {
    if (!this.flameGeo) {
      const g = new THREE.SphereGeometry(0.018, 8, 6);
      g.scale(1, 2.4, 1);
      this.flameGeo = this.own(g);
    }
    return this.flameGeo;
  }

  /** Light one more candle on stand `i` (true if there was one left). */
  lightCandle(i: number): boolean {
    const s = this.stands[i];
    const m = s?.spare.shift();
    if (!s || !m) return false;
    m.visible = true;
    s.flames.push({ mesh: m, phase: Math.random() * 6.28, base: 0.2 });
    s.base += 0.18;
    return true;
  }

  /** A single flickering flame on a tall candle (altar candles, chandeliers). */
  flame(x: number, y: number, z: number, scale = 1): void {
    const m = new THREE.Mesh(this.flameGeometry(), this.flameMaterial);
    m.position.set(x, y, z);
    m.scale.setScalar(scale);
    this.kit.group.add(m);
    if (this.stands.length === 0) this.stands.push({ light: new THREE.PointLight(0, 0, 1), flames: [], spare: [], base: 0 });
    this.stands[0]?.flames.push({ mesh: m, phase: Math.random() * 6.28, base: scale });
  }

  /**
   * Polished marble that mirrors the church (high/ultra): a soft, faint
   * reflection over the floor texture. Lower settings rely on the room's
   * environment gloss instead.
   */
  reflectiveFloor(w: number, d: number, cx = 0, cz = 0, strength = 0.22): void {
    if (!this.rich || !this.camera) return;
    const scale = this.quality === 'ultra' ? 0.7 : 0.45;
    const h = Math.max(256, Math.round(this.viewportHeight * scale));
    const aspect = this.camera.aspect || 16 / 9;
    const reflector = new Reflector(new THREE.PlaneGeometry(w, d), {
      textureWidth: Math.round(h * aspect), textureHeight: h, clipBias: 0.003, multisample: 0,
      shader: {
        name: 'MarbleReflection',
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uStrength: { value: strength } },
        vertexShader: /* glsl */ `
          uniform mat4 textureMatrix;
          varying vec4 vUv;
          #include <common>
          #include <logdepthbuf_pars_vertex>
          void main() {
            vUv = textureMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 color;
          uniform sampler2D tDiffuse;
          uniform float uStrength;
          varying vec4 vUv;
          #include <logdepthbuf_pars_fragment>
          void main() {
            #include <logdepthbuf_fragment>
            vec2 uv = vUv.xy / vUv.w;
            float o = 0.0035;
            vec3 c = texture2D(tDiffuse, uv).rgb * 0.36
              + (texture2D(tDiffuse, uv + vec2(o, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(o, 0.0)).rgb
              + texture2D(tDiffuse, uv + vec2(0.0, o * 1.6)).rgb + texture2D(tDiffuse, uv - vec2(0.0, o * 1.6)).rgb) * 0.16;
            gl_FragColor = vec4(c * color, uStrength);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      },
    });
    const mat = reflector.material as THREE.ShaderMaterial;
    mat.transparent = true;
    mat.depthWrite = false;
    (mat.uniforms.color as THREE.IUniform).value = new THREE.Color(0xfff4e6);
    reflector.camera.layers.set(INTERIOR_LAYER);
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(cx, 0.01, cz);
    reflector.renderOrder = 1;
    this.kit.group.add(reflector);
    this.reflector = reflector;
  }

  /** Every frame (the room's animate). */
  update(dt: number): void {
    this.time += dt;
    (this.shaftMaterial.uniforms.uTime as THREE.IUniform).value = this.time;
    // Candles: each flame dances on its own; the stand's light follows their sum.
    for (const s of this.stands) {
      let sum = 0;
      for (const f of s.flames) {
        f.base = Math.min(1, f.base + dt * 0.8);
        const k = 0.85 + Math.sin(this.time * 9.3 + f.phase) * 0.08 + Math.sin(this.time * 23.7 + f.phase * 2.1) * 0.05 + (Math.random() - 0.5) * 0.06;
        f.mesh.scale.set(f.base * (0.9 + (1 - k) * 0.5), f.base * k * 1.1, f.base * (0.9 + (1 - k) * 0.5));
        sum += k;
      }
      if (s.flames.length > 0) s.light.intensity = s.base * (sum / s.flames.length);
    }
    // Dust drifting slowly through the light.
    const d = this.dust;
    if (d && this.camera) {
      const p = new THREE.Vector3();
      this.dustState.forEach((m, i) => {
        const sh = this.shafts[m.shaft];
        if (!sh) return;
        m.u = (m.u + m.speed * dt) % 1;
        const along = 0.08 + m.u * 0.86;
        const sway = Math.sin(this.time * 0.4 + m.phase) * 0.06;
        p.copy(sh.from).addScaledVector(sh.dir, along * sh.length)
          .addScaledVector(sh.right, (m.ox + sway) * sh.w * (0.9 + along * 0.25))
          .addScaledVector(sh.up, (m.oy + Math.cos(this.time * 0.33 + m.phase) * 0.05) * sh.h * 0.7);
        const twinkle = 0.55 + 0.45 * Math.sin(this.time * 2.2 + m.phase * 3);
        const ends = Math.min(1, along * 4) * Math.min(1, (1 - along) * 5);
        d.set(i, p.x, p.y, p.z, m.size, 0.55 * twinkle * ends * this.day);
      });
      // SoftPoints live in the kit's group (positions are room coordinates).
      d.commit(this.camera, this.viewportHeight);
    }
  }

  dispose(): void {
    this.dust?.dispose();
    this.reflector?.dispose();
    for (const x of this.owned) x.dispose();
    this.owned.length = 0;
  }
}
