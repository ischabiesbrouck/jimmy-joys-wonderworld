import type { StringKey } from '../core/I18n';
import type { ChurchLandmarkId } from './city';

/**
 * Five real churches, built in Wonder City from their real proportions
 * (outside scaled down to fit a block, inside walkable), each with its own
 * "museum of God": real artworks (public domain or CC, from Wikimedia
 * Commons, shipped with the game in public/art/churches), four short
 * chapters of story, and a link to the real church online (behind a
 * grown-up check).
 */
export type ChurchId = ChurchLandmarkId;

/** Architecture family: decides the exterior and interior builders. */
export type ChurchStyle = 'gothic' | 'domeBasilica' | 'earlyBasilica';

/** Where an artwork hangs inside (the interior builder picks the wall). */
export type ArtSpot = 'chapel' | 'transeptN' | 'transeptS' | 'apse' | 'aisle' | 'entrance';

export interface ChurchArt {
  /** File under public/art/churches/. */
  file: string;
  title: StringKey;
  artist: string;
  year: string;
  /** "Public domain", "CC BY-SA 3.0", … */
  license: string;
  /** Who made the photo (CC files), for the plaque. */
  credit?: string;
  spot: ArtSpot;
  /** Largest side in the room (m). */
  size: number;
}

export interface ChurchLink {
  url: string;
  label: StringKey;
}

export interface ChurchDef {
  id: ChurchId;
  name: StringKey;
  /** City and country, for the guide's header. */
  place: StringKey;
  emoji: string;
  style: ChurchStyle;
  /** Real sizes (m): length, width, nave height, tallest tower or dome (to the cross). */
  real: { length: number; width: number; nave: number; tower: number };
  /** Outside: real meters → block meters. */
  scale: number;
  /** Inside: room size (m), door in the middle of the +Z wall. */
  room: { width: number; depth: number; height: number };
  /** Gothic only: which towers. */
  towers?: 'twin' | 'single' | 'north';
  /** Stone and roof colors outside. */
  stone: number;
  roof: number;
  art: ChurchArt[];
  links: ChurchLink[];
  /** The four chapters: the story, what you see, what Christians believe here, did you know. */
  story: StringKey;
  see: StringKey;
  faith: StringKey;
  fact: StringKey;
  /** Seed of the door (also picks this church when the room is built). */
  seed: number;
}

