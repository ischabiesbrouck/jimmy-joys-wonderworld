import * as THREE from 'three';
import type { Engine, GameSystem } from '../core/Engine';
import { damp } from '../core/MathUtils';
import type { Player } from '../entities/Player';
import type { Quality } from './Graphics';

/** Only what may be seen in a window is on this layer (and the lights, so it's lit the same). */
const LAYER = 7;
const PLANES = 2;
const SIZE: Record<Quality, number> = { low: 0, medium: 384, high: 640, ultra: 1024 };
const COUNT: Record<Quality, number> = { low: 0, medium: 1, high: 2, ultra: 2 };
/** Walls this near mirror you (m). */
const RANGE = 24;
const DIRS = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1)];
/** Where along a wall, and how high, we feel for it: a doorway, a tree or a parked car shouldn't hide it. */
const FEEL = [[0, 1.3], [2.2, 3.4], [-2.2, 3.4], [6, 3.4], [-6, 3.4]] as const;

/** Shared by everything with windows. */
export const PLAYER_MIRROR = {
  uMeMap0: { value: null as THREE.Texture | null },
  uMeMap1: { value: null as THREE.Texture | null },
  /** Plane of each mirroring wall: normal towards you, and distance. */
  uMePlane: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  uMeMatrix: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
  /** How strong (0: this one is off), and how far you are from the wall. */
  uMeFade: { value: [new THREE.Vector2(), new THREE.Vector2()] },
};

/**
 * GLSL: `meMirror(P, wallNormal, paneNormal)` gives what of you is seen at world point P of a wall (alpha 0: nothing).
 * The point is first moved along the line of sight onto the mirroring plane, so glass set back in its frame lines up.
 */
export const PLAYER_MIRROR_GLSL = /* glsl */ `
uniform sampler2D uMeMap0;
uniform sampler2D uMeMap1;
uniform vec4 uMePlane[${PLANES}];
uniform mat4 uMeMatrix[${PLANES}];
uniform vec2 uMeFade[${PLANES}];
vec4 meAt(int i, vec3 P, vec3 wallN, vec3 paneN) {
  vec4 pl = uMePlane[i];
  if (uMeFade[i].x < 0.01 || dot(wallN, pl.xyz) < 0.985 || abs(dot(P, pl.xyz) - pl.w) > 1.3) return vec4(0.0);
  vec3 v = P - cameraPosition;
  float away = dot(v, pl.xyz);
  if (away > -1e-3) return vec4(0.0);
  vec3 Q = cameraPosition + v * ((pl.w - dot(cameraPosition, pl.xyz)) / away);
  // Every pane hangs a hair crooked, and shifts what it shows.
  Q += (paneN - wallN * dot(paneN, wallN)) * min(uMeFade[i].y, 8.0) * 1.1;
  vec4 c = uMeMatrix[i] * vec4(Q, 1.0);
  if (c.w <= 0.0) return vec4(0.0);
  vec2 uv = c.xy / c.w;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  vec4 t = i == 0 ? textureLod(uMeMap0, uv, 0.0) : textureLod(uMeMap1, uv, 0.0);
  return vec4(t.rgb / max(t.a, 1e-3), t.a * uMeFade[i].x);
}
vec4 meMirror(vec3 P, vec3 wallN, vec3 paneN) {
  vec4 a = meAt(0, P, wallN, paneN);
  return a.a > 0.0 ? a : meAt(1, P, wallN, paneN);
}
`;

interface Wall {
  n: THREE.Vector3;
  d: number;
  seen: boolean;
}

/**
 * You, mirrored in the windows. For the one or two walls nearest to you, you (and what you're driving) are drawn once
 * more, small, as seen from behind the glass: from where the camera would be in the mirror. The windows look that
 * picture up by projection, so your reflection stands exactly where it should and walks along with you.
 */
