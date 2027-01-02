import { looks } from '../play/Cast';
import type { Person } from './StoryTypes';

/** Everyone who has a part in a story, in the clothes you know them by. */
export const PEOPLE: Record<string, Person> = {
  lucas: { name: 'whoLucas', emoji: '⛪', look: looks({ skin: 0xe0ac69, top: 0x1d2023, bottom: 0x1d2023, hair: 0xb8b4ac, hairStyle: 0, robe: true, collar: true, glasses: true, longSleeves: true, age: 2 }) },
  greet: { name: 'whoGreet', emoji: '🧣', look: looks({ skin: 0xf1c9a5, top: 0x8a3f5c, bottom: 0x3b4a5a, hair: 0xd8d4cc, hairStyle: 7, skirt: true, longSleeves: true, age: 3, lips: true, scarf: true, accent: 0xd9a94e }) },
  mayor: { name: 'whoMayor', emoji: '🎖️', look: looks({ skin: 0x8d5524, top: 0x23506b, bottom: 0x23506b, hair: 0x1d1512, hairStyle: 1, longSleeves: true, jacket: 0x23506b, lips: true, age: 1 }) },
  mila: { name: 'whoMila', emoji: '🥐', look: looks({ skin: 0xf1c9a5, top: 0xf0eee8, bottom: 0x6d4a33, hair: 0xb8742a, hairStyle: 3, print: 7, freckles: true, accent: 0xb5431f }) },
  tim: { name: 'whoTim', emoji: '🧒', look: looks({ skin: 0xc68642, top: 0x3c7a4b, bottom: 0x3b4a5a, hair: 0x1d1512, scale: 0.68, hairStyle: 4, print: 5, accent: 0xe3a72f }) },
  noor: { name: 'raceNoor', emoji: '🏎️', look: looks({ skin: 0xc68642, top: 0x2c62a8, bottom: 0x2c62a8, hair: 0x2a1a12, hairStyle: 3, longSleeves: true, print: 2, accent: 0xf0ebdf }) },
  sam: { name: 'whoSam', emoji: '🧢', look: looks({ skin: 0xf1c9a5, top: 0xe0a72c, bottom: 0x3b4a5a, hair: 0x8a4a2c, scale: 0.8, hairStyle: 6, print: 6, accent: 0x24324f, freckles: true }) },
  bram: { name: 'whoBram', emoji: '🔨', look: looks({ skin: 0xe0ac69, top: 0x5e3f28, bottom: 0x3a3f45, hair: 0xe8e4dc, hairStyle: 5, build: 1.15, glasses: true, beard: true, age: 2, print: 3, accent: 0xb59a70 }) },
  els: { name: 'whoEls', emoji: '👮', look: looks({ skin: 0xf1c9a5, top: 0x1f3a5f, bottom: 0x1d2023, hair: 0xd8a24a, hairStyle: 2, accent: 0x1f3a5f, print: 7 }) },
  noa: { name: 'whoNoa', emoji: '👧', look: looks({ skin: 0x8d5524, top: 0xd98a9a, bottom: 0x6b4a8a, hair: 0x1d1512, hairStyle: 10, scale: 0.7, print: 4, accent: 0xf0ebdf }) },
  joris: { name: 'whoJoris', emoji: '🧳', look: looks({ skin: 0xe0ac69, top: 0xb5431f, bottom: 0x3a3f45, hair: 0x5a3825, hairStyle: 8, longSleeves: true, pack: true, stubble: 2, accent: 0x2c6e63, jacket: 0x5b6142 }) },
  aad: { name: 'whoAad', emoji: '📚', look: looks({ skin: 0xf1c9a5, top: 0x4d6b52, bottom: 0x4d4238, hair: 0x8a8580, hairStyle: 5, glasses: true, longSleeves: true, age: 3, print: 7 }) },
  karel: { name: 'whoKarel', emoji: '🥾', look: looks({ skin: 0xe0ac69, top: 0xc4342c, bottom: 0x6d5a3c, hair: 0x8a8580, hairStyle: 9, longSleeves: true, beard: true, age: 2, print: 3, accent: 0x24324f }) },
};
