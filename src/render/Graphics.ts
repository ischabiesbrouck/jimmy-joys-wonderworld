import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RENDER } from '../config/gameplay';
import { withNpcBones } from '../entities/npc/NpcBones';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];

/** Filmic grade in linear HDR (before tone mapping): richer saturation, warm balance, soft vignette. */
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Rich colour in the light, calmer in the shade (so sky-lit shadows don't turn deep blue).
      c = mix(vec3(luma), c, mix(0.92, 1.18, smoothstep(0.03, 0.3, luma)));
      // Split toning: shadows pulled slightly towards neutral-warm, highlights warm.
      c *= mix(vec3(1.05, 1.0, 0.9), vec3(1.04, 1.0, 0.94), smoothstep(0.0, 0.4, luma));
      // A touch more contrast: darks a little deeper, lights a little brighter.
      c *=1.0 + 0.12 * (smoothstep(0.05, 0.6, luma) - 0.5);
      float v = smoothstep(0.95, 0.35, distance(vUv, vec2(0.5)));
      c *= mix(0.82, 1.0, v);
      gl_FragColor = vec4(max(c, 0.0), texel.a);
    }`,
};

const SHADOW_SIZE: Record<Quality, number> = { low: 1024, medium: 2048, high: 4096, ultra: 4096 };
/** Ultra renders at full Retina sharpness (up to 2×). */
const PIXEL_RATIO: Record<Quality, number> = { low: 1, medium: RENDER.maxPixelRatio, high: RENDER.maxPixelRatio, ultra: 2 };

/**
 * Everything about how the world looks: physically based sky (which also
 * lights every material through an environment map), sun and shadows, ACES
 * tone mapping, and a post-processing chain (ambient occlusion, bloom, MSAA)
 * whose cost scales with the quality preset. An adaptive governor steps the
 * preset down if frames get slow.
 */
export class Graphics {
  readonly sun: THREE.DirectionalLight;
  readonly sunDirection = new THREE.Vector3();
  quality: Quality;
  /** When true the governor no longer changes quality (the player chose one). */
  manual = false;

  /** Drawn over the finished picture (the phone). */
  overlay: (() => void) | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  readonly sky = new Sky();
  readonly hemi: THREE.HemisphereLight;
  /** Cool, shadowless moonlight for nights. */
  readonly moon = new THREE.DirectionalLight(0x9fb4ff, 0);
  private readonly pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private width = 1;
  private height = 1;
  private slowTime = 0;
  private frameEma = 16;
  private cooldown = 3;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.8;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.sky.scale.setScalar(900);
    this.sky.frustumCulled = false;
    const u = this.sky.material.uniforms;
    (u.turbidity as THREE.IUniform).value = 2.4;
    (u.rayleigh as THREE.IUniform).value = 1.5;
    (u.mieCoefficient as THREE.IUniform).value = 0.003;
    (u.mieDirectionalG as THREE.IUniform).value = 0.8;
    scene.add(this.sky);
    scene.background = null;
    // Fog tinted like the sky's horizon so distant terrain melts into it.
    scene.fog = new THREE.Fog(0xaec8df, RENDER.fogNear, RENDER.fogFar);

    // The environment map supplies most ambient light; the hemisphere adds a soft sky/ground bias.
    this.hemi = new THREE.HemisphereLight(0xdfe8f0, 0x8a7a5a, 0.3);
    // Warm afternoon sun: the golden tone offsets the blue sky fill.
    this.sun = new THREE.DirectionalLight(0xffe2bc, 3.6);
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -RENDER.shadowExtent;
    cam.right = cam.top = RENDER.shadowExtent;
    cam.near = 1;
    cam.far = 500;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.hemi, this.sun, this.sun.target, this.moon, this.moon.target);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.environmentIntensity = 0.65;
    this.setSun(38, 215);
    this.applyQuality();
  }

  /** Sun position in degrees. Rebuilding the sky-lit environment map is optional (it costs a few ms). */
  setSun(elevation: number, azimuth: number, rebuildEnvironment = true): void {
    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(azimuth);
    this.sunDirection.setFromSphericalCoords(1, phi, theta);
    (this.sky.material.uniforms.sunPosition as THREE.IUniform).value.copy(this.sunDirection);
    if (rebuildEnvironment) this.rebuildEnvironment();
  }

  /** Re-render the sky into the PMREM environment map that lights and reflects on every material. */
  rebuildEnvironment(): void {
    const intensity = this.scene.environmentIntensity;
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(10);
    for (const key of Object.keys(this.sky.material.uniforms)) {
      const src = this.sky.material.uniforms[key] as THREE.IUniform;
      const dst = envSky.material.uniforms[key] as THREE.IUniform;
      dst.value = src.value instanceof THREE.Vector3 ? src.value.clone() : src.value;
    }
    envScene.add(envSky);
    this.envTarget?.dispose();
    this.envTarget = this.pmrem.fromScene(envScene, 0, 0.1, 100);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = intensity;
    envSky.geometry.dispose();
    envSky.material.dispose();
  }

  /** Keep the sky around the camera and the shadow frustum on the player. */
  follow(focus: THREE.Vector3): void {
    this.sky.position.copy(this.camera.position);
    // Snap the shadow camera to its texel grid so shadows don't shimmer while moving.
    const texel = (2 * RENDER.shadowExtent) / SHADOW_SIZE[this.quality];
    const fx = Math.round(focus.x / texel) * texel;
    const fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx, focus.y, fz).addScaledVector(this.sunDirection, 250);
    this.moon.target.position.copy(focus);
  }

  setQuality(quality: Quality, manual = false): void {
    this.manual ||= manual;
    if (quality === this.quality) return;
    this.quality = quality;
    this.applyQuality();
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this.composer?.setSize(width, height);
  }

  /** Called every frame with the real frame time; lowers quality if we can't hold ~40 FPS. */
  adapt(dt: number): Quality | null {
    if (this.manual || dt <= 0) return null;
    this.frameEma += (dt * 1000 - this.frameEma) * 0.05;
    this.cooldown -= dt;
    this.slowTime = this.frameEma > 25 ? this.slowTime + dt : 0;
    if (this.slowTime > 2.5 && this.cooldown <= 0 && this.quality !== 'low') {
      this.slowTime = 0;
      this.cooldown = 4;
      this.setQuality(this.quality === 'ultra' ? 'high' : this.quality === 'high' ? 'medium' : 'low');
      return this.quality;
    }
    return null;
  }

  render(): void {
    // Count draw calls/triangles for the whole frame (all passes), not just the last pass.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.overlay?.();
  }

  dispose(): void {
    this.composer?.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
  }

  /** Sunlit snow all around (0..1): your eyes adjust, so the snow keeps its shapes and nothing washes out. */
  setGlare(snow: number, night: number): void {
    this.renderer.toneMappingExposure = (0.8 + 0.3 * night) * (1 - 0.36 * snow);
    if (this.bloom) this.bloom.strength = 0.22 * (1 - 0.85 * snow);
  }

  private bloom: UnrealBloomPass | null = null;

  private applyQuality(): void {
    const q = this.quality;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, PIXEL_RATIO[q]));
    this.sun.shadow.mapSize.set(SHADOW_SIZE[q], SHADOW_SIZE[q]);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;

    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (q !== 'low') {
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      const composer = new EffectComposer(this.renderer, target);
      composer.addPass(new RenderPass(this.scene, this.camera));
      if (q === 'high' || q === 'ultra') {
        const ao = new GTAOPass(this.scene, this.camera, this.width, this.height);
        // Its own pass for the surface normals has to bend the townspeople's arms and legs too.
        withNpcBones(ao.normalMaterial);
        // That pass draws everything as solid shapes: leave out what isn't one (speech bubbles and other sprites,
        // window glass, leaves), or their square outlines show up as dark patches.
        const hide = ao as unknown as { overrideVisibility(): void; scene: THREE.Scene };
        const original = hide.overrideVisibility.bind(ao);
        hide.overrideVisibility = () => {
          original();
          this.scene.traverse((o) => {
            const material = (o as THREE.Mesh).material as THREE.Material | undefined;
            if ((o as THREE.Sprite).isSprite || (material && !Array.isArray(material) && material.userData.noAO)) o.visible = false;
          });
        };
        const samples = q === 'ultra' ? 16 : 12;
        ao.blendIntensity = 0.85;
        ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2.5, scale: 1.1, samples });
        ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples });
        composer.addPass(ao);
      }
      const bloom = new UnrealBloomPass(new THREE.Vector2(this.width / 2, this.height / 2), 0.22, 0.5, 0.92);
      // One pixel without a valid colour would spread into a big black square: leave such pixels out of the bloom.
      const bright = bloom.materialHighPassFilter;
      bright.fragmentShader = bright.fragmentShader.replace(
        'vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv );\nif (!(dot(abs(texel.rgb), vec3(1.0)) < 1e5)) texel = vec4(0.0, 0.0, 0.0, 1.0);',
      );
      composer.addPass(bloom);
      this.bloom = bloom;
      composer.addPass(new ShaderPass(GRADE_SHADER));
      composer.addPass(new OutputPass());
      // Ultra: SMAA on top of MSAA smooths the thin edges MSAA misses (shader aliasing, sharp highlights, grass).
      if (q === 'ultra') composer.addPass(new SMAAPass(this.width * this.renderer.getPixelRatio(), this.height * this.renderer.getPixelRatio()));
      composer.setPixelRatio(this.renderer.getPixelRatio());
      composer.setSize(this.width, this.height);
      this.composer = composer;
    }
    this.setSize(this.width, this.height);
  }
}
