import type { I18n, StringKey } from '../../core/I18n';
import { dampFactor } from '../../core/MathUtils';
import type { Random } from '../../core/Random';
import type { Player } from '../Player';
import { CHAT_LINES, NIGHT_LINES, RAIN_LINES, SNOW_LINES } from './CrowdPlanner';
import type { ChatGroup, Pedestrian } from './Pedestrian';
import type { SpeechBubbles } from './SpeechBubbles';

/** What comes down outside, as far as small talk goes. */
export type SkyTalk = 'dry' | 'rain' | 'snow';

const CHAT_RANGE = 2.4;
const MAX_GROUP = 4;

/**
 * The friendly part of town life: people who meet stop for a chat (and
 * others may join the group), and passers-by wave and say hello to the
 * explorer — or compliment their ride.
 */
export class CrowdSocial {
  private readonly i18n: I18n;
  private readonly bubbles: SpeechBubbles;
  private readonly rng: Random;
  private readonly groups: ChatGroup[] = [];
  private scan = 0;

  constructor(i18n: I18n, bubbles: SpeechBubbles, rng: Random) {
    this.i18n = i18n;
    this.bubbles = bubbles;
    this.rng = rng;
  }

  get groupCount(): number {
    return this.groups.length;
  }

  forget(p: Pedestrian): void {
    p.leaveGroup();
  }

  update(dt: number, people: readonly Pedestrian[], player: Player, hour: number, sky: SkyTalk, done: (p: Pedestrian) => void): void {
    const night = hour >= 20.5 || hour < 5;
    this.updateGroups(dt, night, sky, done);
    this.scan -= dt;
    if (this.scan > 0) return;
    this.scan = 0.4;
    this.formGroups(people);
    this.greet(people, player, night, sky !== 'dry');
  }

  private free(p: Pedestrian): boolean {
    return (p.state === 'walk' || p.state === 'wait' || p.state === 'look' || p.state === 'browse') &&
      !p.group && p.chatCooldown <= 0 && p.appear >= 1 && p.waveTimer <= 0 && !p.busy;
  }

  private formGroups(people: readonly Pedestrian[]): void {
    const free = people.filter((p) => this.free(p));
    for (const p of free) {
      if (p.group) continue;
      // Join a nearby chat first.
      const g = this.groups.find((g) => g.members.length < MAX_GROUP && Math.hypot(g.x - p.pos.x, g.z - p.pos.z) < CHAT_RANGE + 0.6);
      if (g) {
        if (this.rng.chance(0.2)) this.join(g, p);
        continue;
      }
      for (const q of free) {
        if (q === p || q.group) continue;
        if (Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) > CHAT_RANGE) continue;
        const idle = p.state !== 'walk' || q.state !== 'walk';
        if (!this.rng.chance(idle ? 0.3 : 0.1)) continue;
        const group: ChatGroup = {
          members: [],
          x: (p.pos.x + q.pos.x) / 2,
          z: (p.pos.z + q.pos.z) / 2,
          timer: this.rng.range(7, 15),
          nextLine: 0.4,
          speaker: this.rng.int(0, 1),
        };
        this.groups.push(group);
        this.join(group, p);
        this.join(group, q);
        break;
      }
    }
  }

  private join(g: ChatGroup, p: Pedestrian): void {
    g.members.push(p);
    p.group = g;
    p.state = 'chat';
    p.face = { x: g.x, z: g.z };
  }

  private updateGroups(dt: number, night: boolean, sky: SkyTalk, done: (p: Pedestrian) => void): void {
    for (let i = this.groups.length - 1; i >= 0; i--) {
      const g = this.groups[i] as ChatGroup;
      g.members = g.members.filter((m) => !m.gone && m.group === g);
      g.timer -= dt;
      if (g.members.length < 2 || g.timer <= 0) {
        // Say goodbye and carry on.
        for (const m of g.members) {
          m.group = null;
          m.face = null;
          m.chatCooldown = this.rng.range(25, 50);
          if (this.rng.chance(0.5)) this.bubbles.say(m.id, '👋', 1.5);
          done(m);
        }
        this.groups.splice(i, 1);
        continue;
      }
      g.nextLine -= dt;
      if (g.nextLine <= 0) {
        g.speaker = (g.speaker + 1 + this.rng.int(0, g.members.length - 2)) % g.members.length;
        const lines = night && this.rng.chance(0.5) ? NIGHT_LINES : sky !== 'dry' && this.rng.chance(0.5) ? (sky === 'snow' ? SNOW_LINES : RAIN_LINES) : CHAT_LINES;
        const speaker = g.members[g.speaker];
        if (speaker) this.bubbles.say(speaker.id, this.rng.pick(lines), 2.1);
        g.nextLine = this.rng.range(2.2, 3);
      }
      // Stand in a little circle, facing the middle.
      const n = g.members.length;
      const radius = n > 2 ? 0.8 : 0.6;
      const k = dampFactor(3, dt);
      const first = g.members[0] as Pedestrian;
      const base = Math.atan2(first.pos.x - g.x, first.pos.z - g.z);
      g.members.forEach((m, idx) => {
        const a = base + (idx / n) * Math.PI * 2;
        m.pos.x += (g.x + Math.sin(a) * radius - m.pos.x) * k;
        m.pos.z += (g.z + Math.cos(a) * radius - m.pos.z) * k;
      });
    }
  }

  private greet(people: readonly Pedestrian[], player: Player, night: boolean, raining: boolean): void {
    const at = player.renderPosition;
    const driving = player.driving !== null;
    for (const p of people) {
      if (p.waveCooldown > 0 || p.state === 'enter' || p.state === 'chat' || p.appear < 1) continue;
      const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
      if (Math.abs(p.pos.y - at.y) > 4) continue;
      const close = driving ? d < 10 : d < 5.5;
      if (!close) continue;
      p.waveCooldown = this.rng.range(35, 60);
      if (!this.rng.chance(driving ? 0.35 : 0.6)) continue;
      p.waveTimer = 2.4;
      p.face = { x: at.x, z: at.z };
      let key: StringKey;
      if (driving) key = 'npcCoolRide';
      else if (night) key = this.rng.chance(0.6) ? 'npcGoodNight' : 'npcHi';
      else key = this.rng.pick<StringKey>(raining ? ['npcHi', 'npcHello'] : ['npcHi', 'npcHello', 'npcNiceDay']);
      this.bubbles.say(p.id, `👋 ${this.i18n.t(key)}`, 2.4);
    }
  }
}
