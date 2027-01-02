import * as THREE from 'three';
import { patchCharacterShader } from '../../render/CharacterShading';
import { FACE_GLSL } from '../../render/FaceShading';
import { EYE, LID } from '../BodyShapes';
import { patchNpcBones } from './NpcBones';
import { HEAD_R, HEAD_Y } from './NpcModel';

const f = (v: number): string => v.toFixed(5);

/**
 * Clothes: folds where the body bends, seams, hems, buttons and pockets, and the print. In each part's own space (m),
 * so everything moves with the body. Prints run on from the shirt over the sleeves at the same height.
 */
const CLOTH_GLSL = /* glsl */ `
float clothLine(float d, float w, float px) { w = max(w, 0.8 * px); return exp(-(d / w) * (d / w)) * (1.0 - smoothstep(0.0015, 0.005, px)); }
/** How much of a pixel lies in a band \`duty\` wide of every repeat of x. */
float clothBand(float x, float duty, float fw) { return mix(clamp((duty * 0.5 - abs(fract(x) - 0.5)) / max(fw, 1e-4) + 0.5, 0.0, 1.0), duty, smoothstep(0.35, 0.9, fw)); }
float clothStar(vec2 p, float r) {
  const vec2 k1 = vec2(0.809016994, -0.587785252);
  const vec2 k2 = vec2(-0.809016994, -0.587785252);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = 0.48 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float clothHeart(vec2 p, float r) {
  p /= r;
  p.x = abs(p.x);
  p.y = p.y * 1.05 + 0.18 - 0.62 * p.x * (1.0 - 0.25 * p.x);
  return (length(p) - 0.92) * r;
}

vec3 paintCloth(vec3 p, float reg, vec3 c, vec3 ink, float pat, float seed, bool knitted, bool denim, out float h) {
  h = 0.0;
  float px = max(length(fwidth(p)), 1e-5);
  vec2 n = normalize(p.xz + 1e-6);
  bool body = reg < 1.5;
  bool arm = (reg > 12.5 && reg < 13.5) || reg > 17.5;
  bool leg = reg > 13.5 && reg < 14.5;

  // Folds: round the waist and under the arms, in the elbow and the cuff, behind the knee and on the shoe.
  float w = 0.0;
  if (body) w = 0.6 * exp(-pow((p.y - 0.1) / 0.085, 2.0)) + 0.5 * exp(-pow((p.y - 0.42) / 0.07, 2.0)) * smoothstep(0.35, 0.9, abs(n.x));
  if (arm) w = exp(-pow((p.y + 0.29) / 0.08, 2.0)) + 0.55 * exp(-pow((p.y + 0.47) / 0.05, 2.0)) * step(17.5, reg) + 0.35 * exp(-pow((p.y + 0.15) / 0.05, 2.0)) + 0.3 * exp(-pow(p.y / 0.04, 2.0));
  if (leg) w = exp(-pow((p.y + 0.45) / 0.085, 2.0)) + 0.9 * smoothstep(-0.66, -0.77, p.y) + 0.6 * exp(-pow((p.y + 0.04) / 0.06, 2.0));
  float a = n.x * 2.3 + n.y * 1.4;
  float fold = 0.6 * sin(p.y * 92.0 + 2.2 * sin(a * 2.0 + seed * 40.0) + 1.3 * sin(p.y * 31.0 + a)) + 0.4 * sin(p.y * 55.0 - a * 3.1 + seed * 17.0);
  h += 0.0028 * w * fold;
  c *= 1.0 + 0.1 * w * fold;

  float yy = body ? p.y : p.y + 0.5;
  float round = atan(p.x, p.z) / 6.2831853;
  // (The angle jumps at the back: measure the spacing from the position instead.)
  float fu = px / (6.2831853 * max(length(p.xz), 0.02));
  bool top = body || arm;
  if (top && pat > 0.5) {
    if (pat < 1.5) c = mix(c, ink, clothBand(yy * 17.0, 0.36, px * 17.0));
    else if (pat < 2.5) {
      float band = smoothstep(-px, px, 0.055 - abs(yy - 0.36)) + smoothstep(-px, px, 0.006 - abs(abs(yy - 0.36) - 0.073));
      c = mix(c, ink, clamp(band, 0.0, 1.0));
    } else if (pat < 3.5) {
      float u = round * (body ? 16.0 : 6.0);
      float v = yy * 13.5;
      c = mix(c, ink, 0.5 * clothBand(u, 0.46, fu * 16.0));
      c = mix(c, ink, 0.5 * clothBand(v, 0.46, px * 13.5));
      c = mix(c, vec3(0.9), 0.4 * max(clothBand(u + 0.5, 0.06, fu * 16.0), clothBand(v + 0.5, 0.06, px * 13.5)));
    } else if (pat < 4.5) {
      float v = yy * 17.0;
      float u = round * (body ? 20.0 : 7.0) + 0.5 * mod(floor(v), 2.0);
      vec2 q = fract(vec2(u, v)) - 0.5;
      float fw = px * 17.0;
      c = mix(c, ink, mix(1.0 - smoothstep(0.21 - fw, 0.21 + fw, length(q)), 0.14, smoothstep(0.3, 0.8, fw)));
    } else if (pat < 5.5) {
      // A picture on the chest.
      if (body && p.z > 0.0) {
        vec2 q = p.xy - vec2(0.0, 0.375);
        float s = fract(seed * 7.31);
        float d = s < 0.25 ? clothStar(q, 0.066) : s < 0.5 ? clothHeart(q, 0.058) : s < 0.75 ? length(q) - 0.055 : max(abs(q.x) * 0.9 + (q.y + 0.01) * 0.75 - 0.045, -q.y - 0.045);
        vec3 mark = ink;
        if (s >= 0.5 && s < 0.75) mark = mix(ink, c, 0.9 * clothBand(q.y * 55.0, 0.3, px * 55.0) * step(q.y, 0.0));
        c = mix(c, mark, 1.0 - smoothstep(-px, px, d));
        h += 0.0003 * (1.0 - smoothstep(-px, px, d));
      }
    } else if (pat < 6.5) {
      // Sleeves of another colour, set in at a slant.
      if (arm) c = mix(c, ink, 1.0);
      else c = mix(c, ink, smoothstep(-px, px, abs(p.x) - 0.17 + 0.42 * (p.y - 0.42)) * step(0.36, p.y));
    } else if (pat > 7.5 && pat < 8.5) {
      c = mix(c, ink, 1.0 - smoothstep(-px, px, yy - 0.3));
      h -= 0.0008 * clothLine(yy - 0.3, 0.0016, px);
    }
  }

  float groove = 0.0;
  if (body) {
    groove += clothLine(p.z + 0.006, 0.0016, px) * step(0.1, abs(p.x));
    if (knitted) h += 0.0011 * sin(atan(p.x, p.z) * 90.0) * (1.0 - smoothstep(-0.012, 0.0, p.y)) * (1.0 - smoothstep(0.001, 0.004, px));
    else groove += clothLine(p.y + 0.024, 0.0013, px);
    if (pat > 2.5 && pat < 3.5 || pat > 6.5 && pat < 7.5) {
      // A shirt that buttons: the strip down the front, buttons, a breast pocket.
      float in1 = step(0.0, p.z);
      groove += in1 * clothLine(abs(p.x) - 0.017, 0.0014, px);
      h += 0.0007 * in1 * step(abs(p.x), 0.017);
      float by = (fract(p.y / 0.078 + 0.2) - 0.5) * 0.078;
      float button = in1 * (1.0 - smoothstep(0.0052 - 0.5 * px, 0.0052 + 0.5 * px, length(vec2(p.x, by)))) * step(p.y, 0.56);
      c = mix(c, vec3(0.86, 0.84, 0.78), button * 0.9);
      h += 0.0012 * button;
      vec2 q = abs(vec2(p.x - 0.085, p.y - 0.37)) - vec2(0.032, 0.036);
      float box = max(q.x, q.y);
      groove += in1 * clothLine(box, 0.0014, px);
      h += 0.0006 * in1 * step(box, 0.0);
    }
  }
  if (arm) {
    groove += clothLine(length(vec2(p.y - 0.022, 0.0)) , 0.0016, px) * 0.8;
    if (reg < 17.5) groove += clothLine(p.y + 0.183, 0.0013, px);
    else if (knitted) h += 0.001 * sin(atan(p.x, p.z) * 36.0) * smoothstep(-0.485, -0.497, p.y) * (1.0 - smoothstep(0.001, 0.004, px));
    else groove += clothLine(p.y + 0.488, 0.0013, px);
  }
  if (leg) {
    groove += clothLine(p.z, 0.0015, px) + 0.8 * clothLine(p.y + 0.79, 0.0013, px);
    if (denim) {
      // Worn pale on the thighs and knees, with thread in a lighter colour along the seams.
      c *= 1.0 + 0.3 * n.y * step(0.0, n.y) * (exp(-pow((p.y + 0.2) / 0.13, 2.0)) + 0.7 * exp(-pow((p.y + 0.45) / 0.06, 2.0)));
      float thread = clothLine(abs(p.z) - 0.006, 0.001, px) + clothLine(p.y + 0.783, 0.001, px);
      c = mix(c, vec3(0.72, 0.5, 0.26), 0.55 * clamp(thread, 0.0, 1.0) * step(0.35, fract((p.y + p.x) * 160.0)));
    } else {
      // A crease down the front.
      h += 0.0011 * clothLine(p.x, 0.004, px) * step(0.0, p.z);
    }
  }
  h -= 0.0009 * groove;
  c *= 1.0 - 0.28 * clamp(groove, 0.0, 1.0);
  return c;
}
`;

