import * as THREE from 'three';
import { Random } from '../core/Random';

const BOX = 44;

/** Shared vertex shader: particles live in a box that wraps around the camera; motion is all on the GPU. */
const VERTEX = /* glsl */ `
  uniform float uTime, uSpeed, uAmount, uStreak, uSway, uSize;
  uniform vec3 uCam;
  attribute vec3 aBase;
  attribute float aSeed;
  attribute float aTop;
  varying float vAlpha;
  void main() {
    float hb = ${(BOX / 2).toFixed(1)};
    vec3 p;
    p.xz = mod(aBase.xz - uCam.xz, ${BOX.toFixed(1)}) - hb;
    p.y = mod(aBase.y - uTime * uSpeed * (0.8 + 0.4 * aSeed) - uCam.y, ${BOX.toFixed(1)}) - hb;
    p.x += sin(uTime * 1.3 + aSeed * 40.0) * uSway;
    p.z += cos(uTime * 1.1 + aSeed * 23.0) * uSway;
    // Rain streaks lean slightly with the wind.
    p += aTop * vec3(0.08, uStreak, 0.04);
    vec3 world = uCam + p;
    vAlpha = step(aSeed, uAmount) * (1.0 - smoothstep(hb * 0.6, hb, length(p.xz)));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    // Flakes and hailstones close by are bigger.
    gl_PointSize = uSize * clamp(12.0 / gl_Position.w, 0.6, 3.5);
  }`;

/** Hailstones hopping on the ground around the camera: every hop somewhere else. */
const HOP_VERTEX = /* glsl */ `
  uniform float uTime, uAmount, uSize, uGround;
  uniform vec3 uCam;
  attribute vec3 aBase;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    float beat = uTime * (1.3 + aSeed) + aSeed * 17.0;
    float n = floor(beat);
    float u = fract(beat);
    vec2 at = aBase.xz + vec2(fract(sin(n * 12.9 + aSeed * 78.2) * 4375.5), fract(sin(n * 39.3 + aSeed * 11.1) * 2375.3)) * 30.0;
    vec2 d = mod(at - uCam.xz, 30.0) - 15.0;
    vec2 roll = vec2(cos(aSeed * 91.0 + n), sin(aSeed * 91.0 + n)) * u * 0.35;
    vec3 world = vec3(uCam.x + d.x + roll.x, uGround + 0.03 + (0.12 + 0.35 * aSeed) * 4.0 * u * (1.0 - u), uCam.z + d.y + roll.y);
    vAlpha = step(aSeed, uAmount) * (1.0 - smoothstep(10.0, 15.0, length(d))) * (1.0 - smoothstep(0.85, 1.0, u));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    gl_PointSize = uSize * clamp(12.0 / gl_Position.w, 0.6, 3.5);
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uRound;
  varying float vAlpha;
  void main() {
    float a = vAlpha * uOpacity;
    if (uRound > 0.5) {
      vec2 c = gl_PointCoord - 0.5;
      a *= smoothstep(0.5, 0.2, length(c));
    }
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }`;

function makeMaterial(color: number, opacity: number, round: boolean, vertexShader = VERTEX): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 1 },
      uAmount: { value: 0 },
      uStreak: { value: 0 },
      uSway: { value: 0 },
      uSize: { value: 3 },
      uCam: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uRound: { value: round ? 1 : 0 },
      uGround: { value: 0 },
    },
    vertexShader,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Rain (thin falling streaks), snow (soft drifting flakes) and hail (fast
 * white stones that hop when they land) around the camera. The amounts
 * 0..1 control how many particles are visible.
 */
export class Precipitation {
  private readonly rain: THREE.LineSegments;
  private readonly snow: THREE.Points;
  private readonly hail: THREE.Points;
  private readonly hops: THREE.Points;
  private readonly rainMaterial = makeMaterial(0xc8d6e6, 0.42, false);
  private readonly snowMaterial = makeMaterial(0xffffff, 0.9, true);
  private readonly hailMaterial = makeMaterial(0xffffff, 0.95, true);
  private readonly hopMaterial = makeMaterial(0xffffff, 1, true, HOP_VERTEX);
  private time = 0;

