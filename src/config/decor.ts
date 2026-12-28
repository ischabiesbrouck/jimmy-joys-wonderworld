import type { StringKey } from '../core/I18n';

/** Things for your own room, bought in the shops and placed at home. */
export type DecorId =
  | 'rug' | 'plant' | 'lamp' | 'beanbag' | 'aquarium' | 'bookcase' | 'bigTeddy'
  | 'posterSpace' | 'posterDino' | 'posterUnicorn' | 'fairyLights' | 'mobile';

/** Where a thing goes: on the floor, the rug spot in the middle, on a wall, or hanging from the ceiling. */
export type DecorKind = 'floor' | 'rug' | 'wall' | 'ceiling';

export interface DecorDef {
  id: DecorId;
  name: StringKey;
  emoji: string;
  kind: DecorKind;
  price: number;
}

export const DECOR: Record<DecorId, DecorDef> = {
  rug: { id: 'rug', name: 'decorRug', emoji: '🟦', kind: 'rug', price: 6 },
  plant: { id: 'plant', name: 'decorPlant', emoji: '🪴', kind: 'floor', price: 5 },
  lamp: { id: 'lamp', name: 'decorLamp', emoji: '💡', kind: 'floor', price: 6 },
  beanbag: { id: 'beanbag', name: 'decorBeanbag', emoji: '🛋️', kind: 'floor', price: 8 },
  aquarium: { id: 'aquarium', name: 'decorAquarium', emoji: '🐠', kind: 'floor', price: 12 },
  bookcase: { id: 'bookcase', name: 'decorBookcase', emoji: '📚', kind: 'floor', price: 10 },
  bigTeddy: { id: 'bigTeddy', name: 'decorBigTeddy', emoji: '🧸', kind: 'floor', price: 7 },
  posterSpace: { id: 'posterSpace', name: 'decorPosterSpace', emoji: '🚀', kind: 'wall', price: 4 },
  posterDino: { id: 'posterDino', name: 'decorPosterDino', emoji: '🦖', kind: 'wall', price: 4 },
  posterUnicorn: { id: 'posterUnicorn', name: 'decorPosterUnicorn', emoji: '🦄', kind: 'wall', price: 4 },
  fairyLights: { id: 'fairyLights', name: 'decorFairyLights', emoji: '✨', kind: 'wall', price: 5 },
  mobile: { id: 'mobile', name: 'decorMobile', emoji: '🪐', kind: 'ceiling', price: 6 },
};

/**
 * The spots in your bedroom where things can go (home-room coordinates,
 * upstairs; `rotY` is the way a wall thing faces).
 */
export interface DecorSlot {
  id: string;
  kind: DecorKind;
  x: number;
  z: number;
  rotY: number;
}

/** Upstairs floor height in the home (the bedroom is up there). */
export const HOME_UPSTAIRS = 3.6;

export const DECOR_SLOTS: readonly DecorSlot[] = [
  { id: 'rug', kind: 'rug', x: -5.6, z: 4.2, rotY: 0 },
  { id: 'f1', kind: 'floor', x: -10.2, z: 0.9, rotY: 0.7 },
  { id: 'f2', kind: 'floor', x: -2.5, z: 3.0, rotY: -1.6 },
  { id: 'f3', kind: 'floor', x: -6.6, z: 7.8, rotY: Math.PI },
  { id: 'f4', kind: 'floor', x: -3.2, z: 5.7, rotY: -2.2 },
  { id: 'w1', kind: 'wall', x: -8.6, z: 0.11, rotY: 0 },
  { id: 'w2', kind: 'wall', x: -3.6, z: 0.11, rotY: 0 },
  { id: 'w3', kind: 'wall', x: -1.61, z: 6.4, rotY: -Math.PI / 2 },
  { id: 'c1', kind: 'ceiling', x: -6, z: 4.2, rotY: 0 },
];

/** Wall colors for your room (Mum or Dad helps you paint). 0 = the plain white walls. */
export const PAINTS: ReadonlyArray<{ color: number; name: StringKey; emoji: string }> = [
  { color: 0x9fd8ff, name: 'paintSky', emoji: '🩵' },
  { color: 0xffc8e0, name: 'paintPink', emoji: '🩷' },
  { color: 0xbff0d0, name: 'paintMint', emoji: '💚' },
  { color: 0xfff0a0, name: 'paintSun', emoji: '💛' },
  { color: 0xd8c8ff, name: 'paintLavender', emoji: '💜' },
  { color: 0, name: 'paintWhite', emoji: '🤍' },
];

/** Names to pick from for a new pet. */
export const PET_NAMES: Record<'dog' | 'cat', readonly string[]> = {
  dog: ['Bello', 'Max', 'Snuf', 'Bobbie'],
  cat: ['Pluis', 'Minoes', 'Tijger', 'Sokje'],
};

/** What adopting a pet costs (coins). */
export const PET_PRICE = 25;
