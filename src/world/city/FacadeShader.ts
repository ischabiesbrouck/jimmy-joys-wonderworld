import * as THREE from 'three';
import { PLAYER_MIRROR, PLAYER_MIRROR_GLSL } from '../../render/PlayerMirror';
import type { WallStrip } from '../../render/TexturePacks';
import { FACADE_STYLES, FacadeStyle, GLASS_COAT, WALL_SCAN, type FacadeAtlas } from './FacadeAtlas';

const floats = (v: readonly number[]): string => `float[${v.length}](${v.map((x) => x.toFixed(3)).join(', ')})`;
const is = (style: number): string => `abs(facLayer - ${style}.0) < 0.5`;

/** Shared uniforms: night (0 day … 1 night) lights the rooms. */
export interface FacadeUniforms {
  uNight: { value: number };
}

/**
 * The buildings' skin, in layers:
 *
 * 1. Windows are real glass. Behind every pane is a room with depth ("interior mapping": the view ray is traced
 *    to the back wall, floor, ceiling and a row of furniture), so rooms shift as you walk past, and some have
 *    blinds or curtains. The glass itself mirrors the sky and a skyline of the surrounding city; coated tower
 *    glass mirrors a lot, a house window a little, and everything more at a grazing angle. Every pane hangs a
 *    tiny bit crooked, so a reflection breaks up from pane to pane like on a real curtain wall.
 * 2. Walls get a photo-scanned material (bricks, plaster, concrete), with frames, joints and panels painted.
 * 3. Weathering: a dirty splash zone at street level, rain streaks, and large soft stains.
 * 4. Relief from a normal map, and metal parts (mullions, spandrels, louvres) that shine like metal.
 */
export function facadeMaterial(atlas: FacadeAtlas, walls: WallStrip | null, grime: THREE.Texture, shared: FacadeUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  if (walls) material.defines = { ...material.defines, CITY_REAL_WALLS: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uNight: shared.uNight,
      uGrime: { value: grime },
      uFacadeMap: { value: atlas.map },
      uFacadeNormal: { value: atlas.normalMap },
      ...PLAYER_MIRROR,
    });
    if (walls) {
      Object.assign(shader.uniforms, {
        uWallMap: { value: walls.map },
        uWallNormal: { value: walls.normalMap },
        uWallRough: { value: walls.roughnessMap },
        uWallMean: { value: new THREE.Vector3(...(walls.meanLuma as [number, number, number])) },
      });
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aStyle;\nvarying float vStyle;\nvarying vec2 vFacUv;\nvarying vec3 vFacadeWorld;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvStyle = aStyle;\nvFacUv = uv;\nvFacadeWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}\n${PLAYER_MIRROR_GLSL}`)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <metalnessmap_fragment>', METALNESS)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', EMISSIVE)
      .replace('#include <lights_fragment_maps>', REFLECTION);
  };
  material.customProgramCacheKey = () => `city-facade-v5${walls ? '-walls' : ''}`;
  return material;
}

const PARS = /* glsl */ `
uniform float uNight;
uniform sampler2D uGrime;
uniform highp sampler2DArray uFacadeMap;
uniform highp sampler2DArray uFacadeNormal;
#ifdef CITY_REAL_WALLS
uniform sampler2D uWallMap;
uniform sampler2D uWallNormal;
uniform sampler2D uWallRough;
uniform vec3 uWallMean;
#endif
varying float vStyle;
varying vec2 vFacUv;
varying vec3 vFacadeWorld;
const float FAC_SCAN[${FACADE_STYLES}] = ${floats(WALL_SCAN)};
const float FAC_COAT[${FACADE_STYLES}] = ${floats(GLASS_COAT)};
float facLayer = 0.0;
float windowMask = 0.0;
float metalMask = 0.0;
float paneOpaque = 0.0;
float paneHash = 0.0;
float wallMaskF = 0.0;
float wallId = 0.0;
vec2 wallUv = vec2(0.0);
vec2 wallGx = vec2(0.0);
vec2 wallGy = vec2(0.0);
vec2 facGx = vec2(0.0);
vec2 facGy = vec2(0.0);
vec4 facNrm = vec4(0.5, 0.5, 0.0, 0.0);
vec3 facN = vec3(0.0, 0.0, 1.0);
vec3 facT = vec3(1.0, 0.0, 0.0);
vec3 facB = vec3(0.0, 1.0, 0.0);
vec3 roomLight = vec3(0.0);

float facHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/**
 * The room behind a window. uv: in bays × floors; d: the view ray in wall space (right, up, into the wall; metres);
 * rw: bays per room; depth: metres; seed: per building side. Returns its colour in even light; lampAmt: how much
 * light from the ceiling lamps reaches the point.
 */
vec3 facRoom(vec2 uv, vec3 d, float rw, float depth, float seed, float shop, out float lampAmt, out float id) {
  vec2 cell = vec2(floor(uv.x / rw), floor(uv.y));
  id = facHash(cell + seed);
  float id2 = fract(id * 57.31);
  float id3 = fract(id * 131.7);
  vec3 p = vec3(fract(uv.x / rw), fract(uv.y), 0.0);
  vec3 dir = vec3(d.x / (3.0 * rw), d.y / 3.3, max(d.z, 0.02) / depth);
  dir.x = abs(dir.x) < 1e-4 ? 1e-4 : dir.x;
  dir.y = abs(dir.y) < 1e-4 ? 1e-4 : dir.y;
  vec3 far = (step(vec3(0.0), dir) - p) / dir;
  float t = min(far.x, min(far.y, far.z));
  vec3 hit = p + dir * t;
  vec3 wall = mix(vec3(0.62, 0.58, 0.52), id2 < 0.5 ? vec3(0.44, 0.52, 0.58) : vec3(0.66, 0.5, 0.38), step(0.55, id) * 0.75);
  vec3 col;
  if (t == far.z) {
    // Back wall: a door, or shelves, or a picture.
    col = wall * 0.9;
    float x = hit.x * rw * 3.0;
    float cellX = fract(x / 1.6);
    float kind = facHash(vec2(floor(x / 1.6), id * 91.0));
    if (kind < 0.3) {
      float rows = fract(hit.y * 7.0);
      float books = facHash(vec2(floor(x * 11.0), floor(hit.y * 7.0)) + id * 40.0);
      vec3 book = 0.25 + 0.5 * vec3(books, fract(books * 7.7), fract(books * 13.1));
      col = mix(col, rows < 0.12 ? vec3(0.3, 0.21, 0.14) : book, step(0.08, cellX) * step(cellX, 0.92) * step(hit.y, 0.72));
    } else if (kind < 0.55) {
      col = mix(col, vec3(0.32, 0.23, 0.16), step(0.2, cellX) * step(cellX, 0.72) * step(hit.y, 0.64));
    } else if (kind < 0.8) {
      float pic = step(0.22, cellX) * step(cellX, 0.78) * step(0.42, hit.y) * step(hit.y, 0.7);
      col = mix(col, mix(vec3(0.75, 0.45, 0.25), vec3(0.25, 0.45, 0.55), fract(kind * 40.0)), pic);
    }
  } else if (t == far.y) {
    if (dir.y > 0.0) {
      // Ceiling: white tiles with rows of light panels.
      vec2 g = fract(vec2(hit.x * rw * 1.5, hit.z * depth / 2.4));
      float lamp = step(0.2, g.x) * step(g.x, 0.8) * step(0.38, g.y) * step(g.y, 0.62);
      col = vec3(0.74) + lamp * 0.9;
    } else {
      col = id3 < 0.5 ? vec3(0.34, 0.25, 0.17) : vec3(0.3, 0.32, 0.35);
    }
  } else {
    col = wall * 0.76;
  }
  lampAmt = 1.0 - 0.35 * hit.z;
  // A row of furniture part way in: desks and screens, cupboards, plants, a standing lamp.
  float fz = shop > 0.5 ? 0.16 : 0.34;
  float tf = fz / dir.z;
  if (tf < t) {
    vec3 q = p + dir * tf;
    float fx = q.x * rw * 3.0;
    float piece = facHash(vec2(floor(fx / 1.1), id * 77.0 + 3.0));
    float px = fract(fx / 1.1) - 0.5;
    vec3 fc = mix(vec3(0.42, 0.29, 0.18), vec3(0.72, 0.7, 0.66), step(0.5, fract(piece * 9.0)));
    float on = 0.0;
    if (shop > 0.5) {
      // Shop window: plinths with goods in bright colours.
      float top = 0.16 + 0.1 * fract(piece * 5.0);
      on = step(abs(px), 0.4) * step(q.y, top);
      // Per half metre: a box, a vase or a ball, or an empty spot.
      float gx = fract(fx / 0.55) - 0.5;
      float gh = facHash(vec2(floor(fx / 0.55), id * 31.0));
      float gy = (q.y - top) * 6.0;
      float shape = gh < 0.35 ? step(abs(gx), 0.34) * step(gy, 0.5 + gh)
        : gh < 0.6 ? step(abs(gx), 0.12 + 0.2 * sin(clamp(gy, 0.0, 1.2) * 2.4)) * step(gy, 1.2)
        : gh < 0.8 ? step(length(vec2(gx, gy - 0.3)), 0.3) : 0.0;
      float good = shape * step(0.0, gy);
      vec3 paint = 0.2 + 0.6 * vec3(fract(gh * 13.0), fract(gh * 29.0), fract(gh * 47.0));
      fc = mix(fc, paint * (0.75 + 0.35 * clamp(0.5 - gx, 0.0, 1.0)), good);
      on = max(on, good);
    } else if (piece < 0.55) {
      on = step(q.y, 0.23) * step(0.2, q.y) + step(0.42, abs(px)) * step(q.y, 0.2);
      float screen = step(abs(px), 0.22) * step(0.26, q.y) * step(q.y, 0.38);
      fc = mix(fc, vec3(0.09, 0.1, 0.12), screen);
      on = max(on, screen);
    } else if (piece < 0.72) {
      float leaf = step(length(vec2(px, (q.y - 0.36) * 2.4)), 0.26 + 0.05 * sin(atan(q.y - 0.36, px) * 9.0));
      on = max(leaf, max(step(abs(px), 0.12) * step(q.y, 0.13), step(abs(px), 0.025) * step(q.y, 0.3)));
      fc = mix(q.y < 0.13 ? vec3(0.55, 0.5, 0.45) : vec3(0.3, 0.2, 0.12), vec3(0.16, 0.34, 0.14), leaf);
    } else if (piece < 0.86) {
      on = step(abs(px), 0.44) * step(q.y, 0.42);
    }
    if (on > 0.5) {
      col = fc;
      lampAmt = 0.8;
      hit.z = fz;
    }
  }
  // Daylight falls off into the room; corners are darker.
  return col * mix(1.0, 0.32, smoothstep(0.0, 1.0, hit.z));
}

