import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import { BIOME_COUNT, Biome } from '../config/biomes';
import { CITY, HARBOR_ZONE } from '../config/city';
import { SITES } from '../config/sites';
import { urbanWeight } from './Urban';
import { LAYOUT } from '../config/world';
import { lerp, smoothstep } from '../core/MathUtils';
import { Random } from '../core/Random';
import { CityLayout } from './city/CityLayout';
import { RoadNetwork } from './roads/RoadNetwork';

export interface BiomeSample {
  /** Terrain height in meters (sea level = 0). */
  height: number;
  /** 0..1 how strongly a river carves this point. */
  river: number;
  /** 0..1 how strongly a highway flattens this point. */
  road: number;
  /** Blend weight per biome (indexed by `Biome`), summing to 1. */
  weights: Float32Array;
}

export function createSample(): BiomeSample {
  return { height: 0, river: 0, road: 0, weights: new Float32Array(BIOME_COUNT) };
}

/**
 * Deterministic world function: (x, z) → height + biome weights.
 * Pure and Three.js-free, so the same code runs in the terrain worker and on
 * the main thread (height queries). Biomes come from a designed macro layout
 * (see config/world.ts), with domain-warped borders so edges look natural,
 * and heights are blended by weight, so biomes merge smoothly.
 */
export class BiomeMap {
  readonly layout: CityLayout;
  readonly roads: RoadNetwork;
  private readonly warpX: NoiseFunction2D;
  private readonly warpZ: NoiseFunction2D;
  private readonly hills: NoiseFunction2D;
  private readonly detail: NoiseFunction2D;
  private readonly peaks: NoiseFunction2D;
  private readonly dunes: NoiseFunction2D;
  private readonly mesas: NoiseFunction2D;
  private readonly rivers: NoiseFunction2D;
  private readonly riverDetail: NoiseFunction2D;
  private readonly tintNoise: NoiseFunction2D;

  constructor(seed: number) {
    const rng = new Random(seed);
    const make = (): NoiseFunction2D => createNoise2D(() => rng.next());
    this.warpX = make();
    this.warpZ = make();
    this.hills = make();
    this.detail = make();
    this.peaks = make();
    this.dunes = make();
    this.mesas = make();
    this.rivers = make();
    this.riverDetail = make();
    this.tintNoise = make();

    this.layout = new CityLayout(seed);
    const scratch = createSample();
    this.roads = new RoadNetwork((x, z) => this.sampleRaw(x, z, scratch).height, this.layout);
  }

  /** Full sample: natural terrain, then highways cut and fill the ground to their profile. */
  sample(x: number, z: number, out: BiomeSample = createSample()): BiomeSample {
    this.sampleRaw(x, z, out);
    const road = this.roads.influence(x, z);
    out.road = road.weight;
    if (road.weight > 0) out.height = lerp(out.height, road.height - 0.05, road.weight);
    // The harbor apron is levelled just under the quay deck.
    const h = HARBOR_ZONE;
    const dx = Math.max(h.x0 - x, 0, x - h.x1);
    const dz = Math.max(h.z0 - z, 0, z - h.z1);
    const harbor = 1 - smoothstep(0, h.blend, Math.hypot(dx, dz));
    if (harbor > 0) {
      out.height = lerp(out.height, CITY.groundY - 0.05, harbor);
      out.road = Math.max(out.road, harbor);
    }
    return out;
  }

