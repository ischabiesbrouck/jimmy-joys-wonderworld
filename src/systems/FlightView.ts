import * as THREE from 'three';
import { AIRPORT } from '../config/sites';
import type { CameraTarget } from '../core/CameraRig';
import type { Engine } from '../core/Engine';
import { smoothstep } from '../core/MathUtils';
import { buildAirliner } from '../entities/vehicles/AirlinerModel';
import type { WorldGenerator } from '../world/WorldGenerator';

const CRUISE = 430;
const RUNWAY_Z = (AIRPORT.runway.z0 + AIRPORT.runway.z1) / 2;

/** A point on the flight: where, and how high above sea level. */
function v(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

/**
 * The plane you're flying in, out in the world: a real airliner that taxis,
 * takes off along the runway (westward), climbs, cruises across the island
 * toward the destination, descends and lands near it. It drives the window
 * views (a small camera beside the fuselage looking out over the wing) and,
 * at the press of a button, the outside view (the follow camera behind the
 * plane). The world streams around the plane while you fly.
 */
export class FlightView {
  /** The camera/streaming target (moves with the plane). */
  readonly target: CameraTarget & { renderPosition: THREE.Vector3; facing: number };
  readonly windowTexture: THREE.Texture;
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly plane = buildAirliner(0x2f6fd6);
  private readonly rt = new THREE.WebGLRenderTarget(320, 240, { type: THREE.HalfFloatType });
  private readonly cam = new THREE.PerspectiveCamera(58, 4 / 3, 1, 5000);
  private readonly length: number;
  private readonly start: THREE.Vector3;
  private readonly climbOut: THREE.Vector3;
  private readonly control: THREE.Vector3;
  private readonly approach: THREE.Vector3;
  private readonly touchdown: THREE.Vector3;
  private readonly stop: THREE.Vector3;
  private readonly pos = new THREE.Vector3();
  private readonly prev = new THREE.Vector3();
  private heading = -Math.PI / 2;
  private pitch = 0;
  private bank = 0;
  private frame = 0;

  /** `dest`: the landing spot (feet) in a town, or null for a round trip back to the airport. */
  constructor(engine: Engine, world: WorldGenerator, dest: THREE.Vector3 | null, length: number) {
    this.engine = engine;
    this.world = world;
    this.length = length;
    const g = world.heightAt(2150, RUNWAY_Z);
    this.start = v(2150, g, RUNWAY_Z);
    this.climbOut = v(1050, g + 140, RUNWAY_Z);
    let land: THREE.Vector3;
    let dir: THREE.Vector2;
    if (dest) {
      // Land on the open ground just outside the town, rolling toward it.
      dir = new THREE.Vector2(dest.x - this.climbOut.x, dest.z - this.climbOut.z).normalize();
      land = v(dest.x - dir.x * 330, 0, dest.z - dir.y * 330);
      this.control = v((this.climbOut.x + land.x) / 2 - dir.y * 600, CRUISE, (this.climbOut.z + land.z) / 2 + dir.x * 600);
    } else {
      // A big loop over the island, back to the runway from the east.
      dir = new THREE.Vector2(-1, 0);
      land = v(2150, 0, RUNWAY_Z);
      this.control = v(-600, CRUISE, -400);
    }
    land.y = world.heightAt(land.x, land.z);
    this.touchdown = land;
    this.approach = v(land.x - dir.x * 900, land.y + 170, land.z - dir.y * 900);
    this.stop = v(land.x + dir.x * 180, world.heightAt(land.x + dir.x * 180, land.z + dir.y * 180), land.z + dir.y * 180);
    this.plane.root.position.copy(this.start);
    this.plane.tug.visible = false;
    engine.scene.add(this.plane.root);
    this.pos.copy(this.start);
    this.prev.copy(this.start);
    this.target = { renderPosition: this.pos.clone(), velocity: new THREE.Vector3(), facing: this.heading, cameraDistance: 34, cameraHeight: 4, cameraFollowFast: true, cameraThirdPersonOnly: true } as unknown as CameraTarget & { renderPosition: THREE.Vector3; facing: number };
    this.windowTexture = this.rt.texture;
    this.cam.layers.set(0);
  }

  /** Where the plane is at flight time `t` (seconds). */
  private at(t: number, out: THREE.Vector3): THREE.Vector3 {
    const len = this.length;
    const s = this.start;
    if (t < 8) return out.set(s.x - t * 4, s.y + 2.3, s.z);
    if (t < 24) {
      // Take-off roll down the runway, lifting off two-thirds of the way along.
      const u = (t - 8) / 16;
      const x = s.x - 32 - u * u * (s.x - 32 - this.climbOut.x);
      const lift = smoothstep(0.55, 1, u);
      return out.set(x, s.y + 2.3 + lift * lift * (this.climbOut.y - s.y), s.z);
    }
    if (t < len - 22) {
      const u = (t - 24) / (len - 46);
      const e = u * u * (3 - 2 * u);
      const a = this.climbOut;
      const c = this.control;
      const b = this.approach;
      const k = 1 - e;
      out.set(k * k * a.x + 2 * k * e * c.x + e * e * b.x, 0, k * k * a.z + 2 * k * e * c.z + e * e * b.z);
      // Climb to cruise, then come down toward the approach height (never into the hills).
      const cruise = Math.max(CRUISE, this.world.heightAt(out.x, out.z) + 180);
      const climb = smoothstep(0, 0.25, u);
      const descend = smoothstep(0.75, 1, u);
      out.y = THREE.MathUtils.lerp(THREE.MathUtils.lerp(a.y, cruise, climb), b.y, descend);
      return out;
    }
    if (t < len - 6) {
      const u = (t - (len - 22)) / 16;
      out.lerpVectors(this.approach, this.touchdown, u);
      out.y = THREE.MathUtils.lerp(this.approach.y, this.touchdown.y + 2.3, Math.min(1, u * 1.05));
      return out;
    }
    const u = Math.min(1, (t - (len - 6)) / 6);
    const e = 1 - (1 - u) * (1 - u);
    out.lerpVectors(this.touchdown, this.stop, e);
    out.y = this.world.heightAt(out.x, out.z) + 2.3;
    return out;
  }

  update(dt: number, t: number): void {
    if (dt <= 0) return;
    this.prev.copy(this.pos);
    this.at(t, this.pos);
    const ahead = this.at(t + 0.5, new THREE.Vector3());
    const dx = ahead.x - this.pos.x;
    const dz = ahead.z - this.pos.z;
    const flat = Math.hypot(dx, dz);
    if (flat > 0.05) {
      const h = Math.atan2(dx, dz);
      const turn = Math.atan2(Math.sin(h - this.heading), Math.cos(h - this.heading));
      this.heading += turn * Math.min(1, dt * 3);
      this.bank += (THREE.MathUtils.clamp(-turn * 6, -0.45, 0.45) - this.bank) * Math.min(1, dt * 2);
      this.pitch += (Math.atan2(ahead.y - this.pos.y, flat) - this.pitch) * Math.min(1, dt * 3);
    }
    const root = this.plane.root;
    root.position.copy(this.pos);
    root.rotation.set(-this.pitch, this.heading, this.bank, 'YXZ');
    this.plane.gear.visible = this.pos.y - this.world.heightAt(this.pos.x, this.pos.z) < 90;
    this.target.renderPosition.copy(this.pos);
    this.target.velocity.subVectors(this.pos, this.prev).divideScalar(dt);
    this.target.facing = this.heading;
    // The window view: every other frame, a small camera beside the fuselage looking out (and down) over the wing.
    this.frame++;
    if (this.frame % 2 === 0) this.renderWindow();
  }

  private renderWindow(): void {
    const engine = this.engine;
    const side = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const fwd = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.cam.position.copy(this.pos).addScaledVector(side, 2.6).addScaledVector(fwd, 3).add(new THREE.Vector3(0, 1.2, 0));
    const look = this.pos.clone().addScaledVector(side, 120).addScaledVector(fwd, 30);
    look.y -= 45 + Math.max(0, this.pos.y - this.world.heightAt(this.pos.x, this.pos.z)) * 0.25;
    this.cam.lookAt(look);
    // The sky dome follows the main camera: bring it here for this little view.
    const camera = engine.camera;
    const saved = camera.position.clone();
    camera.position.copy(this.cam.position);
    engine.graphics.follow(this.cam.position);
    const renderer = engine.renderer;
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt);
    renderer.render(engine.scene, this.cam);
    renderer.setRenderTarget(old);
    camera.position.copy(saved);
    engine.graphics.follow(this.pos);
  }

  dispose(): void {
    this.plane.root.removeFromParent();
    this.rt.dispose();
  }
}