export class PlayerMirror implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly targets: THREE.WebGLRenderTarget[] = [];
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.05, 120);
  private readonly walls: Wall[] = DIRS.map((d) => ({ n: d.clone().negate(), d: 0, seen: false }));
  /** Which wall each picture is of (-1: none). */
  private readonly shown = [-1, -1];
  private probe = 0;
  private lights = 0;
  private readonly from = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly clear = new THREE.Color();
  private readonly bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  constructor(engine: Engine, player: Player) {
    this.engine = engine;
    this.player = player;
    this.camera.layers.set(LAYER);
  }

  update(): void {
    const { graphics } = this.engine;
    const fade = PLAYER_MIRROR.uMeFade.value;
    const count = this.player.indoors || !this.player.mesh.visible ? 0 : COUNT[graphics.quality];
    if (count === 0) {
      for (const f of fade) f.x = 0;
      this.shown.fill(-1);
      return;
    }
    this.feel();
    const best = this.choose(count);
    // A wall keeps its picture as long as it counts, so nothing jumps.
    for (let i = 0; i < PLANES; i++) if (!best.includes(this.shown[i]!)) this.shown[i] = -1;
    for (const w of best) if (!this.shown.includes(w)) this.shown[this.shown.indexOf(-1)] = w;
    for (let i = 0; i < PLANES; i++) {
      const w = this.shown[i]!;
      if (w < 0) fade[i]!.x = 0;
      else this.draw(i, this.walls[w]!, SIZE[graphics.quality]);
    }
  }

  dispose(): void {
    for (const t of this.targets) t.dispose();
    PLAYER_MIRROR.uMeMap0.value = PLAYER_MIRROR.uMeMap1.value = null;
  }

  /** Feel for a wall in one of the four directions (buildings stand square to the streets); one direction a frame. */
  private feel(): void {
    this.probe = (this.probe + 1) % DIRS.length;
    const dir = DIRS[this.probe]!;
    const wall = this.walls[this.probe]!;
    const p = this.player.renderPosition;
    const hits: number[] = [];
    for (const [side, up] of FEEL) {
      this.from.set(p.x + dir.z * side, p.y - 0.7 + up, p.z + dir.x * side);
      const hit = this.engine.physics.raycast(this.from, dir, RANGE, this.player.driving?.collider ?? this.player.collider);
      if (hit && hit.distance > 0.05) hits.push(hit.point.x * wall.n.x + hit.point.z * wall.n.z);
    }
    // The plane most feelers agree on.
    let votes = 0;
    let d = 0;
    for (const h of hits) {
      const n = hits.filter((o) => Math.abs(o - h) < 0.4).length;
      if (n > votes || (n === votes && h > d)) [votes, d] = [n, h];
    }
    wall.seen = votes >= 2;
    if (wall.seen) wall.d = d;
  }

  /** The walls that matter most: near you, with the camera in front of them and looking their way. */
  private choose(count: number): number[] {
    const cam = this.engine.camera;
    cam.getWorldDirection(this.look);
    const p = this.player.renderPosition;
    return this.walls
      .map((w, i) => ({ i, w, me: p.dot(w.n) - w.d, eye: cam.position.dot(w.n) - w.d }))
      .filter(({ w, me, eye }) => w.seen && me > 0.1 && eye > 0.1 && this.look.dot(w.n) < 0.75)
      .sort((a, b) => a.me + 5 * this.look.dot(a.w.n) - (b.me + 5 * this.look.dot(b.w.n)))
      .slice(0, count)
      .map(({ i }) => i);
  }

  private draw(i: number, wall: Wall, size: number): void {
    const { renderer, scene, camera: view } = this.engine;
    const target = (this.targets[i] ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    if (target.width !== size) target.setSize(size, size);
    const vehicle = this.player.driving;
    const riding = vehicle?.model.root ?? null;
    const reach = vehicle ? Math.min(6, Math.hypot(vehicle.spec.half.x, vehicle.spec.half.y, vehicle.spec.half.z) * 1.15 + 0.5) : 1.55;
    const mid = this.mid.copy(this.player.renderPosition);
    mid.y += riding ? 0.4 : 0.15;
    // The camera's place in the mirror.
    const eye = this.eye.copy(view.position).addScaledVector(wall.n, -2 * (view.position.dot(wall.n) - wall.d));
    const far = eye.distanceTo(mid);
    const cam = this.camera;
    cam.position.copy(eye);
    cam.up.set(0, 1, 0);
    cam.lookAt(mid);
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.asin(Math.min(0.95, reach / Math.max(far, reach * 1.05))));
    cam.near = Math.max(0.05, far - reach * 1.6);
    cam.far = far + reach * 1.6;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    if (this.lights-- <= 0) {
      // (All lights, or the shaders would be made again for a different set.)
      this.lights = 90;
      scene.traverse((o) => (o as THREE.Light).isLight && o.layers.enable(LAYER));
    }
    const { mesh } = this.player;
    const hidden = this.player.isHeadHidden;
    this.player.setHeadHidden(false);
    mesh.traverse((o) => o.layers.enable(LAYER));
    mesh.updateWorldMatrix(true, true);
    riding?.traverse((o) => o.layers.enable(LAYER));
    riding?.updateWorldMatrix(true, true);

    const before = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate, matrices: scene.matrixWorldAutoUpdate, tone: renderer.toneMapping };
    renderer.getClearColor(this.clear);
    renderer.shadowMap.autoUpdate = false;
    scene.matrixWorldAutoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(this.clear, before.alpha);
    renderer.shadowMap.autoUpdate = before.shadows;
    scene.matrixWorldAutoUpdate = before.matrices;
    this.player.setHeadHidden(hidden);

    const u = PLAYER_MIRROR;
    (i === 0 ? u.uMeMap0 : u.uMeMap1).value = target.texture;
    u.uMePlane.value[i]!.set(wall.n.x, wall.n.y, wall.n.z, wall.d);
    u.uMeMatrix.value[i]!.copy(this.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const me = this.player.renderPosition.dot(wall.n) - wall.d;
    const f = u.uMeFade.value[i]!;
    f.x = damp(f.x, 1 - THREE.MathUtils.smoothstep(me, RANGE * 0.7, RANGE), 10, Math.max(this.engine.frameTime, 1 / 120));
    f.y = me;
  }
}
