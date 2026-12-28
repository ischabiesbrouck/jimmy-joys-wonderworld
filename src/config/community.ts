import type { StringKey } from '../core/I18n';

/** The fourteen ways you can help a neighbour. */
export type TaskKind =
  | 'groceries' | 'crossing' | 'shopChoice' | 'directions' | 'lostDog' | 'heavyBox' | 'litter'
  | 'lonely' | 'flatTyre' | 'delivery' | 'comfort' | 'plants' | 'reading' | 'conflict';

/** How a task is played: walk someone somewhere, fetch something, carry something, pick things up, keep someone company, or talk it through. */
export type TaskMechanic = 'escort' | 'fetch' | 'carry' | 'collect' | 'company' | 'talk';

export interface TaskDef {
  kind: TaskKind;
  mechanic: TaskMechanic;
  emoji: string;
  /** Quest-book title, what the neighbour asks, and what they say when it's done. */
  title: StringKey;
  ask: StringKey;
  thanks: StringKey;
}

export const TASKS: Record<TaskKind, TaskDef> = {
  groceries: { kind: 'groceries', mechanic: 'escort', emoji: '🛍️', title: 'taskGroceries', ask: 'taskGroceriesAsk', thanks: 'taskGroceriesThanks' },
  crossing: { kind: 'crossing', mechanic: 'escort', emoji: '🚸', title: 'taskCrossing', ask: 'taskCrossingAsk', thanks: 'taskCrossingThanks' },
  shopChoice: { kind: 'shopChoice', mechanic: 'talk', emoji: '🎁', title: 'taskShopChoice', ask: 'taskShopChoiceAsk', thanks: 'taskShopChoiceThanks' },
  directions: { kind: 'directions', mechanic: 'escort', emoji: '🧭', title: 'taskDirections', ask: 'taskDirectionsAsk', thanks: 'taskDirectionsThanks' },
  lostDog: { kind: 'lostDog', mechanic: 'fetch', emoji: '🐕', title: 'taskLostDog', ask: 'taskLostDogAsk', thanks: 'taskLostDogThanks' },
  heavyBox: { kind: 'heavyBox', mechanic: 'carry', emoji: '📦', title: 'taskHeavyBox', ask: 'taskHeavyBoxAsk', thanks: 'taskHeavyBoxThanks' },
  litter: { kind: 'litter', mechanic: 'collect', emoji: '🧹', title: 'taskLitter', ask: 'taskLitterAsk', thanks: 'taskLitterThanks' },
  lonely: { kind: 'lonely', mechanic: 'company', emoji: '☕', title: 'taskLonely', ask: 'taskLonelyAsk', thanks: 'taskLonelyThanks' },
  flatTyre: { kind: 'flatTyre', mechanic: 'fetch', emoji: '🚲', title: 'taskFlatTyre', ask: 'taskFlatTyreAsk', thanks: 'taskFlatTyreThanks' },
  delivery: { kind: 'delivery', mechanic: 'carry', emoji: '🍲', title: 'taskDelivery', ask: 'taskDeliveryAsk', thanks: 'taskDeliveryThanks' },
  comfort: { kind: 'comfort', mechanic: 'talk', emoji: '🩹', title: 'taskComfort', ask: 'taskComfortAsk', thanks: 'taskComfortThanks' },
  plants: { kind: 'plants', mechanic: 'collect', emoji: '🪴', title: 'taskPlants', ask: 'taskPlantsAsk', thanks: 'taskPlantsThanks' },
  reading: { kind: 'reading', mechanic: 'talk', emoji: '✉️', title: 'taskReading', ask: 'taskReadingAsk', thanks: 'taskReadingThanks' },
  conflict: { kind: 'conflict', mechanic: 'talk', emoji: '🤝', title: 'taskConflict', ask: 'taskConflictAsk', thanks: 'taskConflictThanks' },
};

/** Where a neighbour spends the day (besides home). */
export type DaySpot = 'park' | 'shops' | 'plaza';

/** A point of view on forgiveness that a neighbour shares when you ask (see PERSPECTIVES). */
export type PerspectiveId = 'christian' | 'jewish' | 'islamic' | 'buddhist' | 'humanist' | 'lawful' | 'restorative';

export interface ResidentDef {
  id: string;
  name: string;
  emoji: string;
  age: 'elder' | 'adult' | 'kid';
  /** Clothing colors (top, bottom). */
  colors: [number, number];
  day: DaySpot;
  tasks: TaskKind[];
  /** A line about their life (who they are, what they love). */
  life: StringKey;
  /** What they think about forgiving, if you ask (undefined: "I don't know, what do you think?"). */
  view?: PerspectiveId;
}

