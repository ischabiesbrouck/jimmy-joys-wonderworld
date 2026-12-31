import { looks } from '../play/Cast';
import type { Person } from './StoryTypes';

/** Everyone who has a part in a story, in the clothes you know them by. */
export const PEOPLE: Record<string, Person> = {
  lucas: { name: 'whoLucas', emoji: '⛪', look: looks({ skin: 0xe0ac69, top: 0x1d2023, bottom: 0x1d2023, hair: 0xb8b4ac, hairStyle: 0, robe: true, collar: true, glasses: true, longSleeves: true }) },
  greet: { name: 'whoGreet', emoji: '🧣', look: looks({ skin: 0xf1c9a5, top: 0x8a3f5c, bottom: 0x3b4a5a, hair: 0xd8d4cc, hairStyle: 1, skirt: true, longSleeves: true }) },
  mayor: { name: 'whoMayor', emoji: '🎖️', look: looks({ skin: 0x8d5524, top: 0x23506b, bottom: 0x23506b, hair: 0x1d1512, hairStyle: 1, longSleeves: true }) },
  mila: { name: 'whoMila', emoji: '🥐', look: looks({ skin: 0xf1c9a5, top: 0xf0eee8, bottom: 0x6d4a33, hair: 0xb8742a, hairStyle: 3 }) },
  tim: { name: 'whoTim', emoji: '🧒', look: looks({ skin: 0xc68642, top: 0x3c7a4b, bottom: 0x3b4a5a, hair: 0x1d1512, scale: 0.68 }) },
  noor: { name: 'raceNoor', emoji: '🏎️', look: looks({ skin: 0xc68642, top: 0x2c62a8, bottom: 0x2c62a8, hair: 0x2a1a12, hairStyle: 3, longSleeves: true }) },
  sam: { name: 'whoSam', emoji: '🧢', look: looks({ skin: 0xf1c9a5, top: 0xe0a72c, bottom: 0x3b4a5a, hair: 0x8a4a2c, scale: 0.8 }) },
  bram: { name: 'whoBram', emoji: '🔨', look: looks({ skin: 0xe0ac69, top: 0x5e3f28, bottom: 0x3a3f45, hair: 0xe8e4dc, hairStyle: 0, build: 1.15, glasses: true }) },
  els: { name: 'whoEls', emoji: '👮', look: looks({ skin: 0xf1c9a5, top: 0x1f3a5f, bottom: 0x1d2023, hair: 0xd8a24a, hairStyle: 3 }) },
  noa: { name: 'whoNoa', emoji: '👧', look: looks({ skin: 0x8d5524, top: 0xd98a9a, bottom: 0x6b4a8a, hair: 0x1d1512, hairStyle: 3, scale: 0.7 }) },
  joris: { name: 'whoJoris', emoji: '🧳', look: looks({ skin: 0xe0ac69, top: 0xb5431f, bottom: 0x3a3f45, hair: 0x5a3825, hairStyle: 0, longSleeves: true }) },
  aad: { name: 'whoAad', emoji: '📚', look: looks({ skin: 0xf1c9a5, top: 0x4d6b52, bottom: 0x4d4238, hair: 0x8a8580, hairStyle: 0, glasses: true, longSleeves: true }) },
  karel: { name: 'whoKarel', emoji: '🥾', look: looks({ skin: 0xe0ac69, top: 0xc4342c, bottom: 0x6d5a3c, hair: 0x8a8580, hairStyle: 0, longSleeves: true }) },
};
