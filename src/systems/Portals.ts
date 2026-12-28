import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import { SITES } from '../config/sites';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { Player } from '../entities/Player';
import { type Choice, ChoicePanel } from '../ui/ChoicePanel';
import type { LoadingScreen } from '../ui/LoadingScreen';
import { type PortalTowerSpec, portalTowers } from '../world/city/PortalTower';
import type { WorldGenerator } from '../world/WorldGenerator';

const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
const RING = 2.3;
const SHOW_RANGE = 900;

const SWIRL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SWIRL_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float swirl = sin(a * 5.0 + r * 12.0 - uTime * 4.0) * 0.5 + 0.5;
  float glow = smoothstep(1.0, 0.0, r);
  vec3 col = mix(uColorA, uColorB, swirl) * (0.6 + glow * 1.4);
  gl_FragColor = vec4(col, (0.55 + 0.45 * swirl) * smoothstep(1.0, 0.85, r) + glow * 0.2);
}`;

interface PortalView {
  spec: PortalTowerSpec;
  group: THREE.Group;
  sparks: THREE.Mesh[];
}

/**
 * Portals on top of the portal towers (one in every town): a golden ring
 * with a swirling middle. Take the tower's lift up to the roof, walk into
 * the portal and pick a town: the explorer steps out of that town's portal,
 * high above its streets. (Back down: the lift hut, or the glider!)
 */
export class Portals implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly loading: LoadingScreen;
  private readonly panel: ChoicePanel;
  private readonly views: PortalView[] = [];
  private readonly swirl: THREE.ShaderMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  /** Must step out of the ring before it triggers again. */
  private armed = true;
  private time = 0;

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig, loading: LoadingScreen) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cameraRig = cameraRig;
    this.loading = loading;
    this.panel = new ChoicePanel(engine.uiRoot, () => this.panel.hide());
    this.swirl = new THREE.ShaderMaterial({
      vertexShader: SWIRL_VERT, fragmentShader: SWIRL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uColorA: { value: new THREE.Color(0x7f4fff) }, uColorB: { value: new THREE.Color(0x3fe0ff) } },
    });
    const ringGeo = new THREE.TorusGeometry(RING, 0.18, 14, 64);
    const discGeo = new THREE.CircleGeometry(RING - 0.1, 48);
    const baseGeo = new THREE.CylinderGeometry(1.2, 1.5, 0.35, 24);
    const sparkGeo = new THREE.SphereGeometry(0.09, 8, 6);
    this.geometries.push(ringGeo, discGeo, baseGeo, sparkGeo);
    const gold = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffb020, emissiveIntensity: 1.6, metalness: 0.8, roughness: 0.25 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x5a626c, roughness: 0.6 });
    const spark = new THREE.MeshBasicMaterial({ color: 0xbff4ff });
    this.materials.push(gold, stone, spark);
    for (const spec of portalTowers()) {
      const group = new THREE.Group();
      group.position.set(spec.portalX, spec.roofY, spec.portalZ);
      const base = new THREE.Mesh(baseGeo, stone);
      base.position.y = 0.17;
      const ring = new THREE.Mesh(ringGeo, gold);
      ring.position.y = RING + 0.4;
      const disc = new THREE.Mesh(discGeo, this.swirl);
      disc.position.y = RING + 0.4;
      disc.renderOrder = 2;
      group.add(base, ring, disc);
      const sparks: THREE.Mesh[] = [];
      for (let k = 0; k < 10; k++) {
        const s = new THREE.Mesh(sparkGeo, spark);
        sparks.push(s);
        group.add(s);
      }
      // A soft light so the roof glows at night.
      const light = new THREE.PointLight(0x9f7fff, 6, 14, 1.6);
      light.position.y = RING + 0.4;
      group.add(light);
      group.visible = false;
      engine.scene.add(group);
      this.views.push({ spec, group, sparks });
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.swirl.uniforms.uTime!.value = this.time;
    const p = this.player.renderPosition;
    for (const v of this.views) {
      const d = Math.hypot(v.spec.x - p.x, v.spec.z - p.z);
      v.group.visible = d < SHOW_RANGE && !this.player.indoors;
      if (!v.group.visible) continue;
      v.sparks.forEach((s, k) => {
        const a = this.time * (0.8 + (k % 3) * 0.3) + k * 0.63;
        const r = RING + 0.25 + Math.sin(this.time * 2 + k) * 0.15;
        s.position.set(Math.cos(a) * r, RING + 0.4 + Math.sin(a) * r, Math.sin(this.time * 3 + k) * 0.3);
      });
    }
    if (dt <= 0 || this.loading.active || this.player.indoors || this.player.driving) return;
    // Step into a portal.
    const feet = p.y - CENTER_OFFSET;
    const here = this.views.find((v) => Math.abs(feet - v.spec.roofY) < 2.5 && Math.hypot(p.x - v.spec.portalX, p.z - v.spec.portalZ) < 1.5);
    if (!here) {
      this.armed = true;
      if (this.panel.open) this.panel.hide();
      return;
    }
    if (!this.armed || this.panel.open) return;
    this.armed = false;
    this.open(here.spec);
  }

  dispose(): void {
    for (const v of this.views) v.group.removeFromParent();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.swirl.dispose();
    this.panel.root.remove();
  }

  private open(from: PortalTowerSpec): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.input.releasePointer();
    this.engine.events.emit('phone:beep', {});
    const choices: Choice[] = portalTowers()
      .filter((s) => s.site !== from.site)
      .map((s) => ({ label: `🌀 ${t(SITES[s.site]?.name ?? 'siteWonder')}`, pick: () => void this.travel(s) }));
    choices.push({ label: `👋 ${t('portalStay')}`, pick: () => this.panel.hide() });
    this.panel.show('🌀', t('portalTitle'), t('portalAsk'), choices);
  }

  private async travel(to: PortalTowerSpec): Promise<void> {
    this.panel.hide();
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.events.emit('portal:travel', { x: this.player.renderPosition.x, y: this.player.renderPosition.y, z: this.player.renderPosition.z });
    await this.loading.run(t(SITES[to.site]?.name ?? 'siteWonder'), 'map', async () => {
      await this.world.preload(to.portalX, to.portalZ);
      // Step out of the far portal (facing away from it, toward the front of the roof).
      this.player.teleport(new THREE.Vector3(to.portalX, to.roofY + CENTER_OFFSET + 0.05, to.portalZ + 0.4), 0);
      this.player.walkTo(to.portalX, to.portalZ + 3.2, 2.2);
      this.cameraRig.setTarget(this.player, true);
    }, 1100);
    this.armed = false;
    this.engine.events.emit('portal:travel', { x: to.portalX, y: to.roofY + 2, z: to.portalZ });
    this.engine.events.emit('ui:toast', { icon: 'map', text: 'portalArrived' });
  }
}
