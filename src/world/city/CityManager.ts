import * as THREE from 'three';
import { CITY } from '../../config/city';
import { ALPS } from '../../config/alps';
import { CIRCUIT } from '../../config/circuit';
import { AIRPORT, SITES } from '../../config/sites';
import { WORLD } from '../../config/world';
import type { Engine } from '../../core/Engine';
import { Random } from '../../core/Random';
import type { BiomeMap } from '../BiomeMap';
import { buildAirport } from './Airport';
import { buildAlps } from './Alps';
import { buildBlock } from './Blocks';
import type { BoxSpec } from './Buildings';
import { buildCircuit } from './Circuit';
import type { CityLayout } from './CityLayout';
import { CityMaterials } from './CityMaterials';
import { buildGamesField } from './GamesField';
import { type BareSpec, type SecretSpec, bareBounds, inBare } from './LandmarkKit';
import { buildLandmark, lighthouse, type PoolSpec } from './Landmarks';
import { buildPark } from './Parks';
import type { Poi } from './Poi';
import { SiteBuild } from './SiteBuild';
import { buildCityStreets, buildHighway } from './Streets';
import { setTownStyle } from './TownStyle';

/** An area that is generated when the player comes near. */
interface Area {
  key: string;
  x: number;
  z: number;
  radius: number;
  build: (area: SiteBuild) => void;
}

/** Areas are built within this distance of their edge, and disposed beyond `unloadDistance`. */
const LOAD_DISTANCE = 900;
const UNLOAD_DISTANCE = 1400;

/**
 * The man-made world: every settlement, the airport, the highways and the
 * lighthouse. Each area is generated on demand (merged per sector and
 * material) and disposed when the player is far away, so the world can be
 * large. Also answers physics (solid boxes) and pedestrian (POI) queries.
 */
export class CityManager {
  readonly group = new THREE.Group();
  readonly layout: CityLayout;
  readonly spawn = new THREE.Vector3(0, CITY.groundY + CITY.curbHeight + 0.05, 13);

  private readonly engine: Engine;
  private readonly materials = new CityMaterials();
  private readonly areas: Area[] = [];
  private readonly built = new Map<string, SiteBuild>();

