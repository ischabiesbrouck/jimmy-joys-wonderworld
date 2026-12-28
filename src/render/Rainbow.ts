import * as THREE from 'three';

/** A soft rainbow arc opposite the sun, shown for a while after rain. */
export class Rainbow {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly anti = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec2 vUv;
        vec3 spectrum(float t) {
          return clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0);
        }
        void main() {
          float t = vUv.x;
          float band = smoothstep(0.0, 0.15, t) * smoothstep(1.0, 0.85, t);
          float ends = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
          gl_FragColor = vec4(spectrum(1.0 - t) * 0.9, band * ends * uOpacity);
        }`,
    });
    // A half ring: u runs across the band (radially), v along the arc.
    const geometry = new THREE.RingGeometry(420, 470, 96, 1, 0, Math.PI);
    const uv = geometry.getAttribute('uv');
    const pos = geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      const a = Math.atan2(pos.getY(i), pos.getX(i));
      uv.setXY(i, (r - 420) / 50, a / Math.PI);
    }
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  update(camera: THREE.Camera, sunDirection: THREE.Vector3, opacity: number): void {
    this.mesh.visible = opacity > 0.01;
    if (!this.mesh.visible) return;
    (this.material.uniforms.uOpacity as THREE.IUniform).value = opacity * 0.5;
    this.anti.set(-sunDirection.x, 0, -sunDirection.z).normalize();
    this.mesh.position.copy(camera.position).addScaledVector(this.anti, 700);
    this.mesh.position.y = camera.position.y - 120;
    this.mesh.lookAt(camera.position.x, this.mesh.position.y, camera.position.z);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
