import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS, TOWN_PORTAL_BLOCK } from '../../config/city';
import { SITES } from '../../config/sites';
import type { StringKey } from '../../core/I18n';
import type { SectorBuilders } from './Buildings';
import type { CityBlock } from './CityLayout';
import { FacadeStyle } from './FacadeAtlas';
import { band, beam, edgeBox, edges, facadeWalls, onEdge, piers, rectPlan } from './FacadeKit';
import { type LandmarkOutput, TOP, at, solid } from './LandmarkKit';

/** Companies with offices in the towers (made-up names). */
export type CompanyId = 'bank' | 'telecom' | 'tech' | 'insurance' | 'news';
export const COMPANIES: readonly CompanyId[] = ['bank', 'telecom', 'tech', 'insurance', 'news'];
export const COMPANY_NAME: Record<CompanyId, StringKey> = {
  bank: 'companyBank', telecom: 'companyTelecom', tech: 'companyTech', insurance: 'companyInsurance', news: 'companyNews',
};
export const COMPANY_COLOR: Record<CompanyId, string> = {
  bank: '#1f5f3a', telecom: '#d8327a', tech: '#3f4fd6', insurance: '#f07830', news: '#d8322a',
};

/** The company in a tower (from its entrance seed, so it never changes). */
export function companyOf(seed: number): CompanyId {
  return COMPANIES[seed % COMPANIES.length] ?? 'bank';
}

/** Tower footprint half size, lobby height, and the roof deck layout (relative to the block center). */
const HALF = 15;
const LOBBY = 9;

export interface PortalTowerSpec {
  site: number;
  /** Block center. */
  x: number;
  z: number;
  /** Roof deck height (feet). */
  roofY: number;
  /** Feet position just outside the revolving door, facing the street (+Z). */
  doorX: number;
  doorZ: number;
  /** The portal on the roof (center, feet level). */
  portalX: number;
  portalZ: number;
  /** The lift hut's door on the roof (where you step out, facing +Z). */
  hutX: number;
  hutZ: number;
  company: CompanyId;
  /** Seed for the lobby's contents. */
  seed: number;
}

let specs: PortalTowerSpec[] | null = null;

/** One portal tower in every town (Wonder City's is the tallest). */
export function portalTowers(): readonly PortalTowerSpec[] {
  if (specs) return specs;
  specs = SITES.map((site, s) => {
    const [i, j] = s === 0 ? LANDMARK_BLOCKS.portalTower : TOWN_PORTAL_BLOCK;
    const x = site.x + i * CITY.pitch;
    const z = site.z + j * CITY.pitch;
    const height = s === 0 ? 172 : 96;
    return {
      site: s, x, z, roofY: TOP + height,
      doorX: x, doorZ: z + HALF + 1.6,
      portalX: x - 3, portalZ: z - 2,
      hutX: x + 8, hutZ: z - 7.4,
      company: COMPANIES[s % COMPANIES.length] ?? 'bank',
      seed: 9000 + s * 17,
    };
  });
  return specs;
}

export function portalTowerAt(x: number, z: number): PortalTowerSpec | undefined {
  return portalTowers().find((t) => Math.abs(t.x - x) < 40 && Math.abs(t.z - z) < 40);
}

/**
 * A glass skyscraper with a double-height lobby, a revolving door under a
 * canopy, the company's name over the entrance, and a roof deck with a
 * railing, a lift hut and a glowing portal ring (the ring itself is drawn and
 * animated by the Portals system).
 */
