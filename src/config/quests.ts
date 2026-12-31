import type { StringKey } from '../core/I18n';
import { TASKS, type TaskKind } from './community';

export type QuestId =
  | 'towns3' | 'towns7' | 'teddy' | 'eggs' | 'coaster' | 'allRides' | 'book' | 'gift' | 'thief'
  | 'help' | 'portal' | 'fly' | 'dance' | 'pet' | 'decor' | 'save' | 'car' | 'fp'
  | 'job' | 'allJobs'
  | 'story' | 'storyEnds' | 'missions' | 'gameStars' | 'racer' | 'tidy'
  | 'hero' | 'heroRescue' | 'tricks' | 'churches' | 'mass' | 'street'
  | `task_${TaskKind}` | 'forgive' | 'restore' | 'changed' | 'society80' | 'neighbours';

export interface QuestDef {
  id: QuestId;
  /** The sticker you earn. */
  sticker: string;
  title: StringKey;
  /** How many times / how much (progress counts up to this). */
  goal: number;
  /** Coins when it's done. */
  reward: number;
}

/** The quest book (📒 in the phone), in the order shown. */
export const QUESTS: readonly QuestDef[] = [
  // Helping the neighbours (each of the fourteen tasks), and what you do when someone does wrong.
  ...Object.values(TASKS).map((t): QuestDef => ({ id: `task_${t.kind}`, sticker: t.emoji, title: t.title, goal: 1, reward: 5 })),
  { id: 'neighbours', sticker: '🏘️', title: 'questNeighbours', goal: 12, reward: 25 },
  { id: 'forgive', sticker: '🕊️', title: 'questForgive', goal: 1, reward: 5 },
  { id: 'restore', sticker: '🔄', title: 'questRestore', goal: 1, reward: 10 },
  { id: 'changed', sticker: '🌱', title: 'questChanged', goal: 1, reward: 20 },
  { id: 'society80', sticker: '🎉', title: 'questSociety80', goal: 80, reward: 30 },
  { id: 'story', sticker: '🔔', title: 'questStory', goal: 1, reward: 20 },
  { id: 'storyEnds', sticker: '📖', title: 'questStoryEnds', goal: 5, reward: 40 },
  { id: 'missions', sticker: '🧭', title: 'questMissions', goal: 5, reward: 25 },
  { id: 'gameStars', sticker: '⭐', title: 'questGameStars', goal: 15, reward: 25 },
  { id: 'racer', sticker: '🏁', title: 'questRacer', goal: 1, reward: 10 },
  { id: 'tidy', sticker: '🚦', title: 'questTidy', goal: 100, reward: 10 },
  { id: 'churches', sticker: '⛪', title: 'questChurches', goal: 5, reward: 25 },
  { id: 'street', sticker: '🧡', title: 'questStreet', goal: 3, reward: 15 },
  { id: 'mass', sticker: '🕯️', title: 'questMass', goal: 1, reward: 10 },
  { id: 'job', sticker: '💼', title: 'questJob', goal: 1, reward: 5 },
  { id: 'allJobs', sticker: '🏅', title: 'questAllJobs', goal: 4, reward: 25 },
  { id: 'teddy', sticker: '🧸', title: 'questTeddy', goal: 1, reward: 15 },
  { id: 'eggs', sticker: '🥚', title: 'questEggs', goal: 5, reward: 25 },
  { id: 'hero', sticker: '🕸️', title: 'questHero', goal: 1, reward: 10 },
  { id: 'heroRescue', sticker: '🦸', title: 'questHeroRescue', goal: 3, reward: 20 },
  { id: 'tricks', sticker: '🤸', title: 'questTricks', goal: 1000, reward: 15 },
  { id: 'towns3', sticker: '🏘️', title: 'questTowns3', goal: 3, reward: 10 },
  { id: 'towns7', sticker: '🗺️', title: 'questTowns7', goal: 7, reward: 30 },
  { id: 'coaster', sticker: '🎢', title: 'questCoaster', goal: 1, reward: 5 },
  { id: 'allRides', sticker: '🎡', title: 'questAllRides', goal: 6, reward: 15 },
  { id: 'pet', sticker: '🐶', title: 'questPet', goal: 1, reward: 10 },
  { id: 'decor', sticker: '🛋️', title: 'questDecor', goal: 3, reward: 10 },
  { id: 'book', sticker: '📚', title: 'questBook', goal: 1, reward: 5 },
  { id: 'gift', sticker: '🎁', title: 'questGift', goal: 1, reward: 5 },
  { id: 'dance', sticker: '💃', title: 'questDance', goal: 1, reward: 5 },
  { id: 'thief', sticker: '🦹', title: 'questThief', goal: 1, reward: 10 },
  { id: 'help', sticker: '🚑', title: 'questHelp', goal: 1, reward: 10 },
  { id: 'portal', sticker: '🌀', title: 'questPortal', goal: 1, reward: 10 },
  { id: 'fly', sticker: '✈️', title: 'questFly', goal: 1, reward: 10 },
  { id: 'car', sticker: '🚗', title: 'questCar', goal: 1, reward: 10 },
  { id: 'save', sticker: '🏦', title: 'questSave', goal: 100, reward: 15 },
  { id: 'fp', sticker: '👀', title: 'questFp', goal: 1, reward: 3 },
];

/** The five golden eggs hidden in the fun park (feet positions). */
export const GOLDEN_EGGS: ReadonlyArray<{ x: number; z: number }> = [
  { x: -795, z: 713 },
  { x: -824, z: 791 },
  { x: -645, z: 651 },
  { x: -765, z: 770 },
  { x: -818, z: 602 },
];
