/**
 * How a town looks: house colors and roofs, flat (adobe / western) or gable
 * roofs, and which tree lines its streets and yards. Set by the city
 * builder before a town is built; the house, street and park builders read
 * it, so every town has its own character.
 */
export type TownStyleId = 'city' | 'forest' | 'desert' | 'coast' | 'pine' | 'western' | 'farm';

export interface TownStyle {
  /** Wall colors for houses (null: the default mix). */
  siding: number[] | null;
  roofs: number[] | null;
  /** Flat roofs with a parapet instead of gables (desert adobe, western false fronts). */
  flatRoof: boolean;
  /** Western towns: a tall painted false front on every house. */
  falseFront: boolean;
  tree: 'city.tree' | 'city.pine' | 'city.cactus' | 'city.palm';
}

const STYLES: Record<TownStyleId, TownStyle> = {
  city: { siding: null, roofs: null, flatRoof: false, falseFront: false, tree: 'city.tree' },
  forest: { siding: [0xb5835a, 0xa86a45, 0xd8b48a, 0x8a5a3a, 0xc89a6a], roofs: [0xc8463c, 0xd87a2a, 0x8a3a2a, 0xb85a2a], flatRoof: false, falseFront: false, tree: 'city.tree' },
  desert: { siding: [0xe8c8a0, 0xd8a878, 0xf0d8b8, 0xc89868, 0xe0b890], roofs: [0xc8a070], flatRoof: true, falseFront: false, tree: 'city.cactus' },
  coast: { siding: [0xa8d8f0, 0xf8c8d8, 0xf8f0b0, 0xc8f0d8, 0xffffff], roofs: [0x3f6fa8, 0x2f8f8f, 0xf4f4f0], flatRoof: false, falseFront: false, tree: 'city.palm' },
  pine: { siding: [0x5a3a24, 0x7a4a2a, 0x8a6a4a, 0x6a4a34], roofs: [0x2f4a2f, 0x3a3f45, 0x1d2a44], flatRoof: false, falseFront: false, tree: 'city.pine' },
  western: { siding: [0xa87a50, 0x8a5a3a, 0xc8a070, 0xb08a5a], roofs: [0x6a4a34], flatRoof: true, falseFront: true, tree: 'city.cactus' },
  farm: { siding: [0xf8f8f6, 0xf4ecd8, 0xfff4e0], roofs: [0xb8322a, 0x8a2a2a, 0x5a6a3a], flatRoof: false, falseFront: false, tree: 'city.tree' },
};

let current: TownStyle = STYLES.city;

export function setTownStyle(id: TownStyleId | undefined): void {
  current = STYLES[id ?? 'city'];
}

export function townStyle(): TownStyle {
  return current;
}
