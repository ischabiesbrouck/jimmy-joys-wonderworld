import * as THREE from 'three';
import { Fabric, patchCharacterShader } from './CharacterShading';

/**
 * Faces, painted by the shader onto a sculpted head (see entities/BodyShapes, same head units: 1 is half the width of
 * the skull). Painting keeps brows, lips and lashes crisp at any distance, and lets a mouth talk and smile without
 * separate pieces. Layers, from below: blood under the skin (cheeks, nose, ears), uneven tone, freckles, stubble,
 * the folds of a smile or of age, brows drawn hair by hair, and a mouth with lips, teeth and tongue. Each layer also
 * has a height, so it catches the light.
 */
export const FACE_GLSL = /* glsl */ `
float faceHash(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 43758.5453); }
float faceNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(faceHash(i), faceHash(i + vec2(1, 0)), f.x), mix(faceHash(i + vec2(0, 1)), faceHash(i + vec2(1, 1)), f.x), f.y);
}
float faceBlob(vec2 p, vec2 c, vec2 s) { vec2 q = (p - c) / s; return exp(-dot(q, q)); }
/** How far p is from the line a–b. */
float faceLine(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }

/**
 * @param skinA blush, freckles, age, stubble (0..1)
 * @param mood smile, open mouth (0..1), brows up, brows tilted
 * @param shape brow thickness, brow arch, lips (0 bare … 1 full), teeth showing in the smile
 * @return the colour; \`h\` height in head units, \`shine\` how much smoother than skin
 */
vec3 paintFace(vec3 p, vec3 skin, vec3 hair, vec3 lip, vec4 skinA, vec4 mood, vec4 shape, out float h, out float shine) {
  h = 0.0;
  shine = 0.0;
  vec2 q = vec2(abs(p.x), p.y);
  float front = smoothstep(0.1, 0.45, p.z);
  float px = max(length(fwidth(p)), 1e-4);
  vec3 c = skin;
  // How much of the finest detail still fits in the pixels here.
  float fine = 1.0 - smoothstep(0.006, 0.018, px);
  float finest = 1.0 - smoothstep(0.003, 0.009, px);

  // Blood under the skin, and a tone that is never quite even.
  float ear = smoothstep(0.96, 1.04, q.x);
  float red = front * (0.85 * faceBlob(q, vec2(0.5, -0.2), vec2(0.21, 0.15)) + 0.5 * faceBlob(q, vec2(0.0, -0.18), vec2(0.13, 0.09)) + 0.22 * faceBlob(q, vec2(0.0, -0.86), vec2(0.22, 0.13))) + 0.55 * ear;
  c = mix(c, skin * vec3(1.1, 0.68, 0.6) + vec3(0.015, 0.0, 0.0), clamp(red * skinA.x, 0.0, 1.0));
  c *= 0.97 + 0.06 * faceNoise(p.xy * 9.0 + p.z * 5.0);
  // Shade where little light comes: eye sockets, under the nose and the lower lip, inside the ear.
  c *= 1.0 - front * (0.24 * faceBlob(q, vec2(0.34, 0.1), vec2(0.19, 0.16)) + 0.25 * faceBlob(q, vec2(0.0, -0.3), vec2(0.13, 0.035)) + 0.14 * faceBlob(q, vec2(0.0, -0.66), vec2(0.15, 0.04)));
  c *= 1.0 - 0.3 * ear * faceBlob(vec2(p.z, p.y), vec2(-0.03, 0.0), vec2(0.07, 0.11));
  // Nostrils.
  float nostril = (1.0 - smoothstep(0.6, 1.15, length((q - vec2(0.052, -0.262)) / vec2(0.03, 0.017)))) * front;
  c = mix(c, skin * vec3(0.32, 0.2, 0.18), nostril * 0.85);

  if (skinA.y > 0.01) {
    vec2 g = vec2(p.x, p.y) * 26.0;
    vec2 cell = floor(g);
    vec2 at = fract(g) - 0.5 - 0.5 * (vec2(faceHash(cell), faceHash(cell + 7.7)) - 0.5);
    float dotR = 0.1 + 0.16 * faceHash(cell + 3.1);
    float where = faceBlob(q, vec2(0.34, -0.14), vec2(0.27, 0.11)) + 0.8 * faceBlob(q, vec2(0.0, -0.06), vec2(0.12, 0.14));
    float f = (1.0 - smoothstep(dotR * 0.6, dotR, length(at))) * step(0.42, faceHash(cell + 1.3)) * front;
    c = mix(c, skin * vec3(0.72, 0.5, 0.36), clamp(f * where * 1.3, 0.0, 1.0) * skinA.y * mix(0.35, 0.8, fine));
  }

  // The fold from nose to mouth (deeper when smiling), and the lines of age.
  float fold = exp(-pow(faceLine(q, vec2(0.15, -0.2), vec2(0.31, -0.43)) / 0.022, 2.0)) * (0.25 * max(mood.x, 0.0) + 0.55 * skinA.z);
  if (skinA.z > 0.01) {
    float brow = p.y - 0.55 - 0.02 * sin(p.x * 9.0);
    float rows = exp(-pow((fract(brow * 9.0) - 0.5) / 0.13, 2.0)) * smoothstep(0.0, 0.03, brow) * (1.0 - smoothstep(0.24, 0.3, brow)) * (1.0 - smoothstep(0.3, 0.5, q.x));
    vec2 e = q - vec2(0.56, 0.07);
    float feet = exp(-pow((fract(atan(e.y, e.x) * 2.6) - 0.5) / 0.12, 2.0)) * step(0.0, e.x) * smoothstep(0.01, 0.05, length(e)) * (1.0 - smoothstep(0.12, 0.17, length(e)));
    float bag = exp(-pow((length((q - vec2(0.35, 0.08)) / vec2(1.15, 1.0)) - 0.245) / 0.014, 2.0)) * step(p.y, 0.02);
    fold += skinA.z * (0.6 * rows + 0.6 * feet + 0.5 * bag);
  }
  fold *= front;
  c *= 1.0 - 0.3 * fold * vec3(0.7, 1.0, 1.0);
  h -= 0.01 * fold * fine;

  // Stubble: short dark hairs along the jaw and the upper lip.
  float jaw = smoothstep(-0.3, -0.42, p.y + 0.55 * smoothstep(0.5, 1.0, q.x) * -1.0) * smoothstep(-0.25, 0.1, p.z) * smoothstep(-1.1, -0.95, p.y);
  if (skinA.w > 0.01) {
    float s = faceNoise(p.xy * 85.0 + p.z * 60.0);
    c = mix(c, hair * 0.6 + 0.02, jaw * skinA.w * mix(0.34, 0.2 + 0.4 * smoothstep(0.45, 0.75, s), finest));
  }

  // Pores.
  h += (0.0009 + 0.0014 * skinA.z) * finest * (faceNoise(p.xy * 75.0 + p.z * 40.0) - 0.5);

  // Brows, hair by hair, thinning towards the temples.
  {
    float bx = (q.x - 0.345) / 0.205;
    // (The inner ends a touch higher than the outer: friendly, also with the head bowed.)
    float by = 0.345 + mood.z + 0.05 * shape.y * (1.0 - bx * bx) - 0.005 * bx - 0.03 * bx * bx * step(0.0, bx) - mood.w * bx * 0.07;
    float hairs = 0.5 + 0.5 * sin((p.y * 1.0 - q.x * mix(0.25, 1.3, smoothstep(-1.0, 0.6, bx))) * 210.0 + 3.0 * faceNoise(q * 30.0));
    float th = shape.x * 0.042 * (1.0 - 0.62 * smoothstep(-0.3, 1.0, bx)) * sqrt(max(0.0, 1.0 - bx * bx));
    float d = abs(p.y - by) - th * mix(0.9, 0.79 + 0.24 * hairs, finest);
    float m = (1.0 - smoothstep(-0.4 * px, 0.8 * px + 0.006, d)) * front * step(abs(bx), 1.0);
    c = mix(c, hair * mix(0.9, 0.65 + 0.6 * hairs, finest), m * 0.94);
    h += m * 0.006 * fine;
  }

  // The mouth: a curve with lips above and below; between them teeth and tongue when it opens.
  {
    float w = 0.215 + 0.075 * mood.x;
    float mx = q.x / w;
    float t = clamp(1.0 - mx * mx, 0.0, 1.0);
    float line = -0.497 + 0.085 * mood.x * mx * mx;
    float open = (0.24 * mood.y + 0.1 * shape.w * max(mood.x, 0.0)) * pow(t, 0.62);
    float dy = p.y - line;
    float top = 0.12 * open, low = -0.88 * open;
    float bow = 1.0 - 0.3 * exp(-pow(p.x / 0.028, 2.0)) + 0.16 * exp(-pow((q.x - 0.055) / 0.035, 2.0));
    float upL = 0.05 * pow(t, 0.85) * bow, loL = 0.06 * pow(t, 0.7);
    float soft = 0.7 * px + 0.004;
    float inW = front * (1.0 - smoothstep(w - soft, w + soft, q.x));
    float lips = inW * smoothstep(low - loL - soft, low - loL + soft, dy) * (1.0 - smoothstep(top + upL - soft, top + upL + soft, dy));
    c = mix(c, lip * (0.93 + 0.14 * faceNoise(vec2(p.x * 60.0, p.y * 6.0))), lips * mix(0.45, 0.94, shape.z));
    shine = lips * 0.28 * shape.z;
    float swell = dy < low ? (dy - low + loL * 0.5) / max(loL, 0.01) : (dy - top - upL * 0.5) / max(upL, 0.01);
    h += 0.006 * fine * lips * max(0.0, 1.0 - 4.0 * swell * swell) * t;
    float hole = inW * smoothstep(low - soft, low + soft, dy) * (1.0 - smoothstep(top - soft, top + soft, dy)) * smoothstep(0.004, 0.02, open);
    vec3 inside = mix(vec3(0.16, 0.03, 0.035), vec3(0.62, 0.2, 0.21), (1.0 - smoothstep(0.1, 0.42, (dy - low) / max(open, 0.01))) * smoothstep(0.08, 0.16, open) * smoothstep(1.0, 0.5, mx));
    float teeth = smoothstep(top - max(0.05, 0.36 * open) - soft, top - max(0.05, 0.36 * open) + soft, dy);
    float gaps = 1.0 - 0.14 * fine * exp(-pow((fract(p.x / 0.062 + 0.5) - 0.5) / 0.07, 2.0));
    inside = mix(inside, vec3(0.94, 0.915, 0.87) * gaps * mix(0.72, 1.0, t), teeth);
    c = mix(c, inside, hole);
    shine = mix(shine, 0.35, hole);
    // The line where the lips meet, and the corners.
    float seam = inW * (1.0 - smoothstep(0.35 * px + 0.003, 0.9 * px + 0.009, abs(dy))) * (1.0 - smoothstep(0.0, 0.02, open));
    c = mix(c, skin * vec3(0.4, 0.17, 0.16), seam * 0.9);
    float corner = faceBlob(vec2(q.x, p.y), vec2(w + 0.012, -0.497 + 0.085 * mood.x), vec2(0.02, 0.026)) * front;
    c *= 1.0 - 0.34 * corner;
    h -= 0.01 * corner * max(mood.x, 0.0);
  }
  return c;
}

/**
 * An eye seen from direction d (from the middle of the eyeball, +z ahead): white, an iris with fibres, a dark rim and a
 * lighter lower half, the pupil, and two reflections of the sky. \`glow\` is what shines by itself.
 */
vec3 paintEye(vec3 d, vec3 iris, float iR, out float glow) {
  float r = length(d.xy);
  float ang = atan(d.y, d.x);
  float wide = max(length(fwidth(d)), 1e-3);
  // (From far away the edges stay where they are, and the reflections fade: an eye is dark, not a white spot.)
  float px = min(wide, 0.22);
  float front = step(0.0, d.z);
  vec3 c = vec3(0.9, 0.89, 0.87) * (1.0 - 0.42 * smoothstep(0.3, 0.95, d.y)) * (1.0 - 0.12 * smoothstep(-0.3, -0.9, d.y));
  c = mix(c, c * vec3(1.0, 0.8, 0.76), smoothstep(0.66, 0.98, abs(d.x)));
  float k = r / iR;
  float fibres = 0.55 * faceNoise(vec2(ang * 11.0, k * 2.0)) + 0.45 * faceNoise(vec2(ang * 27.0 + 9.0, k * 3.0));
  vec3 i = iris * (0.55 + 0.75 * fibres);
  // Light falls in from above and gathers in the lower half.
  i *= 0.72 + 0.85 * smoothstep(0.35, -0.75, d.y / iR);
  i = mix(i, iris * vec3(1.5, 1.25, 0.8) + 0.04, 0.45 * exp(-pow((k - 0.5) / 0.13, 2.0)));
  i *= 1.0 - 0.72 * smoothstep(0.76, 1.0, k);
  i = mix(vec3(0.012), i, smoothstep(0.42 - px / iR, 0.46 + px / iR, k));
  c = mix(c, i, (1.0 - smoothstep(iR - px, iR + 0.6 * px + 0.012, r)) * front);
  float spark = (1.0 - smoothstep(0.11 - 0.5 * px, 0.11 + 0.6 * px, length(d.xy - vec2(-0.17, 0.24)))) + 0.4 * (1.0 - smoothstep(0.05 - 0.4 * px, 0.05 + 0.6 * px, length(d.xy - vec2(0.2, -0.2)))) * (1.0 - smoothstep(0.04, 0.1, wide));
  glow = clamp(spark, 0.0, 1.0) * front * (1.0 - 0.9 * smoothstep(0.1, 0.35, wide));
  return mix(c, vec3(1.0), glow);
}
`;

