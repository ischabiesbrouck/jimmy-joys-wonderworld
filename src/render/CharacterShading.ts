import * as THREE from 'three';

/**
 * Surface kinds for characters. Each gets its own micro-relief (bump) and
 * light response; the numbers are what the shader sees.
 */
export const Fabric = {
  Plain: 0,
  Skin: 1,
  Cotton: 2,
  Denim: 3,
  Knit: 4,
  Hair: 5,
  Leather: 6,
} as const;
export type FabricKind = (typeof Fabric)[keyof typeof Fabric];

/**
 * Shared shading for people, in three layers on top of the standard PBR material:
 *
 * 1. Skin lets light scatter a little below the surface: the lit side wraps
 *    softly into the shade with a warm, reddish edge (instead of plastic-
 *    looking skin with a hard terminator). Cloth gets a little of this too.
 * 2. Fabric relief: a fine weave (cotton), diagonal twill (denim), knitted
 *    rows (jumpers), strands (hair) and grain (leather shoes), as a bump in
 *    the geometry's own space so it moves with the body. It fades out with
 *    distance before it can shimmer.
 * 3. A soft rim of sky light along the silhouette, so people stand out from
 *    busy backgrounds (taken from the hemisphere light, so it follows the
 *    time of day by itself).
 */
const COMMON_FRAG = /* glsl */ `
varying vec3 vCharLocal;
varying float vCharFabric;
float charScatterAmt = 0.0;
float charRimAmt = 0.0;
/** Set by whoever paints more onto the surface: a relief (m), and how much smoother it is there. */
float charExtra = 0.0;
float charShine = 0.0;
float charStrands = 0.0;
float charStrandShift = 0.0;

float charHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

/**
 * Fabric height (0..1) at local point p. \`cycles\` returns how many pattern repeats fall
 * within one pixel there, so the relief can fade out before it starts to shimmer.
 */
float charFabricHeight(vec3 p, float f, out float cycles) {
  cycles = 0.0;
  if (f < 1.5) return 0.5;
  if (f < 2.5) {
    // Cotton: plain over-under weave, ~6 mm.
    vec3 q = p * 1050.0;
    cycles = length(fwidth(q)) / 6.2832;
    return 0.5 + 0.25 * sin(q.x + q.z) * sin(q.y) + 0.25 * sin(q.y * 0.5 + q.x * 0.5);
  }
  if (f < 3.5) {
    // Denim: diagonal twill ribs.
    float d = ((p.x + p.z) * 0.7 + p.y) * 1200.0;
    cycles = fwidth(d) / 6.2832;
    return 0.5 + 0.5 * sin(d) * (0.8 + 0.2 * sin(p.y * 90.0));
  }
  if (f < 4.5) {
    // Knit: rows of little V-shaped loops.
    float rowArg = p.y * 130.0;
    float colArg = (p.x + p.z) * 780.0;
    cycles = max(fwidth(rowArg), fwidth(colArg) / 6.2832);
    float row = fract(rowArg);
    return 0.5 + 0.35 * abs(sin(colArg)) * (1.0 - abs(row - 0.5) * 2.0) - 0.15 * step(0.85, row);
  }
  if (f < 5.5) {
    // Hair: strands running down from the crown, gently wavy.
    float a = atan(p.z, p.x) * 70.0 + sin(p.y * 40.0) * 2.0;
    // (atan jumps at the back seam; measure the spacing from position instead of the angle there)
    cycles = length(fwidth(p)) * 70.0 / max(length(p.xz), 0.01) / 6.2832;
    return 0.5 + 0.5 * sin(a) * (0.7 + 0.3 * sin(a * 0.33 + p.y * 9.0));
  }
  // Leather / rubber: fine grain.
  vec3 q = floor(p * 450.0);
  cycles = length(fwidth(p)) * 450.0;
  return 0.5 + 0.5 * (charHash(q) - 0.5);
}

float charNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(charHash(i), charHash(i + vec3(1, 0, 0)), f.x), mix(charHash(i + vec3(0, 1, 0)), charHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(charHash(i + vec3(0, 0, 1)), charHash(i + vec3(1, 0, 1)), f.x), mix(charHash(i + vec3(0, 1, 1)), charHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

/** Colour is never quite even: locks of hair differ, denim is worn, cloth takes dye in patches. */
vec3 charTone(vec3 p, float f) {
  if (f > 4.5 && f < 5.5) {
    vec2 n = normalize(p.xz + 1e-5);
    float locks = charNoise(vec3(n * 9.0, p.y * 7.0)) * 0.6 + charNoise(vec3(n * 24.0, p.y * 9.0)) * 0.4;
    return mix(vec3(0.7, 0.66, 0.64), vec3(1.24, 1.2, 1.14), locks);
  }
  if (f > 2.5 && f < 3.5) return vec3(0.9 + 0.2 * charNoise(p * 42.0)) + vec3(0.05, 0.05, 0.03) * charNoise(p * 300.0);
  if (f > 1.5 && f < 4.5) return vec3(0.95 + 0.1 * charNoise(p * 30.0));
  if (f > 5.5) return vec3(0.92 + 0.14 * charNoise(p * 55.0));
  return vec3(1.0);
}

vec3 charBump(vec3 n, float h) {
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec2 dH = vec2(dFdx(h), dFdy(h));
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
  return normalize(abs(det) * n - grad);
}
`;

