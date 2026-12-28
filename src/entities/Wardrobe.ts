import type { FigureId } from './AvatarFigures';

/** What hangs in the wardrobe. `own` is what the figure always wore; work clothes come with a job. */
export const OUTFITS = ['own', 'sport', 'rain', 'winter', 'sunday', 'summer', 'post', 'baker', 'garden', 'clean'] as const;
export type OutfitId = (typeof OUTFITS)[number];
export const WORK_OUTFITS = ['post', 'baker', 'garden', 'clean'] as const satisfies readonly OutfitId[];

export const isOutfitId = (v: unknown): v is OutfitId => (OUTFITS as readonly unknown[]).includes(v);
export const isWorkOutfit = (id: OutfitId): boolean => (WORK_OUTFITS as readonly OutfitId[]).includes(id);

/** Patterns that are drawn on the cloth. */
export type Print = 'stripes' | 'nordic' | 'football' | 'check' | 'flowers' | 'dots' | 'reflective';

export interface Dress {
  shirt: { color: number; ink?: number; print?: Print; knit?: boolean; sleeves: 'short' | 'long' | 'none'; collar?: number; plainSleeves?: boolean };
  /** `short`: to above the knee; `bare`: legs under a dress. */
  legs: { color: number; cut: 'long' | 'short' | 'bare'; denim?: boolean };
  /** Socks up to the calf. */
  socks?: number;
  shoes: { color: number; kind: 'sneaker' | 'boot' | 'sandal' | 'smart' };
  /** Worn over the shirt, closed at the front: a raincoat, a work jacket, a dress. */
  coat?: { color: number; ink?: number; print?: Print; hem: number; flare: number; buttons?: number; shiny?: boolean; hood?: boolean; belt?: number };
  /** Open at the front, with lapels. */
  blazer?: { color: number; lapel: number };
  apron?: number;
  dungarees?: boolean;
  scarf?: { color: number; end: number };
  bow?: number;
  hat?: { kind: 'beanie' | 'cap' | 'straw' | 'rain' | 'baker'; color: number; trim: number };
  gloves?: number;
  /** The backpack, or a bag over the shoulder. */
  bag?: { kind: 'pack' | 'post'; color: number; flap: number };
}

const JEANS = 0x3d5475;

