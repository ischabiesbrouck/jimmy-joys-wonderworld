import type { StringKey } from '../core/I18n';

/**
 * Moments in the game that get a "two sides" card afterwards: what you
 * chose about a thief (police, forgive, make amends), the owner forgiving
 * after you helped them, walking past someone in trouble, calling 112, and
 * helping someone yourself.
 */
export type Situation = 'police' | 'forgive' | 'restore' | 'victimForgives' | 'selfForgive' | 'ignore' | 'called' | 'help';

/**
 * The card after a choice, yin-yang style: ☀️ one side, 🌙 the other side,
 * ☯️ together (how the two make a whole). Not one "right answer", but both
 * sides of every choice.
 */
export const CONSEQUENCES: Record<Situation, { emoji: string; title: StringKey; justice: StringKey; mercy: StringKey; together: StringKey }> = {
  police: { emoji: '🚓', title: 'csqPolice', justice: 'csqPoliceJustice', mercy: 'csqPoliceMercy', together: 'csqPoliceTogether' },
  forgive: { emoji: '🕊️', title: 'csqForgive', justice: 'csqForgiveJustice', mercy: 'csqForgiveMercy', together: 'csqForgiveTogether' },
  restore: { emoji: '🔄', title: 'csqRestore', justice: 'csqRestoreJustice', mercy: 'csqRestoreMercy', together: 'csqRestoreTogether' },
  victimForgives: { emoji: '💛', title: 'csqVictim', justice: 'csqVictimJustice', mercy: 'csqVictimMercy', together: 'csqVictimTogether' },
  selfForgive: { emoji: '💛', title: 'csqSelf', justice: 'csqSelfJustice', mercy: 'csqSelfMercy', together: 'csqSelfTogether' },
  ignore: { emoji: '🚶', title: 'csqIgnore', justice: 'csqIgnoreJustice', mercy: 'csqIgnoreMercy', together: 'csqIgnoreTogether' },
  called: { emoji: '📞', title: 'csqCalled', justice: 'csqCalledJustice', mercy: 'csqCalledMercy', together: 'csqCalledTogether' },
  help: { emoji: '🤝', title: 'csqHelp', justice: 'csqHelpJustice', mercy: 'csqHelpMercy', together: 'csqHelpTogether' },
};

/**
 * "✝️ Did you know…": a Christian / Catholic fact that fits the moment,
 * always with its source (and the year, when there is one: Bible passages
 * show "In the Bible"). `others` is a short, sourced note on how the same
 * value shows up in another tradition ("🤝 Also elsewhere"), never claiming
 * they're all the same. Only well-known, checkable texts and events.
 */
export interface FaithFact {
  id: string;
  situations: readonly Situation[];
  /** For the timeline (null: a Bible passage, shown first as "In the Bible"). */
  year: number | null;
  /** How the year is shown (e.g. "1265–1274"); defaults to `year`. */
  when?: string;
  text: StringKey;
  source: StringKey;
  others?: StringKey;
}

export const FAITH_FACTS: readonly FaithFact[] = [
  // Forgiving.
  { id: 'seventy', situations: ['forgive', 'victimForgives', 'selfForgive'], year: null, text: 'factSeventy', source: 'factSeventySrc', others: 'factSeventyOthers' },
  { id: 'ourFather', situations: ['forgive', 'victimForgives', 'selfForgive'], year: null, text: 'factOurFather', source: 'factOurFatherSrc', others: 'factOurFatherOthers' },
  { id: 'cross', situations: ['forgive'], year: null, text: 'factCross', source: 'factCrossSrc', others: 'factCrossOthers' },
  { id: 'jonah', situations: ['forgive'], year: null, text: 'factJonah', source: 'factJonahSrc', others: 'factJonahOthers' },
  { id: 'romans12', situations: ['forgive', 'help'], year: null, text: 'factRomans12', source: 'factRomans12Src', others: 'factRomans12Others' },
  { id: 'jp2', situations: ['forgive', 'police'], year: 1983, text: 'factJp2', source: 'factJp2Src' },
  // The owner forgives (after getting it back, or after you helped).
  { id: 'prodigal', situations: ['victimForgives'], year: null, text: 'factProdigal', source: 'factProdigalSrc' },
  { id: 'joseph', situations: ['victimForgives'], year: null, text: 'factJoseph', source: 'factJosephSrc', others: 'factJosephOthers' },
  { id: 'tenBoom', situations: ['victimForgives', 'selfForgive'], year: 1947, text: 'factTenBoom', source: 'factTenBoomSrc' },
  { id: 'ccc2843', situations: ['victimForgives', 'selfForgive'], year: 1992, text: 'factCcc2843', source: 'factCcc2843Src' },
  // Making it right.
  { id: 'zacchaeus', situations: ['restore'], year: null, text: 'factZacchaeus', source: 'factZacchaeusSrc', others: 'factZacchaeusOthers' },
  { id: 'reconcile', situations: ['restore'], year: null, text: 'factReconcile', source: 'factReconcileSrc', others: 'factReconcileOthers' },
  { id: 'aquinas', situations: ['restore', 'police'], year: 1265, when: '1265–1274', text: 'factAquinas', source: 'factAquinasSrc', others: 'factAquinasOthers' },
  // Police and justice.
  { id: 'catechism', situations: ['police'], year: 1992, text: 'factCatechism', source: 'factCatechismSrc', others: 'factCatechismOthers' },
  // Walking past.
  { id: 'passedBy', situations: ['ignore'], year: null, text: 'factPassedBy', source: 'factPassedBySrc', others: 'factPassedByOthers' },
  { id: 'james', situations: ['ignore'], year: null, text: 'factJames', source: 'factJamesSrc', others: 'factJamesOthers' },
  { id: 'cain', situations: ['ignore', 'called'], year: null, text: 'factCain', source: 'factCainSrc' },
  // Helping.
  { id: 'samaritan', situations: ['help', 'called'], year: null, text: 'factSamaritan', source: 'factSamaritanSrc', others: 'factSamaritanOthers' },
  { id: 'mt25', situations: ['help'], year: null, text: 'factMt25', source: 'factMt25Src', others: 'factMt25Others' },
  { id: 'daughters', situations: ['help', 'called'], year: 1633, text: 'factDaughters', source: 'factDaughtersSrc' },
  { id: 'teresa', situations: ['help'], year: 1979, text: 'factTeresa', source: 'factTeresaSrc' },
];

