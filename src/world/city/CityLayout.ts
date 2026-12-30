import { CITY, LANDMARK_BLOCKS, type LandmarkId, TOWN_PORTAL_BLOCK } from '../../config/city';
import { circuitGround, inCircuit } from '../../config/circuit';
import { AIRPORT, type CitySite, onThemeParkPath, SITES, THEMEPARK } from '../../config/sites';
import { Random } from '../../core/Random';

/** Does block (i, j) belong to a town of this street plan? */
function inShape(shape: CitySite['shape'], i: number, j: number): boolean {
  switch (shape) {
    case 'cross': return i === 0 || j === 0 || (Math.abs(i) <= 1 && Math.abs(j) <= 1);
    case 'longX': return Math.abs(j) <= 1;
    case 'longZ': return Math.abs(i) <= 1;
    case 'diamond': return Math.abs(i) + Math.abs(j) <= 2;
    default: return true;
  }
}

export type BlockKind = 'downtown' | 'midtown' | 'suburb' | 'park' | 'landmark';

/** What covers the ground at a point: drives terrain color, grass and vegetation. */
export type GroundKind = 'none' | 'street' | 'sidewalk' | 'paved' | 'grass';

export interface CityBlock {
  /** Index into SITES. */
  site: number;
  i: number;
  j: number;
  /** Block center (world). */
  x: number;
  z: number;
  kind: BlockKind;
  landmark?: LandmarkId;
  /** Distance of the center from its site's center. */
  dist: number;
  /** Deterministic seed for this block's contents. */
  seed: number;
}

/** Landmarks whose interior is mostly lawn (sidewalk ring only). */
const GREEN_LANDMARKS: ReadonlySet<LandmarkId> = new Set(['park', 'zoo', 'school']);

type Rect = { x0: number; x1: number; z0: number; z1: number };
const inside = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/**
 * Block-level plan of every settlement (main city + towns) and the airport
 * ground. Pure and cheap, so the terrain worker can ask "what covers the
 * ground here?" while coloring chunks.
 */
export class CityLayout {
  readonly sites: readonly CitySite[] = SITES;
  readonly blocks: CityBlock[] = [];
  private readonly byIndex = new Map<string, CityBlock>();

  constructor(seed: number) {
    const landmarkAt = new Map<string, LandmarkId>();
    for (const [id, [i, j]] of Object.entries(LANDMARK_BLOCKS) as Array<[LandmarkId, readonly [number, number]]>) {
      landmarkAt.set(`${i},${j}`, id);
    }
    SITES.forEach((site, s) => {
      const rng = new Random(seed ^ (0xc17e + s * 7919));
      const n = Math.ceil(site.radius / CITY.pitch);
      for (let j = -n; j <= n; j++) {
        for (let i = -n; i <= n; i++) {
          const dist = Math.hypot(i * CITY.pitch, j * CITY.pitch);
          const parkRoll = rng.next();
          const blockSeed = Math.floor(rng.next() * 0xffffffff);
          if (dist > site.radius || !inShape(site.shape, i, j)) continue;
          // Wonder City has the full landmark set; towns have a garage, a portal tower and their own special place.
          const special = site.special && site.special.block[0] === i && site.special.block[1] === j ? site.special.id : undefined;
          const townLandmark: LandmarkId | undefined = site.garage && site.garage[0] === i && site.garage[1] === j ? 'garage' : i === TOWN_PORTAL_BLOCK[0] && j === TOWN_PORTAL_BLOCK[1] ? 'portalTower' : special;
          const landmark = site.landmarks ? landmarkAt.get(`${i},${j}`) : townLandmark;
          let kind: BlockKind;
          if (landmark) kind = 'landmark';
          else if (!site.landmarks && i === 0 && j === 0) kind = 'park'; // every town has a green
          else if (dist < site.downtownRadius) kind = 'downtown';
          else if (parkRoll < (site.parkChance ?? CITY.parkChance)) kind = 'park';
          else kind = dist < site.midtownRadius ? 'midtown' : 'suburb';
          const block: CityBlock = { site: s, i, j, x: site.x + i * CITY.pitch, z: site.z + j * CITY.pitch, kind, dist, seed: blockSeed };
          if (landmark) block.landmark = landmark;
          this.blocks.push(block);
          this.byIndex.set(`${s}:${i},${j}`, block);
        }
      }
    });
  }

