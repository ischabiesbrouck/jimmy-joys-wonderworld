/**
 * Bright, friendly, colorblind-considerate palette.
 * Gameplay-relevant colors (added in later phases) will never rely on red/green alone.
 */
export const Palette = {
  sky: 0x8fd3ff,
  skyGround: 0x6dbb5e,
  sunLight: 0xfff4d6,

  grass: 0x84d46f,
  grassAlt: 0x77c964,
  sand: 0xf4dc9c,
  sandLight: 0xffeec2,

  wood: 0xa86b3c,
  woodDark: 0x7d4b27,
  leaf: 0x3fae5a,
  leafLight: 0x6fd46a,
  pine: 0x2f8f58,
  rock: 0xa9b3c1,
  cloud: 0xffffff,
  water: 0x3aa6ee,

  /** Vegetation (Phase 2). */
  birchBark: 0xf2efe6,
  birchLeaf: 0xb5d957,
  palmTrunk: 0xc49a6c,
  palmLeaf: 0x49b85a,
  jungleLeaf: 0x1f8a3a,
  jungleLeafLight: 0x3fbf5a,
  bush: 0x4fb84f,
  stem: 0x3f9a45,
  flowerPink: 0xff7eb6,
  flowerYellow: 0xffd84d,
  flowerWhite: 0xffffff,
  fern: 0x3fa34d,
  cactus: 0x5aa55a,
  cactusFlower: 0xff6fae,
  deadBush: 0x9b7a55,
  redRock: 0xc9714a,
  snow: 0xf7fbff,
  mushroomCap: 0xe8534a,
  mushroomStem: 0xf5ecd7,
  beachGrass: 0xb9c96a,

  /** Obstacle-course blocks: distinct in hue and lightness. */
  blocks: [0xff8a5c, 0xffd166, 0x6ec6ff, 0xb28dff, 0xff7eb6, 0x4dd4ac],
  tower: 0xf7f3e8,
  towerRoof: 0x2f7de1,

  /** Avatar defaults (customization arrives in Phase 7). */
  skinTones: [0xffdbb8, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e],
  hair: 0x5a3825,
  shirt: 0x2f7de1,
  pants: 0x344a7a,
  shoes: 0xff5d5d,
  backpack: 0xffa726,
  eyes: 0x1d2a44,
} as const;
