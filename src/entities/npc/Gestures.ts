import type { I18n } from '../../core/I18n';
import type { Random } from '../../core/Random';
import type { CrowdHost } from './CrowdHost';
import type { Pedestrian } from './Pedestrian';

/** Small things people do with their hands and body (NpcMotion has the poses). */
export type Gesture =
  | 'stretch' | 'phone' | 'text' | 'drink' | 'point' | 'tie' | 'laugh' | 'watch' | 'sneeze' | 'shade' | 'skip' | 'cheer' | 'yawn'
  // Only in street scenes and events.
  | 'juggle' | 'horn' | 'drum' | 'flag' | 'carry' | 'reach' | 'throw' | 'paint';

/** How long a gesture lasts (s), and whether you stand still for it. */
export const GESTURES: Readonly<Record<Gesture, { min: number; max: number; stands: boolean }>> = {
  stretch: { min: 2.6, max: 3.6, stands: true },
  phone: { min: 7, max: 16, stands: false },
  text: { min: 5, max: 12, stands: false },
  drink: { min: 8, max: 16, stands: false },
  point: { min: 2, max: 3, stands: true },
  tie: { min: 3.4, max: 4.6, stands: true },
  laugh: { min: 2, max: 3, stands: true },
  watch: { min: 1.6, max: 2.4, stands: false },
  sneeze: { min: 1.7, max: 1.7, stands: false },
  shade: { min: 2.4, max: 4, stands: true },
  skip: { min: 4, max: 9, stands: false },
  cheer: { min: 1.6, max: 2.4, stands: true },
  yawn: { min: 2.4, max: 2.8, stands: false },
  juggle: { min: 1e9, max: 1e9, stands: true },
  horn: { min: 1e9, max: 1e9, stands: false },
  drum: { min: 1e9, max: 1e9, stands: false },
  flag: { min: 1e9, max: 1e9, stands: false },
  carry: { min: 1e9, max: 1e9, stands: false },
  reach: { min: 1.2, max: 1.2, stands: true },
  throw: { min: 0.7, max: 0.7, stands: true },
  paint: { min: 1e9, max: 1e9, stands: true },
};

type Choice = readonly [gesture: Gesture, weight: number];
const ADULT_WALK: readonly Choice[] = [['phone', 3], ['text', 2.4], ['drink', 2.4], ['sneeze', 1], ['watch', 1.6], ['tie', 1], ['shade', 0.6]];
const CHILD_WALK: readonly Choice[] = [['skip', 5], ['tie', 1], ['sneeze', 0.8], ['point', 1.2], ['cheer', 0.8]];
const STANDING: readonly Choice[] = [['stretch', 2], ['phone', 2], ['text', 2.4], ['drink', 2], ['watch', 1.8], ['point', 1.4], ['shade', 1], ['tie', 0.8], ['sneeze', 0.8], ['yawn', 1]];
const CHILD_STANDING: readonly Choice[] = [['cheer', 2], ['point', 2.4], ['stretch', 1], ['tie', 1], ['laugh', 1.5], ['sneeze', 0.8]];
const SITTING: readonly Choice[] = [['text', 2.4], ['drink', 2.4], ['phone', 1.6], ['yawn', 1.4], ['sneeze', 0.8]];
const CHATTING: readonly Choice[] = [['laugh', 3], ['point', 1]];

function choose(list: readonly Choice[], rng: Random): Gesture {
  let roll = rng.next() * list.reduce((sum, [, w]) => sum + w, 0);
  for (const [g, w] of list) {
    roll -= w;
    if (roll <= 0) return g;
  }
  return list[0]![0];
}

/**
 * The little things that make a street look alive: phoning, texting, a sip
 * of coffee, tying a lace, stretching, a sneeze ("Bless you!"), a look at
 * the time, laughing together, children skipping along. Everybody does
 * something of their own now and then.
 */
export class CrowdGestures {
  private readonly host: CrowdHost;
  private readonly i18n: I18n;
  private readonly due = new WeakMap<Pedestrian, number>();
  private readonly later: Array<{ at: number; run: () => void }> = [];
  private time = 0;

  constructor(i18n: I18n, host: CrowdHost) {
    this.i18n = i18n;
    this.host = host;
  }

  update(dt: number): void {
    this.time += dt;
    const rng = this.host.rng;
    for (const p of this.host.people) {
      const at = this.due.get(p);
      if (at === undefined) {
        this.due.set(p, this.time + rng.range(1, 22));
        continue;
      }
      if (this.time < at) continue;
      this.due.set(p, this.time + rng.range(12, 34));
      if (p.gesture || p.appear < 1 || p.waveTimer > 0 || p.danceTimer > 0 || p.clapTimer > 0 || p.photoTimer > 0) continue;
      const kid = p.look.scale < 0.8;
      if (p.state === 'walk') this.perform(p, choose(kid ? CHILD_WALK : ADULT_WALK, rng));
      else if (p.state === 'wait' || p.state === 'look' || p.state === 'browse') this.perform(p, choose(kid ? CHILD_STANDING : STANDING, rng));
      else if (p.state === 'sit') this.perform(p, choose(SITTING, rng));
      else if (p.state === 'chat') this.perform(p, choose(CHATTING, rng));
    }
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (this.time < this.later[i]!.at) continue;
      this.later.splice(i, 1)[0]!.run();
    }
  }

  private perform(p: Pedestrian, g: Gesture): void {
    const { host, i18n } = this;
    const rng = host.rng;
    p.perform(g, rng.range(GESTURES[g].min, GESTURES[g].max));
    const soon = (after: number, run: () => void): void => {
      this.later.push({ at: this.time + after, run: () => { if (!p.gone && p.gesture === g) run(); } });
    };
    switch (g) {
      case 'sneeze':
        soon(0.75, () => {
          host.say(p, i18n.t('npcSneeze'), 1.3);
          const kind = host.people.find((q) => q !== p && q.state !== 'enter' && q.state !== 'fallen' && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 6);
          if (kind) this.later.push({ at: this.time + 1.1, run: () => { if (!kind.gone) host.say(kind, i18n.t('npcBless'), 1.6); } });
        });
        break;
      case 'phone':
        soon(1.2, () => host.say(p, rng.pick(['📞', '📞😊', i18n.t('npcOnMyWay')]), 2));
        break;
      case 'laugh':
        host.say(p, rng.pick(['😂', '😄', '🤣']), 1.8);
        if (p.group) for (const m of p.group.members) if (m !== p && rng.chance(0.6)) m.perform('laugh', 1.6);
        break;
      case 'point': {
        // At something worth seeing: the others nearby look as well.
        const a = p.heading + rng.range(-0.8, 0.8);
        const at = { x: p.pos.x + Math.sin(a) * 12, z: p.pos.z + Math.cos(a) * 12 };
        p.face = p.group ? p.face : at;
        host.say(p, rng.pick(['👀', '😮', '👉']), 1.5);
        break;
      }
      case 'watch':
        if (rng.chance(0.4)) soon(0.8, () => host.say(p, rng.pick(['⌚', '⌚😅']), 1.4));
        break;
      case 'cheer':
        host.say(p, rng.pick(['🎉', '😄', '🙌']), 1.4);
        break;
      case 'yawn':
        if (rng.chance(0.5)) host.say(p, '🥱', 1.8);
        break;
      default:
    }
  }
}
