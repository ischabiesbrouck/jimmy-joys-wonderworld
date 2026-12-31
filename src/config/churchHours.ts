import type { StringKey } from '../core/I18n';
import type { ChurchId } from './churches';

/** Real seconds in one hour of the game's day (a day takes 30 minutes). */
export const SECONDS_PER_HOUR = 75;

/** The hours at which monks and sisters have prayed together for some fifteen centuries. */
export const PRAYERS: ReadonlyArray<{ id: string; name: StringKey; at: number }> = [
  { id: 'lauds', name: 'prayLauds', at: 7 },
  { id: 'noon', name: 'prayNoon', at: 12.5 },
  { id: 'vespers', name: 'prayVespers', at: 18.5 },
  { id: 'compline', name: 'prayCompline', at: 21 },
];
/** How long they last (hours of the game's day). */
export const PRAYER_LENGTH = 1;
export const MASS_LENGTH = 2;

/** Every church has Mass every day, each at its own hour, so there is always one to go to. */
export const MASS_AT: Readonly<Record<ChurchId, number>> = { stBavo: 8.5, stPeter: 10, antwerp: 14, notreDame: 15.5, lateran: 16 };

/** Who prays in this church: their habit, and how many brothers and sisters. */
export interface Community {
  name: StringKey;
  robe: number;
  hood: number;
  shoes: number;
  cord?: boolean;
  brothers: number;
  sisters: number;
}

export const COMMUNITIES: Readonly<Record<ChurchId, Community>> = {
  stBavo: { name: 'orderBenedictine', robe: 0x1c1b1e, hood: 0x141416, shoes: 0x1a1512, brothers: 4, sisters: 2 },
  antwerp: { name: 'orderNorbertine', robe: 0xf1ece0, hood: 0xe9e3d4, shoes: 0x2a211a, brothers: 6, sisters: 0 },
  notreDame: { name: 'orderDominican', robe: 0xf1ece0, hood: 0x1d1c20, shoes: 0x1a1512, brothers: 4, sisters: 2 },
  stPeter: { name: 'orderFranciscan', robe: 0x5a4030, hood: 0x513829, shoes: 0x6d4a30, cord: true, brothers: 6, sisters: 0 },
  lateran: { name: 'orderCistercian', robe: 0xefe9dc, hood: 0x1f1d20, shoes: 0x1a1512, brothers: 3, sisters: 3 },
};

export interface Service {
  kind: 'mass' | 'prayer';
  /** Tells one service from the next. */
  id: string;
  name: StringKey;
  start: number;
  length: number;
}

/** Everything that happens in this church in a day, in order. */
export function servicesOf(church: ChurchId): Service[] {
  const list: Service[] = PRAYERS.map((p) => ({ kind: 'prayer', id: p.id, name: p.name, start: p.at, length: PRAYER_LENGTH }));
  list.push({ kind: 'mass', id: 'mass', name: 'massTitle', start: MASS_AT[church], length: MASS_LENGTH });
  return list.sort((a, b) => a.start - b.start);
}

/** What goes on in this church at this hour, if anything. */
export function serviceAt(church: ChurchId, hour: number): Service | null {
  return servicesOf(church).find((s) => hour >= s.start && hour < s.start + s.length) ?? null;
}

/** 7.5 → "7:30". */
export function clockText(hour: number): string {
  const h = Math.floor(hour);
  return `${h}:${String(Math.round((hour - h) * 60)).padStart(2, '0')}`;
}

/** One part of a service: how everybody holds themselves, and what you hear. */
export interface Part {
  id: string;
  /** When it begins (seconds into the service). */
  at: number;
  title: StringKey;
  text: StringKey;
  posture: 'sit' | 'stand' | 'kneel';
  sound: 'organ' | 'chant' | 'voice' | 'quiet';
}

/** The Mass in twelve parts (150 seconds). */
export const MASS: readonly Part[] = [
  { id: 'entrance', at: 0, title: 'massEntrance', text: 'massEntranceText', posture: 'stand', sound: 'organ' },
  { id: 'greeting', at: 27, title: 'massGreeting', text: 'massGreetingText', posture: 'stand', sound: 'voice' },
  { id: 'readings', at: 35, title: 'massReadings', text: 'massReadingsText', posture: 'sit', sound: 'voice' },
  { id: 'gospel', at: 50, title: 'massGospel', text: 'massGospelText', posture: 'stand', sound: 'voice' },
  { id: 'homily', at: 63, title: 'massHomily', text: 'massHomilyText', posture: 'sit', sound: 'voice' },
  { id: 'gifts', at: 76, title: 'massGifts', text: 'massGiftsText', posture: 'sit', sound: 'organ' },
  { id: 'consecration', at: 87, title: 'massConsecration', text: 'massConsecrationText', posture: 'kneel', sound: 'quiet' },
  { id: 'father', at: 102, title: 'massFather', text: 'massFatherText', posture: 'stand', sound: 'voice' },
  { id: 'peace', at: 111, title: 'massPeace', text: 'massPeaceText', posture: 'stand', sound: 'quiet' },
  { id: 'communion', at: 117, title: 'massCommunion', text: 'massCommunionText', posture: 'sit', sound: 'chant' },
  { id: 'blessing', at: 136, title: 'massBlessing', text: 'massBlessingText', posture: 'stand', sound: 'voice' },
  { id: 'recession', at: 141, title: 'massRecession', text: 'massRecessionText', posture: 'stand', sound: 'organ' },
];

/** Prayer of the hours (75 seconds): the monks and sisters stand and sit in the choir. */
export const PRAYER: readonly Part[] = [
  { id: 'opening', at: 0, title: 'prayOpening', text: 'prayOpeningText', posture: 'stand', sound: 'quiet' },
  { id: 'psalms', at: 25, title: 'prayPsalms', text: 'prayPsalmsText', posture: 'sit', sound: 'chant' },
  { id: 'reading', at: 48, title: 'prayReading', text: 'prayReadingText', posture: 'sit', sound: 'voice' },
  { id: 'silence', at: 56, title: 'praySilence', text: 'praySilenceText', posture: 'kneel', sound: 'quiet' },
  { id: 'song', at: 63, title: 'praySong', text: 'praySongText', posture: 'stand', sound: 'chant' },
];

export function partAt(kind: Service['kind'], t: number): Part {
  const parts = kind === 'mass' ? MASS : PRAYER;
  let now = parts[0] as Part;
  for (const p of parts) if (t >= p.at) now = p;
  return now;
}