  constructor(parent: THREE.Object3D) {
    const rng = new Random(707);
    const rainCount = 7000;
    const base: number[] = [];
    const seed: number[] = [];
    const top: number[] = [];
    for (let i = 0; i < rainCount; i++) {
      const x = rng.range(0, BOX);
      const y = rng.range(0, BOX);
      const z = rng.range(0, BOX);
      const s = rng.next();
      base.push(x, y, z, x, y, z);
      seed.push(s, s);
      top.push(0, 1);
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(rainCount * 6), 3));
    rainGeo.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
    rainGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    rainGeo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
    this.rain = new THREE.LineSegments(rainGeo, this.rainMaterial);

    const points = (count: number, material: THREE.ShaderMaterial): THREE.Points => {
      const at: number[] = [];
      const seeds: number[] = [];
      for (let i = 0; i < count; i++) {
        at.push(rng.range(0, BOX), rng.range(0, BOX), rng.range(0, BOX));
        seeds.push(rng.next());
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute('aBase', new THREE.Float32BufferAttribute(at, 3));
      g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
      g.setAttribute('aTop', new THREE.Float32BufferAttribute(new Float32Array(count), 1));
      return new THREE.Points(g, material);
    };
    this.snow = points(9000, this.snowMaterial);
    this.hail = points(3500, this.hailMaterial);
    this.hops = points(900, this.hopMaterial);

    for (const obj of [this.rain, this.snow, this.hail, this.hops]) {
      obj.frustumCulled = false;
      obj.visible = false;
      parent.add(obj);
    }
    const r = this.rainMaterial.uniforms;
    (r.uSpeed as THREE.IUniform).value = 18;
    (r.uStreak as THREE.IUniform).value = 0.75;
    const s = this.snowMaterial.uniforms;
    (s.uSpeed as THREE.IUniform).value = 1.6;
    (s.uSway as THREE.IUniform).value = 0.7;
    (s.uSize as THREE.IUniform).value = 4;
    (this.hailMaterial.uniforms.uSpeed as THREE.IUniform).value = 15;
    (this.hailMaterial.uniforms.uSize as THREE.IUniform).value = 3.6;
    (this.hopMaterial.uniforms.uSize as THREE.IUniform).value = 4;
  }

  /** What falls, each 0..1; `brightness` dims particles at night; `ground`: height of the ground here. */
  update(dt: number, camera: THREE.Camera, falling: { rain: number; snow: number; hail: number }, brightness: number, ground: number): void {
    this.time += dt;
    for (const [obj, mat, amount] of [[this.rain, this.rainMaterial, falling.rain], [this.snow, this.snowMaterial, falling.snow], [this.hail, this.hailMaterial, falling.hail], [this.hops, this.hopMaterial, falling.hail]] as const) {
      obj.visible = amount > 0.01;
      if (!obj.visible) continue;
      const u = mat.uniforms;
      (u.uTime as THREE.IUniform).value = this.time;
      (u.uAmount as THREE.IUniform).value = amount;
      (u.uGround as THREE.IUniform).value = ground;
      ((u.uCam as THREE.IUniform).value as THREE.Vector3).copy(camera.position);
      ((u.uColor as THREE.IUniform).value as THREE.Color).setScalar(0.35 + 0.6 * brightness);
    }
  }

  dispose(): void {
    for (const obj of [this.rain, this.snow, this.hail, this.hops]) {
      obj.removeFromParent();
      obj.geometry.dispose();
    }
    this.rainMaterial.dispose();
    this.snowMaterial.dispose();
    this.hailMaterial.dispose();
    this.hopMaterial.dispose();
  }
}
