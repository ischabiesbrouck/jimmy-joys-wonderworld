import type { StringKey } from '../core/I18n';
import type { OutfitId } from '../entities/Wardrobe';
import type { PoiKind } from '../world/city/Poi';

export type JobId = 'post' | 'baker' | 'garden' | 'clean';

export interface JobDef {
  id: JobId;
  emoji: string;
  title: StringKey;
  /** What you do, in one line (the advert). */
  about: StringKey;
  /** What the button does at each stop. */
  action: StringKey;
  /** The clothes you get for it, yours to keep after the first shift. */
  outfit: OutfitId;
  stops: number;
  /** Where the work is. */
  at: readonly PoiKind[];
  /** Coins for a finished shift (a little more as you get experienced). */
  pay: number;
  /** Extra for being quick (0: take your time). */
  tip: number;
}

export const JOBS: readonly JobDef[] = [
  { id: 'post', emoji: '📰', title: 'job_post', about: 'jobAbout_post', action: 'jobDo_post', outfit: 'post', stops: 5, at: ['door', 'shop', 'lobby'], pay: 15, tip: 0 },
  { id: 'baker', emoji: '🥖', title: 'job_baker', about: 'jobAbout_baker', action: 'jobDo_baker', outfit: 'baker', stops: 4, at: ['shop', 'bench', 'look', 'park', 'lobby'], pay: 14, tip: 6 },
  { id: 'garden', emoji: '🌷', title: 'job_garden', about: 'jobAbout_garden', action: 'jobDo_garden', outfit: 'garden', stops: 5, at: ['bench', 'look', 'park', 'fountain', 'door'], pay: 16, tip: 0 },
  { id: 'clean', emoji: '♻️', title: 'job_clean', about: 'jobAbout_clean', action: 'jobDo_clean', outfit: 'clean', stops: 8, at: ['bench', 'look', 'park', 'fountain', 'shop', 'busstop', 'door', 'lobby'], pay: 18, tip: 0 },
];

/** One coin more for every two shifts, up to this many. */
export const JOB_RAISE = 6;
