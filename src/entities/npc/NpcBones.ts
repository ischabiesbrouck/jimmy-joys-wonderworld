import * as THREE from 'three';

type Shader = { vertexShader: string; fragmentShader: string };

/**
 * Bending instanced shapes: every person's arm (or leg, or torso) is one instance with two bones. The first is the
 * usual instance matrix, the second comes in three vec4 rows (iBone0…2); a vertex mixes the two by its bend weight
 * (aPart.y). Shapes without those attributes read a weight of 0 and are drawn as usual, so the same patch is safe on
 * materials shared with other instanced meshes.
 */
export function patchNpcBones(shader: Shader): void {
  const chunk = (name: 'defaultnormal_vertex' | 'project_vertex' | 'worldpos_vertex' | 'shadowmap_vertex'): void => {
    shader.vertexShader = shader.vertexShader.replace(`#include <${name}>`, THREE.ShaderChunk[name].replaceAll('instanceMatrix', 'npcMatrix'));
  };
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
#ifdef USE_INSTANCING
attribute vec2 aPart;
attribute vec4 iBone0; attribute vec4 iBone1; attribute vec4 iBone2;
mat4 npcMatrix;
#endif`,
    )
    .replace(
      'void main() {',
      /* glsl */ `void main() {
#ifdef USE_INSTANCING
  npcMatrix = instanceMatrix;
  if (aPart.y > 0.0) {
    mat4 bone = mat4(iBone0.x, iBone1.x, iBone2.x, 0.0, iBone0.y, iBone1.y, iBone2.y, 0.0, iBone0.z, iBone1.z, iBone2.z, 0.0, iBone0.w, iBone1.w, iBone2.w, 1.0);
    npcMatrix = instanceMatrix * (1.0 - aPart.y) + bone * aPart.y;
  }
#endif`,
    );
  chunk('defaultnormal_vertex');
  chunk('project_vertex');
  chunk('worldpos_vertex');
  chunk('shadowmap_vertex');
}

/** Make any material (shadow depth, the ambient-occlusion pass's normals) follow the bending limbs. */
export function withNpcBones<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = patchNpcBones;
  material.customProgramCacheKey = () => 'npc-bones';
  return material;
}
