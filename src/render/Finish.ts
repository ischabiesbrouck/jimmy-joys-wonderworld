import * as THREE from 'three';
import type { AssetRegistry } from '../core/AssetRegistry';
import { addSnow } from './SnowCover';

/**
 * Materials for made things: vehicles and street furniture.
 *
 * - `finishMaterial`: one material for every small part. Colour, roughness, metalness and light are stored per vertex
 *   (`withFinish`), so tyres, chrome, seats and lamps of one car are a single draw call.
 * - `paintMaterial`: car paint under a clear coat, with road dust low on the body.
 * - `glassMaterial`: tinted see-through glass whose reflections stay bright.
 * - `decalMaterial`: number plates, posters and signs from one drawn sheet.
 *
 * Paint, chrome and glass mirror a street (road below, a skyline round the horizon) in front of the sky.
 */

/** Colour, roughness, metalness, and light: 0 none; higher shines brighter at night. */
export type Finish = readonly [color: number, roughness: number, metalness: number, glow?: number];

export const FIN = {
  tyre: [0x17181a, 0.93, 0],
  black: [0x0c0d0f, 0.22, 0],
  rubber: [0x141517, 0.85, 0],
  plastic: [0x212326, 0.68, 0],
  under: [0x0b0c0d, 0.95, 0],
  chrome: [0xdfe3e7, 0.12, 0.95],
  alloy: [0xb9bec5, 0.26, 0.85],
  steel: [0x8d939a, 0.42, 0.8],
  disc: [0x6f757c, 0.35, 0.85],
  iron: [0x2b2f34, 0.5, 0.55],
  lampBowl: [0xc4cad1, 0.14, 0.9],
  headlight: [0xfff4dc, 0.06, 0, 3.2],
  daylight: [0xf4f8ff, 0.1, 0, 1.6],
  tail: [0xb3121a, 0.12, 0, 1.7],
  tailDark: [0x5e0a10, 0.1, 0, 0.35],
  amber: [0xe07a12, 0.14, 0, 0.3],
  seat: [0x34302c, 0.88, 0],
  cloth: [0x4a4f57, 0.92, 0],
  leather: [0x6b4a34, 0.6, 0],
  dash: [0x1e2023, 0.75, 0],
  lining: [0x8d8a84, 0.9, 0],
  white: [0xf1f1ec, 0.42, 0],
} as const satisfies Record<string, Finish>;

/** In place of light: wood grain along x, y or z of the model, or speckled stone and sand. */
export const GRAIN = { x: -1, y: -2, z: -3, stone: -4 } as const;

const col = new THREE.Color();

/** Give a shape its finish (per-vertex colour and surface). */
export function withFinish(g: THREE.BufferGeometry, finish: Finish): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const data = new Float32Array(n * 3);
  col.set(finish[0]);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
    data[i * 3] = finish[1];
    data[i * 3 + 1] = finish[2];
    data[i * 3 + 2] = finish[3] ?? 0;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aFinish', new THREE.BufferAttribute(data, 3));
  return g;
}

/** What a shiny thing in a street mirrors: the road below, buildings and trees round the horizon, then the sky. */
const STREET = /* glsl */ `
float streetHash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
/** How much of the sky's light comes from direction r (1 = open sky). */
float streetSky(vec3 r) {
  float a = (atan(r.z, r.x) / 6.2831853 + 0.5) * 17.0;
  float f = fract(a);
  float h = mix(streetHash(floor(a)), streetHash(mod(floor(a) + 1.0, 17.0)), smoothstep(0.42, 0.58, f));
  float skyline = 0.05 + 0.2 * h;
  float above = smoothstep(skyline - 0.03, skyline + 0.05, r.y);
  float road = smoothstep(-0.09, 0.0, r.y);
  return mix(mix(0.2, 0.36, road), 1.0, above);
}`;

const MIRROR = /* glsl */ `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
{
  vec3 mirrorR = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
  float open = streetSky(mirrorR);
  radiance *= mix(open, 1.0, smoothstep(0.35, 0.8, material.roughness));
  #ifdef USE_CLEARCOAT
    clearcoatRadiance *= open;
  #endif
}
#endif`;

/** Grain in the colour and the shine, fading out before it gets finer than a pixel. */
const GRAINY = /* glsl */ `
float grainNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)), dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
vec2 grainOf(vec3 p, float kind) {
  vec3 q = kind > -1.5 ? p.xyz : kind > -2.5 ? p.yxz : p.zxy;
  float px = max(length(fwidth(p)), 1e-5);
  if (kind < -3.5) {
    float s = grainNoise(p.xz * 150.0 + p.y * 97.0) * 0.6 + grainNoise(p.xz * 47.0 - p.y * 31.0) * 0.4;
    return vec2((s - 0.5) * 0.5 * smoothstep(0.012, 0.002, px), s);
  }
  // Rings cut lengthwise wander along the plank; fine pores between them.
  float across = q.y + q.z * 0.83;
  float ring = grainNoise(vec2(q.x * 1.7 + floor(across * 7.0) * 3.7, across * 62.0 + grainNoise(vec2(q.x * 2.3, across * 9.0)) * 5.0));
  float pore = grainNoise(vec2(q.x * 14.0, across * 310.0));
  float k = (ring - 0.5) * 0.52 * smoothstep(0.03, 0.006, px) + (pore - 0.5) * 0.24 * smoothstep(0.006, 0.0012, px);
  return vec2(k, ring);
}`;

