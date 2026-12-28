import * as THREE from 'three';
import { waterNormalTexture } from '../render/ProceduralTextures';

const SIZE = 1000;
const SEGMENTS = 100;
const SNAP = SIZE / SEGMENTS;

/**
 * One water sheet at sea level that follows the camera (snapped to its grid
 * so waves don't slide). Terrain above sea level hides it; rivers, lakes and
 * the ocean are the terrain dipping below it.
 *
 * Look: gentle vertex swell, two scrolling layers of a procedural normal map
 * for ripples, and glossy PBR so it mirrors the sky environment (stronger
 * at grazing angles, like real water).
 */
export class Water {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly normals = waterNormalTexture();
  private readonly uniforms = { uTime: { value: 0 } };

  constructor(parent: THREE.Object3D, level: number) {
    const geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2);
    this.material = new THREE.MeshStandardMaterial({
      color: 0x1d6a86,
      transparent: true,
      opacity: 0.84,
      roughness: 0.06,
      metalness: 0.0,
      envMapIntensity: 1.4,
      depthWrite: false,
    });
    const normals = this.normals;
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uWaterNormals = { value: normals };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWaterXZ;')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWaterXZ = wp.xz;
          transformed.y += sin(wp.x * 0.11 + uTime * 1.1) * 0.09 + cos(wp.z * 0.14 + uTime * 0.9) * 0.07;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform sampler2D uWaterNormals;\nvarying vec2 vWaterXZ;')
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
          vec2 wuv = vWaterXZ * 0.045;
          vec3 n1 = texture2D(uWaterNormals, wuv + vec2(uTime * 0.018, uTime * 0.011)).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uWaterNormals, wuv * 2.3 - vec2(uTime * 0.013, -uTime * 0.02)).xyz * 2.0 - 1.0;
          vec3 ripple = normalize(vec3((n1.x + n2.x) * 0.55, 1.0, (n1.y + n2.y) * 0.55));
          normal = normalize((viewMatrix * vec4(ripple, 0.0)).xyz);`,
        );
    };
    this.material.customProgramCacheKey = () => 'water-ripples';
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.y = level;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'Water';
    parent.add(this.mesh);
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.uniforms.uTime.value += dt;
    this.mesh.position.x = Math.round(focus.x / SNAP) * SNAP;
    this.mesh.position.z = Math.round(focus.z / SNAP) * SNAP;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.normals.dispose();
  }
}
