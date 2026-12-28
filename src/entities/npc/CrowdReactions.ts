import type { EventBus, Vec3Like } from '../../core/EventBus';
import { communityLevels } from '../../systems/CommunityLevels';
import type { CrowdHost } from './CrowdHost';
import type { Pedestrian } from './Pedestrian';

interface Later {
  p: Pedestrian;
  at: number;
  text: string;
}

/**
 * How people react to the explorer: they wave back when you wave, hop
 * aside with a surprised face when you bump into them, fall over like in a
 * cartoon (and get back up with a thumbs-up) when your vehicle bumps them,
 * and gasp, then giggle, when you tumble into a car yourself.
 */
export class CrowdReactions {
  private readonly host: CrowdHost;
  private readonly events: EventBus;
  private readonly later: Later[] = [];
  private readonly offs: Array<() => void>;
  private time = 0;
  private scan = 0;

  constructor(events: EventBus, host: CrowdHost, isDriving: () => boolean) {
    this.host = host;
    this.events = events;
    this.offs = [
      events.on('player:wave', ({ position }) => this.waveBack(position)),
      events.on('player:dance', ({ position }) => this.danceAlong(position)),
      events.on('hero:fly', ({ position, speed }) => this.lookUpAtHero(position, speed)),
      events.on('player:bumpPerson', ({ position }) => this.bumped(position)),
      events.on('player:tumble', ({ position }) => this.sawTumble(position)),
      events.on('vehicle:bump', ({ x, y, z }) => {
        if (isDriving()) this.knocked({ x, y, z });
      }),
    ];
  }

