import type * as THREE from 'three';

export interface MacroOptions {
  /** World meters per noise tile. */
  size: number;
  /** How much the brightness varies (0..1). */
  amount: number;
  /** Dark spots (oil, gum, damp) where the fine noise peaks, 0..1. */
  stains?: number;
  /** A program cache key (materials with the same key share a program). */
  key: string;
}

/**
 * Layer large-scale variation over a tiling material, in world space: soft
 * lighter and darker patches (and optional stains) so a repeated texture
 * never shows its grid from a distance. Works for plain and instanced meshes.
 */
export function addMacroVariation(material: THREE.MeshStandardMaterial, noise: THREE.Texture, o: MacroOptions): void {
  const prev = material.onBeforeCompile;
  const uniforms = { uMacro: { value: noise }, uMacroScale: { value: 1 / o.size }, uMacroAmount: { value: o.amount }, uMacroStains: { value: o.stains ?? 0 } };
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMacroWorld;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vMacroWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz;
        #else
          vMacroWorld = (modelMatrix * vec4(transformed, 1.0)).xz;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vMacroWorld;\nuniform sampler2D uMacro;\nuniform float uMacroScale;\nuniform float uMacroAmount;\nuniform float uMacroStains;',
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec4 mv = texture2D(uMacro, vMacroWorld * uMacroScale);
          vec4 mv2 = texture2D(uMacro, vMacroWorld * uMacroScale * 0.27 + 0.31);
          float k = 1.0 + ((mv.r - 0.5) * 1.4 + (mv2.a - 0.5) * 0.9) * uMacroAmount;
          float spot = texture2D(uMacro, vMacroWorld * uMacroScale * 7.0).b;
          k *= 1.0 - uMacroStains * smoothstep(0.7, 0.88, spot) * smoothstep(0.45, 0.7, mv.a);
          diffuseColor.rgb *= k;
        }`,
      );
  };
  const prevKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${prevKey()}|macro-${o.key}`;
  material.needsUpdate = true;
}