/**
 * What a window mirrors below the sky: the skyline across the street (hit on an imaginary ring of buildings round
 * this spot, so it slides past correctly as you move) and the street. Alpha: how much of it there is (0 = sky).
 */
vec4 facSkyline(vec3 pos, vec3 r) {
  float day = 1.0 - uNight;
  float len = max(length(r.xz), 1e-3);
  float city = 1.0 - smoothstep(190.0, 360.0, length(pos.xz));
  if (r.y < -0.01) {
    float tg = (pos.y - 2.2) / -r.y;
    if (tg * len < 48.0) {
      vec2 g = pos.xz + r.xz * tg;
      float road = smoothstep(9.0, 11.0, abs(fract(g.x / 80.0) * 80.0 - 40.0)) * smoothstep(9.0, 11.0, abs(fract(g.y / 80.0) * 80.0 - 40.0));
      return vec4(mix(vec3(0.07, 0.075, 0.08), vec3(0.17, 0.155, 0.14), road) * (0.05 + 0.95 * day), 1.0);
    }
  }
  vec3 h = pos + r * (48.0 / len);
  vec2 lot = floor(h.xz / 21.0);
  float k = facHash(lot);
  float top = 2.2 + mix(6.0 + 7.0 * k, 26.0 + 86.0 * k * k, city);
  float w = clamp(fwidth(h.y), 0.15, 5.0);
  float a = 1.0 - smoothstep(top - w, top + w, h.y);
  float tone = fract(k * 17.3);
  vec3 wall = tone < 0.4 ? vec3(0.5, 0.47, 0.42) : tone < 0.7 ? vec3(0.16, 0.22, 0.29) : vec3(0.36, 0.27, 0.22);
  vec2 g = vec2((h.x + h.z) / 3.0, h.y / 3.3);
  float fine = 1.0 - smoothstep(0.2, 0.6, max(fwidth(g.x), fwidth(g.y)));
  vec2 gf = fract(g);
  float win = step(0.22, gf.x) * step(gf.x, 0.8) * step(0.25, gf.y) * step(gf.y, 0.78);
  float litWin = step(0.74, facHash(floor(g) + lot)) * uNight;
  vec3 c = mix(wall, vec3(0.09, 0.12, 0.16), mix(0.35, win * 0.8, fine)) * day * 0.85 + wall * 0.012;
  c += vec3(1.0, 0.72, 0.42) * litWin * mix(0.12, win, fine) * 0.24;
  return vec4(c, a);
}
`;

const MAP = /* glsl */ `
facLayer = floor(vStyle + 0.5);
int facIdx = int(facLayer);
facGx = dFdx(vFacUv);
facGy = dFdy(vFacUv);
vec4 facTexel = textureGrad(uFacadeMap, vec3(vFacUv, facLayer), facGx, facGy);
facNrm = textureGrad(uFacadeNormal, vec3(vFacUv, facLayer), facGx, facGy);
windowMask = smoothstep(0.35, 0.65, facTexel.a);
metalMask = facNrm.b;
facN = inverseTransformDirection(normalize(vNormal), viewMatrix);
facT = normalize(vec3(facN.z, 0.0, -facN.x) + vec3(1e-5, 0.0, 0.0));
facB = cross(facN, facT);
float facPix = max(length(facGx), length(facGy));
float isShop = ${is(FacadeStyle.Shop)} ? 1.0 : 0.0;
float isLobby = ${is(FacadeStyle.Lobby)} ? 1.0 : 0.0;
float isHome = (${is(FacadeStyle.Brick)} || ${is(FacadeStyle.Stucco)} || ${is(FacadeStyle.Siding)} || ${is(FacadeStyle.Loft)}) ? 1.0 : 0.0;
// (One number per city block, so nothing changes half way along a wall.)
vec2 bId = floor((vFacadeWorld.xz + 40.0) / 80.0);
float bHash = facHash(bId + 3.0);
float sideSeed = dot(floor(facN.xz * 2.0 + 0.5), vec2(3.0, 7.0)) + bHash * 200.0;
paneHash = facHash(floor(vec2(vFacUv.x * 2.0, vFacUv.y)) + sideSeed);
vec3 facadeCol = facTexel.rgb;
vec3 coat = vec3(0.0);
{
  // ---- 1. Windows.
  if (windowMask > 0.01) {
    vec3 v = normalize(vFacadeWorld - cameraPosition);
    vec3 d = vec3(dot(v, facT), dot(v, facB) * (isLobby > 0.5 ? 0.5 : 1.0), -dot(v, facN));
    float rw = isLobby > 0.5 ? 4.0 : isShop > 0.5 ? 2.0 : isHome > 0.5 ? 1.0 : 3.0;
    float depth = isLobby > 0.5 ? 11.0 : isShop > 0.5 ? 6.0 : isHome > 0.5 ? 4.0 : 6.5;
    float lampAmt = 0.0;
    float roomId = 0.0;
    vec3 room = facRoom(vFacUv, d, rw, depth, sideSeed, isShop, lampAmt, roomId);
    // Too small to make out: fade to the room's average, so far-off windows don't shimmer.
    float blurK = smoothstep(0.12, 0.42, facPix);
    room = mix(room, vec3(0.25, 0.235, 0.215), blurK);
    lampAmt = mix(lampAmt, 0.85, blurK);
    // Blinds part way down, or curtains at the sides (not in shops and lobbies).
    vec2 lc = fract(vFacUv);
    float priv = 1.0 - max(isShop, isLobby);
    float bayHash = facHash(floor(vFacUv) + sideSeed + 11.0);
    float blind = step(isHome > 0.5 ? 0.82 : 0.8, bayHash) * priv;
    float inBlind = blind * step(mix(0.35, 0.8, fract(bayHash * 37.1)), lc.y);
    float slats = mix(0.8 + 0.2 * step(0.45, fract(lc.y * 44.0)), 0.9, smoothstep(0.006, 0.02, facPix));
    float curtain = step(0.45, bayHash) * (1.0 - blind) * isHome;
    float inCurtain = curtain * step(0.2, abs(lc.x - 0.5));
    vec3 cloth = mix(vec3(0.62, 0.5, 0.4), vec3(0.5, 0.55, 0.6), fract(bayHash * 13.1)) * (0.84 + 0.16 * sin(lc.x * 95.0) * (1.0 - smoothstep(0.012, 0.035, facPix)));
    vec3 shade = mix(vec3(0.6, 0.585, 0.55) * slats, cloth, inCurtain);
    paneOpaque = max(inBlind, inCurtain);
    // Lamps: some rooms have the lights on by day, most evenings about half of them.
    float lit = max(isLobby, step(mix(0.72, 0.5, isShop), fract(roomId * 23.7)));
    float dim = step(0.6, fract(roomId * 71.3));
    vec3 lamp = isHome > 0.5 || isLobby > 0.5 ? vec3(1.0, 0.7, 0.42) : mix(vec3(1.0, 0.84, 0.62), vec3(0.82, 0.9, 1.0), step(0.7, fract(roomId * 9.1)));
    float day = 1.0 - uNight;
    vec3 inside = room * (0.3 * day + 0.004) + room * lamp * lampAmt * (lit * (0.22 * day + mix(0.9, 0.6, isShop) * uNight) + (1.0 - lit) * dim * 0.1 * uNight);
    vec3 behind = shade * (0.36 * day + 0.004) + shade * lamp * lit * 0.4 * uNight;
    // The coating: tower glass takes the building's own tint.
    float reflective = (${is(FacadeStyle.Glass)} || ${is(FacadeStyle.Bronze)}) ? 1.0 : 0.0;
    coat = FAC_COAT[facIdx] * mix(vec3(0.92, 0.97, 1.0), vColor, reflective) * mix(0.9, 1.1, paneHash);
    vec3 tint = mix(vec3(0.94, 0.98, 0.97), vColor * 0.85, reflective);
    float cosV = clamp(d.z, 0.0, 1.0);
    float fres = pow(1.0 - cosV, 5.0);
    roomLight = mix(inside, behind, paneOpaque) * tint * (1.0 - coat) * (1.0 - fres) * facTexel.rgb * windowMask;
  }
  // ---- 2. Walls.
  #ifdef CITY_REAL_WALLS
  {
    float realWall = facNrm.a;
    wallMaskF = smoothstep(0.02, 0.1, realWall);
    wallId = max(FAC_SCAN[facIdx], 0.0);
    // One cell is 3 m × 3.3 m, a scan 2 m × 1 m.
    vec2 wUv = vFacUv * vec2(1.5, 3.3) + vec2(floor(bHash * 7.0) * 0.37, floor(bHash * 13.0) * 0.29);
    wallUv = vec2((wallId + fract(wUv.x)) / 3.0, wUv.y);
    wallGx = dFdx(vFacUv) * vec2(0.5, 3.3);
    wallGy = dFdy(vFacUv) * vec2(0.5, 3.3);
    vec3 scan = textureGrad(uWallMap, wallUv, wallGx, wallGy).rgb;
    float mean = wallId < 0.5 ? uWallMean.x : (wallId < 1.5 ? uWallMean.y : uWallMean.z);
    float lum = dot(scan, vec3(0.2126, 0.7152, 0.0722)) / mean;
    // Bricks keep their own fired colours; plaster and stone add their texture to the building's own paint.
    vec3 wallCol = wallId < 0.5 ? scan * realWall * 1.08 : facadeCol * mix(1.0, lum, 0.85);
    facadeCol = mix(facadeCol, wallCol, wallMaskF);
  }
  #endif
  // ---- 3. Weathering.
  vec4 gN = texture2D(uGrime, vFacadeWorld.xz * 0.013 + vec2(vFacadeWorld.y * 0.011, bHash));
  float streak = texture2D(uGrime, vec2(vFacUv.x * 0.37 + bHash, vFacUv.y * 0.045)).g;
  float grime = (1.0 - smoothstep(0.0, 0.5, vFacUv.y)) * 0.2 * (0.6 + 0.4 * gN.b);
  grime += smoothstep(0.58, 0.85, streak) * 0.15;
  grime += (gN.r - 0.5) * 0.2 + (gN.a - 0.5) * 0.09;
  facadeCol *= 1.0 - grime * mix(1.0, 0.4, metalMask);
}
// Glass is drawn as a mirror with a coloured coating (its room is added as light from behind).
diffuseColor.rgb = mix(facadeCol * mix(vColor, vec3(1.0), metalMask * (${is(FacadeStyle.Glass)} ? 0.0 : 0.6)), max(coat, vec3(0.04)), windowMask);
`;

const ROUGHNESS = /* glsl */ `
float roughnessFactor = roughness;
#ifdef CITY_REAL_WALLS
  roughnessFactor = mix(roughness, mix(0.7, 1.0, textureGrad(uWallRough, wallUv, wallGx, wallGy).g), wallMaskF);