const DIFFUSE_LINE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
const SCATTER = /* glsl */ `{
    // Light scattering under the skin: wrapped diffuse, with the extra light tinted warm.
    float ndlRaw = dot( geometryNormal, directLight.direction );
    float wrapL = saturate( ( ndlRaw + 0.6 ) / 1.6 );
    vec3 scatter = directLight.color * max( wrapL - saturate( ndlRaw ), 0.0 ) * charScatterAmt * vec3( 0.95, 0.45, 0.32 );
    reflectedLight.directDiffuse += ( irradiance + scatter ) * BRDF_Lambert( material.diffuseColor );
    // Hair shines in bands across the strands: one white at the surface, one in the hair's own colour deeper down.
    if ( charStrands > 0.0 ) {
      vec3 upV = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
      vec3 strand = normalize( upV - geometryNormal * dot( upV, geometryNormal ) + 1e-4 );
      vec3 halfV = normalize( directLight.direction + geometryViewDir );
      float t1 = dot( normalize( strand + geometryNormal * ( charStrandShift - 0.12 ) ), halfV );
      float t2 = dot( normalize( strand + geometryNormal * ( charStrandShift + 0.14 ) ), halfV );
      float lit = smoothstep( -0.1, 0.4, ndlRaw ) * smoothstep( 0.0, 0.45, dot( geometryNormal, geometryViewDir ) );
      reflectedLight.directSpecular += directLight.color * charStrands * lit * ( 0.05 * pow( max( 0.0, 1.0 - t1 * t1 ), 60.0 ) + 0.5 * material.diffuseColor * pow( max( 0.0, 1.0 - t2 * t2 ), 22.0 ) );
    }
  }`;
const LIGHTS_PARS = THREE.ShaderChunk.lights_physical_pars_fragment.replace(DIFFUSE_LINE, SCATTER);
if (LIGHTS_PARS === THREE.ShaderChunk.lights_physical_pars_fragment) console.warn('CharacterShading: lighting hook not found (three.js changed?)');

/**
 * Patch a standard material's shader for character shading.
 * @param folds read the `aFold` attribute (depth, place along, angle round) and crease the cloth there; shapes without it stay smooth
 * @param fabricExpr GLSL float expression for the fabric kind, evaluated in the vertex shader
 *   (may use `position` and any attributes the caller declares in `vertexDecl`).
 */