/** Neighbours of another faith or view you can swap texts with (resident id → tradition). */
export type Tradition = 'jewish' | 'islamic' | 'buddhist' | 'humanist';

/**
 * Two texts on the same theme: yours (from the Bible, always first) and
 * theirs. Swapping isn't a debate: "this is what's in my tradition". Each
 * swapped pair goes in the quote book in your backpack.
 */
export interface QuotePair {
  id: string;
  tradition: Tradition;
  theme: StringKey;
  mine: StringKey;
  mineSrc: StringKey;
  theirs: StringKey;
  theirsSrc: StringKey;
}

export const QUOTE_PAIRS: readonly QuotePair[] = [
  { id: 'jLove', tradition: 'jewish', theme: 'themeNeighbour', mine: 'qLev19', mineSrc: 'qLev19Src', theirs: 'qHillel', theirsSrc: 'qHillelSrc' },
  { id: 'jReconcile', tradition: 'jewish', theme: 'themeForgive', mine: 'qMt5', mineSrc: 'qMt5Src', theirs: 'qYoma', theirsSrc: 'qYomaSrc' },
  { id: 'jKindness', tradition: 'jewish', theme: 'themeHelp', mine: 'qMt25', mineSrc: 'qMt25Src', theirs: 'qAvot', theirsSrc: 'qAvotSrc' },
  { id: 'iForgive', tradition: 'islamic', theme: 'themeForgive', mine: 'qMt18', mineSrc: 'qMt18Src', theirs: 'qQ42', theirsSrc: 'qQ42Src' },
  { id: 'iHospitality', tradition: 'islamic', theme: 'themeHospitality', mine: 'qMt25', mineSrc: 'qMt25Src', theirs: 'qQ4', theirsSrc: 'qQ4Src' },
  { id: 'iForgiven', tradition: 'islamic', theme: 'themeForgiven', mine: 'qMt6', mineSrc: 'qMt6Src', theirs: 'qQ24', theirsSrc: 'qQ24Src' },
  { id: 'bHatred', tradition: 'buddhist', theme: 'themeForgive', mine: 'qRom12', mineSrc: 'qRom12Src', theirs: 'qDhp5', theirsSrc: 'qDhp5Src' },
  { id: 'bGolden', tradition: 'buddhist', theme: 'themeNeighbour', mine: 'qLk6', mineSrc: 'qLk6Src', theirs: 'qDhp130', theirsSrc: 'qDhp130Src' },
  { id: 'bKind', tradition: 'buddhist', theme: 'themeHelp', mine: 'qLk10', mineSrc: 'qLk10Src', theirs: 'qDhp223', theirsSrc: 'qDhp223Src' },
  { id: 'hDignity', tradition: 'humanist', theme: 'themeDignity', mine: 'qGen1', mineSrc: 'qGen1Src', theirs: 'qUdhr1', theirsSrc: 'qUdhr1Src' },
  { id: 'hHatred', tradition: 'humanist', theme: 'themeForgive', mine: 'qRom12', mineSrc: 'qRom12Src', theirs: 'qSpinoza', theirsSrc: 'qSpinozaSrc' },
];

/** Which neighbour you can swap texts with, and their tradition's name. */
export const FAITH_NEIGHBOURS: Readonly<Record<string, Tradition>> = { cohen: 'jewish', yilmaz: 'islamic', mei: 'buddhist', jansen: 'humanist' };
export const TRADITION_NAME: Record<Tradition, StringKey> = { jewish: 'tradJewish', islamic: 'tradIslamic', buddhist: 'tradBuddhist', humanist: 'tradHumanist' };
