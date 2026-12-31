import type { CarModelId } from '../../config/dealer';
import type { GameId } from '../../config/minigames';
import type { StringKey } from '../../core/I18n';
import type { NpcLook } from '../../entities/npc/NpcRenderer';

export type ScriptId = 'clock' | 'cake' | 'taxi' | 'wallet' | 'dog' | 'hiker';

export interface Spot {
  x: number;
  z: number;
  facing?: number;
}

/** Someone in a story. */
export interface Person {
  name: StringKey;
  emoji: string;
  look: NpcLook;
}

/** Things that lie or stand somewhere, or that you carry in the car. */
export type PropId = 'bell' | 'trace' | 'bronze' | 'part' | 'paw' | 'print' | 'cake' | 'wallet' | 'dog';

/** What a story can do to the world when a step begins. */
export interface Stage {
  put(id: string, spot: Spot): void;
  /** Send someone on foot. */
  walk(id: string, spot: Spot): void;
  follow(id: string, on: boolean): void;
  gone(id: string): void;
  /** Put something down (null: take it away). */
  prop(id: PropId, spot: Spot | null): void;
  has(flag: string): boolean;
  flag(flag: string, on?: boolean): void;
  say(id: string, text: string): void;
  /** Does the bell of the mountain chapel hang in its tower? */
  bell(hangs: boolean): void;
  ring(seconds: number): void;
  /** What time of day it is. */
  hour(hour: number): void;
  /** People who come to a party. */
  crowd(around: Spot | null): void;
}

export interface Pick {
  label: StringKey;
  to: string;
  /** Remembered: later steps can look at it. */
  flag?: string;
  /** Coins you get, or (negative) pay. */
  coins?: number;
  when?: (s: Stage) => boolean;
}

export interface Outcome {
  /** How well the load was looked after (0..100). */
  care: number;
  /** In time (or there was no hurry). */
  inTime: boolean;
}

interface Step {
  /** What you have to do, on the card. */
  task: StringKey;
  /** A new chapter begins here. */
  chapter?: StringKey;
  /** You can start again from here when you want another ending. */
  mark?: boolean;
  enter?: (s: Stage) => void;
}

export type StoryNode = Step & (
  /** Go to someone and talk. `now`: they come to you, it starts at once. */
  | { kind: 'talk'; who: string; text: StringKey | ((s: Stage) => StringKey); picks: readonly Pick[]; now?: boolean }
  | { kind: 'go'; spot: Spot; radius: number; emoji: string; to: string }
  | { kind: 'find'; what: PropId; spots: readonly Spot[]; to: string }
  | { kind: 'drive'; car: CarModelId; paint: number; cargo: PropId | null; emoji: string; from: Spot; spot: Spot; radius: number; seconds?: number; to: (o: Outcome) => string }
  | { kind: 'race'; only: StringKey; to: (won: boolean) => string; back: string }
  | { kind: 'game'; id: GameId; to: (stars: number) => string; back: string }
  | { kind: 'end'; id: string }
);

export interface Ending {
  id: string;
  emoji: string;
  title: StringKey;
  text: StringKey;
  coins: number;
}

export interface Script {
  id: ScriptId;
  emoji: string;
  title: StringKey;
  about: StringKey;
  /** Who asks you, and where. */
  giver: string;
  at: Spot;
  intro: StringKey;
  people: Record<string, Person>;
  first: string;
  nodes: Record<string, StoryNode>;
  endings: readonly Ending[];
}