/** The twelve neighbours of Wonder City: each has a home, a day out and things they could use a hand with. */
export const RESIDENTS: readonly ResidentDef[] = [
  { id: 'truus', name: 'Oma Truus', emoji: '👵', age: 'elder', colors: [0xb07bff, 0x4a4a6a], day: 'shops', tasks: ['groceries', 'crossing'], life: 'lifeTruus' },
  { id: 'henk', name: 'Opa Henk', emoji: '👴', age: 'elder', colors: [0x3f6fa8, 0x3a3f45], day: 'park', tasks: ['flatTyre', 'reading'], life: 'lifeHenk' },
  { id: 'jansen', name: 'Meneer Jansen', emoji: '🧓', age: 'elder', colors: [0x8a5a36, 0x2e3a5a], day: 'park', tasks: ['lonely'], life: 'lifeJansen', view: 'humanist' },
  { id: 'yilmaz', name: 'Mevrouw Yilmaz', emoji: '👩', age: 'adult', colors: [0x2f8f5b, 0x3a3f45], day: 'shops', tasks: ['heavyBox'], life: 'lifeYilmaz', view: 'islamic' },
  { id: 'ahmed', name: 'Ahmed', emoji: '🧔', age: 'adult', colors: [0xd8322a, 0x2e3a5a], day: 'shops', tasks: ['shopChoice'], life: 'lifeAhmed' },
  { id: 'lisa', name: 'Lisa', emoji: '👧', age: 'kid', colors: [0xff7eb6, 0x3fa7ff], day: 'park', tasks: ['lostDog'], life: 'lifeLisa' },
  { id: 'mei', name: 'Mei', emoji: '👩', age: 'adult', colors: [0xffd23f, 0x5a4a8a], day: 'plaza', tasks: ['directions'], life: 'lifeMei', view: 'buddhist' },
  { id: 'bas', name: 'Bas', emoji: '👨', age: 'adult', colors: [0x3fa7ff, 0x5a3a22], day: 'park', tasks: ['conflict'], life: 'lifeBas', view: 'lawful' },
  { id: 'kees', name: 'Kees', emoji: '👨', age: 'adult', colors: [0xff9f43, 0x2a2c30], day: 'park', tasks: [], life: 'lifeKees', view: 'restorative' },
  { id: 'noah', name: 'Noah', emoji: '👦', age: 'kid', colors: [0x6ccf5f, 0x2e3a5a], day: 'park', tasks: ['comfort', 'litter'], life: 'lifeNoah' },
  { id: 'maria', name: 'Zuster Maria', emoji: '👩', age: 'adult', colors: [0x2a3a5a, 0x2a3a5a], day: 'plaza', tasks: ['delivery'], life: 'lifeMaria', view: 'christian' },
  { id: 'cohen', name: 'Meneer Cohen', emoji: '👴', age: 'elder', colors: [0x5a6a7a, 0x2a2c30], day: 'plaza', tasks: ['plants'], life: 'lifeCohen', view: 'jewish' },
];

/** Who the soup goes to (the delivery task), and who argues with whom. */
export const DELIVERY_TO = 'jansen';
export const CONFLICT_WITH = 'kees';

/**
 * The people who sometimes rob someone in town. Each one has a reason (you
 * hear it if you ask), and the game remembers every time you met them:
 * how often they robbed, were forgiven, reported or made it right, and
 * whether they've changed.
 */
export interface RobberDef {
  id: string;
  name: string;
  /** Why they do it (asked "why?"). */
  story: StringKey;
  /** How strongly they're drawn to it at first (0..1). */
  inclination: number;
}

export const ROBBERS: readonly RobberDef[] = [
  { id: 'sjors', name: 'Sjors', story: 'robberStorySjors', inclination: 0.8 },
  { id: 'kiki', name: 'Kiki', story: 'robberStoryKiki', inclination: 0.7 },
  { id: 'dex', name: 'Dex', story: 'robberStoryDex', inclination: 0.9 },
  { id: 'robin', name: 'Robin', story: 'robberStoryRobin', inclination: 0.75 },
];

/** Forgiving the same person this many times gets a special message (7, 77 — "seventy-seven times" — and 100). */
export const FORGIVE_MILESTONES = [7, 77, 100] as const;

/**
 * What the world assumes about people (the Society Lab's "beliefs"): how
 * much forgiving changes someone, how much consequences deter, how much
 * making amends heals, whether punishment makes people bitter, and how
 * much neighbours look out for each other.
 */