  private sampleRaw(x: number, z: number, out: BiomeSample): BiomeSample {
    const w = out.weights;
    w.fill(0);

    // Warp coordinates so every border wiggles organically.
    const wx = x + this.warpX(x * 0.0012, z * 0.0012) * 140;
    const wz = z + this.warpZ(x * 0.0012, z * 0.0012) * 140;

    // Signed distance to the shore (positive = inland).
    const coastX = LAYOUT.coast.baseX - LAYOUT.coast.bayDepth * Math.exp(-((wz / LAYOUT.coast.bayWidth) ** 2));
    const sMain = Math.min(coastX - wx, LAYOUT.edge - Math.max(Math.abs(wx), Math.abs(wz)));
    const sIsland = LAYOUT.island.radius - Math.hypot(wx - LAYOUT.island.x, wz - LAYOUT.island.z);
    const onIsland = sIsland > sMain;
    const s = onIsland ? sIsland : sMain;

    const wet = smoothstep(-60, 0, s);
    const inland = smoothstep(LAYOUT.beachWidth * 0.5, LAYOUT.beachWidth, s);
    const land = wet * inland;
    w[Biome.Ocean] = 1 - wet;
    w[Biome.Beach] = wet * (1 - inland);

    if (onIsland) {
      w[Biome.Jungle] = land;
    } else if (land > 0) {
      // Settlements and the airport are flat "city" ground (unwarped, so blocks always sit on the flat part).
      const city = urbanWeight(x, z);
      const main = SITES[0];
      const dc = main ? Math.hypot(wx - main.x, wz - main.z) : Infinity;
      const ring = 1 - smoothstep(LAYOUT.farm.radius, LAYOUT.farm.radius + LAYOUT.farm.blend, dc);

      // Outer climate: cold north, hot south, wet west; farmland fills the gaps.
      const mountains = smoothstep(LAYOUT.mountainsZ[0], LAYOUT.mountainsZ[1], wz);
      const desert = smoothstep(LAYOUT.desertZ[0], LAYOUT.desertZ[1], wz);
      const forest = smoothstep(LAYOUT.forestX[0], LAYOUT.forestX[1], wx) * (1 - 0.6 * Math.max(mountains, desert));
      const filler = Math.max(0, 1 - mountains - desert - forest);
      const total = mountains + desert + forest + filler;
      const outer = ((1 - city) * (1 - ring)) / total;

      w[Biome.City] = land * city;
      w[Biome.Farm] = land * ((1 - city) * ring + outer * filler);
      w[Biome.Forest] = land * outer * forest;
      w[Biome.Mountains] = land * outer * mountains;
      w[Biome.Desert] = land * outer * desert;
    }

    let height = 0;
    for (let i = 0; i < BIOME_COUNT; i++) {
      const weight = w[i] ?? 0;
      if (weight > 1e-4) height += weight * this.biomeHeight(i, x, z, s, sIsland);
    }

    // Rivers wind through forest and farmland (never through the city).
    let river = 0;
    const riverZone = (w[Biome.Farm] ?? 0) + (w[Biome.Forest] ?? 0);
    if (riverZone > 0.05) {
      const n = Math.abs(this.rivers(x / 1100, z / 1100) + 0.25 * this.riverDetail(x / 260, z / 260));
      river =
        (1 - smoothstep(0.02, 0.055, n)) *
        smoothstep(0.3, 0.8, riverZone) *
        (1 - smoothstep(0.02, 0.2, w[Biome.City] ?? 0));
      if (river > 0) height = lerp(height, -2.2, river);
    }

    out.height = height;
    out.river = river;
    return out;
  }

  /** Small color variation so large areas aren't flat single tones (−1..1). */
  tint(x: number, z: number): number {
    return this.tintNoise(x / 40, z / 40) * 0.6 + this.tintNoise(x / 9, z / 9) * 0.4;
  }

  private biomeHeight(biome: number, x: number, z: number, s: number, sIsland: number): number {
    switch (biome) {
      case Biome.City:
        return 2.2;
      case Biome.Farm:
        return 4 + 2.5 * this.fbm(this.hills, x / 380, z / 380, 3);
      case Biome.Forest:
        return 9 + 10 * this.fbm(this.hills, x / 300, z / 300, 4) + 2.5 * this.fbm(this.detail, x / 60, z / 60, 2);
      case Biome.Mountains: {
        const r = this.ridged(this.peaks, x / 900, z / 900, 5);
        return 12 + 190 * r * r * r + 8 * this.fbm(this.detail, x / 120, z / 120, 3);
      }
      case Biome.Desert: {
        const ripple = this.fbm(this.dunes, x / 220, z / 220, 2);
        const dunes = 1.8 * Math.sin((x * 0.8 + z * 0.6) / 16 + 4 * ripple);
        const mesa = smoothstep(0.28, 0.36, this.fbm(this.mesas, x / 420, z / 420, 3));
        return 5 + dunes * (1 - mesa) + mesa * (20 + 3 * this.fbm(this.detail, x / 80, z / 80, 2));
      }
      case Biome.Beach:
        // Tops out at city street level so the harbor quay and bay-side blocks sit flush.
        return lerp(-1.4, 2.2, smoothstep(-50, LAYOUT.beachWidth, s));
      case Biome.Ocean:
        return lerp(-1.5, -16, smoothstep(0, -260, s));
      case Biome.Jungle:
        return 2.6 + smoothstep(30, 190, sIsland) * (28 + 10 * this.fbm(this.detail, x / 90, z / 90, 3));
      default:
        return 0;
    }
  }

  /** Fractal Brownian motion, normalised to roughly −1..1. */
  private fbm(noise: NoiseFunction2D, x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  /** Ridged multifractal, 0..1: sharp crests for mountain ranges. */
  private ridged(noise: NoiseFunction2D, x: number, z: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(noise(x * freq, z * freq));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      freq *= 2.1;
    }
    return sum / norm;
  }
}