export const CHURCHES: readonly ChurchDef[] = [
  {
    id: 'stBavo', name: 'churchBavo', place: 'churchBavoPlace', emoji: '⛪', style: 'gothic', towers: 'single',
    real: { length: 105, width: 40, nave: 24, tower: 89 }, scale: 0.54, room: { width: 30, depth: 62, height: 17 },
    stone: 0xb9b09e, roof: 0x4f5862,
    art: [
      { file: 'sint-baafs/lam-gods.jpg', title: 'artLamGods', artist: 'Hubert & Jan van Eyck', year: '1432', license: 'Public domain', spot: 'chapel', size: 5.2 },
      { file: 'sint-baafs/bekering-bavo.jpg', title: 'artBavo', artist: 'Peter Paul Rubens', year: '1623–1624', license: 'Public domain', spot: 'transeptN', size: 4.6 },
    ],
    links: [
      { url: 'https://closertovaneyck.kikirpa.be/', label: 'linkBavoCloser' },
      { url: 'https://www.sintbaafskathedraal.be/', label: 'linkBavoSite' },
    ],
    story: 'chBavoStory', see: 'chBavoSee', faith: 'chBavoFaith', fact: 'chBavoFact', seed: 101,
  },
  {
    id: 'antwerp', name: 'churchAntwerp', place: 'churchAntwerpPlace', emoji: '⛪', style: 'gothic', towers: 'north',
    real: { length: 117, width: 53, nave: 28, tower: 123 }, scale: 0.49, room: { width: 36, depth: 66, height: 19 },
    stone: 0xc4bcaa, roof: 0x55606a,
    art: [
      { file: 'antwerpen/kruisoprichting.jpg', title: 'artRaising', artist: 'Peter Paul Rubens', year: '1610–1611', license: 'Public domain', spot: 'transeptN', size: 7 },
      { file: 'antwerpen/kruisafneming.jpg', title: 'artDescent', artist: 'Peter Paul Rubens', year: '1611–1614', license: 'Public domain', spot: 'transeptS', size: 7 },
    ],
    links: [{ url: 'https://www.dekathedraal.be/', label: 'linkAntwerpSite' }],
    story: 'chAntwerpStory', see: 'chAntwerpSee', faith: 'chAntwerpFaith', fact: 'chAntwerpFact', seed: 102,
  },
  {
    id: 'notreDame', name: 'churchNotreDame', place: 'churchNotreDamePlace', emoji: '⛪', style: 'gothic', towers: 'twin',
    real: { length: 128, width: 48, nave: 33, tower: 96 }, scale: 0.445, room: { width: 34, depth: 70, height: 21 },
    stone: 0xd8cfbd, roof: 0x5d6873,
    art: [
      { file: 'notre-dame/roosvenster-noord.jpg', title: 'artRose', artist: 'Notre-Dame, ±1250', year: '±1250', license: 'CC BY-SA 3.0', credit: 'Julie Anne Workman', spot: 'aisle', size: 4.2 },
    ],
    links: [{ url: 'https://friendsofnotredamedeparis.org/virtual-tour-notre-dame', label: 'linkNotreDameTour' }],
    story: 'chNotreDameStory', see: 'chNotreDameSee', faith: 'chNotreDameFaith', fact: 'chNotreDameFact', seed: 103,
  },
  {
    id: 'stPeter', name: 'churchStPeter', place: 'churchStPeterPlace', emoji: '⛪', style: 'domeBasilica',
    real: { length: 220, width: 150, nave: 46, tower: 137 }, scale: 0.22, room: { width: 40, depth: 78, height: 24 },
    stone: 0xe6dcc6, roof: 0x8a9298,
    art: [
      { file: 'sint-pieter/pieta.jpg', title: 'artPieta', artist: 'Michelangelo', year: '1498–1499', license: 'CC BY 2.0', credit: 'Sonse', spot: 'chapel', size: 3.6 },
      { file: 'sint-pieter/interieur-pannini.jpg', title: 'artPannini', artist: 'Giovanni Paolo Panini', year: '1755', license: 'Public domain', spot: 'aisle', size: 4.4 },
    ],
    links: [
      { url: 'https://virtual.basilicasanpietro.va/', label: 'linkStPeterTour' },
      { url: 'https://www.basilicasanpietro.va/en.html', label: 'linkStPeterSite' },
    ],
    story: 'chStPeterStory', see: 'chStPeterSee', faith: 'chStPeterFaith', fact: 'chStPeterFact', seed: 104,
  },
  {
    id: 'lateran', name: 'churchLateran', place: 'churchLateranPlace', emoji: '⛪', style: 'earlyBasilica',
    real: { length: 130, width: 60, nave: 30, tower: 40 }, scale: 0.44, room: { width: 34, depth: 66, height: 18 },
    stone: 0xe9e1cf, roof: 0x9a6a50,
    art: [
      { file: 'lateranen/gevel-1870.jpg', title: 'artLateranFacade', artist: 'Giacomo Brogi', year: '±1870', license: 'Public domain', spot: 'entrance', size: 3.4 },
    ],
    links: [{ url: 'https://www.vatican.va/various/basiliche/san_giovanni/vr_tour/index-en.html', label: 'linkLateranTour' }],
    story: 'chLateranStory', see: 'chLateranSee', faith: 'chLateranFaith', fact: 'chLateranFact', seed: 105,
  },
];

export function churchById(id: ChurchId): ChurchDef {
  return CHURCHES.find((c) => c.id === id) ?? (CHURCHES[0] as ChurchDef);
}

/** Which church a room seed belongs to. */
export function churchBySeed(seed: number): ChurchDef {
  return CHURCHES.find((c) => c.seed === seed) ?? (CHURCHES[0] as ChurchDef);
}

/** Folder the artworks are served from (Vite serves public/ at the base URL). */
export const CHURCH_ART_BASE = `${import.meta.env.BASE_URL}art/churches/`;