export function patchCharacterShader(shader: { vertexShader: string; fragmentShader: string }, fabricExpr: string, vertexDecl = '', folds = false): void {
  if (folds) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFold;\nvarying vec3 vCharFold;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCharFold = aFold;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCharFold;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        // Folds: how deep, how far along the sleeve (m) and the angle round it.
        float fa = vCharFold.z;
        float fold = 0.6 * sin(vCharFold.y * 88.0 + 2.2 * sin(fa * 2.0 + 0.7) + 1.3 * sin(vCharFold.y * 29.0 + fa)) + 0.4 * sin(vCharFold.y * 53.0 - 2.4 * sin(fa) + 4.0);
        charExtra += 0.0032 * vCharFold.x * fold;
        diffuseColor.rgb *= 1.0 + 0.11 * vCharFold.x * fold;
      }`);
  }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vCharLocal;\nvarying float vCharFabric;\n${vertexDecl}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCharLocal = position;\nvCharFabric = ${fabricExpr};`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${COMMON_FRAG}`)
    .replace('#include <lights_physical_pars_fragment>', LIGHTS_PARS)
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= charTone(vCharLocal, floor(vCharFabric + 0.5));')
    .replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `#include <normal_fragment_maps>
      {
        float f = floor(vCharFabric + 0.5);
        charScatterAmt = f == 1.0 ? 1.0 : (f >= 2.0 && f <= 4.0) ? 0.3 : f == 5.0 ? 0.25 : 0.0;
        charRimAmt = f == 1.0 ? 0.55 : 1.0;
        float cycles;
        float h = charFabricHeight(vCharLocal, f, cycles);
        // Fade the relief out before a repeat gets smaller than a few pixels (no shimmering).
        float fade = f > 1.5 ? 1.0 - smoothstep(0.12, 0.3, cycles) : 0.0;
        float depth = f == 5.0 ? 0.0012 : f == 6.0 ? 0.00025 : 0.0006;
        if (fade > 0.0) normal = charBump(normal, (h - 0.5) * depth * fade);
        normal = charBump(normal, charExtra);
        if (f == 5.0) {
          charStrands = 1.0;
          charStrandShift = (h - 0.5) * 0.22 * fade + 0.16 * (charNoise(vec3(normalize(vCharLocal.xz + 1e-5) * 14.0, vCharLocal.y * 5.0)) - 0.5);
        }
        roughnessFactor = clamp(roughnessFactor - charShine, 0.05, 1.0);
        // Threads catch the light a little differently from the gaps between them.
        roughnessFactor = clamp(roughnessFactor + (h - 0.5) * 0.12 * fade, 0.04, 1.0);
      }`,
    )
    .replace(
      '#include <lights_fragment_end>',
      /* glsl */ `#include <lights_fragment_end>
      #if NUM_HEMI_LIGHTS > 0
      {
        // A soft rim of sky light on the silhouette.
        float fres = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
        // (Undersides see the ground, not the sky.)
        float skyward = smoothstep(-0.75, 0.25, dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
        reflectedLight.indirectSpecular += hemisphereLights[0].skyColor * fres * 0.24 * charRimAmt * skyward;
      }
      #endif`,
    );
}

const cache = new Map<string, THREE.MeshStandardMaterial>();

export interface CharacterMaterialOptions {
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
}

/** A material for one part of a character (cached per color, fabric and options). */
export function characterMaterial(color: number, fabric: FabricKind, options: CharacterMaterialOptions = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${fabric}|${JSON.stringify(options)}`;
  let material = cache.get(key);
  if (material) return material;
  material = new THREE.MeshStandardMaterial({
    color,
    roughness: options.roughness ?? 0.8,
    metalness: options.metalness ?? 0,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 1,
  });
  material.onBeforeCompile = (shader) => patchCharacterShader(shader, `${fabric}.0`, '', true);
  material.customProgramCacheKey = () => `character-${fabric}`;
  cache.set(key, material);
  return material;
}
