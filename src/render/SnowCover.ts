import * as THREE from 'three';

/** 0..1: how much snow lies on everything outdoors (the weather sets it; every snowy material shares it). */
export const snowCover = { value: 0 };

export interface SnowOptions {
  /** How white it gets at most (streets are driven on, so they stay a bit bare). */
  amount: number;
  /** A program cache key. */
  key: string;
  /** Something that drives around: the snow lies evenly (patches in world space would slide over it). */
  moving?: boolean;
  /** Snow on every side, whatever way it faces (blades of grass). */
  allSides?: boolean;
}

/**
 * Let snow settle on a material: first in patches, then everywhere that faces up. It covers the colour, takes the
 * shine away and leaves walls and undersides as they were.
 */
export function addSnow(material: THREE.MeshStandardMaterial, o: SnowOptions): void {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.uSnow = snowCover;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uSnow;
        float snowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float snowNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + 1.0), f.x), f.y);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        float snowA = 0.0;
        if (uSnow > 0.001) {
          float snowUp = ${o.allSides ? '1.0' : 'smoothstep(0.35, 0.8, inverseTransformDirection(nonPerturbedNormal, viewMatrix).y)'};
          ${o.moving
            ? 'float snowN = 0.35; float snowFine = 0.5;'
            : `vec2 snowAt = mod((cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz).xz, 1024.0);
          float snowFine = snowNoise(snowAt * 2.3);
          float snowN = snowNoise(snowAt * 0.31) * 0.65 + snowFine * 0.35;`}
          snowA = snowUp * smoothstep(snowN * 0.85, snowN * 0.85 + 0.28, uSnow * 1.15) * ${o.amount.toFixed(2)};
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.85, 0.92) * (0.93 + 0.12 * snowFine), snowA);
          roughnessFactor = mix(roughnessFactor, 0.88, snowA);
        }`,
      )
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - snowA;\n#endif');
  };
  material.customProgramCacheKey = () => `${prevKey()}|snow-${o.key}`;
}
