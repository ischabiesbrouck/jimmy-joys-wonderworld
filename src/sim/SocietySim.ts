import type { Beliefs, Policy } from '../config/community';
import { Random } from '../core/Random';

/** How someone who was caught is answered. */
export type Response = 'forgive' | 'restore' | 'report';

/** Below this inclination someone has changed: they stop stealing and start helping. */
export const CHANGED_BELOW = 0.12;

/**
 * What one response does to the person who was caught (their inclination to
 * steal again, 0..1). The same rule drives the robbers in the game and the
 * people in the Society Lab, so what you try out in one, you see in the other.
 *
 * - Forgiving (which goes with giving back and saying sorry) lowers the
 *   inclination as much as the world believes mercy changes hearts, plus a
 *   little through restoration; a little less each time it's the same person
 *   again and again.
 * - Making amends (apologising, giving back, helping the victim) works through
 *   mercy and through restoration.
 * - Reporting deters (deterrence) but can also make someone bitter (bitterness).
 */
export function respond(inclination: number, response: Response, beliefs: Beliefs, timesForgiven: number): number {
  let i = inclination;
  if (response === 'forgive') {
    const wearOff = 1 / (1 + timesForgiven * 0.15);
    i -= (beliefs.mercy * 0.2 + beliefs.restoration * 0.05) * wearOff;
  } else if (response === 'restore') {
    i -= beliefs.mercy * 0.08 + beliefs.restoration * 0.2;
  } else {
    i -= beliefs.deterrence * 0.2;
    i += beliefs.bitterness * 0.14;
  }
  return Math.min(1, Math.max(0, i));
}

export interface SimSettings {
  beliefs: Beliefs;
  policy: Policy;
  /** Weeks to run (52 = a year). */
  weeks?: number;
  /** People in the neighbourhood, and how many steal now and then. */
  people?: number;
  offenders?: number;
  seed?: number;
}

export interface SimResult {
  /** Per week, 0..100. */
  safety: number[];
  trust: number[];
  wellbeing: number[];
  /** Share of the offenders who changed, 0..100. */
  changed: number[];
  /** Totals over the run. */
  thefts: number;
  caught: number;
  forgiven: number;
  restored: number;
  reported: number;
  changedCount: number;
  offenders: number;
  /** The most times one and the same person was forgiven. */
  maxForgivenOne: number;
}

/**
 * A small agent-based toy model of a neighbourhood over a year: some people
 * steal now and then; the neighbours notice more often when they look out
 * for each other (community); when someone is caught, the response is drawn
 * from the policy (forgive / make amends / report) and works on that person
 * through `respond`. Thefts hurt safety and trust; being caught and
 * answered helps; making amends heals the victim; helping each other lifts
 * wellbeing and trust. Everything is deterministic for a given seed.
 *
 * It's a thinking tool, not a prediction: change the assumptions and see
 * what follows from them.
 */
export function simulate(s: SimSettings): SimResult {
  const weeks = s.weeks ?? 52;
  const nPeople = s.people ?? 200;
  const nOff = s.offenders ?? 8;
  const rng = new Random(s.seed ?? 7);
  const b = s.beliefs;
  const total = Math.max(1e-6, s.policy.forgive + s.policy.restore + s.policy.report);
  const pF = s.policy.forgive / total;
  const pR = s.policy.restore / total;
  const offenders = Array.from({ length: nOff }, () => ({ i: rng.range(0.55, 0.95), forgiven: 0, jail: 0, changed: false }));
  let safety = 60;
  let trust = 55;
  let wellbeing = 60;
  const out: SimResult = { safety: [], trust: [], wellbeing: [], changed: [], thefts: 0, caught: 0, forgiven: 0, restored: 0, reported: 0, changedCount: 0, offenders: nOff, maxForgivenOne: 0 };
  for (let w = 0; w < weeks; w++) {
    // Neighbours helping each other (more when trust is high and people look out for each other).
    const helping = nPeople * b.community * 0.05 * (0.5 + trust / 200);
    wellbeing += helping * 0.12 - 0.5;
    trust += helping * 0.05 - 0.2;
    for (const o of offenders) {
      if (o.changed) {
        // People who changed help out too.
        wellbeing += 0.25;
        trust += 0.15;
        safety += 0.2;
        continue;
      }
      if (o.jail > 0) {
        o.jail--;
        continue;
      }
      if (!rng.chance(o.i * 0.6)) continue;
      out.thefts++;
      safety -= 1.4;
      trust -= 0.7;
      wellbeing -= 0.5;
      const seen = 0.35 + b.community * 0.5;
      if (!rng.chance(seen)) {
        // Nobody noticed: it hurts more (no one helped the victim).
        safety -= 0.6;
        trust -= 0.4;
        continue;
      }
      out.caught++;
      const r = rng.next();
      const response: Response = r < pF ? 'forgive' : r < pF + pR ? 'restore' : 'report';
      o.i = respond(o.i, response, b, o.forgiven);
      if (response === 'forgive') {
        // Forgiving goes with giving it back and saying sorry (or with helping the owner):
        // nobody is left alone with it. It just changes less than making amends does.
        o.forgiven++;
        out.forgiven++;
        trust += 1.2;
        wellbeing += 0.9;
        safety += 0.3;
      } else if (response === 'restore') {
        out.restored++;
        trust += 1.6;
        wellbeing += 1.2;
        safety += 0.6;
      } else {
        out.reported++;
        o.jail = 4;
        safety += 1.8;
        trust -= 0.3;
      }
      out.maxForgivenOne = Math.max(out.maxForgivenOne, o.forgiven);
      if (o.i < CHANGED_BELOW) {
        o.changed = true;
        out.changedCount++;
        trust += 2;
        wellbeing += 1.5;
      }
    }
    // Slowly drift back toward the middle (people forget, and recover).
    safety += (60 - safety) * 0.06;
    trust += (55 - trust) * 0.04;
    wellbeing += (60 - wellbeing) * 0.04;
    safety = clamp(safety);
    trust = clamp(trust);
    wellbeing = clamp(wellbeing);
    out.safety.push(safety);
    out.trust.push(trust);
    out.wellbeing.push(wellbeing);
    out.changed.push((offenders.filter((o) => o.changed).length / nOff) * 100);
  }
  return out;
}

const clamp = (v: number): number => Math.min(100, Math.max(0, v));