export const WARDROBE: Record<Exclude<OutfitId, 'own'>, Record<FigureId, Dress>> = {
  sport: {
    explorer: { shirt: { color: 0xe8762c, ink: 0xffffff, print: 'football', sleeves: 'short', collar: 0x1f2f4a, plainSleeves: true }, legs: { color: 0xf4f2ec, cut: 'short' }, socks: 0xe8762c, shoes: { color: 0x22262c, kind: 'sneaker' } },
    joy: { shirt: { color: 0xe8762c, ink: 0xffffff, print: 'football', sleeves: 'short', collar: 0x1f2f4a, plainSleeves: true }, legs: { color: 0x1f2f4a, cut: 'short' }, socks: 0xe8762c, shoes: { color: 0xf0ece2, kind: 'sneaker' } },
  },
  rain: {
    explorer: { shirt: { color: 0xf2bd1d, sleeves: 'long' }, coat: { color: 0xf2bd1d, hem: -0.21, flare: 0.05, buttons: 0x2b3a55, shiny: true, hood: true }, legs: { color: 0x2f4058, cut: 'long' }, shoes: { color: 0x2f6b4c, kind: 'boot' }, hat: { kind: 'rain', color: 0xf2bd1d, trim: 0x2b3a55 } },
    joy: { shirt: { color: 0x3f7f9c, sleeves: 'long' }, coat: { color: 0x3f7f9c, ink: 0xf3efe4, print: 'dots', hem: -0.21, flare: 0.06, buttons: 0xf3efe4, shiny: true, hood: true }, legs: { color: 0x3a3f52, cut: 'long' }, shoes: { color: 0xb8433c, kind: 'boot' }, hat: { kind: 'rain', color: 0x3f7f9c, trim: 0xf3efe4 } },
  },
  winter: {
    explorer: { shirt: { color: 0xa83232, ink: 0xf4efe3, print: 'nordic', knit: true, sleeves: 'long' }, legs: { color: 0x4a4237, cut: 'long' }, shoes: { color: 0x7a5233, kind: 'boot' }, scarf: { color: 0x2f4a6b, end: 0xf4efe3 }, hat: { kind: 'beanie', color: 0x2f4a6b, trim: 0xf4efe3 }, gloves: 0x2f4a6b, bag: { kind: 'pack', color: 0x7a5233, flap: 0x4f3521 } },
    joy: { shirt: { color: 0x2f6a68, ink: 0xf4efe3, print: 'nordic', knit: true, sleeves: 'long' }, legs: { color: 0x3a3a4d, cut: 'long' }, shoes: { color: 0x8a5a3c, kind: 'boot' }, scarf: { color: 0xc9693f, end: 0xf4efe3 }, hat: { kind: 'beanie', color: 0xc9693f, trim: 0xf4efe3 }, gloves: 0xc9693f, bag: { kind: 'pack', color: 0x9a6a78, flap: 0x5a3a2c } },
  },
  sunday: {
    explorer: { shirt: { color: 0xf6f4ee, sleeves: 'long', collar: 0xf6f4ee }, blazer: { color: 0x27395a, lapel: 0x1e2d49 }, legs: { color: 0xb9a27c, cut: 'long' }, shoes: { color: 0x5a3722, kind: 'smart' }, bow: 0x96303a },
    joy: { shirt: { color: 0x7c2f46, ink: 0xf2d9b8, print: 'flowers', sleeves: 'short' }, coat: { color: 0x7c2f46, ink: 0xf2d9b8, print: 'flowers', hem: -0.29, flare: 0.085, belt: 0x4a1b2a }, legs: { color: 0xf0bd94, cut: 'bare' }, shoes: { color: 0x3d1f29, kind: 'smart' } },
  },
  summer: {
    explorer: { shirt: { color: 0xf5f1e6, ink: 0x2c4a6e, print: 'stripes', sleeves: 'short' }, legs: { color: 0xc06a45, cut: 'short' }, shoes: { color: 0x8a5a36, kind: 'sandal' }, hat: { kind: 'straw', color: 0xdcbf84, trim: 0x2c4a6e } },
    joy: { shirt: { color: 0xf4d04e, ink: 0xffffff, print: 'flowers', sleeves: 'none' }, coat: { color: 0xf4d04e, ink: 0xffffff, print: 'flowers', hem: -0.25, flare: 0.09, belt: 0xffffff }, legs: { color: 0xf0bd94, cut: 'bare' }, shoes: { color: 0xa9744a, kind: 'sandal' }, hat: { kind: 'straw', color: 0xe6cf9b, trim: 0xb8433c } },
  },
  post: {
    explorer: { shirt: { color: 0x24406b, sleeves: 'long', collar: 0xe27a2b }, coat: { color: 0x24406b, ink: 0xe27a2b, print: 'reflective', hem: -0.07, flare: 0.012, buttons: 0xd5dade }, legs: { color: 0x2a2f38, cut: 'long' }, shoes: { color: 0x2a2c30, kind: 'sneaker' }, hat: { kind: 'cap', color: 0x24406b, trim: 0xe27a2b }, bag: { kind: 'post', color: 0xe27a2b, flap: 0xb85c1b } },
    joy: { shirt: { color: 0x24406b, sleeves: 'long', collar: 0xe27a2b }, coat: { color: 0x24406b, ink: 0xe27a2b, print: 'reflective', hem: -0.07, flare: 0.012, buttons: 0xd5dade }, legs: { color: 0x2a2f38, cut: 'long' }, shoes: { color: 0xe9e4d8, kind: 'sneaker' }, hat: { kind: 'cap', color: 0x24406b, trim: 0xe27a2b }, bag: { kind: 'post', color: 0xe27a2b, flap: 0xb85c1b } },
  },
  baker: {
    explorer: { shirt: { color: 0xf4f1e8, sleeves: 'long', collar: 0xf4f1e8 }, apron: 0x8f3a34, legs: { color: 0x4b5262, cut: 'long' }, shoes: { color: 0xf1ece0, kind: 'sneaker' }, hat: { kind: 'baker', color: 0xfbfaf5, trim: 0xf0ece2 } },
    joy: { shirt: { color: 0xf4f1e8, sleeves: 'long', collar: 0xf4f1e8 }, apron: 0x4d7a6a, legs: { color: 0x434063, cut: 'long' }, shoes: { color: 0xa3536f, kind: 'sneaker' }, hat: { kind: 'baker', color: 0xfbfaf5, trim: 0xf0ece2 } },
  },
  garden: {
    explorer: { shirt: { color: 0xc65a3c, ink: 0xf0e3cf, print: 'check', sleeves: 'long', collar: 0xc65a3c }, dungarees: true, legs: { color: 0x4d6a42, cut: 'long', denim: true }, shoes: { color: 0x39503a, kind: 'boot' }, hat: { kind: 'straw', color: 0xd2b273, trim: 0x4d6a42 } },
    joy: { shirt: { color: 0xe9c46a, ink: 0xfff6e2, print: 'check', sleeves: 'long', collar: 0xe9c46a }, dungarees: true, legs: { color: JEANS, cut: 'long', denim: true }, shoes: { color: 0x8c4a5a, kind: 'boot' }, hat: { kind: 'straw', color: 0xdcc28a, trim: 0xb8433c } },
  },
  clean: {
    explorer: { shirt: { color: 0xef7d21, sleeves: 'long' }, coat: { color: 0xef7d21, ink: 0xe9edf0, print: 'reflective', hem: -0.09, flare: 0.015, buttons: 0x4a4f56 }, legs: { color: 0x4a4f56, cut: 'long' }, shoes: { color: 0x2f2a26, kind: 'boot' }, hat: { kind: 'cap', color: 0x3f7a4a, trim: 0xef7d21 }, gloves: 0x3f7a4a },
    joy: { shirt: { color: 0xef7d21, sleeves: 'long' }, coat: { color: 0xef7d21, ink: 0xe9edf0, print: 'reflective', hem: -0.09, flare: 0.015, buttons: 0x4a4f56 }, legs: { color: 0x3d4250, cut: 'long' }, shoes: { color: 0x2f2a26, kind: 'boot' }, hat: { kind: 'cap', color: 0x3f7a4a, trim: 0xef7d21 }, gloves: 0x3f7a4a },
  },
};
