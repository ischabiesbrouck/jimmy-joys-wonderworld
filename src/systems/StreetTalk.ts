import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import type { Pedestrian } from '../entities/npc/Pedestrian';
import type { Player } from '../entities/Player';
import { LANDMARK_ENTRANCES } from '../interiors/Entrances';
import { type Choice, ChoicePanel } from '../ui/ChoicePanel';
import type { Atmosphere } from './Atmosphere';
import type { Jobs } from './Jobs';
import type { Pedestrians } from './Pedestrians';

const TALK_RANGE = 1.9;

/**
 * People in the street notice what the explorer does, and you can talk to
 * them. Press E next to someone: they stop, turn to you, and you can ask
 * how they are (the answer depends on the weather and the time of day), ask
 * the way to a place (they point and tell you how far), ask them to dance,
 * or say goodbye. And they react: they look up and gasp at the jetpack or
 * the glider, stare at the lightsaber, hop aside when you sprint past, step
 * back from a car going too fast, say hello when you hang around, cheer you
 * on when you swim, and someone comes over to help when you take a tumble.
 */
export class StreetTalk implements GameSystem {
  private readonly engine: Engine;
  private readonly player: Player;
  private readonly crowd: Pedestrians;
  private readonly atmosphere: Atmosphere;
  private readonly panel: ChoicePanel;
  private talking: Pedestrian | null = null;
  private readonly cooldown = new WeakMap<Pedestrian, number>();
  private readonly offs: Array<() => void>;
  private time = 0;
  /** Someone may know of a job; set by main. */
  jobs: Jobs | null = null;
  private scan = 0;
  private idleFor = 0;
  private lastX = 0;
  private lastZ = 0;
  private speed = 0;
  private shown: string | null = null;

  constructor(engine: Engine, player: Player, crowd: Pedestrians, atmosphere: Atmosphere) {
    this.engine = engine;
    this.player = player;
    this.crowd = crowd;
    this.atmosphere = atmosphere;
    this.panel = new ChoicePanel(engine.uiRoot, () => this.close());
    this.offs = [
      // After a tumble, the nearest grown-up comes over to check you're all right.
      engine.events.on('player:tumble', ({ position }) => {
        const helper = this.nearest(position.x, position.z, 14, (p) => p.look.scale > 0.8);
        if (!helper) return;
        this.crowd.release(helper);
        helper.setRoute([{ x: position.x + 1.1, z: position.z + 0.6, crossing: false }], { kind: 'look', x: position.x + 1.1, y: position.y, z: position.z + 0.6, facing: Math.atan2(-1.1, -0.6) });
        this.crowd.say(helper, this.pick(['🤕❔', '😟 OK?', '🩹?']), 2.4);
      }),
    ];
  }

