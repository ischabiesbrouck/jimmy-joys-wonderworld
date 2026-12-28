import { CHURCHES } from '../config/churches';
import { CITY, LANDMARK_BLOCKS } from '../config/city';
import { churchDoor } from '../world/city/Churches';
import { AIRPORT } from '../config/sites';
import type { StringKey } from '../core/I18n';
import type { IconName } from '../ui/icons';
import type { Poi } from '../world/city/Poi';
import { homeDoor } from '../world/city/HomeHouse';
import { LIBRARY_DOOR } from '../world/city/Landmarks';
import { COMPANY_NAME, companyOf, portalTowers } from '../world/city/PortalTower';
import { HOSPITAL_LAYOUT, POLICE_LAYOUT } from '../world/city/ServiceBuildings';
import type { RoomKind } from './rooms/RoomTypes';

/** A door the explorer can go through. */
export interface Entrance {
  key: string;
  room: RoomKind;
  title: StringKey;
  icon: IconName;
  /** Trigger point (feet) and reach. */
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Where the explorer steps back out (feet position) and which way they face. */
  exitX: number;
  exitY: number;
  exitZ: number;
  exitFacing: number;
  /** Seeds the room's contents (so a shop is the same shop every visit). */
  seed: number;
  /** Portal towers: the roof deck the lift can take you to (feet position by the lift hut, facing). */
  roof?: { x: number; y: number; z: number; facing: number };
}

const G = CITY.groundY;
const TOP = G + CITY.curbHeight;
const IN = CITY.pitch / 2 - CITY.roadWidth / 2 - CITY.sidewalk;

function block(id: keyof typeof LANDMARK_BLOCKS): { x: number; z: number } {
  const [i, j] = LANDMARK_BLOCKS[id];
  return { x: i * CITY.pitch, z: j * CITY.pitch };
}

function landmarkEntrances(): Entrance[] {
  const museum = block('museum');
  const school = block('school');
  const fire = block('fireStation');
  const station = block('trainStation');
  const library = block('library');
  const list: Entrance[] = [
    // Museum: up the portico steps, between the middle columns.
    { key: 'museum', room: 'museum', title: 'signMuseum', icon: 'museum', x: museum.x, y: TOP + 1.4, z: museum.z + 8 + 2, radius: 3.6, exitX: museum.x, exitY: TOP, exitZ: museum.z + 8 + 9, exitFacing: 0, seed: 11 },
    // School: the door under the sign on the front wing.
    { key: 'school', room: 'school', title: 'signSchool', icon: 'school', x: school.x + 4, y: G, z: school.z - IN + 16 + 1.2, radius: 3, exitX: school.x + 4, exitY: G, exitZ: school.z - IN + 16 + 3.5, exitFacing: 0, seed: 12 },
    // Fire station: the middle garage door.
    { key: 'fire', room: 'fire', title: 'signFire', icon: 'fire', x: fire.x - 16 + 2 + 8.5 + 3, y: TOP, z: fire.z + 10 + 1.2, radius: 3.4, exitX: fire.x - 16 + 13.5, exitY: TOP, exitZ: fire.z + 10 + 4, exitFacing: 0, seed: 13 },
    // Train station: the east doors facing the street.
    { key: 'station', room: 'station', title: 'signStation', icon: 'train', x: station.x + 26 + 1.2, y: TOP, z: station.z, radius: 3.4, exitX: station.x + 26 + 4, exitY: TOP, exitZ: station.z, exitFacing: Math.PI / 2, seed: 14 },
    // Library: the glass front door under the sign.
    { key: 'library', room: 'library', title: 'signLibrary', icon: 'book', x: library.x + LIBRARY_DOOR.dx, y: TOP, z: library.z + LIBRARY_DOOR.dz + 1.2, radius: 3, exitX: library.x + LIBRARY_DOOR.dx, exitY: TOP, exitZ: library.z + LIBRARY_DOOR.dz + 3.6, exitFacing: 0, seed: 19 },
  ];
  // Hospital (main entrance) and police station (front door).
  const hospital = block('hospital');
  const police = block('policeStation');
  const front = (b: { x: number; z: number }, dx: number, dz: number): { x: number; z: number } => ({ x: b.x + dx, z: b.z + dz });
  const h = front(hospital, HOSPITAL_LAYOUT.door.dx, HOSPITAL_LAYOUT.door.dz);
  const p = front(police, POLICE_LAYOUT.door.dx, POLICE_LAYOUT.door.dz);
  list.push(
    { key: 'hospital', room: 'hospital', title: 'signHospital', icon: 'help', x: h.x, y: TOP, z: h.z, radius: 3.2, exitX: h.x, exitY: TOP, exitZ: h.z + 3, exitFacing: 0, seed: 17 },
    { key: 'police', room: 'police', title: 'signPolice', icon: 'door', x: p.x, y: TOP, z: p.z, radius: 3, exitX: p.x, exitY: TOP, exitZ: p.z + 3, exitFacing: 0, seed: 18 },
  );
  // Airport terminal: the four landside doors.
  const cx = (AIRPORT.terminal.x0 + AIRPORT.terminal.x1) / 2;
  for (const dx of [-60, -20, 20, 60]) {
    list.push({ key: `terminal${dx}`, room: 'terminal', title: 'signAirport', icon: 'plane', x: cx + dx, y: G, z: AIRPORT.terminal.z0 - 2, radius: 3, exitX: cx + dx, exitY: G, exitZ: AIRPORT.terminal.z0 - 5, exitFacing: Math.PI, seed: 15 });
  }
  // The shopping mall next to the terminal.
  const m = AIRPORT.mall;
  const mx = (m.x0 + m.x1) / 2;
  list.push({ key: 'mall', room: 'mall', title: 'signMall', icon: 'shop', x: mx, y: G, z: m.z0 - 1.5, radius: 3.2, exitX: mx, exitY: G, exitZ: m.z0 - 5.5, exitFacing: Math.PI, seed: 16 });
  // The five real churches: in through the middle portal.
  for (const c of CHURCHES) {
    const at = block(c.id);
    const door = churchDoor(c.id);
    list.push({
      key: `church:${c.id}`, room: 'church', title: c.name, icon: 'door',
      x: at.x + door.dx, y: door.y, z: at.z + door.dz + 1.2, radius: 3.4,
      exitX: at.x + door.dx, exitY: TOP, exitZ: at.z + door.dz + 4, exitFacing: 0, seed: c.seed,
    });
  }
  // Home sweet home.
  const home = homeDoor();
  list.push({ key: 'home', room: 'home', title: 'homeTitle', icon: 'door', x: home.x, y: TOP, z: home.z, radius: 2.4, exitX: home.x, exitY: TOP, exitZ: home.outZ, exitFacing: 0, seed: 7 });
  // The portal tower in every town: in through the revolving door, up to the roof by lift.
  for (const t of portalTowers()) {
    list.push({
      key: `portalTower${t.site}`, room: 'tower', title: COMPANY_NAME[t.company], icon: 'door',
      x: t.doorX, y: TOP, z: t.doorZ - 0.6, radius: 3, exitX: t.doorX, exitY: TOP, exitZ: t.doorZ + 1.4, exitFacing: 0, seed: t.seed,
      roof: { x: t.hutX, y: t.roofY, z: t.hutZ + 0.8, facing: 0 },
    });
  }
  return list;
}

