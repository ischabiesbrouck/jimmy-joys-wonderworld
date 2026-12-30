import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { VEGETATION_COLLIDERS } from '../config/biomes';
import { WORLD } from '../config/world';
import type { Physics } from '../core/Physics';
import type { Chunk } from './Chunk';
import { VEG_STRIDE } from './ChunkGen';
import type { CityManager } from './city/CityManager';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Keeps solid colliders only for things near the focus: trees, cacti and
 * rocks from streamed chunks, plus city buildings, sidewalks and landmark
 * parts. Rapier pays a per-step cost for every collider (≈1–2 µs each), so a
 * moving window costs a small fraction of "everything, always".
 */
export class PropColliders {
  private readonly physics: Physics;
  private readonly active = new Map<string, Collider>();
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private dirty = true;

  constructor(physics: Physics) {
    this.physics = physics;
  }

  get count(): number {
    return this.active.size;
  }

  /** Force a refresh (chunks were loaded or unloaded). */
  invalidate(): void {
    this.dirty = true;
  }

  update(x: number, z: number, chunks: Iterable<Chunk>, city: CityManager | null): void {
    const moved = Math.hypot(x - this.lastX, z - this.lastZ);
    if (!this.dirty && moved < WORLD.propColliderRefreshDistance) return;
    this.dirty = false;
    this.lastX = x;
    this.lastZ = z;

    const wanted = new Set<string>();
    this.collectVegetation(x, z, chunks, wanted);
    city?.forEachBoxNear(x, z, WORLD.cityColliderRadius, (index, b) => {
      const key = `c${index}`;
      wanted.add(key);
      if (!this.active.has(key)) {
        const t = b.turned;
        const half = t ? { x: t.hx, y: b.hy, z: t.hz } : { x: b.hx, y: b.hy, z: b.hz };
        this.active.set(key, this.physics.addStaticBox({ x: b.x, y: b.y, z: b.z }, half, t ? new THREE.Quaternion().setFromAxisAngle(UP, t.yaw) : undefined));
      }
    });

    for (const [key, collider] of this.active) {
      if (wanted.has(key)) continue;
      this.physics.removeCollider(collider);
      this.active.delete(key);
    }
  }

  dispose(): void {
    for (const collider of this.active.values()) this.physics.removeCollider(collider);
    this.active.clear();
  }

  private collectVegetation(x: number, z: number, chunks: Iterable<Chunk>, wanted: Set<string>): void {
    const radius = WORLD.propColliderRadius;
    const radiusSq = radius * radius;
    for (const chunk of chunks) {
      // Skip whole chunks that can't contain a prop within the radius.
      const nearestX = Math.max(chunk.originX, Math.min(x, chunk.originX + WORLD.chunkSize));
      const nearestZ = Math.max(chunk.originZ, Math.min(z, chunk.originZ + WORLD.chunkSize));
      if ((nearestX - x) ** 2 + (nearestZ - z) ** 2 > radiusSq) continue;

      chunk.payload.vegetation.forEach((list, assetIndex) => {
        const spec = VEGETATION_COLLIDERS[assetIndex];
        if (!spec) return;
        for (let i = 0; i < list.length; i += VEG_STRIDE) {
          const px = list[i] ?? 0;
          const pz = list[i + 2] ?? 0;
          if ((px - x) ** 2 + (pz - z) ** 2 > radiusSq) continue;
          const key = `${chunk.key}:${assetIndex}:${i}`;
          wanted.add(key);
          if (this.active.has(key)) continue;
          const scale = list[i + 4] ?? 1;
          const halfHeight = (spec.height * scale) / 2;
          this.active.set(
            key,
            this.physics.addStaticCylinder({ x: px, y: (list[i + 1] ?? 0) + halfHeight, z: pz }, halfHeight, spec.radius * scale),
          );
        }
      });
    }
  }
}