export interface Beliefs {
  /** Forgiveness changes hearts (0..1). */
  mercy: number;
  /** Consequences deter (0..1). */
  deterrence: number;
  /** Making amends heals victim and offender (0..1). */
  restoration: number;
  /** Punishment breeds resentment (0..1). */
  bitterness: number;
  /** Neighbours look out for each other and help (0..1). */
  community: number;
}

/** How you respond when someone is caught (shares of forgive / make amends / police; they need not add up). */
export interface Policy {
  forgive: number;
  restore: number;
  report: number;
}

export interface Perspective {
  id: PerspectiveId | 'balanced' | 'alwaysForgive' | 'alwaysPunish';
  emoji: string;
  name: StringKey;
  /** A short, respectful summary (and where it comes from). */
  text: StringKey;
  source: StringKey;
  beliefs: Beliefs;
  policy: Policy;
}

/**
 * Presets for the Society Lab. Each is a simplified *accent* of a tradition
 * or view, for playing with, not the whole of it: every tradition here also
 * values the other elements. The numbers are game assumptions, not facts.
 */
export const PERSPECTIVES: readonly Perspective[] = [
  { id: 'balanced', emoji: '⚖️', name: 'perspBalanced', text: 'perspBalancedText', source: 'perspBalancedSource', beliefs: { mercy: 0.5, deterrence: 0.4, restoration: 0.6, bitterness: 0.2, community: 0.5 }, policy: { forgive: 0.34, restore: 0.33, report: 0.33 } },
  { id: 'christian', emoji: '✝️', name: 'perspChristian', text: 'perspChristianText', source: 'perspChristianSource', beliefs: { mercy: 0.7, deterrence: 0.3, restoration: 0.85, bitterness: 0.25, community: 0.65 }, policy: { forgive: 0.45, restore: 0.4, report: 0.15 } },
  { id: 'jewish', emoji: '✡️', name: 'perspJewish', text: 'perspJewishText', source: 'perspJewishSource', beliefs: { mercy: 0.5, deterrence: 0.4, restoration: 0.8, bitterness: 0.2, community: 0.6 }, policy: { forgive: 0.2, restore: 0.6, report: 0.2 } },
  { id: 'islamic', emoji: '☪️', name: 'perspIslamic', text: 'perspIslamicText', source: 'perspIslamicSource', beliefs: { mercy: 0.55, deterrence: 0.45, restoration: 0.6, bitterness: 0.2, community: 0.6 }, policy: { forgive: 0.35, restore: 0.35, report: 0.3 } },
  { id: 'buddhist', emoji: '☸️', name: 'perspBuddhist', text: 'perspBuddhistText', source: 'perspBuddhistSource', beliefs: { mercy: 0.6, deterrence: 0.3, restoration: 0.6, bitterness: 0.35, community: 0.6 }, policy: { forgive: 0.4, restore: 0.4, report: 0.2 } },
  { id: 'humanist', emoji: '🧡', name: 'perspHumanist', text: 'perspHumanistText', source: 'perspHumanistSource', beliefs: { mercy: 0.45, deterrence: 0.35, restoration: 0.8, bitterness: 0.3, community: 0.6 }, policy: { forgive: 0.2, restore: 0.6, report: 0.2 } },
  { id: 'lawful', emoji: '🏛️', name: 'perspLawful', text: 'perspLawfulText', source: 'perspLawfulSource', beliefs: { mercy: 0.3, deterrence: 0.6, restoration: 0.4, bitterness: 0.2, community: 0.4 }, policy: { forgive: 0.05, restore: 0.15, report: 0.8 } },
  { id: 'restorative', emoji: '🔄', name: 'perspRestorative', text: 'perspRestorativeText', source: 'perspRestorativeSource', beliefs: { mercy: 0.5, deterrence: 0.35, restoration: 0.85, bitterness: 0.25, community: 0.6 }, policy: { forgive: 0.15, restore: 0.75, report: 0.1 } },
  { id: 'alwaysForgive', emoji: '🕊️', name: 'perspAlwaysForgive', text: 'perspAlwaysForgiveText', source: 'perspTestSource', beliefs: { mercy: 0.5, deterrence: 0.4, restoration: 0.6, bitterness: 0.2, community: 0.5 }, policy: { forgive: 1, restore: 0, report: 0 } },
  { id: 'alwaysPunish', emoji: '🚓', name: 'perspAlwaysPunish', text: 'perspAlwaysPunishText', source: 'perspTestSource', beliefs: { mercy: 0.5, deterrence: 0.4, restoration: 0.6, bitterness: 0.2, community: 0.5 }, policy: { forgive: 0, restore: 0, report: 1 } },
];

export const DEFAULT_BELIEFS: Beliefs = { mercy: 0.5, deterrence: 0.4, restoration: 0.6, bitterness: 0.2, community: 0.5 };
