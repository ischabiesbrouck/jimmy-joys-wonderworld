import type * as THREE from 'three';
import type { I18n } from '../../core/I18n';
import type { Random } from '../../core/Random';
import type { InteriorKit } from '../InteriorKit';

export type ShopKind = 'toyshop' | 'bakery' | 'icecream' | 'bookshop' | 'grocery' | 'petshop' | 'flowers' | 'sports';
export type RoomKind = 'school' | 'museum' | 'fire' | 'station' | 'terminal' | 'mall' | 'hospital' | 'police' | 'tower' | 'cabin' | 'home' | 'library' | 'church' | ShopKind;

/** Where someone inside can be and what they do there (room coordinates; facing 0 = +Z, the door side). */
export interface RoomSpot {
  x: number;
  z: number;
  facing: number;
  kind: 'sit' | 'stand' | 'look' | 'browse' | 'work';
  /** An open-floor point to walk via, so people don't cut through furniture. */
  ax?: number;
  az?: number;
  /** Who belongs here: kids (classroom desks), staff (behind counters) or anyone. */
  who?: 'kid' | 'staff' | 'any';
  /** Staff clothing for this post (top, bottom), instead of the room's uniform. */
  uniform?: [number, number];
  /** This post is a priest's: black cassock to the ankles and a white clerical collar. */
  priest?: boolean;
}

/** Where a service in church takes place (room coordinates). */
export interface Sanctuary {
  /** Middle of the altar and the height of the floor it stands on. */
  altar: { x: number; y: number; z: number; w: number };
  /** The raised floor round the altar. */
  floor: { x0: number; x1: number; z0: number; z1: number };
  /** Where someone reads aloud. */
  ambo: { x: number; z: number };
  /** Seats of the monks and sisters, facing each other; `ax`: the way in to that seat. */
  choir: Array<{ x: number; z: number; facing: number; ax: number }>;
  /** The visitors stay behind this line. */
  front: number;
  /** Where people come in. */
  door: { x: number; z: number };
}

export interface RoomContent {
  spots: RoomSpot[];
  /** How many visitors (staff come on top, one per staff spot). */
  visitors: number;
  /** Room for this many more, who only come for a service. */
  extra?: number;
  sanctuary?: Sanctuary;
  /** Share of visitors who are children. */
  kids: number;
  /** Staff clothing colors (top, bottom). */
  uniform?: [number, number];
  /** Emoji chatter for this place. */
  lines: string[];
  /** Z of the open aisle near the entrance that walkers use. */
  aisleZ: number;
  /** Seats the explorer can sit in (E), room coordinates. */
  seats?: Array<{ x: number; z: number; facing: number; y?: number }>;
  /** Little rooms with a toilet (E flushes), room coordinates (center and half size; `y`: which storey). */
  toilets?: Array<{ x: number; z: number; hx: number; hz: number; y?: number }>;
  /** Per-frame animation (the windows of a flying plane), given the flight's altitude 0..1. */
  animate?: (dt: number, altitude: number) => void;
  /** Free anything `animate` made (textures). */
  dispose?: () => void;
  /** The window panes' material (the plane's windows get a live camera view). */
  windowMaterial?: THREE.MeshStandardMaterial;
  /**
   * Things to look at closely (E): an artwork, an information stand, a
   * candle stand. Room coordinates; `id` goes out with the 'interior:exhibit' event.
   */
  exhibits?: Array<{ id: string; x: number; z: number; radius: number; prompt: string }>;
  /** Something happened at an exhibit (e.g. a candle was lit): the room reacts. */
  onExhibit?: (id: string) => void;
}

export interface RoomContext {
  kit: InteriorKit;
  i18n: I18n;
  rng: Random;
  /** The entrance's seed (which company is in a tower, …). */
  seed: number;
  /** Graphics quality (rooms with costly effects scale them). */
  quality?: 'low' | 'medium' | 'high' | 'ultra';
  /** The main camera (for effects that size themselves on screen, and reflections). */
  camera?: THREE.PerspectiveCamera;
  /** The renderer's drawing-buffer height in pixels (particle sizes). */
  viewportHeight?: number;
}

export type RoomBuilder = (ctx: RoomContext) => RoomContent;
