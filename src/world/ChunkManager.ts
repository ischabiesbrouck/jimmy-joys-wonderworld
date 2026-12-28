import * as THREE from 'three';
import { WORLD } from '../config/world';
import type { Engine } from '../core/Engine';
import { Chunk } from './Chunk';
import type { ChunkPayload } from './ChunkGen';
import { terrainSurfaceTexture } from '../render/ProceduralTextures';
import { createTerrainMaterial, type LodLevel, type TerrainUniforms } from './Terrain';
import type { TerrainWorkerPool } from './TerrainWorkerPool';

const MIN_CHUNK = -Math.floor(WORLD.halfSize / WORLD.chunkSize);
const MAX_CHUNK = Math.ceil(WORLD.halfSize / WORLD.chunkSize) - 1;

function lodForDistance(d: number): LodLevel {
  if (d <= WORLD.lod0Radius) return 0;
  if (d <= WORLD.lod1Radius) return 1;
  return 2;
}

/**
 * Streams chunks around a focus point:
 * - requests every chunk within `loadRadius` (nearest first) from the worker pool,
 * - unloads (and disposes) chunks beyond `unloadRadius` (the hysteresis avoids thrashing),
 * - keeps LOD in step with distance (a few mesh rebuilds per frame at most),
 * - enables physics only within `physicsRadius`.
 */
export class ChunkManager {
  readonly chunks = new Map<string, Chunk>();
  readonly group = new THREE.Group();
  /** Called whenever the set of loaded chunks changes (vegetation rebuilds). */
  onChange: (() => void) | null = null;

  private readonly engine: Engine;
  private readonly pool: TerrainWorkerPool;
  /** The weather system sets `uWet` to make the ground wet and glossy in the rain. */
  readonly terrainUniforms: TerrainUniforms = { uWet: { value: 0 } };
  private readonly detailTexture = terrainSurfaceTexture();
  private readonly material = createTerrainMaterial(this.detailTexture, this.terrainUniforms);
  private readonly requested = new Map<string, Promise<void>>();
  private readonly lodQueue: Chunk[] = [];
  private centerX = Number.NaN;
  private centerZ = Number.NaN;

  constructor(engine: Engine, pool: TerrainWorkerPool) {
    this.engine = engine;
    this.pool = pool;
    this.group.name = 'Terrain';
    engine.scene.add(this.group);
  }

  get center(): { cx: number; cz: number } {
    return { cx: this.centerX, cz: this.centerZ };
  }

  /** Call every frame with the focus position (usually the player). */
  update(x: number, z: number): void {
    const cx = Math.floor(x / WORLD.chunkSize);
    const cz = Math.floor(z / WORLD.chunkSize);
    if (cx !== this.centerX || cz !== this.centerZ) {
      this.centerX = cx;
      this.centerZ = cz;
      this.refresh();
    }
    this.buildMeshes(WORLD.meshBuildBudgetMs);
  }

  /** Build or re-LOD queued chunk meshes, nearest first, within a per-frame time budget. */
  private buildMeshes(budgetMs: number): void {
    const start = performance.now();
    while (this.lodQueue.length > 0) {
      const chunk = this.lodQueue.shift() as Chunk;
      if (this.chunks.get(chunk.key) !== chunk) continue;
      chunk.setLod(lodForDistance(this.distance(chunk.cx, chunk.cz)), this.material, this.group);
      if (performance.now() - start > budgetMs) break;
    }
  }

  private enqueue(chunk: Chunk): void {
    if (!this.lodQueue.includes(chunk)) this.lodQueue.push(chunk);
    this.lodQueue.sort((a, b) => this.distance(a.cx, a.cz) - this.distance(b.cx, b.cz));
  }

  /** Load everything needed to stand at (x, z) before the game starts. */
  async preload(x: number, z: number): Promise<void> {
    this.update(x, z);
    const needed: Promise<void>[] = [];
    for (let dz = -WORLD.physicsRadius; dz <= WORLD.physicsRadius; dz++) {
      for (let dx = -WORLD.physicsRadius; dx <= WORLD.physicsRadius; dx++) {
        const promise = this.requested.get(Chunk.key(this.centerX + dx, this.centerZ + dz));
        if (promise) needed.push(promise);
      }
    }
    await Promise.all(needed);
  }

  chunkAt(x: number, z: number): Chunk | undefined {
    return this.chunks.get(Chunk.key(Math.floor(x / WORLD.chunkSize), Math.floor(z / WORLD.chunkSize)));
  }

  distance(cx: number, cz: number): number {
    return Math.max(Math.abs(cx - this.centerX), Math.abs(cz - this.centerZ));
  }

  dispose(): void {
    for (const chunk of this.chunks.values()) chunk.dispose(this.engine.physics);
    this.chunks.clear();
    this.requested.clear();
    this.lodQueue.length = 0;
    this.material.dispose();
    this.detailTexture.dispose();
    this.group.removeFromParent();
  }

  private refresh(): void {
    // Unload far chunks.
    let changed = false;
    for (const chunk of [...this.chunks.values()]) {
      if (this.distance(chunk.cx, chunk.cz) > WORLD.unloadRadius) {
        chunk.dispose(this.engine.physics);
        this.chunks.delete(chunk.key);
        changed = true;
      }
    }

    // Update LOD and physics for the rest.
    for (const chunk of this.chunks.values()) {
      const d = this.distance(chunk.cx, chunk.cz);
      if (lodForDistance(d) !== chunk.lod) this.enqueue(chunk);
      if (d <= WORLD.physicsRadius) chunk.enablePhysics(this.engine.physics);
      else chunk.disablePhysics(this.engine.physics);
    }

    // Request missing chunks, nearest first.
    const wanted: Array<[number, number, number]> = [];
    const r = WORLD.loadRadius;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = this.centerX + dx;
        const cz = this.centerZ + dz;
        if (cx < MIN_CHUNK || cx > MAX_CHUNK || cz < MIN_CHUNK || cz > MAX_CHUNK) continue;
        const key = Chunk.key(cx, cz);
        if (this.chunks.has(key) || this.requested.has(key)) continue;
        wanted.push([cx, cz, dx * dx + dz * dz]);
      }
    }
    wanted.sort((a, b) => a[2] - b[2]);
    for (const [cx, cz] of wanted) this.request(cx, cz);

    if (changed) this.onChange?.();
  }

  private request(cx: number, cz: number): void {
    const key = Chunk.key(cx, cz);
    const promise = this.pool
      .request(WORLD.seed, cx, cz)
      .then((payload) => this.onLoaded(payload))
      .catch((err: unknown) => console.warn(`[ChunkManager] chunk ${key} failed`, err))
      .finally(() => this.requested.delete(key));
    this.requested.set(key, promise);
  }

  private onLoaded(payload: ChunkPayload): void {
    // Skip chunks we walked away from while they were being generated.
    const d = this.distance(payload.cx, payload.cz);
    if (d > WORLD.unloadRadius || this.chunks.has(Chunk.key(payload.cx, payload.cz))) return;
    const chunk = new Chunk(payload);
    this.chunks.set(chunk.key, chunk);
    // Chunks we might stand on get their mesh now; the rest are built over the next frames.
    if (d <= WORLD.physicsRadius) {
      chunk.setLod(lodForDistance(d), this.material, this.group);
      chunk.enablePhysics(this.engine.physics);
    } else {
      this.enqueue(chunk);
    }
    this.onChange?.();
  }
}