#endif
roughnessFactor = mix(roughnessFactor, 0.36, metalMask);
roughnessFactor = mix(roughnessFactor, 0.045 + 0.05 * paneHash, windowMask);
`;

const METALNESS = 'float metalnessFactor = max(mix(metalness, 0.75, metalMask), windowMask);';

const NORMAL = /* glsl */ `
{
  // ---- 4. Relief: frames, sills, joints and boards.
  vec2 rel = facNrm.rg * 2.0 - 1.0;
  #ifdef CITY_REAL_WALLS
    // The scan's own relief (mortar joints, trowel marks, pores) on the plain wall.
    vec2 scanN = textureGrad(uWallNormal, wallUv, wallGx, wallGy).xy * 2.0 - 1.0;
    rel = mix(rel, wallId < 0.5 ? scanN * 1.1 : rel + scanN * 0.8, wallMaskF);
  #endif
  // Panes hang a hair out of line and bulge a little, so reflections break up from pane to pane.
  vec2 lp = fract(vec2(vFacUv.x * 2.0, vFacUv.y)) - 0.5;
  vec2 tilt = vec2(paneHash - 0.5, fract(paneHash * 31.7) - 0.5) * 0.016 + lp * 0.012;
  rel = mix(rel, tilt, windowMask);
  vec3 nW = normalize(facT * rel.x + facB * rel.y + facN * sqrt(max(0.05, 1.0 - dot(rel, rel))));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}