  constructor(engine: Engine, map: BiomeMap) {
    this.engine = engine;
    this.layout = map.layout;
    this.group.name = 'City';
    engine.scene.add(this.group);

    SITES.forEach((site, s) => {
      this.areas.push({
        key: site.id,
        x: site.x,
        z: site.z,
        radius: site.radius + 150,
        build: (area) => {
          const rng = new Random(WORLD.seed ^ (0x5eed + s * 31));
          setTownStyle(SITES[s]?.style);
          buildCityStreets(this.layout, s, area.sectorFor, area.boxes, area.out.props, area.out.pois, rng);
          for (const block of this.layout.blocks) {
            if (block.site !== s) continue;
            const b = area.sectorFor(block.x, block.z);
            const blockRng = new Random(block.seed);
            if (block.landmark) buildLandmark(block.landmark, b, block, area.out, blockRng);
            else if (block.kind === 'park') buildPark(b, block, area.out, blockRng);
            else buildBlock(b, block, blockRng, area.out.props, area.boxes, area.out.pois);
          }
          setTownStyle('city');
        },
      });
    });
    const a = AIRPORT.zone;
    this.areas.push({
      key: 'airport',
      x: (a.x0 + a.x1) / 2,
      z: (a.z0 + a.z1) / 2,
      radius: (a.x1 - a.x0) / 2,
      build: (area) => buildAirport(area.sectorFor((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2), area.out),
    });
    const c = CIRCUIT.zone;
    this.areas.push({ key: 'circuit', x: (c.x0 + c.x1) / 2, z: (c.z0 + c.z1) / 2, radius: 340, build: (area) => {
      buildCircuit(area.sectorFor, area.out);
      buildGamesField(area.sectorFor, area.out);
    } });
    this.areas.push({ key: 'alps', x: ALPS.village.x, z: -2740, radius: 420, build: (area) => buildAlps(area.sectorFor, area.out, (x, z) => map.sample(x, z).height) });
    const coast = map.roads.highways.find((h) => h.id === 'coast')?.points;
    const end = coast?.[coast.length - 1];
    if (end) {
      this.areas.push({
        key: 'lighthouse',
        x: end.x,
        z: end.z,
        radius: 200,
        build: (area) => this.placeLighthouse(map, end.x, end.z, area),
      });
    }

    // Highways run everywhere, so they are always built (pieces are culled by distance).
    const roads = new SiteBuild(engine, this.materials, 'Highways');
    for (const hw of map.roads.highways) {
      for (const piece of buildHighway(hw, roads.out.props)) {
        const s = roads.sectorFor(piece.center[0], piece.center[1]);
        s.asphalt.append(piece.asphalt);
        s.markings.append(piece.markings);
      }
    }
    roads.finish(this.group);
    this.built.set('highways', roads);
  }

  /** Goes up whenever an area is built or removed (so grass can re-check where water is). */
  version = 0;

  /** Build/dispose areas around the focus and update the ones that exist. */
  update(focus: THREE.Vector3, allowBuild = true): void {
    let builtOne = false;
    for (const area of this.areas) {
      const d = Math.hypot(focus.x - area.x, focus.z - area.z) - area.radius;
      const existing = this.built.get(area.key);
      if (!existing && d < LOAD_DISTANCE && allowBuild && !builtOne) {
        // At most one area per frame keeps the hitch small.
        const build = new SiteBuild(this.engine, this.materials, area.key);
        area.build(build);
        build.finish(this.group);
        this.built.set(area.key, build);
        builtOne = true;
        this.version++;
      } else if (existing && d > UNLOAD_DISTANCE) {
        existing.dispose();
        this.built.delete(area.key);
        this.version++;
      }
    }
    for (const build of this.built.values()) build.update(focus);
  }

  /** Build every area near (x, z) right away (used before the game starts). */
  preload(x: number, z: number): void {
    const focus = new THREE.Vector3(x, 0, z);
    for (let i = 0; i < this.areas.length; i++) this.update(focus);
  }

  forEachBoxNear(x: number, z: number, radius: number, visit: (key: string, box: BoxSpec) => void): void {
    for (const [name, build] of this.built) build.forEachBoxNear(x, z, radius, (i, b) => visit(`${name}:${i}`, b));
  }

  /** POIs within `radius` of (x, z), across all built areas. */
  poisNear(x: number, z: number, radius: number): Poi[] {
    const out: Poi[] = [];
    const r2 = radius * radius;
    for (const build of this.built.values()) {
      for (const p of build.pois) if ((p.x - x) ** 2 + (p.z - z) ** 2 <= r2) out.push(p);
    }
    return out;
  }

  /** Ponds and fountain basins within `radius` (ducks swim on the bigger ones). */
  poolsNear(x: number, z: number, radius: number): PoolSpec[] {
    const out: PoolSpec[] = [];
    for (const build of this.built.values()) {
      for (const p of build.pools) if (Math.hypot(p.x - x, p.z - z) <= radius) out.push(p);
    }
    return out;
  }

  /**
   * A test for "no grass here" (water, paths, play floors, flower beds) around
   * (x, z), or null when there is nothing within `radius`.
   */
  noGrassNear(x: number, z: number, radius: number): ((px: number, pz: number) => boolean) | null {
    const shapes: BareSpec[] = [];
    for (const build of this.built.values()) {
      for (const p of build.pools) if (Math.hypot(p.x - x, p.z - z) <= radius + p.radius) shapes.push({ x: p.x, z: p.z, r0: 0, r1: p.radius + 0.6 });
      for (const s of build.bare) {
        const b = bareBounds(s);
        if (Math.hypot(b.x - x, b.z - z) <= radius + b.radius) shapes.push(s);
      }
    }
    if (shapes.length === 0) return null;
    return (px, pz) => shapes.some((s) => inBare(s, px, pz, 0.2));
  }

  /** Secret spots (park stones) within `radius` of (x, z). */
  secretsNear(x: number, z: number, radius: number): SecretSpec[] {
    const out: SecretSpec[] = [];
    for (const build of this.built.values()) {
      for (const s of build.secrets) if (Math.hypot(s.x - x, s.z - z) <= radius) out.push(s);
    }
    return out;
  }

  /** True if (x, y, z) is inside a building or other solid (used to fix old saves). */
  isInsideSolid(x: number, y: number, z: number): boolean {
    let inside = false;
    this.forEachBoxNear(x, z, 0.5, (_, b) => {
      if (Math.abs(x - b.x) >= b.hx || Math.abs(z - b.z) >= b.hz || y <= b.y - b.hy + 0.3 || y >= b.y + b.hy - 0.05) return;
      const t = b.turned;
      if (t) {
        const [c, s] = [Math.cos(t.yaw), Math.sin(t.yaw)];
        if (Math.abs((x - b.x) * c - (z - b.z) * s) >= t.hx || Math.abs((x - b.x) * s + (z - b.z) * c) >= t.hz) return;
      }
      inside = true;
    });
    return inside;
  }

  /** City materials, so weather/time systems can make streets wet or windows glow. */
  get cityMaterials(): CityMaterials {
    return this.materials;
  }

  dispose(): void {
    for (const build of this.built.values()) build.dispose();
    this.built.clear();
    this.materials.dispose();
    this.group.removeFromParent();
  }

  /** The lighthouse stands on the shore just past the end of the coast road. */
  private placeLighthouse(map: BiomeMap, ex: number, ez: number, area: SiteBuild): void {
    let best: number | null = null;
    for (let x = ex + 12; x < ex + 500; x += 4) {
      if (map.sample(x, ez).height < 1.2) break;
      best = x;
    }
    if (best === null) return;
    const lx = best - 6;
    lighthouse(area.sectorFor(lx, ez), lx, map.sample(lx, ez).height, ez, area.out);
  }
}
