import type { Lang } from '../core/I18n';

/**
 * Names to play together with. You pick one from this list and can't type
 * your own: so nobody shows their real name to someone else, and nobody has
 * to read something unpleasant. Only add at the end (games send the place in the list).
 */
export const PLAYER_NAMES: ReadonlyArray<{ emoji: string } & Record<Lang, string>> = [
  { emoji: '🦊', nl: 'Vrolijke Vos', en: 'Funny Fox' },
  { emoji: '🐻', nl: 'Blije Beer', en: 'Brave Bear' },
  { emoji: '🐼', nl: 'Pientere Panda', en: 'Playful Panda' },
  { emoji: '🐯', nl: 'Toffe Tijger', en: 'Tidy Tiger' },
  { emoji: '🦁', nl: 'Lieve Leeuw', en: 'Lucky Lion' },
  { emoji: '🐸', nl: 'Kwieke Kikker', en: 'Friendly Frog' },
  { emoji: '🐵', nl: 'Aardige Aap', en: 'Merry Monkey' },
  { emoji: '🐧', nl: 'Pittige Pinguïn', en: 'Perky Penguin' },
  { emoji: '🦉', nl: 'Unieke Uil', en: 'Jolly Owl' },
  { emoji: '🐢', nl: 'Slimme Schildpad', en: 'Tough Turtle' },
  { emoji: '🐬', nl: 'Dappere Dolfijn', en: 'Daring Dolphin' },
  { emoji: '🐙', nl: 'Opgewekte Octopus', en: 'Orderly Octopus' },
  { emoji: '🦄', nl: 'Echte Eenhoorn', en: 'Unusual Unicorn' },
  { emoji: '🐨', nl: 'Kalme Koala', en: 'Kind Koala' },
  { emoji: '🐰', nl: 'Handige Haas', en: 'Rapid Rabbit' },
  { emoji: '🐘', nl: 'Olijke Olifant', en: 'Eager Elephant' },
  { emoji: '🦒', nl: 'Grappige Giraf', en: 'Gentle Giraffe' },
  { emoji: '🦓', nl: 'Zonnige Zebra', en: 'Zippy Zebra' },
  { emoji: '🦔', nl: 'Eerlijke Egel', en: 'Happy Hedgehog' },
  { emoji: '🐿️', nl: 'Eigenwijze Eekhoorn', en: 'Swift Squirrel' },
  { emoji: '🦋', nl: 'Vlotte Vlinder', en: 'Bright Butterfly' },
  { emoji: '🐝', nl: 'Bezige Bij', en: 'Busy Bee' },
  { emoji: '🦘', nl: 'Kekke Kangoeroe', en: 'Cool Kangaroo' },
  { emoji: '🦦', nl: 'Ondeugende Otter', en: 'Outdoor Otter' },
];
