import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, World } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export type RapierApi = typeof RAPIER;

export interface RayHit {
  distance: number;
  point: THREE.Vector3;
  collider: Collider;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Thin wrapper around a Rapier world. Owns WASM initialisation and offers
 * helpers for the static colliders that world generation creates in bulk.
 */
export class Physics {
  readonly R: RapierApi;
  readonly world: World;

  /** Rapier ships as WASM; it must be initialised once before any use. */
  static async create(gravity: number, fixedDt: number): Promise<Physics> {
    await RAPIER.init();
    return new Physics(RAPIER, gravity, fixedDt);
  }

  private constructor(api: RapierApi, gravity: number, fixedDt: number) {
    this.R = api;
    this.world = new api.World({ x: 0, y: -gravity, z: 0 });
    this.world.timestep = fixedDt;
  }

  step(): void {
    this.world.step();
  }

  addStaticBox(center: Vec3, halfExtents: Vec3, rotation?: THREE.Quaternion, friction = 0.8): Collider {
    const desc = this.R.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(center.x, center.y, center.z)
      .setFriction(friction);
    if (rotation) desc.setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w });
    return this.world.createCollider(desc);
  }

  /** Upright cylinder (tree trunks, posts). `center` is the cylinder's middle. */
  addStaticCylinder(center: Vec3, halfHeight: number, radius: number): Collider {
    const desc = this.R.ColliderDesc.cylinder(halfHeight, radius).setTranslation(center.x, center.y, center.z);
    return this.world.createCollider(desc);
  }

  addStaticBall(center: Vec3, radius: number): Collider {
    const desc = this.R.ColliderDesc.ball(radius).setTranslation(center.x, center.y, center.z);
    return this.world.createCollider(desc);
  }

  removeCollider(collider: Collider): void {
    this.world.removeCollider(collider, false);
  }

  /**
   * Cast a ray against all solid colliders.
   * @param direction must be normalised so that `distance` is in meters.
   * @param exclude collider to ignore (usually the caster's own collider).
   */
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number, exclude?: Collider): RayHit | null {
    const ray = new this.R.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: direction.x, y: direction.y, z: direction.z },
    );
    const hit = this.world.castRay(ray, maxDistance, true, undefined, undefined, exclude);
    if (!hit) return null;
    const distance = hit.timeOfImpact;
    return {
      distance,
      point: origin.clone().addScaledVector(direction, distance),
      collider: hit.collider,
    };
  }

  dispose(): void {
    this.world.free();
  }
}