export const LANDMARK_ENTRANCES: readonly Entrance[] = landmarkEntrances();

const SHOPS: ReadonlyArray<{ room: RoomKind; title: StringKey }> = [
  { room: 'toyshop', title: 'shopToys' },
  { room: 'bakery', title: 'shopBakery' },
  { room: 'icecream', title: 'shopIceCream' },
  { room: 'bookshop', title: 'shopBooks' },
  { room: 'grocery', title: 'shopGrocery' },
  { room: 'petshop', title: 'shopPets' },
  { room: 'flowers', title: 'shopFlowers' },
  { room: 'sports', title: 'shopSports' },
];

/** An office tower's lobby door (a 'lobby' POI downtown): a company with a huge lobby inside. */
export function towerEntrance(poi: Poi): Entrance {
  const seed = (Math.imul(Math.round(poi.x * 10), 83492791) ^ Math.imul(Math.round(poi.z * 10), 2971215073)) >>> 0;
  return {
    key: `tower:${Math.round(poi.x)},${Math.round(poi.z)}`, room: 'tower', title: COMPANY_NAME[companyOf(seed)], icon: 'door',
    x: poi.x, y: poi.y, z: poi.z, radius: 2,
    exitX: poi.x - Math.sin(poi.facing) * 1.6, exitY: poi.y, exitZ: poi.z - Math.cos(poi.facing) * 1.6, exitFacing: poi.facing + Math.PI, seed,
  };
}

/** Every shop front (a 'shop' POI) is a door into one of five kinds of shop. */
export function shopEntrance(poi: Poi): Entrance {
  const seed = (Math.imul(Math.round(poi.x * 10), 73856093) ^ Math.imul(Math.round(poi.z * 10), 19349663)) >>> 0;
  const shop = SHOPS[seed % SHOPS.length] ?? SHOPS[0]!;
  return {
    key: `shop:${Math.round(poi.x)},${Math.round(poi.z)}`, room: shop.room, title: shop.title, icon: 'shop',
    x: poi.x, y: poi.y, z: poi.z, radius: 1.6,
    exitX: poi.x - Math.sin(poi.facing) * 1.4, exitY: poi.y, exitZ: poi.z - Math.cos(poi.facing) * 1.4, exitFacing: poi.facing + Math.PI, seed,
  };
}