  update(dt: number): void {
    this.time += dt;
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.4;
      this.greetPassers();
    }
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i] as Later;
      if (this.time < l.at) continue;
      if (!l.p.gone) this.host.say(l.p, l.text, 1.8);
      this.later.splice(i, 1);
    }
  }

  dispose(): void {
    this.offs.forEach((off) => off());
  }

  private near(at: Vec3Like, radius: number): Pedestrian[] {
    return this.host.people.filter((p) => p.appear >= 1 && !p.gone && Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < radius && Math.abs(p.pos.y - at.y) < 3);
  }

  private nearest(at: Vec3Like, radius: number): Pedestrian | null {
    let best: Pedestrian | null = null;
    let bestD = radius;
    for (const p of this.near(at, radius)) {
      const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /** The explorer gives someone a present: the nearest person lights up. False if nobody is close. */
  receive(at: Vec3Like, emoji: string): boolean {
    const p = this.nearest(at, 3.5);
    if (!p || p.state === 'fallen' || p.state === 'enter') return false;
    p.face = { x: at.x, z: at.z };
    p.waveTimer = 2.2;
    p.waveCooldown = 15;
    this.host.say(p, `${emoji} 😍`, 2);
    this.events.emit('npc:gift', { x: p.pos.x, y: p.pos.y + 1.6 * p.look.scale, z: p.pos.z });
    this.later.push({ p, at: this.time + 2.2, text: this.host.rng.pick(['❤️', '🙏 ❤️', '😊']) });
    return true;
  }

  private waveBack(at: Vec3Like): void {
    const rng = this.host.rng;
    for (const p of this.near(at, 15)) {
      if (p.state === 'enter' || p.state === 'fallen' || p.state === 'play' || !rng.chance(0.8)) continue;
      p.face = { x: at.x, z: at.z };
      p.waveTimer = rng.range(1.6, 2.4);
      p.waveCooldown = 20;
      if (rng.chance(0.5)) this.host.say(p, rng.pick(['👋', '👋😄', '🙋']), 1.8);
    }
  }

  /**
   * Neighbours passing on the sidewalk: now and then two people walking
   * towards each other stop for a second, turn, wave and say hello (kids
   * high-five, grown-ups nod and smile).
   */
  private greetPassers(): void {
    const rng = this.host.rng;
    const walkers = this.host.people.filter((p) => p.state === 'walk' && p.appear >= 1 && !p.gone && p.waveCooldown <= 0 && p.danceTimer <= 0);
    for (let i = 0; i < walkers.length; i++) {
      const p = walkers[i] as Pedestrian;
      for (let j = i + 1; j < walkers.length; j++) {
        const q = walkers[j] as Pedestrian;
        if (q.waveCooldown > 0 || p.group || q.group) continue;
        const dx = q.pos.x - p.pos.x;
        const dz = q.pos.z - p.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 2.6 || d < 0.6) continue;
        // Only people coming towards each other (not two walking in the same direction).
        if (Math.cos(p.heading - q.heading) > -0.3) continue;
        p.waveCooldown = q.waveCooldown = rng.range(25, 45);
        // A close neighbourhood greets more (a weak one hardly at all).
        if (!rng.chance(0.08 + communityLevels.society * 0.34)) continue;
        for (const [a, b] of [[p, q], [q, p]] as const) {
          a.face = { x: b.pos.x, z: b.pos.z };
          a.waveTimer = rng.range(0.9, 1.4);
        }
        const kids = p.look.scale < 0.8 && q.look.scale < 0.8;
        this.host.say(p, kids ? rng.pick(['✋😄', '🙌']) : rng.pick(['👋', '👋🙂', '🙂', '😊👋']), 1.4);
        this.later.push({ p: q, at: this.time + 0.6, text: kids ? '🙌😆' : rng.pick(['👋', '😊', '🙂👍']) });
        break;
      }
    }
  }

  /**
   * The web hero swings by overhead: people stop, look up and follow them
   * with their eyes; some gasp "Ooooh!", clap or point, kids wave and jump,
   * a few take a photo.
   */
  private lookUpAtHero(at: Vec3Like, speed: number): void {
    const rng = this.host.rng;
    const near = this.host.people.filter((p) => p.appear >= 1 && !p.gone && Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < 24 && at.y - p.pos.y > 1.5);
    for (const p of near) {
      if (p.state === 'enter' || p.state === 'fallen' || p.state === 'sit' || p.state === 'play') continue;
      // Everyone nearby looks up (and keeps watching while you're around).
      p.lookUpTimer = 2.5;
      p.face = { x: at.x, z: at.z };
      if (p.heroCooldown > 0) continue;
      p.heroCooldown = rng.range(8, 16);
      const r = rng.next();
      if (r < 0.35) {
        this.host.say(p, rng.pick(speed > 18 ? ['Ooooh!', 'Wow!!', '😱🤩', 'Ooooh! 👏'] : ['Ooooh!', 'Wow!', '😮', '🤩', '👀✨']), 1.8);
        if (p.look.scale < 0.8) p.waveTimer = 1.6;
      } else if (r < 0.5) {
        p.photoTimer = 2.2;
        this.later.push({ p, at: this.time + 0.8, text: '📸✨' });
      } else if (r < 0.65) {
        p.waveTimer = 1.4;
        this.later.push({ p, at: this.time + 0.4, text: rng.pick(['👏👏', '🙌', '👋😄']) });
      }
    }
  }

  /** A dance party! Most people nearby join in (kids always), a few just clap and cheer. */
  private danceAlong(at: Vec3Like): void {
    const rng = this.host.rng;
    for (const p of this.near(at, 14)) {
      if (p.state === 'enter' || p.state === 'fallen' || p.state === 'sit' || p.state === 'play') continue;
      p.face = { x: at.x, z: at.z };
      if (p.look.scale < 0.8 || rng.chance(0.65)) {
        p.danceTimer = rng.range(6, 9);
        this.later.push({ p, at: this.time + rng.range(0.2, 1.2), text: rng.pick(['💃', '🕺', '🎶', '🎵 😄', '🥳']) });
      } else {
        p.waveTimer = 1.6;
        this.later.push({ p, at: this.time + rng.range(0.2, 1), text: rng.pick(['👏', '👏😄', '🎉']) });
      }
    }
  }

  private bumped(at: Vec3Like): void {
    const p = this.nearest(at, 1.8);
    if (!p || p.state === 'fallen') return;
    p.startle(at.x, at.z);
    p.waveTimer = 1.2;
    this.host.say(p, this.host.rng.pick(['😮', '😲', '😮 Oops!', '🙃']), 1.5);
  }

  private knocked(at: Vec3Like): void {
    const p = this.nearest(at, 3.4);
    if (!p || p.state === 'fallen') return;
    this.host.release(p);
    p.knockOver(at.x, at.z);
    this.host.say(p, '😵‍💫', 1.8);
    this.later.push({ p, at: this.time + 2.4, text: this.host.rng.pick(['👍', '😅 👍', '🙂']) });
  }

  private sawTumble(at: Vec3Like): void {
    const rng = this.host.rng;
    for (const p of this.near(at, 12)) {
      if (p.state === 'fallen' || !rng.chance(0.7)) continue;
      p.face = { x: at.x, z: at.z };
      p.waveTimer = 0.05;
      this.host.say(p, '😮', 1.2);
      this.later.push({ p, at: this.time + 1.4 + rng.range(0, 0.6), text: p.look.scale < 0.8 ? '😂' : rng.pick(['😅', '👍', '🤕❔']) });
    }
  }
}