/** One material for everybody: colours, face, print and details come from each person's own numbers. */
export function npcMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    patchNpcBones(shader);
    const eyeY = f(HEAD_Y + EYE.y * HEAD_R);
    const eyeZ = f(EYE.z * HEAD_R);
    shader.vertexShader = shader.vertexShader
      .replace(
        'mat4 npcMatrix;',
        `mat4 npcMatrix;
// Colors of skin, top, trousers and shoes; then hair, blink, open mouth and long sleeves; then a number of their own,
// the print, the face (see the renderer) and the accent colour.
attribute vec4 iColors; attribute vec4 iMisc; attribute vec4 iStyle;
varying vec3 vNpcColor; varying vec3 vNpcInk; varying vec3 vNpcHair; varying vec4 vNpcStyle; varying vec2 vNpcMood;
float aRegion; vec3 iSkin; vec3 iTop; vec3 iBottom;
vec3 npcColor(float v) {
  vec3 c = vec3(floor(v / 65536.0), floor(mod(v, 65536.0) / 256.0), mod(v, 256.0)) / 255.0;
  return c * c;
}`,
      )
      .replace(
        'npcMatrix = instanceMatrix;',
        `npcMatrix = instanceMatrix;
  iSkin = npcColor(iColors.x); iTop = npcColor(iColors.y); iBottom = npcColor(iColors.z);
  aRegion = aPart.x == 8.0 ? (iMisc.w > 0.5 ? 18.0 : 0.0) : aPart.x;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
if (aRegion == 11.0 && iMisc.y > 0.0) {
  float turn = ${f(LID.upper - LID.lower - 0.06)} * iMisc.y;
  objectNormal.yz = vec2(objectNormal.y * cos(turn) - objectNormal.z * sin(turn), objectNormal.z * cos(turn) + objectNormal.y * sin(turn));
}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
// Blink: the upper lids and lashes turn down over the eye. Talk: the jaw drops. A long sleeve is wider than the arm,
// and the short one is tucked into it.
if (aRegion > 10.5 && aRegion < 12.5 && iMisc.y > 0.0) {
  float turn = ${f(LID.upper - LID.lower - 0.06)} * iMisc.y;
  vec2 e = transformed.yz - vec2(${eyeY}, ${eyeZ});
  transformed.yz = vec2(${eyeY}, ${eyeZ}) + vec2(e.x * cos(turn) - e.y * sin(turn), e.y * cos(turn) + e.x * sin(turn));
}
if (aRegion == 9.0) transformed.y -= ${f(0.075 * HEAD_R)} * iMisc.z * smoothstep(${f(HEAD_Y - 0.47 * HEAD_R)}, ${f(HEAD_Y - 0.62 * HEAD_R)}, position.y) * smoothstep(-0.02, 0.04, position.z);
if (aRegion == 18.0) transformed.xz *= 1.27 + 0.45 * smoothstep(-0.49, -0.55, position.y);
if (aRegion == 13.0 && iMisc.w > 0.5) transformed.xz *= 1.0 - 0.1 * smoothstep(-0.155, -0.175, position.y);
vNpcHair = npcColor(iMisc.x);
vNpcInk = npcColor(iStyle.w);
vNpcStyle = vec4(aRegion, iStyle.xyz);
vNpcMood = vec2(iMisc.z, iMisc.w);
vNpcColor = aRegion < 0.5 || (aRegion > 8.5 && aRegion < 11.5) ? iSkin : aRegion < 1.5 ? iTop : aRegion < 2.5 ? iBottom : aRegion < 3.5 ? npcColor(iColors.w) : aRegion < 4.5 ? vNpcHair
  : aRegion < 5.5 ? vec3(0.035, 0.028, 0.026) : aRegion < 6.5 ? vec3(0.86) : aRegion < 12.5 ? vec3(0.03, 0.018, 0.014) : aRegion < 13.5 ? iTop : aRegion < 14.5 ? (position.y > -0.2 ? iTop : iBottom) : aRegion < 15.5 ? iTop : aRegion < 17.5 ? vNpcInk : iTop;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vNpcColor; varying vec3 vNpcInk; varying vec3 vNpcHair; varying vec4 vNpcStyle; varying vec2 vNpcMood;\nfloat npcGlow = 0.0;\n${FACE_GLSL}\n${CLOTH_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 c = vNpcColor;
  float reg = floor(vNpcStyle.x + 0.5);
  float seed = vNpcStyle.y;
  float code = floor(vNpcStyle.w + 0.5);
  if (reg == 9.0) {
    float stubble = mod(code, 4.0) / 3.0, freckles = mod(floor(code / 4.0), 2.0), age = mod(floor(code / 8.0), 4.0) / 3.0, full = mod(floor(code / 32.0), 2.0);
    vec3 lip = mix(c * vec3(0.9, 0.56, 0.54), mix(c * vec3(0.92, 0.38, 0.4), vec3(0.5, 0.07, 0.1), 0.35), full);
    float hh, shine;
    c = paintFace((vCharLocal - vec3(0.0, ${f(HEAD_Y)}, 0.0)) / ${f(HEAD_R)}, c, vNpcHair * 0.8, lip, vec4(0.75 - 0.3 * age, freckles, age, stubble),
      vec4(0.75 + 0.35 * fract(seed * 5.3), vNpcMood.x, 0.02 * (fract(seed * 9.1) - 0.5), 0.5 * fract(seed * 3.7) - 0.2),
      vec4(mix(1.15, 0.7, full) + 0.3 * fract(seed * 13.0), 0.4 + 0.8 * full, 0.45 + 0.5 * full, step(0.55, fract(seed * 17.9))), hh, shine);
    charExtra = hh * ${f(HEAD_R)};
    charShine = 0.18 + shine;
  } else if (reg == 10.0) {
    float i = floor(code / 64.0);
    vec3 iris = i < 0.5 ? vec3(0.13, 0.055, 0.022) : i < 1.5 ? vec3(0.25, 0.13, 0.045) : i < 2.5 ? vec3(0.1, 0.24, 0.38) : i < 3.5 ? vec3(0.12, 0.24, 0.12) : vec3(0.2, 0.27, 0.3);
    vec3 d = (vCharLocal - vec3(sign(vCharLocal.x) * ${f(EYE.x * HEAD_R)}, ${eyeY}, ${eyeZ})) / ${f(EYE.r * HEAD_R)};
    c = paintEye(normalize(d), iris, 0.58, npcGlow);
    charShine = 0.6;
  } else if (reg == 0.0 || reg == 11.0) {
    charShine = 0.18;
    // Knuckles and fingertips, and the thin skin of the eyelids.
    if (reg == 11.0) c *= vec3(0.93, 0.84, 0.82);
    else c = mix(c, c * vec3(1.05, 0.8, 0.74), 0.6 * smoothstep(-0.58, -0.68, vCharLocal.y));
  } else if (reg == 1.0 || reg == 13.0 || reg == 14.0 || reg == 18.0) {
    float fab = floor(vCharFabric + 0.5);
    float hh;
    c = paintCloth(vCharLocal, reg, c, vNpcInk, vNpcStyle.z, seed, fab == 4.0, fab == 3.0, hh);
    charExtra = hh;
  } else if (reg == 3.0) {
    // Sports shoes have a stripe on the side.
    float px = length(fwidth(vCharLocal));
    float s = clothBand((vCharLocal.z + vCharLocal.y * 0.7) * 45.0, 0.5, px * 45.0) * step(abs(vCharLocal.z - 0.03), 0.034) * step(0.034, abs(vCharLocal.x));
    // … and a rubber toe cap.
    if (fract(seed * 23.0) > 0.5) {
      float capZ = vCharLocal.z - 0.112 + 0.5 * max(0.0, vCharLocal.y + 0.03);
      c = mix(c, vec3(0.85), max(s * 0.9, smoothstep(-px, px, capZ)));
      charExtra = 0.0008 * smoothstep(-px, px, capZ);
    }
    charExtra += -0.0008 * clothLine(vCharLocal.z - 0.075 - vCharLocal.y * 0.5, 0.0016, px) - 0.0008 * clothLine(vCharLocal.z + 0.035, 0.0016, px);
    charShine = 0.2;
  } else if (reg == 15.0) {
    // Jackets, hoods and cloaks crease a little where the body bends.
    vec2 n = normalize(vCharLocal.xz + 1e-5);
    float a = n.x * 2.3 + n.y * 1.4, y = vCharLocal.y;
    float w = 0.75 * exp(-pow((y - 0.12) / 0.1, 2.0)) + 0.5 * exp(-pow((y - 0.42) / 0.07, 2.0)) * smoothstep(0.35, 0.9, abs(n.x));
    float fold = 0.6 * sin(y * 78.0 + 2.2 * sin(a * 2.0 + seed * 40.0) + 1.3 * sin(y * 27.0 + a)) + 0.4 * sin(y * 47.0 - a * 3.1 + seed * 17.0);
    charExtra = 0.0028 * w * fold;
    c *= 1.0 + 0.1 * w * fold;
  } else if (reg == 5.0) charShine = 0.4;
  diffuseColor.rgb *= c;
}`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.6) * npcGlow;');
    // Skin, fabric and hair shading per region; whether a top is knitted or cotton, and trousers denim or cotton, is
    // decided per person from their colours (a shirt with buttons is never knitted).
    patchCharacterShader(
      shader,
      `aRegion < 0.5 || aRegion == 9.0 || aRegion == 11.0 ? 1.0
        : aRegion < 1.5 || aRegion == 13.0 || aRegion == 15.0 || aRegion == 18.0 ? (fract(dot(iTop, vec3(3.1, 5.7, 7.3))) > 0.62 && iStyle.y != 3.0 && iStyle.y != 7.0 ? 4.0 : 2.0)
        : aRegion < 2.5 || aRegion == 14.0 ? (fract(dot(iBottom, vec3(4.3, 2.9, 6.1))) > 0.4 ? 3.0 : 2.0)
        : aRegion < 3.5 ? 6.0 : aRegion < 4.5 ? 5.0 : aRegion == 16.0 ? 2.0 : aRegion == 17.0 ? 4.0 : 0.0`,
    );
  };
  material.customProgramCacheKey = () => 'npc-people-6';
  return material;
}