function patchFinish(material: THREE.Material, night: { value: number }, key: string): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFinish;\nvarying vec3 vFinish;\nvarying vec3 vFinishAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = aFinish;\nvFinishAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFinish;\nvarying vec3 vFinishAt;\nuniform float uNight;\n${STREET}\n${GRAINY}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;\nif (vFinish.z < -0.5) {\n  vec2 grain = grainOf(vFinishAt, vFinish.z);\n  diffuseColor.rgb *= 1.0 + grain.x;\n  roughnessFactor = clamp(roughnessFactor + grain.x * 0.4, 0.05, 1.0);\n}')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * max(vFinish.z, 0.0) * (0.05 + uNight);')
      .replace('#include <lights_fragment_maps>', MIRROR);
  };
  material.customProgramCacheKey = () => key;
  material.userData.attributes = ['color', 'aFinish', 'uv'];
}

/** The shared material for every part made with `withFinish`. */
export function finishMaterial(a: AssetRegistry): THREE.MeshStandardMaterial {
  return a.custom('finish', () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true });
    patchFinish(m, a.night, 'finish-v2');
    m.userData.attributes = ['color', 'aFinish'];
    return m;
  });
}

/** Car paint: metallic base, glossy coat, and dust from the road on the lower body. */
export function paintMaterial(a: AssetRegistry, color: number): THREE.MeshPhysicalMaterial {
  return a.custom(`paint|${color}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBody;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vBody;\n${STREET}`)
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `#include <roughnessmap_fragment>
          float dust = smoothstep(0.62, 0.2, vBody.y + 0.05 * sin(vBody.z * 7.0) + 0.03 * sin(vBody.z * 19.0 + 2.0)) * 0.4;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.175, 0.145), dust);
          roughnessFactor = mix(roughnessFactor, 0.9, dust);`,
        )
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - dust;\n#endif')
        .replace('#include <lights_fragment_maps>', MIRROR);
    };
    m.customProgramCacheKey = () => 'car-paint-v1';
    addSnow(m, { amount: 0.9, key: 'car', moving: true });
    // Bodywork is a thin skin: it must cast its shadow whichever side the sun is on.
    m.shadowSide = THREE.DoubleSide;
    return m;
  });
}

/** Window glass you can look through; reflections (sky, sun) keep their full strength on top of the tint. */
export function glassMaterial(a: AssetRegistry, color = 0x0d1518, opacity = 0.42): THREE.MeshStandardMaterial {
  return a.custom(`glass|${color}|${opacity}`, () => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.03, metalness: 0, transparent: true, opacity, depthWrite: false });
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${STREET}`)
        .replace('#include <lights_fragment_maps>', MIRROR)
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `vec3 shine = totalSpecular * 1.6;
          float cover = clamp(diffuseColor.a + max(shine.r, max(shine.g, shine.b)) * 0.8, 0.0, 1.0);
          outgoingLight = (totalDiffuse * diffuseColor.a + shine) / max(cover, 0.01);
          diffuseColor.a = cover;
          #include <opaque_fragment>`,
        );
    };
    m.customProgramCacheKey = () => 'clear-glass-v1';
    // The ambient-occlusion pass would draw it as a solid wall.
    m.userData.noAO = true;
    return m;
  });
}

// ---- the decal sheet -----------------------------------------------------------------------------------------------

const SHEET = 1024;
export type Cell = readonly [x: number, y: number, w: number, h: number];
/** Cells on the sheet (pixels, from the top left). */
export const DECAL = {
  plate: (i: number): Cell => [(i % 4) * 208, Math.floor(i / 4) * 48, 208, 48],
  poster: (i: number): Cell => [(i % 4) * 256, 112, 256, 400],
  busFlag: [0, 528, 256, 256],
  timetable: [272, 528, 176, 256],
  streetMap: [464, 528, 256, 256],
  display: [736, 528, 272, 96],
  taxi: [736, 640, 272, 80],
  police: [0, 800, 512, 96],
  ambulance: [0, 912, 512, 96],
  fire: [528, 800, 480, 96],
  service: [528, 912, 480, 96],
} as const;
export const PLATES = 8;

