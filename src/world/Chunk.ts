import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { WORLD } from '../config/world';
import type { Physics } from '../core/Physics';
import { CELL, GRID, gridHeight, type ChunkPayload } from './ChunkGen';
import { buildTerrainGeometry, type LodLevel } from './Terrain';

/**
 * One streamed 128 m terrain tile: render mesh (rebuilt when its LOD
 * changes) and, only near the player, a Rapier heightfield.
 * Tree/rock colliders are managed separately by PropColliders.
 */
export class Chunk {
  readonly cx: number;
  readonly cz: number;
  readonly key: string;
  readonly payload: ChunkPayload;
  readonly originX: number;
  readonly originZ: number;
  lod: LodLevel | -1 = -1;
  mesh: THREE.Mesh | null = null;

  private heightfield: Collider | null = null;

  static key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  constructor(payload: ChunkPayload) {
    this.payload = payload;
    this.cx = payload.cx;
    this.cz = payload.cz;
    this.key = Chunk.key(payload.cx, payload.cz);
    this.originX = payload.cx * WORLD.chunkSize;
    this.originZ = payload.cz * WORLD.chunkSize;
  }

  get hasPhysics(): boolean {
    return this.heightfield !== null;
  }

  setLod(lod: LodLevel, material: THREE.Material, parent: THREE.Object3D): void {
    if (lod === this.lod && this.mesh) return;
    const geometry = buildTerrainGeometry(this.payload, lod);
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = geometry;
    } else {
      this.mesh = new THREE.Mesh(geometry, material);
      this.mesh.position.set(this.originX, 0, this.originZ);
      this.mesh.receiveShadow = true;
      this.mesh.name = `chunk ${this.key}`;
      this.mesh.matrixAutoUpdate = false;
      this.mesh.updateMatrix();
      parent.add(this.mesh);
    }
    this.lod = lod;
  }

  enablePhysics(physics: Physics): void {
    if (this.heightfield) return;
    const n = WORLD.chunkSegments;
    const size = WORLD.chunkSize;
    // Rapier heightfields are column-major with rows along Z: index = ix * (n + 1) + iz.
    const src = this.payload.heights;
    const heights = new Float32Array(GRID * GRID);
    for (let iz = 0; iz < GRID; iz++) {
      for (let ix = 0; ix < GRID; ix++) heights[ix * GRID + iz] = src[iz * GRID + ix] ?? 0;
    }
    const desc = physics.R.ColliderDesc.heightfield(n, n, heights, { x: size, y: 1, z: size }).setTranslation(
      this.originX + size / 2,
      0,
      this.originZ + size / 2,
    );
    this.heightfield = physics.world.createCollider(desc);
  }

  disablePhysics(physics: Physics): void {
    if (this.heightfield) physics.removeCollider(this.heightfield);
    this.heightfield = null;
  }

  /** Terrain height at a world position inside this chunk (bilinear). */
  heightAt(x: number, z: number): number {
    return gridHeight(this.payload.heights, x - this.originX, z - this.originZ);
  }

  /** Height (bilinear) plus nearest-vertex color and normal-up, for ground cover like grass. */
  sampleSurface(x: number, z: number, out: { height: number; r: number; g: number; b: number; up: number }): void {
    out.height = this.heightAt(x, z);
    const ix = Math.min(GRID - 1, Math.max(0, Math.round((x - this.originX) / CELL)));
    const iz = Math.min(GRID - 1, Math.max(0, Math.round((z - this.originZ) / CELL)));
    const i = (iz * GRID + ix) * 3;
    const { colors, normals } = this.payload;
    out.r = colors[i] ?? 0;
    out.g = colors[i + 1] ?? 0;
    out.b = colors[i + 2] ?? 0;
    out.up = normals[i + 1] ?? 1;
  }

  dispose(physics: Physics): void {
    this.disablePhysics(physics);
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
  }
}