/** What a playable figure's face looks like; the expression comes from the animator (see `moods`). */
export interface FacePaint {
  skin: number;
  brow: number;
  lips: number;
  blush: number;
  freckles: number;
  /** Brow thickness, arch; lips 0..1; teeth showing in the smile 0..1. */
  shape: [number, number, number, number];
  /** Half the width of the skull (m). */
  unit: number;
}

/** A face material of its own; `mood` is [smile, open, brows up, brows tilted], to be changed as you like. */
export function faceMaterial(o: FacePaint): { material: THREE.MeshStandardMaterial; mood: THREE.Vector4 } {
  const mood = new THREE.Vector4(1, 0, 0, 0);
  const uniforms = {
    uBrow: { value: new THREE.Color(o.brow) },
    uLips: { value: new THREE.Color(o.lips) },
    uSkinA: { value: new THREE.Vector4(o.blush, o.freckles, 0, 0) },
    uMood: { value: mood },
    uShape: { value: new THREE.Vector4(...o.shape) },
    uUnit: { value: o.unit },
  };
  const material = new THREE.MeshStandardMaterial({ color: o.skin, roughness: 0.55 });
  material.userData.face = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    patchCharacterShader(shader, `${Fabric.Skin}.0`, 'uniform float uUnit; uniform vec4 uMood;');
    // Talking and surprise drop the jaw.
    shader.vertexShader = shader.vertexShader.replace('vCharLocal = position;', 'vCharLocal = position;\ntransformed.y -= 0.075 * uUnit * uMood.y * smoothstep(-0.47, -0.62, position.y / uUnit) * smoothstep(-0.2, 0.3, position.z / uUnit);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uBrow; uniform vec3 uLips; uniform vec4 uSkinA; uniform vec4 uMood; uniform vec4 uShape; uniform float uUnit;\n${FACE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float hh, shine;
          diffuseColor.rgb = paintFace(vCharLocal / uUnit, diffuseColor.rgb, uBrow, uLips, uSkinA, uMood, uShape, hh, shine);
          charExtra = hh * uUnit;
          charShine = shine;
        }`);
  };
  material.customProgramCacheKey = () => 'face-paint-5';
  return { material, mood };
}

const eyes = new Map<number, THREE.MeshStandardMaterial>();

/** An eyeball of radius 1 with an iris of this colour, looking along +z (scale the mesh, not the geometry). */
export function eyeMaterial(iris: number, size = 0.58): THREE.MeshStandardMaterial {
  let m = eyes.get(iris);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ color: iris, roughness: 0.12 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEye;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEye = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vEye;\nfloat eyeGlow = 0.0;\n${FACE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = paintEye(normalize(vEye), diffuseColor.rgb, ${size.toFixed(3)}, eyeGlow);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.7) * eyeGlow;');
  };
  m.customProgramCacheKey = () => `eye-paint-2-${size}`;
  eyes.set(iris, m);
  return m;
}
