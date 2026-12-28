import * as THREE from 'three';

/**
 * Procedural cloud layer: a dome around the camera whose shader projects
 * each view ray onto a high cloud plane and evaluates fractal noise there.
 * Clouds drift with the wind, are lit from the sun's side, thicken and
 * darken with bad weather, and fade out at the horizon and at night.
 */
export class CloudDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uTime: { value: 0 },
    uCoverage: { value: 0.35 },
    uDarkness: { value: 0 },
    uDaylight: { value: 1 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 0.95, 0.9) },
    uWind: { value: new THREE.Vector2(0.006, 0.0025) },
  };

  constructor(parent: THREE.Object3D) {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uCoverage, uDarkness, uDaylight;
        uniform vec3 uSunDir, uSunColor;
        uniform vec2 uWind;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float s = 0.0; float a = 0.5;
          for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; }
          return s;
        }
        void main() {
          vec3 d = normalize(vDir);
          if (d.y < 0.0) discard;
          vec2 uv = d.xz / (d.y + 0.12) * 1.3 + uWind * uTime;
          float n = fbm(uv);
          float edge = 1.0 - uCoverage;
          float density = smoothstep(edge, edge + 0.28, n);
          // Thicker parts are darker underneath; the sun-facing side is brighter.
          float thick = smoothstep(edge, edge + 0.5, fbm(uv + 0.07));
          float sunSide = clamp(dot(normalize(vec3(d.x, 0.25, d.z)), uSunDir) * 0.5 + 0.5, 0.0, 1.0);
          vec3 lit = mix(vec3(0.62, 0.66, 0.72), vec3(1.0), 1.0 - thick * 0.75) * mix(0.85, 1.12, sunSide);
          lit *= mix(vec3(1.0), uSunColor, 0.45);
          lit = mix(lit, lit * 0.45, uDarkness);
          vec3 night = vec3(0.07, 0.08, 0.12);
          vec3 color = mix(night, lit, uDaylight);
          float horizon = smoothstep(0.0, 0.16, d.y);
          gl_FragColor = vec4(color, density * horizon * 0.96);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 24), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.name = 'Clouds';
    parent.add(this.mesh);
  }

  update(dt: number, camera: THREE.Camera): void {
    this.uniforms.uTime.value += dt;
    this.mesh.position.copy(camera.position);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
