import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { BIOMES } from '../config/biomes';
import { WORLD } from '../config/world';
import type { Engine, GameSystem } from '../core/Engine';
import type { WorldQuery } from '../core/WorldQuery';
import { BiomeMap, createSample } from './BiomeMap';
import { ChunkManager } from './ChunkManager';
import { CityManager } from './city/CityManager';
import { FarMountains } from './FarMountains';
import { GrassField } from './Grass';
import { PropColliders } from './PropColliders';
import { TerrainWorkerPool } from './TerrainWorkerPool';
import { VegetationLayer } from './Vegetation';
import { Water } from './Water';

/** Anything with a position the world should stream around (the player). */
export interface StreamFocus {
  readonly renderPosition: THREE.Vector3;
}

/**
 * Owns the whole open world: biome map, chunk streaming, the city, roads,
 * vegetation, grass, water and the world boundary. (Sky and weather live in systems/Atmosphere.)
 * Implements {@link WorldQuery} for other systems.
 */
export class WorldGenerator implements GameSystem, WorldQuery {
  readonly waterLevel = WORLD.waterLevel;
  readonly map = new BiomeMap(WORLD.seed);
  readonly city: CityManager;

  private readonly engine: Engine;
  private readonly pool = new TerrainWorkerPool();
  private readonly chunks: ChunkManager;
  private readonly vegetation: VegetationLayer;
  private readonly grass: GrassField;
  private readonly props: PropColliders;
  private readonly water: Water;
  /** The mountain range on the horizon. */
  readonly farMountains: FarMountains;
  private readonly group = new THREE.Group();
  private readonly boundary: Collider[] = [];
  private readonly sample = createSample();
  private focus: StreamFocus | null = null;
  private chunksDirty = false;
  /** Starts "due" so the first rebuild happens immediately. */
  private sinceVegetationRebuild: number = WORLD.vegetationRebuildInterval;
  private cityVersion = -1;

  constructor(engine: Engine) {
    this.engine = engine;
    this.group.name = 'World';
    engine.scene.add(this.group);
    this.chunks = new ChunkManager(engine, this.pool);
    this.props = new PropColliders(engine.physics);
    this.chunks.onChange = () => {
      this.chunksDirty = true;
      this.props.invalidate();
    };
    this.vegetation = new VegetationLayer(engine);
    this.grass = new GrassField(this.group, engine.assets, (x, z, out) => {
      const chunk = this.chunks.chunkAt(x, z);
      if (!chunk) return false;
      chunk.sampleSurface(x, z, out);
      return true;
    }, (x, z, radius) => this.city.noGrassNear(x, z, radius));
    this.water = new Water(this.group, this.waterLevel);
    this.city = new CityManager(engine, this.map);
    this.farMountains = new FarMountains(this.group, this.map);
    this.buildBoundary();

    if (import.meta.env.DEV) {
      engine.debug.set('world', () => this.debugLine());
    }
  }

  follow(focus: StreamFocus): void {
    this.focus = focus;
  }

  /** Where the player is right now (their vehicle while driving). */
  get focusPosition(): THREE.Vector3 {
    return this.focus?.renderPosition ?? this.city.spawn;
  }

  /** Feet position where a new explorer appears: the central plaza, facing the fountain. */
  spawnPoint(): THREE.Vector3 {
    return this.city.spawn.clone();
  }

  async preload(x: number, z: number): Promise<void> {
    await this.chunks.preload(x, z);
    this.city.preload(x, z);
    this.props.update(x, z, this.chunks.chunks.values(), this.city);
  }

  heightAt(x: number, z: number): number {
    const chunk = this.chunks.chunkAt(x, z);
    return chunk ? chunk.heightAt(x, z) : this.map.sample(x, z, this.sample).height;
  }