  block(site: number, i: number, j: number): CityBlock | undefined {
    return this.byIndex.get(`${site}:${i},${j}`);
  }

  exists(site: number, i: number, j: number): boolean {
    return this.byIndex.has(`${site}:${i},${j}`);
  }

  /** Index of the settlement whose street grid covers (x, z), or −1. */
  siteAt(x: number, z: number): number {
    for (let s = 0; s < SITES.length; s++) {
      const site = SITES[s] as CitySite;
      if (Math.hypot(x - site.x, z - site.z) < site.radius + CITY.pitch) return s;
    }
    return -1;
  }

  /** Block containing (x, z) (including its half of the surrounding streets). */
  nearestBlock(x: number, z: number): CityBlock | undefined {
    const s = this.siteAt(x, z);
    const site = SITES[s];
    if (!site) return undefined;
    return this.block(s, Math.round((x - site.x) / CITY.pitch), Math.round((z - site.z) / CITY.pitch));
  }

  /** Blocks whose interior is lawn with a sidewalk ring (parks, suburbs, green landmarks). */
  static isGreen(block: CityBlock): boolean {
    return block.kind === 'park' || block.kind === 'suburb' || (block.landmark !== undefined && GREEN_LANDMARKS.has(block.landmark));
  }

  groundAt(x: number, z: number): GroundKind {
    if (inside(AIRPORT.zone, x, z)) return airportGround(x, z);
    if (inside(THEMEPARK.zone, x, z)) return onThemeParkPath(x, z) ? 'paved' : 'grass';
    if (inCircuit(x, z)) return circuitGround(x, z);
    const s = this.siteAt(x, z);
    const site = SITES[s];
    if (!site) return 'none';
    const rx = x - site.x;
    const rz = z - site.z;
    const i = Math.round(rx / CITY.pitch);
    const j = Math.round(rz / CITY.pitch);
    const lx = Math.abs(rx - i * CITY.pitch);
    const lz = Math.abs(rz - j * CITY.pitch);
    const halfBlock = (CITY.pitch - CITY.roadWidth) / 2;
    const block = this.block(s, i, j);
    if (lx > halfBlock || lz > halfBlock) {
      // In the street band: a street only if a block borders it.
      const ni = lx > halfBlock ? i + Math.sign(rx - i * CITY.pitch) : i;
      const nj = lz > halfBlock ? j + Math.sign(rz - j * CITY.pitch) : j;
      return block || this.exists(s, ni, nj) || this.exists(s, ni, j) || this.exists(s, i, nj) ? 'street' : 'none';
    }
    if (!block) return 'none';
    if (lx > halfBlock - CITY.sidewalk || lz > halfBlock - CITY.sidewalk) return 'sidewalk';
    return CityLayout.isGreen(block) ? 'grass' : 'paved';
  }
}

/** Airport ground: runway/taxiway/apron are asphalt, the terminal forecourt paved, the rest lawn. */
export function airportGround(x: number, z: number): GroundKind {
  if (inside(AIRPORT.runway, x, z) || inside(AIRPORT.taxiway, x, z) || inside(AIRPORT.apron, x, z)) return 'street';
  for (const cx of AIRPORT.connectors) {
    if (Math.abs(x - cx) < 10 && z >= AIRPORT.taxiway.z0 && z <= AIRPORT.runway.z0) return 'street';
  }
  // The hangars stand on an asphalt pad joined to the apron.
  const a = AIRPORT.apron;
  if (x >= a.x1 && x <= AIRPORT.hangars[AIRPORT.hangars.length - 1]! + 52 && z >= a.z0 + 4 && z <= a.z0 + 56) return 'street';
  const t = AIRPORT.terminal;
  if (x >= t.x0 - 40 && x <= AIRPORT.watchTower.x + 10 && z >= AIRPORT.zone.z0 && z <= AIRPORT.apron.z0) return 'paved';
  return 'grass';
}