  update(dt: number): void {
    const p = this.player.renderPosition;
    if (dt > 0) {
      this.time += dt;
      const moved = Math.hypot(p.x - this.lastX, p.z - this.lastZ) / dt;
      this.speed += (Math.min(moved, 60) - this.speed) * Math.min(1, dt * 6);
      this.lastX = p.x;
      this.lastZ = p.z;
      this.idleFor = this.speed < 0.3 ? this.idleFor + dt : 0;
    }
    const busy = this.player.indoors || this.player.busy;
    // An open conversation: keep the person facing you; walk away and it ends.
    if (this.talking) {
      const q = this.talking;
      q.face = { x: p.x, z: p.z };
      q.waveTimer = Math.max(q.waveTimer, 0.01);
      if (Math.hypot(q.pos.x - p.x, q.pos.z - p.z) > 3.4 || q.gone || busy) this.close();
      if (this.engine.input.snapshot.interactPressed && dt > 0 && this.panel.open) this.close();
      this.prompt(null);
      return;
    }
    if (dt <= 0) return;
    // Who's close enough to talk to?
    const near = busy || this.player.driving ? null : this.nearest(p.x, p.z, TALK_RANGE, (q) => q.state !== 'enter' && q.state !== 'fallen' && q.state !== 'play' && q.state !== 'sit');
    this.prompt(near ? this.engine.i18n.t('talkTo') : null);
    if (near && this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('talk')) this.open(near);
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.4;
      this.react();
    }
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.panel.root.remove();
  }

  // ---- reacting to the explorer -------------------------------------------------------------

  private react(): void {
    const pl = this.player;
    const p = pl.renderPosition;
    if (pl.indoors) return;
    const driving = pl.driving;
    for (const q of this.crowd.people) {
      if (q.appear < 1 || q.state === 'fallen' || q.state === 'enter' || q === this.talking) continue;
      const d = Math.hypot(q.pos.x - p.x, q.pos.z - p.z);
      if (d > 30) continue;
      const kid = q.look.scale < 0.8;
      const cool = (this.cooldown.get(q) ?? 0) > this.time;
      // Look up at someone flying overhead (head only, they keep walking).
      if ((pl.isJetFlying || pl.isGliding) && d < 28 && p.y - q.pos.y > 2) {
        q.lookAt = { x: p.x, z: p.z };
        if (!cool && Math.random() < 0.25) this.react1(q, kid ? this.pick(['🤩🚀', '😮👆', 'Wow!']) : pl.isGliding ? this.pick(['🪂😮', '👆😊']) : this.pick(['😮🚀', '👆😲']), 12, true);
        continue;
      }
      if (driving) {
        // A car going much too fast nearby: step back.
        if (Math.abs(driving.speed) > 14 && d < 9 && !cool) {
          q.startle(p.x, p.z);
          this.react1(q, this.pick(['😠', '😮!', '🐢?']), 10, false);
        }
        continue;
      }
      if (cool) continue;
      // The lightsaber: everyone stares.
      if (pl.saber.on && d < 9 && Math.random() < 0.3) {
        this.react1(q, kid ? this.pick(['⚔️🤩', '✨😍']) : this.pick(['😲✨', '😮']), 14, true);
        continue;
      }
      // Sprinting right past: hop aside.
      if (this.speed > 7.5 && d < 2.6) {
        q.startle(p.x, p.z);
        this.react1(q, this.pick(['😮💨', '🏃?', '😲']), 8, false);
        continue;
      }
      // Swimming: a cheer from the shore.
      if (pl.isSwimming && d < 20 && Math.random() < 0.15) {
        this.react1(q, this.pick(['🏊👍', '💦😄', '👏']), 20, true);
        continue;
      }
      // Hanging around next to someone: they say hello.
      if (this.idleFor > 3.5 && d < 4 && Math.random() < 0.35) {
        this.react1(q, this.pick(['👋', '👋😊', 'Hoi!', '🙂']), 25, true);
      }
    }
  }

  private react1(q: Pedestrian, text: string, cooldown: number, wave: boolean): void {
    this.cooldown.set(q, this.time + cooldown);
    this.crowd.say(q, text, 1.8);
    if (wave) {
      const p = this.player.renderPosition;
      q.face = { x: p.x, z: p.z };
      q.waveTimer = Math.max(q.waveTimer, 0.9);
    }
  }

  // ---- conversations ----------------------------------------------------------------------

  private open(q: Pedestrian): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.input.releasePointer();
    this.talking = q;
    this.crowd.release(q);
    q.state = 'wait';
    q.timer = 1e9;
    const p = this.player.renderPosition;
    q.face = { x: p.x, z: p.z };
    q.waveTimer = 1.4;
    const kid = q.look.scale < 0.8;
    this.crowd.say(q, '👋😊', 1.8);
    const hour = this.atmosphere.hour;
    const kind = this.atmosphere.weather.kind;
    const weather: StringKey | null = kind === 'rain' ? 'chatHowRain' : kind === 'snow' ? 'chatHowSnow' : kind === 'hail' ? 'chatHowHail' : null;
    const greet: StringKey = hour >= 20 || hour < 6 ? 'chatHelloNight' : hour < 11 ? 'chatHelloMorning' : 'chatHello';
    const show = (text: string): void => {
      const choices: Choice[] = [
        { label: `🙂 ${t('chatAskHow')}`, pick: () => show(t(weather ?? (kid ? this.pick<StringKey>(['chatHowKid1', 'chatHowKid2']) : this.pick<StringKey>(['chatHow1', 'chatHow2', 'chatHow3'])))) },
        { label: `🗺️ ${t('chatAskWay')}`, pick: () => this.wayChoices(show) },
        { label: `💃 ${t('chatAskDance')}`, pick: () => {
          q.waveTimer = 3;
          this.crowd.say(q, this.pick(['💃🎶', '🕺😄', '🎵😂']), 2.5);
          show(t(kid ? 'chatDanceKid' : 'chatDance'));
        } },
        ...(this.jobs && !this.jobs.working && !kid ? [{ label: `💼 ${t('chatAskJob')}`, pick: () => this.jobChoices(show) }] : []),
        { label: `👋 ${t('talkBye')}`, pick: () => this.close() },
      ];
      this.panel.show(kid ? '🧒' : this.pick(['🧑', '👩', '👨', '👵', '👴']), t(kid ? 'chatKid' : 'chatPasserby'), text, choices);
      this.engine.events.emit('npc:say', { x: q.pos.x, y: q.pos.y + 1.5 * q.look.scale, z: q.pos.z, kid, text: '💬', id: q.id });
    };
    show(t(greet));
  }

  /** "Do you know the way to…?": a list of places; they point and say which way and how far. */
  private wayChoices(show: (text: string) => void): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const q = this.talking;
    if (!q) return;
    const p = this.player.renderPosition;
    const places = [...LANDMARK_ENTRANCES]
      .filter((e, i, all) => all.findIndex((o) => o.title === e.title) === i)
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))
      .slice(0, 5);
    const choices: Choice[] = places.map((e) => ({
      label: `📍 ${t(e.title)}`,
      pick: () => {
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const dist = Math.hypot(dx, dz);
        // Which way, relative to where the explorer is facing.
        const rel = Math.atan2(dx, dz) - this.player.facing;
        const a = Math.atan2(Math.sin(rel), Math.cos(rel));
        const dir: StringKey = Math.abs(a) < 0.6 ? 'chatDirAhead' : Math.abs(a) > 2.5 ? 'chatDirBehind' : a > 0 ? 'chatDirLeft' : 'chatDirRight';
        q.face = { x: e.x, z: e.z };
        q.waveTimer = 2;
        this.crowd.say(q, dist < 120 ? '👉' : '👉🚗', 2);
        show(`${t(e.title)}: ${t(dir)}, ${dist < 1000 ? `${Math.round(dist / 10) * 10} m` : `${(dist / 1000).toFixed(1)} km`}. ${t(dist > 600 ? 'chatWayFar' : 'chatWayNear')}`);
      },
    }));
    choices.push({ label: `↩️ ${t('chatBack')}`, pick: () => show(t('chatHello')) });
    this.panel.show('🗺️', t('chatAskWay'), t('chatWayWhere'), choices);
  }

  /** "Is there any work?": they know of two jobs. */
  private jobChoices(show: (text: string) => void): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const rows = (this.jobs?.list() ?? []).sort(() => Math.random() - 0.5).slice(0, 2);
    const choices: Choice[] = rows.map(({ job, pay }) => ({
      label: `${job.emoji} ${t(job.title)} (${pay} 🪙)`,
      pick: () => {
        if (this.jobs?.start(job.id)) this.close();
        else show(t('jobNoneHere'));
      },
    }));
    choices.push({ label: `↩️ ${t('chatBack')}`, pick: () => show(t('chatHello')) });
    this.panel.show('💼', t('chatAskJob'), t('chatJobKnow'), choices);
  }

  private close(): void {
    this.panel.hide();
    const q = this.talking;
    this.talking = null;
    if (q && !q.gone) {
      q.waveTimer = 1;
      q.timer = 0.6;
    }
  }

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('talk', text, 'hand');
  }

  private nearest(x: number, z: number, range: number, ok: (p: Pedestrian) => boolean): Pedestrian | null {
    let best: Pedestrian | null = null;
    let bestD = range;
    for (const q of this.crowd.people) {
      if (q.appear < 1 || !ok(q)) continue;
      const d = Math.hypot(q.pos.x - x, q.pos.z - z);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return best;
  }

  private pick<T>(list: T[]): T {
    return list[Math.floor(Math.random() * list.length)] as T;
  }
}