`;

/** Evening light on the walls: warm from the street lamps low down, a little blue from the sky higher up. */
const WASH = 'uNight * (vec3(1.0, 0.66, 0.36) * 0.13 * exp(-max(WORLD.y - 2.2, 0.0) / 10.0) + vec3(0.4, 0.5, 0.8) * 0.022)';

const EMISSIVE = `#include <emissivemap_fragment>
totalEmissiveRadiance += roomLight + diffuseColor.rgb * (1.0 - windowMask) * ${WASH.replace('WORLD', 'vFacadeWorld')};`;

const REFLECTION = /* glsl */ `#include <lights_fragment_maps>
// The moon only glints in the glass and metal; at full strength it looks like a floodlight.
reflectedLight.directSpecular *= 1.0 - 0.94 * uNight;
#if defined( RE_IndirectSpecular )
  {
    float mirror = max(windowMask, metalMask * 0.7);
    if (mirror > 0.01) {
      vec3 rW = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
      vec4 sky = facSkyline(vFacadeWorld, rW);
      radiance = mix(radiance, sky.rgb, sky.a * mirror);
      // You, if you're standing in front of it. (A shade clearer than real glass would show you.)
      if (windowMask > 0.5) {
        vec4 me = meMirror(vFacadeWorld, facN, normalize(inverseTransformDirection(normal, viewMatrix)));
        me.a *= windowMask;
        radiance = mix(radiance, me.rgb * 1.25, me.a);
        totalEmissiveRadiance = mix(totalEmissiveRadiance, totalEmissiveRadiance * 0.45 + me.rgb * 0.2, me.a);
      }
    }
  }