  /** Streets, highways and airport tarmac count as road (vehicles are faster there). */
  isRoad(x: number, z: number): boolean {
    return this.map.layout.groundAt(x, z) === 'street' || this.map.roads.influence(x, z).weight > 0.7;
  }

  /** 0..1: rain makes the ground and streets darker and glossy. */
  setWetness(wet: number): void {
    this.chunks.terrainUniforms.uWet.value = wet;
    this.city.cityMaterials.setWetness(wet);
  }

  isPhysicsReady(x: number, z: number): boolean {
    return this.chunks.chunkAt(x, z)?.hasPhysics ?? false;
  }

  isSnowPeak(x: number, z: number): boolean {
    return (this.heightAt(x, z) > 70 && this.biomeAt(x, z) === 'mountains') || this.map.sample(x, z, this.sample).piste > 0.4;
  }

  /** Dominant biome key at a point. */
  biomeAt(x: number, z: number): string {
    const weights = this.map.sample(x, z, this.sample).weights;
    let best = 0;
    for (let i = 1; i < weights.length; i++) if ((weights[i] ?? 0) > (weights[best] ?? 0)) best = i;
    return BIOMES[best]?.key ?? 'unknown';
  }

  update(dt: number): void {
    this.engine.assets.windTime.value += dt;
    this.city.cityMaterials.flow(this.engine.assets.windTime.value);
    this.sinceVegetationRebuild += dt;
    const rebuild = this.chunksDirty && this.sinceVegetationRebuild >= WORLD.vegetationRebuildInterval;
    if (rebuild) {
      this.chunksDirty = false;
      this.sinceVegetationRebuild = 0;
      this.vegetation.rebuildFar(this.chunks.chunks.values(), (c) => this.chunks.distance(c.cx, c.cz));
      this.grass.invalidate();
    }
    // A newly built (or removed) city area may add ponds: let the grass re-check.
    if (this.city.version !== this.cityVersion) {
      this.cityVersion = this.city.version;
      this.grass.invalidate();
    }
    if (this.focus) {
      const p = this.focus.renderPosition;
      this.chunks.update(p.x, p.z);
      this.props.update(p.x, p.z, this.chunks.chunks.values(), this.city);
      this.vegetation.update(p.x, p.z, this.chunks.chunks.values(), rebuild);
      this.grass.update(p.x, p.y - 0.75, p.z, this.engine.graphics.quality);
      this.city.update(p);
    }
    this.water.update(dt, this.engine.camera.position);
  }

  dispose(): void {
    this.props.dispose();
    this.chunks.dispose();
    this.vegetation.dispose();
    this.grass.dispose();
    this.water.dispose();
    this.farMountains.dispose();
    this.city.dispose();
    this.pool.dispose();
    for (const collider of this.boundary) this.engine.physics.removeCollider(collider);
    this.group.removeFromParent();
  }

  private buildBoundary(): void {
    // Invisible walls just inside the world edge; the sea gets there first, so they are rarely felt.
    const e = WORLD.halfSize - 8;
    const wall = (x: number, z: number, hx: number, hz: number): void => {
      this.boundary.push(this.engine.physics.addStaticBox({ x, y: 100, z }, { x: hx, y: 150, z: hz }));
    };
    wall(0, -e - 1, e + 2, 1);
    wall(0, e + 1, e + 2, 1);
    wall(-e - 1, 0, 1, e + 2);
    wall(e + 1, 0, 1, e + 2);
  }

  private debugLine(): string {
    const p = this.focus?.renderPosition;
    if (!p) return '';
    const c = this.chunks.center;
    return (
      `${this.biomeAt(p.x, p.z)} · (${p.x.toFixed(0)}, ${p.y.toFixed(1)}, ${p.z.toFixed(0)}) · ` +
      `chunk ${c.cx},${c.cz} · ${this.chunks.chunks.size} chunks · ${this.vegetation.count} plants · ` +
      `${this.props.count} solid · ${this.engine.graphics.quality}`
    );
  }
}
