import * as THREE from 'three';
import { WORLD } from '../config/world';
import { addSnow } from '../render/SnowCover';
import { texturePack } from '../render/TexturePacks';
import { CELL, GRID, type ChunkPayload } from './ChunkGen';

/** LOD level → grid stride (1 = 2 m, 2 = 4 m, 4 = 8 m spacing). */
export const LOD_STRIDES = [1, 2, 4] as const;
export type LodLevel = 0 | 1 | 2;

/** Shared uniforms of the terrain material (the weather system sets `uWet`). */
export interface TerrainUniforms {
  uWet: { value: number };
}

/**
 * Shared terrain material: smooth-shaded biome vertex colors, textured by
 * four procedural detail patterns (grass, rock, sand, snow) blended with
 * per-vertex surface weights, sampled at two scales, and used as a bump
 * height so the ground has real relief. Rain makes it darker and glossier.
 */
export function createTerrainMaterial(surfaceTexture: THREE.Texture, uniforms: TerrainUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  // Photo-scanned grass, rock and sand (texture packs) replace the procedural patterns for those surfaces.
  const grass = texturePack('aerial_grass_rock');
  const rock = texturePack('rock_face');
  const sand = texturePack('coast_sand_01');
  const packs = grass && rock && sand ? { grass, rock, sand } : null;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSurfaceTex = { value: surfaceTexture };
    shader.uniforms.uWet = uniforms.uWet;
    if (packs) {
      shader.defines = { ...shader.defines, TERRAIN_PACKS: '' };
      for (const [name, p] of Object.entries(packs)) {
        const key = name[0]!.toUpperCase() + name.slice(1);
        shader.uniforms[`u${key}Map`] = { value: p.map };
        shader.uniforms[`u${key}Nor`] = { value: p.normalMap };
        shader.uniforms[`u${key}Mean`] = { value: new THREE.Vector3(p.mean.r, p.mean.g, p.mean.b) };
      }
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSurface;\nvarying vec4 vSurface;\nvarying vec3 vTerrainPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvTerrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSurface = aSurface;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D uSurfaceTex;
        uniform float uWet;
        varying vec4 vSurface;
        varying vec3 vTerrainPos;
        #ifdef TERRAIN_PACKS
        uniform sampler2D uGrassMap; uniform sampler2D uRockMap; uniform sampler2D uSandMap;
        uniform sampler2D uGrassNor; uniform sampler2D uRockNor; uniform sampler2D uSandNor;
        uniform vec3 uGrassMean; uniform vec3 uRockMean; uniform vec3 uSandMean;
        // From above: two scales (3 m and 12 m tiles, offset) so the repeat doesn't show.
        // On steep banks and cliffs it blends in side projections (triplanar) so nothing stretches.
        vec3 packColor(sampler2D tex, vec3 mean, float s, vec3 bw) {
          vec3 top = (texture2D(tex, vTerrainPos.xz * s).rgb + texture2D(tex, vTerrainPos.xz * 0.083 + vec2(0.31, 0.71)).rgb) * 0.5;
          vec3 c = top * bw.y;
          if (bw.y < 0.98) {
            // (Two scales here as well: on a high rock face a single one shows its repeat.)
            c += (texture2D(tex, vTerrainPos.zy * s) + texture2D(tex, vTerrainPos.zy * 0.037 + vec2(0.4, 0.1))).rgb * 0.5 * bw.x
              + (texture2D(tex, vTerrainPos.xy * s) + texture2D(tex, vTerrainPos.xy * 0.037 + vec2(0.2, 0.6))).rgb * 0.5 * bw.z;
          }
          return c / max(mean, vec3(0.05));
        }
        vec2 packNormal(sampler2D tex, vec2 a, vec2 b) {
          return (texture2D(tex, a).xy + texture2D(tex, b).xy) - 1.0;
        }
        #endif
        vec3 terrainBump(vec3 pos, vec3 n, vec2 dH) {
          vec3 sx = dFdx(pos);
          vec3 sy = dFdy(pos);
          vec3 r1 = cross(sy, n);
          vec3 r2 = cross(n, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
          // (Seen exactly edge-on there is no slope to measure.)
          vec3 bent = abs(det) * n - grad;
          float size = length(bent);
          return size > 1e-10 ? bent / size : n;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec4 weights = vSurface / max(dot(vSurface, vec4(1.0)), 0.001);
        vec4 near = texture2D(uSurfaceTex, vTerrainPos.xz * 0.27);
        vec4 far = texture2D(uSurfaceTex, vTerrainPos.xz * 0.041 + 0.37);
        float terrainH = dot(mix(near, far, 0.35), weights);
        #ifdef TERRAIN_PACKS
        vec2 uvA = vTerrainPos.xz * 0.33;
        vec2 uvB = vTerrainPos.xz * 0.083 + vec2(0.31, 0.71);
        // Triplanar weights from the true surface slope (skirts store an upward normal, so derive it here).
        vec3 slope = cross(dFdx(vTerrainPos), dFdy(vTerrainPos));
        float slopeSize = length(slope);
        slope = slopeSize > 1e-10 ? slope / slopeSize : vec3(0.0, 1.0, 0.0);
        vec3 bw = pow(abs(slope), vec3(4.0));
        bw /= max(bw.x + bw.y + bw.z, 0.001);
        // Grass: the scan's light stones and dry bits are toned down so lawns don't look mottled white.
        vec3 turf = min(packColor(uGrassMap, uGrassMean, 0.33, bw), vec3(1.12));
        // (Mostly its light and dark: its own green on top of ours would turn lawns fluorescent.)
        turf = mix(vec3(dot(turf, vec3(0.3, 0.6, 0.1))), turf, 0.3);
        vec3 detail = mix(vec3(1.0), turf, 0.85) * 0.92 * weights.x
          + packColor(uRockMap, uRockMean, 0.2, bw) * weights.y
          + packColor(uSandMap, uSandMean, 0.33, bw) * weights.z
          + vec3(0.5 + mix(0.25, terrainH, bw.y)) * weights.w;
        // Big soft patches from the procedural far layer break up any remaining repetition (on level ground).
        diffuseColor.rgb *= mix(vec3(1.0), detail, 0.85) * mix(1.0, 0.82 + 0.36 * dot(far, weights), bw.y);
        // Relief from the photo normal maps (on level-ish ground only; cliffs keep their shape).
        vec2 packN = (packNormal(uGrassNor, uvA, uvB) * weights.x + packNormal(uRockNor, uvA * 0.6, uvB) * weights.y + packNormal(uSandNor, uvA, uvB) * weights.z)
          * smoothstep(0.55, 0.85, abs(slope.y));
        #else
        diffuseColor.rgb *= 0.5 + terrainH;
        #endif
        diffuseColor.rgb *= 1.0 - 0.28 * uWet * (1.0 - weights.w);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = mix(roughness - weights.w * 0.25, 0.3, uWet * (1.0 - weights.w));',
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        #ifdef TERRAIN_PACKS
        normal = terrainBump(-vViewPosition, normal, vec2(dFdx(terrainH), dFdy(terrainH)) * 0.9 * weights.w);
        // Photo normal maps, projected from above (world X/Z) into view space.
        normal = normalize(normal + (viewMatrix * vec4(packN.x, 0.0, -packN.y, 0.0)).xyz * 0.7);
        #else
        normal = terrainBump(-vViewPosition, normal, vec2(dFdx(terrainH), dFdy(terrainH)) * 0.9);
        #endif`,
      );
  };
  material.customProgramCacheKey = () => (packs ? 'terrain-surface-packs-3' : 'terrain-surface');
  addSnow(material, { amount: 0.96, key: 'terrain' });
  return material;
}

/**
 * Build a chunk's terrain geometry at the given LOD from its full-detail grid.
 * Positions are local to the chunk's corner. Skirts (vertical strips hanging
 * down from every edge) hide the tiny cracks between chunks of different LOD.
 */
export function buildTerrainGeometry(payload: ChunkPayload, lod: LodLevel): THREE.BufferGeometry {
  const stride = LOD_STRIDES[lod];
  const n = WORLD.chunkSegments / stride;
  const V = n + 1;
  const topCount = V * V;
  const skirtCount = 4 * V;
  const positions = new Float32Array((topCount + skirtCount) * 3);
  const normals = new Float32Array((topCount + skirtCount) * 3);
  const colors = new Float32Array((topCount + skirtCount) * 3);
  const surface = new Uint8Array((topCount + skirtCount) * 4);
  const { heights, colors: srcColors, normals: srcNormals, surface: srcSurface } = payload;

  const writeVertex = (v: number, gx: number, gz: number, drop: number): void => {
    const g = gz * GRID + gx;
    positions[v * 3] = gx * CELL;
    positions[v * 3 + 1] = (heights[g] ?? 0) - drop;
    positions[v * 3 + 2] = gz * CELL;
    // Normals come from the worker's bordered grid: identical on both sides of a chunk seam.
    for (let k = 0; k < 3; k++) {
      normals[v * 3 + k] = srcNormals[g * 3 + k] ?? (k === 1 ? 1 : 0);
      colors[v * 3 + k] = srcColors[g * 3 + k] ?? 0;
    }
    for (let k = 0; k < 4; k++) surface[v * 4 + k] = srcSurface[g * 4 + k] ?? 0;
  };

  for (let iz = 0; iz < V; iz++) {
    for (let ix = 0; ix < V; ix++) writeVertex(iz * V + ix, ix * stride, iz * stride, 0);
  }

  const indices: number[] = [];
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const a = iz * V + ix;
      const b = a + 1;
      const c = a + V;
      const d = c + 1;
      // Alternate the diagonal for a less "combed" look.
      if ((ix + iz) & 1) indices.push(a, c, b, b, c, d);
      else indices.push(a, c, d, a, d, b);
    }
  }

  // Skirts: for each edge, a row of vertices dropped below the surface.
  const edges: Array<(i: number) => [number, number]> = [
    (i) => [i, 0],
    (i) => [n, i],
    (i) => [n - i, n],
    (i) => [0, n - i],
  ];
  let next = topCount;
  for (const edge of edges) {
    const start = next;
    for (let i = 0; i < V; i++) {
      const [ex, ez] = edge(i);
      writeVertex(next++, ex * stride, ez * stride, WORLD.skirtDepth);
    }
    for (let i = 0; i < n; i++) {
      const [ax, az] = edge(i);
      const [bx, bz] = edge(i + 1);
      const top0 = az * V + ax;
      const top1 = bz * V + bx;
      const bot0 = start + i;
      const bot1 = start + i + 1;
      // Both windings: the skirt is visible from either side.
      indices.push(top0, bot0, top1, top1, bot0, bot1, top0, top1, bot0, top1, bot1, bot0);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aSurface', new THREE.BufferAttribute(surface, 4, true));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}