#endif
`;

/**
 * Real stone for the parts modelled in geometry (piers, cornices, ledges, balustrades): coursed blocks with a
 * photo-scanned grain and relief, streaks under the edges and a dirty foot, on any surface direction.
 */
export function stoneMaterial(scan: { map: THREE.Texture; normalMap: THREE.Texture; mean: THREE.Color } | null, grime: THREE.Texture, shared: FacadeUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  if (scan) material.defines = { ...material.defines, CITY_STONE_SCAN: '' };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrime = { value: grime };
    shader.uniforms.uNight = shared.uNight;
    if (scan) {
      shader.uniforms.uScan = { value: scan.map };
      shader.uniforms.uScanMean = { value: 0.2126 * scan.mean.r + 0.7152 * scan.mean.g + 0.0722 * scan.mean.b };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStoneWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStoneWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vStoneWorld;
        uniform float uNight;
        uniform sampler2D uGrime;
        #ifdef CITY_STONE_SCAN
        uniform sampler2D uScan;
        uniform float uScanMean;
        #endif
        float stoneH = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          vec3 sn = abs(inverseTransformDirection(normalize(vNormal), viewMatrix));
          vec2 suv = sn.y > 0.7 ? vStoneWorld.xz : (sn.x > sn.z ? vStoneWorld.zy : vStoneWorld.xy);
          #ifdef CITY_STONE_SCAN
            float lum = dot(texture2D(uScan, suv * vec2(0.5, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) / uScanMean;
            diffuseColor.rgb *= mix(1.0, lum, 0.85);
            stoneH = lum * 0.006;
          #endif
          // Block joints, every 0.825 m up the wall (four courses a floor).
          float course = vStoneWorld.y / 0.825;
          float cw = fwidth(course);
          float joint = (1.0 - smoothstep(0.008, 0.016 + cw, abs(fract(course) - 0.5))) * (1.0 - smoothstep(0.1, 0.35, cw)) * step(sn.y, 0.5);
          diffuseColor.rgb *= 1.0 - 0.32 * joint;
          stoneH -= joint * 0.01;
          vec4 g = texture2D(uGrime, vStoneWorld.xz * 0.02 + vec2(vStoneWorld.y * 0.017));
          float streak = texture2D(uGrime, vec2((vStoneWorld.x + vStoneWorld.z) * 0.13, vStoneWorld.y * 0.02)).g;
          diffuseColor.rgb *= 1.0 - (smoothstep(0.56, 0.85, streak) * 0.17 * step(sn.y, 0.5) + (g.r - 0.5) * 0.2 + (1.0 - smoothstep(2.2, 3.6, vStoneWorld.y)) * 0.14);
        }`,
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${WASH.replace('WORLD', 'vStoneWorld')};`)
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition);
          vec3 sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal);
          vec3 r2 = cross(normal, sx);
          float det = dot(sx, r1);
          float near = 1.0 - smoothstep(18.0, 45.0, length(vViewPosition));
          vec3 grad = sign(det) * (dFdx(stoneH) * r1 + dFdy(stoneH) * r2) * near;
          normal = normalize(abs(det) * normal - grad);
        }`,
      );
  };
  material.customProgramCacheKey = () => `city-stone-v2${scan ? '-scan' : ''}`;
  return material;
}