export function portalTower(b: SectorBuilders, k: CityBlock, out: LandmarkOutput): void {
  const spec = portalTowers().find((t) => t.x === k.x && t.z === k.z);
  if (!spec) return;
  const { x, z, roofY } = spec;
  const x0 = x - HALF;
  const x1 = x + HALF;
  const z0 = z - HALF;
  const z1 = z + HALF;
  // Plaza paving around the tower.
  b.concrete.box(k.x - 30, TOP - 0.05, k.z - 30, k.x + 30, TOP + 0.02, k.z + 30, 0xd8d4cc);
  // Lobby: tall glass all round between stone piers (none in front of the door).
  const plan = rectPlan(x0, z0, x1, z1);
  const steel = spec.site === 0 ? 0xe9edf0 : 0xc9b48c;
  facadeWalls(b, plan, plan, TOP, TOP + LOBBY, FacadeStyle.Lobby, 0xffffff, LOBBY / CITY.floorHeight);
  piers(b.stone, plan, TOP, TOP + LOBBY, CITY.bayWidth * 2, 0.8, 0.4, 0xe4dccd, 1.2, (px, pz) => pz > z1 - 1 && Math.abs(px - x) < 8);
  band(b.stone, plan, 0.55, TOP + LOBBY - 0.7, TOP + LOBBY, 0xe4dccd);
  // The shaft: blue-green glass ribbed with fins, in tiers of 30 m, each ending in a louvred plant floor.
  // White steel columns run up the corners, tied together by crossed braces over every tier.
  const glass = spec.site === 0 ? 0x9fc8e0 : 0xa9d3c8;
  const tier = 30;
  for (let y = TOP + LOBBY; y < roofY - 1; y += tier) {
    const end = roofY - y < tier + 8 ? roofY : y + tier;
    const plant = end < roofY ? end - CITY.floorHeight : roofY;
    facadeWalls(b, plan, plan, y, plant, FacadeStyle.Glass, glass);
    if (end < roofY) facadeWalls(b, plan, plan, plant, end, FacadeStyle.Louvre, 0xe8ecef);
    piers(b.fine, plan, y, plant, CITY.bayWidth, 0.1, 0.22, 0x8b949c);
    band(b.fine, plan, 0.4, end - 0.25, end + 0.1, steel);
    if (end < roofY) band(b.fine, plan, 0.4, plant - 0.15, plant + 0.15, steel);
    for (const e of edges(plan)) {
      beam(b.fine, onEdge(e, 0.5, 0.35, y), onEdge(e, e.len - 0.5, 0.35, plant), 0.5, 0.3, steel);
      beam(b.fine, onEdge(e, e.len - 0.5, 0.35, y), onEdge(e, 0.5, 0.35, plant), 0.5, 0.3, steel);
    }
    if (end === roofY) break;
  }
  for (const e of edges(plan)) {
    edgeBox(b.metal, e, -0.5, 0.9, 0, 0.5, TOP + LOBBY, roofY + 0.35, steel);
    edgeBox(b.metal, e, e.len - 0.9, e.len + 0.5, 0, 0.5, TOP + LOBBY, roofY + 0.35, steel);
  }
  solid(out, x0, TOP, z0, x1, roofY, z1);
  // Roof: deck, parapet with a glass railing, the lift hut, and a helipad-style circle under the portal.
  b.roofFlat.box(x0 - 0.3, roofY - 0.3, z0 - 0.3, x1 + 0.3, roofY, z1 + 0.3, 0x8a8f96);
  const rail = 1.2;
  for (const [ax, az, bx, bz] of [[x0, z0, x1, z0 + 0.3], [x0, z1 - 0.3, x1, z1], [x0, z0, x0 + 0.3, z1], [x1 - 0.3, z0, x1, z1]] as const) {
    b.detail.box(ax, roofY, az, bx, roofY + 0.4, bz, 0xe8e4dc);
    b.glass.box(ax, roofY + 0.4, az, bx, roofY + rail, bz, 0xffffff);
    solid(out, ax, roofY, az, bx, roofY + rail, bz);
  }
  b.markings.geometry(new THREE.RingGeometry(3.6, 4.0, 40).rotateX(-Math.PI / 2), at(spec.portalX, roofY + 0.02, spec.portalZ), 0xffd23f);
  // Lift hut (door on its +Z side).
  const hx0 = spec.hutX - 2.5;
  const hx1 = spec.hutX + 2.5;
  const hz0 = spec.hutZ - 5;
  const hz1 = spec.hutZ - 0.6;
  b.detail.box(hx0, roofY, hz0, hx1, roofY + 3.2, hz1, 0xd8d4cc);
  b.metal.box(hx0 - 0.2, roofY + 3.2, hz0 - 0.2, hx1 + 0.2, roofY + 3.45, hz1 + 0.2, 0x5a626c);
  b.metal.box(spec.hutX - 1.0, roofY, hz1, spec.hutX + 1.0, roofY + 2.4, hz1 + 0.05, 0xc8ced6);
  solid(out, hx0, roofY, hz0, hx1, roofY + 3.45, hz1);
  // Antenna on the tallest one.
  if (spec.site === 0) b.metal.geometry(new THREE.CylinderGeometry(0.2, 0.5, 22, 8), at(x + 10, roofY + 11, z + 10), 0xd0d4d8);
  // Entrance: canopy, the company name above it, and the revolving door drum (its wings turn in RevolvingDoors).
  b.metal.box(x - 6, TOP + 4.2, z1, x + 6, TOP + 4.5, z1 + 4.5, 0x2a2c30);
  for (const dx of [-5.6, 5.6]) b.metal.box(x + dx - 0.12, TOP, z1 + 4.2, x + dx + 0.12, TOP + 4.2, z1 + 4.4, 0x9aa0a8);
  out.signs.push({ text: COMPANY_NAME[spec.company], x, y: TOP + 6.2, z: z1 + 0.08, rotY: 0, width: 16, background: COMPANY_COLOR[spec.company], foreground: '#ffffff' });
  out.pois({ kind: 'look', x: x - 10, y: TOP, z: z1 + 8, facing: Math.PI });
  out.pois({ kind: 'look', x: x + 10, y: TOP, z: z1 + 8, facing: Math.PI });
  for (const dx of [-14, 14]) out.props.add('city.tree', x + dx, TOP, z1 + 10, dx, 1.2);
  for (const dx of [-7, 7]) out.props.add('city.bench', x + dx, TOP, z1 + 11, 0);
}

/** The roof spec under (x, z) if that's on a portal tower's roof. */
export function onTowerRoof(x: number, y: number, z: number): PortalTowerSpec | undefined {
  return portalTowers().find((t) => Math.abs(t.x - x) < HALF && Math.abs(t.z - z) < HALF && Math.abs(y - t.roofY) < 3);
}
