import * as THREE from 'three';
import { BIOMES, Biome, TERRAIN_COLORS } from '../config/biomes';
import { LAYOUT } from '../config/world';
import { smoothstep } from '../core/MathUtils';
import { type BiomeMap, createSample } from './BiomeMap';

const X0 = -2700;
const X1 = 2500;
const Z0 = -3850;
const Z1 = -1050;
const STEP = 40;
const WHITE = new THREE.Color(1, 1, 1);

/**
 * The mountains as you see them from far away: one coarse mesh of the whole
 * range that takes over where the real ground ends. Things further off
 * than the game normally draws are pulled closer along the line of sight, so they
 * keep their place on the horizon. The air between makes them paler and bluer.
 */
export class FarMountains {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uHaze: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSun: { value: new THREE.Color() },
    uSky: { value: new THREE.Color() },
    uNear: { value: 300 },
    uVeil: { value: 1 },
    /** 1: the real ground ends in mist (join up with that), 0: it doesn't. */
    uJoin: { value: 1 },
  };
  private readonly map: BiomeMap;
  private readonly cols = Math.floor((X1 - X0) / STEP) + 1;
  private readonly rows = Math.floor((Z1 - Z0) / STEP) + 1;
  private readonly heights = new Float32Array(this.cols * this.rows);
  private readonly tints = new Float32Array(this.cols * this.rows * 3);
  private row = 0;

  constructor(parent: THREE.Object3D, map: BiomeMap) {
    this.map = map;
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      fog: false,
      vertexShader: /* glsl */ `
        attribute vec3 color;
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying float vDist;
        varying float vHeight;
        void main() {
          vColor = color;
          vNormalW = normal;
          vHeight = position.y;
          vec3 rel = position - cameraPosition;
          float d = length(rel.xz);
          vDist = d;
          // Beyond 420 m everything is drawn nearer than it is, within what the camera can see.
          float shown = d < 420.0 ? d : 420.0 + 340.0 * (1.0 - exp(-(d - 420.0) / 1600.0));
          gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + rel * (shown / max(d, 1.0)), 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uHaze, uSunDir, uSun, uSky;
        uniform float uNear, uVeil, uJoin;
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying float vDist;
        varying float vHeight;
        void main() {
          if (vDist < uNear) discard;
          vec3 n = normalize(vNormalW);
          float light = max(dot(n, uSunDir), 0.0);
          vec3 c = vColor * (uSun * light + uSky * (0.65 + 0.35 * n.y));
          // More air in between, and more of it low down.
          float air = 1.0 - exp(-vDist / 2300.0);
          float low = 1.0 - smoothstep(0.0, 150.0, vHeight);
          float veil = clamp(air + low * smoothstep(300.0, 1100.0, vDist) * 0.55, 0.0, 1.0);
          veil = mix(veil, 1.0, 1.0 - uVeil);
          veil = max(veil, uJoin * (1.0 - smoothstep(uNear, uNear + 60.0, vDist)));
          gl_FragColor = vec4(mix(c, uHaze, veil), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.name = 'FarMountains';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = -0.5;
    parent.add(this.mesh);
  }

  /** `near`: from where on the real ground is no longer there or lost in the mist. `clear`: 1 on a bright day, 0 in thick mist; `among`: 1 when you're in the mountains yourself. */
  update(haze: THREE.Color, sunDir: THREE.Vector3, sun: THREE.Light, sky: THREE.HemisphereLight, near: number, clear: number, among: number): void {
    if (this.row < this.rows) this.measure();
    const u = this.uniforms;
    u.uHaze.value.copy(haze);
    u.uSunDir.value.copy(sunDir);
    u.uSun.value.copy(sun.color).lerp(WHITE, 0.45).multiplyScalar(sun.intensity / Math.PI);
    u.uJoin.value = 1 - among;
    u.uSky.value.copy(sky.color).multiplyScalar((sky.intensity + 0.35) * 0.8);
    u.uNear.value = near;
    u.uVeil.value = clear;
    this.mesh.visible = this.row >= this.rows && clear > 0.02;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  /** A few rows a frame, so it costs next to nothing while the game starts. */
  private measure(): void {
    const s = createSample();
    const c = new THREE.Color();
    const grass = new THREE.Color(BIOMES[Biome.Mountains]!.ground);
    const wood = new THREE.Color(0x47683f);
    const rock = new THREE.Color(TERRAIN_COLORS.rock);
    const snow = new THREE.Color(TERRAIN_COLORS.snow);
    for (let k = 0; k < 2 && this.row < this.rows; k++, this.row++) {
      const z = Z0 + this.row * STEP;
      for (let i = 0; i < this.cols; i++) {
        const x = X0 + i * STEP;
        this.map.sample(x, z, s);
        const j = this.row * this.cols + i;
        // (Just under the real ground, so it never pokes through. At the edges it sinks away.)
        const edge = Math.min(1, Math.min(x - X0, X1 - x, z - Z0) / 200);
        this.heights[j] = (s.height - 6) * Math.max(0, edge) - 20 * (1 - Math.max(0, edge));
        c.copy(grass).lerp(wood, 0.55 * (1 - smoothstep(60, 95, s.height))).lerp(rock, smoothstep(70, 130, s.height) * 0.6);
        c.lerp(snow, Math.max(smoothstep(LAYOUT.snowLine, LAYOUT.snowLine + 35, s.height), s.piste));
        this.tints.set([c.r, c.g, c.b], j * 3);
      }
    }
    if (this.row >= this.rows) this.build();
  }

  private build(): void {
    const n = this.cols * this.rows;
    const pos = new Float32Array(n * 3);
    const index: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      for (let i = 0; i < this.cols; i++) {
        const j = r * this.cols + i;
        pos.set([X0 + i * STEP, this.heights[j]!, Z0 + r * STEP], j * 3);
        if (r === this.rows - 1 || i === this.cols - 1) continue;
        index.push(j, j + this.cols, j + 1, j + 1, j + this.cols, j + this.cols + 1);
      }
    }
    const g = this.mesh.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.tints, 3));
    g.setIndex(index);
    g.computeVertexNormals();
  }
}
