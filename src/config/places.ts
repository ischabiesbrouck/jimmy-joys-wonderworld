import type { StringKey } from '../core/I18n';
import type { IconName } from '../ui/icons';
import { ALPS, VILLAGE } from './alps';
import { CHURCHES } from './churches';
import { CIRCUIT } from './circuit';
import { CITY, LANDMARK_BLOCKS } from './city';
import { AIRPORT, SITES, THEMEPARK } from './sites';

/** A named place on the world map: discovered by visiting, then reachable by travel. */
export interface Place {
  id: string;
  name: StringKey;
  icon: IconName;
  /** Where travel drops you (feet on the ground; y is looked up on arrival). */
  x: number;
  z: number;
  /** Walking within this distance discovers the place. */
  radius: number;
  kind: 'town' | 'landmark' | 'nature' | 'home';
  /** Drawn inside the map marker. */
  emoji?: string;
}

const lm = (id: keyof typeof LANDMARK_BLOCKS): [number, number] => {
  const [i, j] = LANDMARK_BLOCKS[id];
  return [i * CITY.pitch, j * CITY.pitch];
};

const TOWN_EMOJI: Record<string, string> = { wonder: '🏙️', maple: '🍁', dune: '🐪', seaside: '🏖️', pinewood: '🌲', cactus: '🌵', meadow: '🐄' };

/** Arrival on a block's sidewalk ring (every town has a green in the middle)… */
const RING = 32.5;
/** …offset along the sidewalk, clear of the street trees (at 0 and ±26 m) and lamp posts (±17 m). */
const ALONG = 8;

export const PLACES: readonly Place[] = [
  ...SITES.map((s): Place => ({
    id: s.id, name: s.name, icon: 'pin', x: s.id === 'wonder' ? 0 : s.x + ALONG, z: s.id === 'wonder' ? 13 : s.z + RING, radius: Math.min(200, s.radius * 0.6), kind: 'town',
    emoji: TOWN_EMOJI[s.id] ?? '🏘️',
  })),
  // Home: always on the map (you know where you live!).
  { id: 'home', name: 'homeTitle', icon: 'home', x: lm('home')[0] + 4, z: lm('home')[1] + RING, radius: 30, kind: 'home', emoji: '🏠' },
  { id: 'museum', name: 'signMuseum', icon: 'museum', x: lm('museum')[0] + ALONG, z: lm('museum')[1] + RING, radius: 45, kind: 'landmark', emoji: '🏛️' },
  { id: 'school', name: 'signSchool', icon: 'school', x: lm('school')[0] + 4, z: lm('school')[1] - 10, radius: 45, kind: 'landmark', emoji: '🏫' },
  { id: 'fire', name: 'signFire', icon: 'fire', x: lm('fireStation')[0] - ALONG, z: lm('fireStation')[1] + RING, radius: 45, kind: 'landmark', emoji: '🚒' },
  { id: 'station', name: 'signStation', icon: 'train', x: lm('trainStation')[0] + RING, z: lm('trainStation')[1] + ALONG, radius: 45, kind: 'landmark', emoji: '🚉' },
  { id: 'zoo', name: 'placeZoo', icon: 'pin', x: lm('zoo')[0] + ALONG, z: lm('zoo')[1] + RING, radius: 45, kind: 'landmark', emoji: '🦒' },
  { id: 'hospital', name: 'signHospital', icon: 'help', x: lm('hospital')[0] + ALONG, z: lm('hospital')[1] + RING, radius: 45, kind: 'landmark', emoji: '🏥' },
  { id: 'police', name: 'signPolice', icon: 'door', x: lm('policeStation')[0] + ALONG, z: lm('policeStation')[1] + RING, radius: 45, kind: 'landmark', emoji: '🚓' },
  { id: 'library', name: 'signLibrary', icon: 'book', x: lm('library')[0] + ALONG, z: lm('library')[1] + RING, radius: 45, kind: 'landmark', emoji: '📚' },
  ...CHURCHES.map((c): Place => ({ id: `church:${c.id}`, name: c.name, icon: 'pin', x: lm(c.id)[0] + ALONG, z: lm(c.id)[1] + RING, radius: 45, kind: 'landmark', emoji: c.emoji })),
  { id: 'recycling', name: 'placeRecycling', icon: 'pin', x: lm('wasteCenter')[0] + ALONG, z: lm('wasteCenter')[1] + RING, radius: 45, kind: 'landmark', emoji: '♻️' },
  { id: 'themepark', name: 'placeThemePark', icon: 'coaster', x: THEMEPARK.gate.x + 8, z: THEMEPARK.gate.z, radius: 90, kind: 'landmark', emoji: '🎢' },
  { id: 'circuit', name: 'placeCircuit', icon: 'car', x: CIRCUIT.desk.x - 6, z: CIRCUIT.desk.z + 5, radius: 130, kind: 'landmark', emoji: '🏁' },
  { id: 'harbor', name: 'placeHarbor', icon: 'pin', x: 480, z: 0, radius: 55, kind: 'landmark', emoji: '⚓' },
  { id: 'airport', name: 'placeAirport', icon: 'plane', x: (AIRPORT.terminal.x0 + AIRPORT.terminal.x1) / 2, z: AIRPORT.terminal.z0 - 8, radius: 120, kind: 'landmark', emoji: '✈️' },
  { id: 'lighthouse', name: 'placeLighthouse', icon: 'pin', x: 2390, z: -1188, radius: 60, kind: 'nature', emoji: '🗼' },
  { id: 'alps', name: 'placeAlps', icon: 'pin', x: VILLAGE.square.x + 6, z: VILLAGE.square.z + 6, radius: 75, kind: 'nature', emoji: '🏔️' },
  { id: 'viewpoint', name: 'placeViewpoint', icon: 'look', x: ALPS.viewpoint.x + 4, z: ALPS.viewpoint.z + 4, radius: 30, kind: 'nature', emoji: '🔭' },
  { id: 'summit', name: 'placeSummit', icon: 'pin', x: ALPS.summit.x, z: ALPS.summit.z + 5, radius: 28, kind: 'nature', emoji: '🗻' },
  { id: 'peak', name: 'placeMountains', icon: 'pin', x: -480, z: -1640, radius: 90, kind: 'nature', emoji: '⛰️' },
];