function drawSheet(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SHEET;
  const c = canvas.getContext('2d');
  if (!c) return canvas;
  const rect = (x: number, y: number, w: number, h: number, fill: string): void => {
    c.fillStyle = fill;
    c.fillRect(x, y, w, h);
  };
  const disc = (x: number, y: number, r: number, fill: string): void => {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  };
  const poly = (fill: string, ...p: number[]): void => {
    c.fillStyle = fill;
    c.beginPath();
    for (let i = 0; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
    c.fill();
  };
  const text = (s: string, x: number, y: number, size: number, fill: string, align: CanvasTextAlign = 'center'): void => {
    c.font = `bold ${size}px "Arial Narrow", Arial, sans-serif`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = fill;
    c.fillText(s, x, y);
  };

  // Dutch number plates (made up).
  const plates = ['WC-101-X', '7-KLM-42', 'ZN-880-P', '12-WND-3', 'HB-246-K', '5-TRX-19', 'GR-733-V', '88-BKR-1'];
  plates.forEach((p, i) => {
    const [x, y, w, h] = DECAL.plate(i);
    rect(x, y, w, h, '#1a1a1a');
    rect(x + 3, y + 3, w - 6, h - 6, '#f0bd1e');
    rect(x + 3, y + 3, 22, h - 6, '#1f4fa8');
    text('NL', x + 14, y + 34, 13, '#ffffff');
    text(p, x + 116, y + 26, 35, '#17150f');
  });

  // Posters: a picnic in the park, the church, the ducks, the balloon over the hills.
  const P = (i: number): Cell => DECAL.poster(i);
  {
    const [x, y, w, h] = P(0);
    rect(x, y, w, h, '#f3d9a4');
    disc(x + 190, y + 80, 42, '#e8743b');
    poly('#3f7d4e', x, y + 250, x + 90, y + 190, x + 256, y + 260, x + 256, y + 400, x, y + 400);
    poly('#c8443a', x + 60, y + 320, x + 150, y + 290, x + 220, y + 330, x + 120, y + 366);
    disc(x + 60, y + 170, 46, '#2f6340');
    rect(x + 54, y + 200, 12, 60, '#6b4a30');
    disc(x + 130, y + 318, 14, '#f7efe0');
  }
  {
    const [x, y, w, h] = P(1);
    rect(x, y, w, h, '#24405f');
    disc(x + 52, y + 62, 20, '#f2e6c4');
    rect(x + 60, y + 210, 136, 150, '#dcc9a5');
    poly('#8a4b3a', x + 46, y + 212, x + 128, y + 150, x + 210, y + 212);
    rect(x + 106, y + 80, 44, 130, '#cdb890');
    poly('#6f3a2e', x + 98, y + 82, x + 128, y + 24, x + 158, y + 82);
    rect(x + 125, y + 4, 6, 28, '#f0d27a');
    rect(x + 118, y + 11, 20, 6, '#f0d27a');
    disc(x + 128, y + 250, 20, '#f0b64a');
    rect(x + 110, y + 306, 36, 54, '#5a3a26');
    rect(x, y + 360, w, 40, '#33573c');
  }
  {
    const [x, y, w, h] = P(2);
    rect(x, y, w, h, '#8cc4c9');
    rect(x, y + 230, w, 170, '#3d8791');
    for (const [dx, dy, s] of [[90, 240, 1], [176, 290, 0.6], [214, 262, 0.5]] as const) {
      disc(x + dx, y + dy, 46 * s, '#e9b733');
      disc(x + dx + 40 * s, y + dy - 44 * s, 26 * s, '#e9b733');
      poly('#dd6b27', x + dx + 62 * s, y + dy - 50 * s, x + dx + 92 * s, y + dy - 40 * s, x + dx + 62 * s, y + dy - 32 * s);
      disc(x + dx + 48 * s, y + dy - 50 * s, 4.5 * s, '#1c1c1c');
    }
    for (let i = 0; i < 6; i++) rect(x + 20 + i * 38, y + 345 + (i % 2) * 18, 26, 4, '#a9d8da');
  }
  {
    const [x, y, w, h] = P(3);
    rect(x, y, w, h, '#f0e7d3');
    poly('#7a9a5b', x, y + 300, x + 100, y + 230, x + 256, y + 310, x + 256, y + 400, x, y + 400);
    poly('#567a4a', x, y + 360, x + 170, y + 290, x + 256, y + 340, x + 256, y + 400, x, y + 400);
    disc(x + 130, y + 120, 74, '#c93f35');
    c.save();
    c.beginPath();
    c.arc(x + 130, y + 120, 74, 0, Math.PI * 2);
    c.clip();
    rect(x + 112, y + 40, 36, 160, '#f4ead2');
    rect(x + 60, y + 40, 22, 160, '#e2a736');
    rect(x + 178, y + 40, 22, 160, '#e2a736');
    c.restore();
    poly('#c93f35', x + 86, y + 178, x + 174, y + 178, x + 146, y + 214, x + 114, y + 214);
    rect(x + 116, y + 226, 28, 22, '#7a5230');
  }

  // The bus-stop flag: a bus in white on blue.
  {
    const [x, y] = DECAL.busFlag;
    rect(x, y, 256, 256, '#1f5bb0');
    rect(x + 10, y + 10, 236, 236, '#ffffff');
    rect(x + 18, y + 18, 220, 220, '#1f5bb0');
    rect(x + 48, y + 70, 160, 108, '#ffffff');
    for (let i = 0; i < 4; i++) rect(x + 58 + i * 36, y + 84, 30, 36, '#1f5bb0');
    disc(x + 84, y + 182, 19, '#ffffff');
    disc(x + 172, y + 182, 19, '#ffffff');
    disc(x + 84, y + 182, 9, '#1f5bb0');
    disc(x + 172, y + 182, 9, '#1f5bb0');
  }
  {
    const [x, y, w, h] = DECAL.timetable;
    rect(x, y, w, h, '#fbfaf5');
    rect(x, y, w, 34, '#1f5bb0');
    text('4', x + 22, y + 18, 26, '#ffffff');
    text('7', x + 54, y + 18, 26, '#ffffff');
    for (let r = 0; r < 14; r++) for (let k = 0; k < 6; k++) text(String((r * 7 + k * 10) % 60).padStart(2, '0'), x + 24 + k * 26, y + 50 + r * 14, 11, k === 0 ? '#1f5bb0' : '#2b2b2b');
  }
  {
    const [x, y, w, h] = DECAL.streetMap;
    rect(x, y, w, h, '#ece6d8');
    rect(x + 96, y + 100, 66, 60, '#a9cf8f');
    rect(x + 200, y, 56, 256, '#a7cfe0');
    for (let i = 1; i < 5; i++) {
      rect(x + i * 42 - 4, y, 6, 256, '#ffffff');
      rect(x, y + i * 52 - 4, 200, 6, '#ffffff');
    }
    c.strokeStyle = '#c93f35';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(x + 39, y + 10);
    c.lineTo(x + 39, y + 101);
    c.lineTo(x + 165, y + 101);
    c.lineTo(x + 165, y + 240);
    c.stroke();
    disc(x + 102, y + 101, 9, '#1f5bb0');
  }
  {
    const [x, y, w, h] = DECAL.display;
    rect(x, y, w, h, '#0c0d0e');
    text('4  Centrum', x + 14, y + 28, 25, '#ffb43a', 'left');
    text('2 min', x + w - 12, y + 28, 25, '#ffb43a', 'right');
    text('7  Haven', x + 14, y + 68, 25, '#ffb43a', 'left');
    text('6 min', x + w - 12, y + 68, 25, '#ffb43a', 'right');
  }
  // Lettering for on the bodywork: only the letters, the rest is cut out.
  const word = (cell: Cell, fg: string, s: string): void => {
    c.fillStyle = fg;
    text(s, cell[0] + cell[2] / 2, cell[1] + cell[3] / 2 + 4, 74, fg);
  };
  rect(736, 640, 272, 80, '#f3e6b0');
  text('TAXI', 872, 683, 74, '#17150f');
  word(DECAL.police, '#1b3a86', 'POLITIE');
  word(DECAL.ambulance, '#b81f1f', 'AMBULANCE');
  word(DECAL.fire, '#ffffff', 'BRANDWEER');
  word(DECAL.service, '#ffffff', 'HULPDIENST');
  return canvas;
}

/** Pictures and lettering from the shared sheet (see `decal`). */
export function decalMaterial(a: AssetRegistry): THREE.MeshStandardMaterial {
  return a.custom('decals', () => {
    const map = new THREE.CanvasTexture(drawSheet());
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.45, polygonOffset: true, polygonOffsetFactor: -1 });
    patchFinish(m, a.night, 'finish-decal-v1');
    return m;
  });
}

/** Show one cell of the sheet on a surface whose UVs run 0–1. */
export function onSheet(g: THREE.BufferGeometry, cell: Cell, glow = 0): THREE.BufferGeometry {
  const uv = g.getAttribute('uv');
  const [x, y, cw, ch] = cell;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + 1 + uv.getX(i) * (cw - 2)) / SHEET, 1 - (y + 1 + (1 - uv.getY(i)) * (ch - 2)) / SHEET);
  return withFinish(g, [0xffffff, 0.35, 0, glow]);
}

/** A flat picture of `w` × `h` metres facing +Z, showing one cell of the sheet. */
export function decal(cell: Cell, w: number, h: number, glow = 0): THREE.BufferGeometry {
  return onSheet(new THREE.PlaneGeometry(w, h), cell, glow);
}
