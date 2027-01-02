import * as THREE from 'three';
import { CITY, LANDMARK_BLOCKS } from '../config/city';
import {
  type Beliefs, CONFLICT_WITH, DEFAULT_BELIEFS, DELIVERY_TO, FORGIVE_MILESTONES, PERSPECTIVES, type Policy,
  RESIDENTS, type ResidentDef, ROBBERS, TASKS, type TaskKind,
} from '../config/community';
import { CONSEQUENCES, FAITH_FACTS, FAITH_NEIGHBOURS, type FaithFact, QUOTE_PAIRS, type QuotePair, type Situation, TRADITION_NAME } from '../config/faithFacts';
import type { Engine, GameSystem } from '../core/Engine';
import { clamp, dampAngle } from '../core/MathUtils';
import { Random } from '../core/Random';
import type { SaveProvider } from '../core/SaveSystem';
import type { StringKey } from '../core/I18n';
import { NpcRenderer, type NpcLook } from '../entities/npc/NpcRenderer';
import { type CrowdContext, type Hazard, Pedestrian } from '../entities/npc/Pedestrian';
import { walkY } from '../entities/npc/SidewalkNav';
import { SpeechBubbles } from '../entities/npc/SpeechBubbles';
import type { Player } from '../entities/Player';
import { LANDMARK_ENTRANCES } from '../interiors/Entrances';
import { CHANGED_BELOW, respond } from '../sim/SocietySim';
import { type Choice, ChoicePanel } from '../ui/ChoicePanel';
import { CommunityPanel } from '../ui/CommunityPanel';
import { el, sideNotices } from '../ui/dom';
import { icon } from '../ui/icons';
import { InsightCard } from '../ui/InsightCard';
import type { MapGoal } from '../ui/map/MapGoals';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';
import { communityLevels } from './CommunityLevels';
import type { Emergencies } from './Emergencies';
import type { Money } from './Money';
import { buildPet, type PetModel } from './Pet';

/** Middle of the sidewalk, measured from a block's center. */
const SIDE = CITY.pitch / 2 - CITY.roadWidth / 2 - CITY.sidewalk / 2;
/** Neighbours are only around (and drawn) within this distance. */
const SHOW_RANGE = 150;
const TALK_RANGE = 2.4;
/** Their name label shows within this distance. */
const LABEL_RANGE = 28;
/** Seconds before someone you helped has something new to ask. */
const TASK_COOLDOWN = 75;
/** Keeping someone company: this many seconds near them. */
const COMPANY_TIME = 20;
/** A robber reported to the police is away for this long (game seconds). */
const JAIL_TIME = 600;

type Place = 'day' | 'home' | 'inside' | 'party';

interface Spot {
  x: number;
  z: number;
  facing: number;
  /** Checked against the built city (moved if something stands there). */
  checked: boolean;
}

interface Resident {
  def: ResidentDef;
  ped: Pedestrian;
  home: Spot;
  day: Spot;
  party: Spot;
  place: Place;
  visible: boolean;
  /** Times you helped (shown as hearts) and per task. */
  hearts: number;
  helped: Partial<Record<TaskKind, number>>;
  /** Which of their tasks comes next, and how long until they ask. */
  taskIndex: number;
  cooldown: number;
  label: THREE.Sprite;
  labelText: string;
  nextLine: number;
  /** Walked somewhere with you: stays there until you're gone (no walking back through walls). */
  stay: boolean;
}

interface Item {
  obj: THREE.Object3D;
  x: number;
  z: number;
  got: boolean;
}

/** The task you're doing right now (one at a time). */
interface Active {
  kind: TaskKind;
  who: Resident;
  stage: 'escort' | 'find' | 'return' | 'deliver' | 'company' | 'kees' | 'together';
  /** Walking with you (escorts, and Kees on the way to make peace with Bas). */
  follower: Resident | null;
  dest: { x: number; z: number } | null;
  /** Deliver to (soup for Jansen) / make peace with (Bas). */
  target: Resident | null;
  items: Item[];
  hand: THREE.Object3D | null;
  dog: { model: PetModel; x: number; z: number; heading: number; found: boolean; walk: number } | null;
  timer: number;
  place: StringKey | null;
}

export interface RobberRecord {
  robbed: number;
  forgiven: number;
  reported: number;
  restored: number;
  changed: boolean;
  inclination: number;
  /** Seconds left with the police. */
  jail: number;
  /** Forgiveness milestones already announced. */
  milestones: number[];
}

/** What the Society Lab is set to, and whether the town plays by it. */
export interface LabSettings {
  beliefs: Beliefs;
  policy: Policy;
  play: boolean;
  seed: number;
  preset: string;
}

/**
 * The neighbourhood of Wonder City: twelve neighbours with a home, a day
 * out (the park, the shops, the plaza) and an evening on the doorstep, who
 * remember you. Each has something they could use a hand with (fourteen
 * tasks: walking Oma Truus home with her shopping, helping her across,
 * showing Mei the way, finding Lisa's dog, keeping Meneer Jansen company,
 * helping Bas and Kees make peace...). Helping makes your explorer feel
 * good (😊) and the neighbourhood stronger (🏘️); walking past people in
 * trouble without helping or calling 112 makes both go down. When you stop
 * one of the town's robbers you decide: call the police, forgive, or let
 * them make it right; every robber is remembered (how often forgiven, and
 * whether they changed). When the neighbourhood is strong, there's a
 * street party in the park in the late afternoon. The 🏘️ app in the phone
 * shows it all, with the Society Lab to try out other beliefs.
 */
export class Community implements GameSystem, CrowdContext {
  readonly hazards: Hazard[] = [];
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly atmosphere: Atmosphere;
  private readonly emergencies: Emergencies;
  private readonly group = new THREE.Group();
  private readonly renderer = new NpcRenderer(RESIDENTS.length + 2);
  private readonly bubbles = new SpeechBubbles();
  private readonly panel: ChoicePanel;
  private readonly app: CommunityPanel;
  private readonly meters: HTMLDivElement;
  private readonly rng = new Random(0xc0ffee);
  private readonly offs: Array<() => void>;
  private residents: Resident[] = [];
  private planned = false;
  private active: Active | null = null;
  private talking: Resident | null = null;
  /** A thief you stopped, waiting for your decision. */
  private deciding: { ref: object; id: string; name: string; time: number } | null = null;
  private readonly trail: Array<{ x: number; z: number }> = [];
  private readonly beam: THREE.Mesh;
  private shown: string | null = null;
  private time = 0;
  private lastX = 0;
  private lastZ = 0;
  private speed = 0;
  private partyToast = false;
  private lastLevel = -1;
  /** 0..100. */
  mood = 60;
  society = 50;
  readonly robbers = new Map<string, RobberRecord>();
  lab: LabSettings = { beliefs: { ...DEFAULT_BELIEFS }, policy: { forgive: 0.34, restore: 0.33, report: 0.33 }, play: false, seed: 7, preset: 'balanced' };
  /** "Did you know" facts discovered (ids, in the order found) and text pairs swapped with neighbours. */
  readonly facts: string[] = [];
  readonly quotes: string[] = [];
  /** Owners left without their things after a thief got away (help them, and they can forgive). */
  private readonly sad: Array<{ ref: object; id: string; name: string }> = [];
  /** Talking with someone who isn't a neighbour (an owner after a theft): where they stand. */
  private talkPos: THREE.Vector3 | null = null;
  private readonly card: InsightCard;
  /** When each kind of card was last shown (so walking around doesn't flood you with cards). */
  private readonly cardAt = new Map<Situation, number>();
  /** Saved per resident before the residents exist (applied when they're made). */
  private pending: Record<string, { hearts?: number; helped?: Record<string, number>; taskIndex?: number }> = {};
  /** Your coins (a pickpocket can take some). */
  money: Money | null = null;
  /** The middle of the big city park (the neighbourhood's heart). */
  private parkAt = { x: 0, z: 0 };
  /** A robber coming up to you (to steal, or to give it back), and seconds until the next try. */
  private pick: Pick | null = null;
  private pickWait = 300;
  /** They got away: your choice comes up in a moment. */
  private escaped: { id: string; name: string; index: number; coins: number; timer: number } | null = null;
  /** You forgave them: they'll come back to give it back and say sorry. */
  private comeBack: { id: string; name: string; index: number; coins: number; timer: number } | null = null;
  /** You reported it: the police find them and bring your coins back. */
  private policeBack: { coins: number; timer: number } | null = null;

  constructor(engine: Engine, world: WorldGenerator, player: Player, atmosphere: Atmosphere, emergencies: Emergencies) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.atmosphere = atmosphere;
    this.emergencies = emergencies;
    this.group.name = 'Community';
    this.group.add(this.renderer.group, this.bubbles.group);
    engine.scene.add(this.group);
    this.panel = new ChoicePanel(engine.uiRoot, () => this.closeTalk());
    this.app = new CommunityPanel(engine.uiRoot, engine.i18n, this);
    this.meters = el('div', 'community-meters', sideNotices(engine.uiRoot));
    this.meters.innerHTML = `<div class="community-meters__row" data-k="mood">${icon('smile')}<i><b></b></i></div><div class="community-meters__row" data-k="society">${icon('home')}<i><b></b></i></div>`;
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.6, 7, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.beam.visible = false;
    this.group.add(this.beam);
    for (const r of ROBBERS) this.robbers.set(r.id, this.freshRobber(r.inclination));

    emergencies.robberFor = () => this.nextRobber();
    emergencies.onThiefStopped = (ref, robber) => this.thiefStopped(ref, robber);
    emergencies.onThiefEscaped = (ref, robber) => this.sad.push({ ref, id: robber.id, name: robber.name });
    this.card = new InsightCard(engine.uiRoot);
    const ev = engine.events;
    this.offs = [
      ev.on('community:incident', ({ outcome }) => {
        if (outcome === 'called') {
          this.change(3, 2);
          this.insight('called', false);
        } else if (outcome === 'helped') {
          this.change(4, 3);
          this.insight('help', false);
        } else {
          this.change(-3, -3);
          ev.emit('ui:toast', { icon: 'help', text: 'communityIgnored' });
          this.insight('ignore', false);
        }
      }),
    ];
  }

  // ---- what the phone app and the HUD read ------------------------------------------------------

  /** One line for the phone's contact list. */
  summary(): string {
    return `😊 ${Math.round(this.mood)} · 🏘️ ${Math.round(this.society)}`;
  }

  openPanel(onClose: () => void): void {
    this.app.open(onClose);
  }

  closePanel(): void {
    this.app.close();
  }

  /** The neighbours, for the app. */
  neighbours(): Array<{ def: ResidentDef; hearts: number; helped: Partial<Record<TaskKind, number>>; asking: TaskKind | null; place: Place }> {
    if (this.residents.length === 0) {
      return RESIDENTS.map((def) => ({ def, hearts: this.pending[def.id]?.hearts ?? 0, helped: (this.pending[def.id]?.helped ?? {}) as Partial<Record<TaskKind, number>>, asking: null, place: 'day' }));
    }
    return this.residents.map((r) => ({ def: r.def, hearts: r.hearts, helped: r.helped, asking: this.offer(r), place: r.place }));
  }

  /** The beliefs the town's robbers respond to (the lab's, if you chose to play by them). */
  get beliefs(): Beliefs {
    return this.lab.play ? this.lab.beliefs : DEFAULT_BELIEFS;
  }

  saveProvider(): SaveProvider {
    return {
      collect: () => ({
        mood: this.mood,
        society: this.society,
        residents: Object.fromEntries((this.residents.length > 0 ? this.residents.map((r) => [r.def.id, { hearts: r.hearts, helped: r.helped, taskIndex: r.taskIndex }]) : Object.entries(this.pending))),
        robbers: Object.fromEntries(this.robbers),
        lab: this.lab,
        facts: this.facts,
        quotes: this.quotes,
      }),
      apply: (data) => {
        const d = data as { mood?: unknown; society?: unknown; residents?: unknown; robbers?: unknown; lab?: unknown; facts?: unknown; quotes?: unknown } | null;
        if (!d) return;
        if (Array.isArray(d.facts)) for (const id of d.facts) if (typeof id === 'string' && FAITH_FACTS.some((f) => f.id === id) && !this.facts.includes(id)) this.facts.push(id);
        if (Array.isArray(d.quotes)) for (const id of d.quotes) if (typeof id === 'string' && QUOTE_PAIRS.some((q) => q.id === id) && !this.quotes.includes(id)) this.quotes.push(id);
        if (typeof d.mood === 'number') this.mood = clamp(d.mood, 0, 100);
        if (typeof d.society === 'number') this.society = clamp(d.society, 0, 100);
        if (d.residents && typeof d.residents === 'object') {
          for (const [id, v] of Object.entries(d.residents as Record<string, unknown>)) {
            if (!RESIDENTS.some((r) => r.id === id) || !v || typeof v !== 'object') continue;
            const rv = v as { hearts?: unknown; helped?: unknown; taskIndex?: unknown };
            const helped: Record<string, number> = {};
            if (rv.helped && typeof rv.helped === 'object') {
              for (const [k, n] of Object.entries(rv.helped as Record<string, unknown>)) if (k in TASKS && typeof n === 'number') helped[k] = n;
            }
            this.pending[id] = { hearts: typeof rv.hearts === 'number' ? rv.hearts : 0, helped, taskIndex: typeof rv.taskIndex === 'number' ? rv.taskIndex : 0 };
          }
        }
        if (d.robbers && typeof d.robbers === 'object') {
          for (const [id, v] of Object.entries(d.robbers as Record<string, unknown>)) {
            const rec = this.robbers.get(id);
            if (!rec || !v || typeof v !== 'object') continue;
            const rv = v as Partial<Record<keyof RobberRecord, unknown>>;
            for (const k of ['robbed', 'forgiven', 'reported', 'restored', 'inclination', 'jail'] as const) {
              const n = rv[k];
              if (typeof n === 'number' && Number.isFinite(n)) rec[k] = n;
            }
            rec.changed = rv.changed === true;
            if (Array.isArray(rv.milestones)) rec.milestones = rv.milestones.filter((n): n is number => typeof n === 'number');
          }
        }
        if (d.lab && typeof d.lab === 'object') {
          const l = d.lab as Partial<LabSettings>;
          const num = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : fb);
          if (l.beliefs) for (const k of Object.keys(DEFAULT_BELIEFS) as Array<keyof Beliefs>) this.lab.beliefs[k] = num(l.beliefs[k], this.lab.beliefs[k]);
          if (l.policy) for (const k of ['forgive', 'restore', 'report'] as const) this.lab.policy[k] = num(l.policy[k], this.lab.policy[k]);
          this.lab.play = l.play === true;
          if (typeof l.seed === 'number') this.lab.seed = l.seed;
          if (typeof l.preset === 'string') this.lab.preset = l.preset;
        }
      },
    };
  }

  // ---- CrowdContext (the neighbours) ------------------------------------------------------------

  groundY(x: number, z: number): number {
    return walkY(this.world.map.layout, x, z, this.world.heightAt(x, z));
  }

  arrive(p: Pedestrian): void {
    p.state = 'wait';
    p.timer = 1e9;
  }

  finished(p: Pedestrian): void {
    p.timer = 1e9;
  }

  reroute(p: Pedestrian): void {
    this.arrive(p);
  }

  // ---- per frame --------------------------------------------------------------------------------

  update(dt: number): void {
    this.updateMeters();
    if (dt <= 0) return;
    this.card.update(dt);
    this.time += dt;
    const p = this.player.renderPosition;
    this.speed += (Math.min(60, Math.hypot(p.x - this.lastX, p.z - this.lastZ) / dt) - this.speed) * Math.min(1, dt * 6);
    this.lastX = p.x;
    this.lastZ = p.z;
    this.drift(dt);
    for (const rec of this.robbers.values()) rec.jail = Math.max(0, rec.jail - dt);
    if (this.deciding && this.time - this.deciding.time > 30) this.endDecision();
    if (!this.planned) this.plan();
    this.updateResidents(dt);
    this.updateTask(dt);
    this.updatePick(dt);
    this.updatePrompt();
    this.draw(dt);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
    this.cancelTask(false);
    this.renderer.dispose();
    this.bubbles.dispose();
    for (const r of this.residents) {
      (r.label.material as THREE.SpriteMaterial).map?.dispose();
      r.label.material.dispose();
    }
    this.beam.geometry.dispose();
    (this.beam.material as THREE.Material).dispose();
    this.group.removeFromParent();
    this.panel.root.remove();
    this.app.dispose();
    this.card.dispose();
    this.meters.remove();
  }

  // ---- mood and the neighbourhood ----------------------------------------------------------------

  /** Change how you feel and how the neighbourhood is doing. */
  change(mood: number, society: number): void {
    this.mood = clamp(this.mood + mood, 0, 100);
    this.society = clamp(this.society + society, 0, 100);
  }

  private drift(dt: number): void {
    // Feelings fade back toward the middle slowly; the neighbourhood even more slowly.
    this.mood += (55 - this.mood) * dt * 0.004;
    this.society += (50 - this.society) * dt * 0.0012;
    communityLevels.mood = this.mood / 100;
    communityLevels.society = this.society / 100;
    const level = Math.round(this.society);
    if (level !== this.lastLevel) {
      this.lastLevel = level;
      this.engine.events.emit('community:society', { level });
    }
  }

  private updateMeters(): void {
    const show = this.engine.states.is('playing') && !this.player.indoors;
    this.meters.hidden = !show;
    if (!show) return;
    for (const [k, v] of [['mood', this.mood], ['society', this.society]] as const) {
      const row = this.meters.querySelector(`[data-k="${k}"]`) as HTMLElement;
      const bar = row.querySelector('b') as HTMLElement;
      bar.style.width = `${v.toFixed(1)}%`;
      row.classList.toggle('is-low', v < 30);
      row.classList.toggle('is-high', v >= 75);
    }
  }

  // ---- where everyone lives -----------------------------------------------------------------------

  /** Pick homes and day spots in Wonder City (site 0) around the park. */
  private plan(): void {
    this.planned = true;
    const layout = this.world.map.layout;
    const [pi, pj] = LANDMARK_BLOCKS.park;
    const park = { x: pi * CITY.pitch, z: pj * CITY.pitch };
    this.parkAt = park;
    const plaza = { x: LANDMARK_BLOCKS.plaza[0] * CITY.pitch, z: LANDMARK_BLOCKS.plaza[1] * CITY.pitch };
    const dPark = (b: { x: number; z: number }): number => Math.hypot(b.x - park.x, b.z - park.z);
    const city = layout.blocks.filter((b) => b.site === 0 && !b.landmark);
    const shopsBlock = city.filter((b) => b.kind === 'downtown' || b.kind === 'midtown').sort((a, b) => dPark(a) - dPark(b))[0];
    const homeBlocks = city.filter((b) => (b.kind === 'suburb' || b.kind === 'midtown') && b !== shopsBlock).sort((a, b) => dPark(a) - dPark(b)).slice(0, 6);
    // The shops: on the sidewalk of the nearest shopping block, on the side facing the park.
    const shop = shopsBlock ?? { x: park.x + CITY.pitch, z: park.z };
    const towardX = Math.abs(park.x - shop.x) > Math.abs(park.z - shop.z);
    const sgn = towardX ? Math.sign(park.x - shop.x) || 1 : Math.sign(park.z - shop.z) || 1;
    const counts: Record<string, number> = {};
    this.residents = RESIDENTS.map((def, k) => {
      const n = (counts[def.day] = (counts[def.day] ?? 0) + 1) - 1;
      let day: Spot;
      if (def.day === 'park') {
        const a = n * 1.3 + 0.4;
        day = { x: park.x + Math.sin(a) * (10 + (n % 3) * 3), z: park.z + Math.cos(a) * (10 + (n % 3) * 3), facing: a + Math.PI, checked: false };
      } else if (def.day === 'plaza') {
        const a = n * 1.9 + 2.2;
        day = { x: plaza.x + Math.sin(a) * 18, z: plaza.z + Math.cos(a) * 18, facing: a + Math.PI, checked: false };
      } else {
        const along = (n - 1) * 7;
        day = towardX
          ? { x: shop.x + sgn * SIDE, z: shop.z + along, facing: sgn > 0 ? -Math.PI / 2 : Math.PI / 2, checked: false }
          : { x: shop.x + along, z: shop.z + sgn * SIDE, facing: sgn > 0 ? Math.PI : 0, checked: false };
      }
      const hb = homeBlocks[k % Math.max(1, homeBlocks.length)] ?? { x: park.x - CITY.pitch, z: park.z };
      const south = Math.floor(k / Math.max(1, homeBlocks.length)) % 2 === 0;
      const hAlong = ((k * 7) % 3 - 1) * 11;
      const home: Spot = { x: hb.x + hAlong, z: hb.z + (south ? SIDE : -SIDE), facing: south ? Math.PI : 0, checked: false };
      const pa = (k / RESIDENTS.length) * Math.PI * 2;
      const party: Spot = { x: park.x + Math.sin(pa) * 5.5, z: park.z + Math.cos(pa) * 5.5, facing: pa + Math.PI, checked: false };
      const ped = new Pedestrian(72000 + k, this.look(def, k), def.age === 'kid' ? 1.3 : 1.5);
      ped.state = 'wait';
      ped.umbrella = true;
      ped.timer = 1e9;
      const saved = this.pending[def.id];
      const r: Resident = {
        def, ped, home, day, party, place: 'inside', visible: false,
        hearts: saved?.hearts ?? 0, helped: (saved?.helped ?? {}) as Partial<Record<TaskKind, number>>, taskIndex: saved?.taskIndex ?? 0,
        cooldown: 8 + k * 4, label: this.makeLabel(), labelText: '', nextLine: 3 + k, stay: false,
      };
      this.group.add(r.label);
      return r;
    });
  }

  private look(def: ResidentDef, k: number): NpcLook {
    const kid = def.age === 'kid';
    const elder = def.age === 'elder';
    const skins = [0xf2c9a0, 0xc8946a, 0x8a5a3a, 0xe8b890, 0xf5d5b8, 0xa86f4c];
    const hairs = [0x3a2a1a, 0x1c1c1c, 0x6b4a2e, 0xd9a441, 0x8a3a1a];
    return {
      skin: new THREE.Color(skins[(k * 5) % skins.length] ?? 0xf2c9a0),
      top: new THREE.Color(def.colors[0]),
      bottom: new THREE.Color(def.colors[1]),
      shoes: new THREE.Color(elder ? 0x3a2c22 : 0x2a2a2a),
      hair: new THREE.Color(elder ? 0xa0a0a0 : hairs[k % hairs.length] ?? 0x3a2a1a),
      scale: kid ? 0.66 : 1,
      hairStyle: elder ? (def.id === 'truus' || def.id === 'cohen' ? 3 : 5) : kid ? (def.id === 'lisa' ? 2 : 0) : [0, 1, 2, 4, 1, 3][k % 6],
      build: elder ? 1.05 : 1,
      skirt: def.id === 'truus' || def.id === 'maria',
      glasses: elder,
      // Each with their own print, always the same.
      print: (kid ? [5, 1, 6, 2] : elder ? [3, 7, 0] : [7, 1, 3, 0, 4])[k % (kid ? 4 : elder ? 3 : 5)],
      accent: new THREE.Color([0xf0ebdf, 0x24324f, 0xe3a72f, 0x2c6e63][k % 4]),
      age: elder ? 2 + (k % 2) : 0,
      freckles: kid && k % 2 === 0,
    };
  }

  /** Is (x, z) open ground to stand on (not a road, not inside anything, not water)? */
  private clear(x: number, z: number, road = false): boolean {
    const y = this.groundY(x, z);
    const city = this.world.city;
    if (y < this.world.waterLevel + 0.2 || (!road && this.world.isRoad(x, z))) return false;
    return !city.isInsideSolid(x, y + 0.3, z) && !city.isInsideSolid(x, y + 1, z) && !city.poolsNear(x, z, 8).some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + 1);
  }

  /** Move a spot a little if something stands there (only once the city around it is built). */
  private check(s: Spot): void {
    if (s.checked) return;
    s.checked = true;
    if (this.clear(s.x, s.z)) return;
    for (let r = 1.5; r < 9; r += 1.5) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const x = s.x + Math.sin(a) * r;
        const z = s.z + Math.cos(a) * r;
        if (this.clear(x, z)) {
          s.x = x;
          s.z = z;
          return;
        }
      }
    }
  }

  private wanted(r: Resident): Place {
    const h = this.atmosphere.hour;
    if (this.society >= 80 && h >= 16 && h < 19) return 'party';
    if (h >= 7 && h < 19) return 'day';
    if (h >= 19 && h < (r.def.age === 'kid' ? 20.5 : 22)) return 'home';
    return 'inside';
  }

  private spotOf(r: Resident, place: Place): Spot | null {
    return place === 'day' ? r.day : place === 'home' ? r.home : place === 'party' ? r.party : null;
  }

  private updateResidents(dt: number): void {
    const p = this.player.renderPosition;
    const away = this.player.indoors;
    let partying = false;
    for (const r of this.residents) {
      const ped = r.ped;
      const busy = this.active && (this.active.who === r || this.active.follower === r);
      const want = this.wanted(r);
      if (want !== r.place && !busy && this.talking !== r) {
        const now = this.spotOf(r, r.place);
        const next = this.spotOf(r, want);
        const far = (s: Spot | null): boolean => !s || Math.hypot(s.x - p.x, s.z - p.z) > SHOW_RANGE;
        // Only move people while you can't see them (no one walks through walls).
        if (!r.visible || (far(now) && far(next))) {
          r.place = want;
          if (next) {
            ped.pos.set(next.x, this.groundY(next.x, next.z), next.z);
            ped.heading = next.facing;
            ped.state = 'wait';
            ped.timer = 1e9;
            ped.path = [];
          }
        }
      }
      const spot = this.spotOf(r, r.place);
      const near = !away && (busy || (spot !== null && Math.hypot(ped.pos.x - p.x, ped.pos.z - p.z) < SHOW_RANGE));
      if (near && !r.visible) {
        if (spot) this.check(spot);
        if (!busy && spot) ped.pos.set(spot.x, this.groundY(spot.x, spot.z), spot.z);
        ped.appear = 0;
      }
      r.visible = near;
      r.cooldown -= dt;
      if (!r.visible) {
        r.stay = false;
        continue;
      }
      ped.update(dt, this);
      if (spot && !busy && !r.stay && ped.state === 'wait' && this.talking !== r) {
        // Back to their spot if they wandered (after a walk with you), else face the way they like.
        const d = Math.hypot(spot.x - ped.pos.x, spot.z - ped.pos.z);
        if (d > 1.2) ped.setRoute([{ x: spot.x, z: spot.z, crossing: false }], { kind: 'look', x: spot.x, y: 0, z: spot.z, facing: spot.facing });
        else ped.heading = dampAngle(ped.heading, spot.facing, 2, dt);
      }
      const dP = Math.hypot(p.x - ped.pos.x, p.z - ped.pos.z);
      ped.lookAt = dP < 10 ? { x: p.x, z: p.z } : null;
      if (r.place === 'party') {
        partying = true;
        if (ped.danceTimer <= 0 && this.rng.chance(dt * 0.15)) ped.danceTimer = 4;
      }
      // Now and then a little something to say (a ❗ when they could use a hand).
      r.nextLine -= dt;
      if (r.nextLine <= 0 && dP < 40 && !this.bubbles.speaking(ped.id)) {
        r.nextLine = this.rng.range(6, 11);
        const asking = this.offer(r);
        const line = asking ? `❗${TASKS[asking].emoji}` : r.place === 'party' ? this.rng.pick(['🎉', '🎶', '🥳', '🍰']) : r.hearts > 0 && dP < 12 ? this.rng.pick(['👋😊', '❤️', '🙂']) : this.rng.pick(['🙂', '☕', '🌻', '🐦', '🎵']);
        this.bubbles.say(ped.id, line, 2.2);
      }
    }
    if (partying && !this.partyToast && this.residents.some((r) => r.visible && r.place === 'party')) {
      this.partyToast = true;
      this.engine.events.emit('ui:toast', { icon: 'hand', text: 'communityParty' });
    }
    if (this.atmosphere.hour < 15) this.partyToast = false;
  }

  /** The task this neighbour would like help with now (null: nothing right now). */
  /** For the maps: where your task takes you (the golden beam), and who has something to ask. */
  goals(): MapGoal[] {
    const out: MapGoal[] = [];
    const a = this.active;
    if (a) {
      const dest = this.goalSpot(a);
      if (dest) out.push({ x: dest.x, z: dest.z, kind: 'task', emoji: TASKS[a.kind].emoji });
    }
    for (const r of this.residents) {
      const kind = this.offer(r);
      if (kind) out.push({ x: r.ped.pos.x, z: r.ped.pos.z, kind: 'ask', emoji: TASKS[kind].emoji });
    }
    return out;
  }

  /** Where the active task wants you to go next (null: nowhere special, e.g. talking). */
  private goalSpot(a: Active): { x: number; z: number } | null {
    if (a.stage === 'escort' || a.stage === 'together') return a.dest;
    if ((a.stage === 'deliver' || a.stage === 'kees') && a.target) return a.target.ped.pos;
    if (a.stage === 'find') {
      const it = a.items.find((i) => !i.got);
      return a.dog && !a.dog.found ? { x: a.dog.x, z: a.dog.z } : it ? { x: it.x, z: it.z } : null;
    }
    if (a.stage === 'return') return a.who.ped.pos;
    return null;
  }

  private offer(r: Resident): TaskKind | null {
    if (r.def.tasks.length === 0 || r.cooldown > 0 || r.place === 'inside' || r.place === 'party') return null;
    if (this.active?.who === r) return null;
    const kind = r.def.tasks[r.taskIndex % r.def.tasks.length] as TaskKind;
    // Soup only when Jansen is out to receive it.
    if (kind === 'delivery') {
      const j = this.find(DELIVERY_TO);
      if (!j || j.place === 'inside') return null;
    }
    if (kind === 'conflict') {
      const k = this.find(CONFLICT_WITH);
      if (!k || k.place === 'inside') return null;
    }
    return kind;
  }

  private find(id: string): Resident | undefined {
    return this.residents.find((r) => r.def.id === id);
  }

  // ---- drawing ------------------------------------------------------------------------------------

  private draw(dt: number): void {
    const p = this.player.renderPosition;
    this.renderer.begin();
    const tmp = new THREE.Vector3();
    for (const r of this.residents) {
      const ped = r.ped;
      if (!r.visible) {
        r.label.visible = false;
        continue;
      }
      this.renderer.add(ped.pos, ped.heading, ped.look, ped.pose);
      const d = Math.hypot(p.x - ped.pos.x, p.z - ped.pos.z);
      r.label.visible = d < LABEL_RANGE && ped.appear > 0.5;
      if (r.label.visible) {
        this.renderer.headTop(ped.pos, ped.look, ped.pose.sit, tmp);
        // Above their speech bubble while they're saying something.
        r.label.position.set(tmp.x, tmp.y + (this.bubbles.speaking(ped.id) ? 1.05 : 0.55), tmp.z);
        const asking = this.offer(r);
        const mine = this.active && (this.active.who === r || this.active.target === r || this.active.follower === r);
        const text = `${asking ? '❗ ' : mine ? '⭐ ' : ''}${r.def.name}${r.hearts > 0 ? ` ${'❤'.repeat(Math.min(5, r.hearts))}` : ''}`;
        if (text !== r.labelText) this.paintLabel(r, text);
      }
    }
    const k = this.pick;
    if (k && !this.player.indoors) this.renderer.add(k.ped.pos, k.ped.heading, k.ped.look, k.ped.pose);
    this.renderer.commit();
    this.bubbles.update(dt, (id, out) => {
      if (k && k.ped.id === id) {
        if (this.player.indoors) return false;
        this.renderer.headTop(k.ped.pos, k.ped.look, k.ped.pose.sit, out);
        return true;
      }
      const r = this.residents.find((q) => q.ped.id === id);
      if (!r || !r.visible) return false;
      this.renderer.headTop(r.ped.pos, r.ped.look, r.ped.pose.sit, out);
      return true;
    });
    // The golden beam: where to go (moves with a person you're bringing something to).
    const a = this.active;
    const dest = a ? this.goalSpot(a) : null;
    this.beam.visible = dest !== null && !this.player.indoors;
    if (dest) {
      this.beam.position.set(dest.x, this.groundY(dest.x, dest.z) + 3.5, dest.z);
      this.beam.rotation.y += dt * 0.5;
      (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.sin(this.time * 3) * 0.06;
    }
  }

  private makeLabel(): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(2.6, 0.49, 1);
    s.visible = false;
    s.renderOrder = 5;
    return s;
  }

  private paintLabel(r: Resident, text: string): void {
    r.labelText = text;
    const tex = (r.label.material as THREE.SpriteMaterial).map as THREE.CanvasTexture;
    const canvas = tex.image as HTMLCanvasElement;
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.font = "800 44px 'Segoe UI Rounded', 'Arial Rounded MT Bold', 'Nunito', 'Trebuchet MS', system-ui, sans-serif";
    const w = Math.min(canvas.width - 8, g.measureText(text).width + 40);
    const x0 = (canvas.width - w) / 2;
    g.fillStyle = 'rgba(255, 253, 246, 0.92)';
    g.beginPath();
    g.roundRect(x0, 12, w, 72, 36);
    g.fill();
    g.fillStyle = text.startsWith('❗') ? '#b8320a' : '#1d2a44';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, canvas.width / 2, 50, canvas.width - 24);
    tex.needsUpdate = true;
  }

  // ---- talking with the neighbours ----------------------------------------------------------------

  private prompt(text: string | null): void {
    if (text === this.shown) return;
    this.shown = text;
    this.engine.prompts.set('help', text, 'hand');
  }

  private nearest(): Resident | null {
    const p = this.player.renderPosition;
    let best: Resident | null = null;
    let bestD = TALK_RANGE;
    for (const r of this.residents) {
      if (!r.visible || r.ped.appear < 1) continue;
      const d = Math.hypot(r.ped.pos.x - p.x, r.ped.pos.z - p.z);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  private updatePrompt(): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const p = this.player.renderPosition;
    const busy = this.player.indoors || this.player.busy || this.player.driving !== null;
    if (this.panel.open) {
      this.prompt(null);
      const at = this.talking?.ped.pos ?? this.talkPos;
      // A thief you just caught up with: you were running, so a little more room to stop.
      const room = this.pick && this.talkPos === this.pick.ped.pos ? 10 : 4.5;
      if (at && (Math.hypot(at.x - p.x, at.z - p.z) > room || busy)) this.closeTalk();
      if (this.deciding && busy) this.endDecision();
      return;
    }
    if (busy) {
      this.prompt(this.companyHint());
      return;
    }
    // An owner left sad after a thief got away: go and help them.
    for (let i = this.sad.length - 1; i >= 0; i--) {
      const s = this.sad[i];
      if (!s) continue;
      const v = this.emergencies.victimAt(s.ref);
      if (!v) {
        this.sad.splice(i, 1);
        continue;
      }
      if (Math.hypot(v.x - p.x, v.z - p.z) < 2.6) {
        this.prompt(`🤗 ${t('victimComfort')}`);
        if (this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('help')) this.dialogVictim(s, v);
        return;
      }
    }
    const r = this.nearest();
    if (!r) {
      this.prompt(this.companyHint());
      return;
    }
    const a = this.active;
    let text: string;
    let act: () => void;
    if (a && a.stage === 'return' && a.who === r) {
      text = `${TASKS[a.kind].emoji} ${t('helpGiveBack')}`;
      act = () => this.complete();
    } else if (a && a.stage === 'deliver' && a.target === r) {
      text = `${TASKS[a.kind].emoji} ${t('helpGiveSoup')}`;
      act = () => this.complete();
    } else if (a && a.stage === 'kees' && a.target === r) {
      text = `🤝 ${t('helpTalkTo')} ${r.def.name}`;
      act = () => this.talkKees(r);
    } else {
      const asking = this.offer(r);
      text = `${asking ? '❗' : '💬'} ${t('helpTalkTo')} ${r.def.name}`;
      act = () => this.talk(r);
    }
    this.prompt(text);
    if (this.engine.input.snapshot.interactPressed && this.engine.prompts.isTop('help')) act();
  }

  /** "☕ Stay with Meneer Jansen: 12 s" while keeping someone company. */
  private companyHint(): string | null {
    const a = this.active;
    if (!a || a.stage !== 'company') return null;
    return `☕ ${this.engine.i18n.t('taskLonelyStay')} ${Math.max(0, Math.ceil(COMPANY_TIME - a.timer))} s`;
  }

  private face(r: Resident): void {
    const p = this.player.renderPosition;
    const ped = r.ped;
    ped.face = { x: p.x, z: p.z };
    ped.waveTimer = Math.max(ped.waveTimer, 1.2);
    if (ped.state === 'walk') {
      ped.state = 'wait';
      ped.timer = 1e9;
    }
  }

  private show(r: Resident, text: string, choices: Choice[]): void {
    this.engine.input.releasePointer();
    this.talking = r;
    this.face(r);
    this.panel.show(r.def.emoji, r.def.name, text, choices);
    this.engine.events.emit('npc:say', { x: r.ped.pos.x, y: r.ped.pos.y + 1.5 * r.ped.look.scale, z: r.ped.pos.z, kid: r.def.age === 'kid', text: '💬', id: r.ped.id });
  }

  private closeTalk(): void {
    this.panel.hide();
    if (this.deciding) this.endDecision();
    this.talkPos = null;
    const r = this.talking;
    this.talking = null;
    if (r) r.ped.face = null;
  }

  /** Press E next to a neighbour: hello, what they'd like help with, and more to ask. */
  private talk(r: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const asking = this.offer(r);
    const greet = (r.hearts > 0 ? t('resHelloFriend') : t('resHello')).replace('{name}', r.def.name);
    const menu = (text: string): void => {
      const choices: Choice[] = [];
      const a = this.active;
      if (asking && !a) {
        choices.push({ label: `${TASKS[asking].emoji} ${t('helpYes')}`, pick: () => this.start(r, asking) });
        choices.push({ label: `🙅 ${t('helpNotNow')}`, pick: () => menu(t('resOkay')) });
      }
      if (a && a.who === r) choices.push({ label: `🛑 ${t('helpStop')}`, pick: () => {
        this.cancelTask(true);
        menu(t('resOkay'));
      } });
      choices.push({ label: `🏠 ${t('resAskLife')}`, pick: () => menu(t(r.def.life)) });
      choices.push({ label: `🕊️ ${t('resAskForgive')}`, pick: () => menu(this.viewText(r)) });
      const trad = FAITH_NEIGHBOURS[r.def.id];
      if (trad) choices.push({ label: `📖 ${t('resAskFaith')}`, pick: () => this.dialogFaith(r, menu) });
      if (r.hearts > 0) choices.push({ label: `💭 ${t('resAskRemember')}`, pick: () => menu(this.memory(r)) });
      choices.push({ label: `👋 ${t('talkBye')}`, pick: () => this.closeTalk() });
      this.show(r, text, choices);
    };
    let text = greet;
    if (asking && !this.active) text += ` ${t(TASKS[asking].ask)}`;
    else if (asking && this.active) text += ` ${t('helpOneAtATime')}`;
    else if (this.active?.who === r) text += ` ${t('helpStillWaiting')}`;
    menu(text);
  }

  private viewText(r: Resident): string {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    if (!r.def.view) return t(r.def.age === 'kid' ? 'resViewKid' : 'resViewNone');
    const persp = PERSPECTIVES.find((q) => q.id === r.def.view);
    if (!persp) return t('resViewNone');
    return `${t('resViewIntro')} ${t(persp.text)} (${t(persp.source)})`;
  }

  private memory(r: Resident): string {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const list = (Object.entries(r.helped) as Array<[TaskKind, number]>).filter(([, n]) => n > 0).map(([k, n]) => `${TASKS[k].emoji} ${t(TASKS[k].title)}${n > 1 ? ` ×${n}` : ''}`);
    return `${t('resRemember')} ${list.join(', ')}.`;
  }

  // ---- the tasks ----------------------------------------------------------------------------------

  private start(r: Resident, kind: TaskKind): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const a: Active = { kind, who: r, stage: 'escort', follower: null, dest: null, target: null, items: [], hand: null, dog: null, timer: 0, place: null };
    const ped = r.ped;
    const toast = (text: StringKey): void => this.engine.events.emit('ui:toast', { icon: 'hand', text });
    switch (kind) {
      case 'groceries':
      case 'heavyBox': {
        // Walk them home, carrying the shopping / the box.
        a.follower = r;
        a.dest = { x: r.home.x, z: r.home.z };
        a.hand = this.handItem(kind === 'groceries' ? 'bags' : 'box');
        toast('helpWalkHome');
        break;
      }
      case 'crossing': {
        const across = this.acrossRoad(ped.pos.x, ped.pos.z);
        if (!across) {
          this.show(r, t('helpNoRoad'), [{ label: `👋 ${t('talkBye')}`, pick: () => this.closeTalk() }]);
          return;
        }
        a.follower = r;
        a.dest = across;
        toast('helpCrossHint');
        break;
      }
      case 'directions': {
        const p = ped.pos;
        const places = [...LANDMARK_ENTRANCES]
          .filter((e) => e.key !== 'home' && !e.key.startsWith('terminal') && e.key !== 'mall')
          .map((e) => ({ e, d: Math.hypot(e.exitX - p.x, e.exitZ - p.z) }))
          .filter((q) => q.d > 50 && q.d < 260)
          .sort((x, y) => x.d - y.d);
        const pick = places[Math.min(places.length - 1, this.rng.int(0, 2))]?.e;
        if (!pick) {
          this.show(r, t('helpNoPlace'), [{ label: `👋 ${t('talkBye')}`, pick: () => this.closeTalk() }]);
          return;
        }
        a.follower = r;
        a.dest = { x: pick.exitX, z: pick.exitZ };
        a.place = pick.title;
        this.show(r, `${t('taskDirectionsWhere')} ${t(pick.title)}.`, [{ label: `🧭 ${t('helpFollowMe')}`, pick: () => this.closeTalk() }]);
        this.begin(a);
        return;
      }
      case 'lostDog': {
        a.stage = 'find';
        const at = this.openSpotNear(ped.pos.x, ped.pos.z, 22, 42);
        if (!at) return this.cantNow(r);
        const model = buildPet('dog', 0xc8a070);
        model.root.scale.setScalar(1.25);
        this.group.add(model.root);
        a.dog = { model, x: at.x, z: at.z, heading: 0, found: false, walk: 0 };
        toast('helpFindDog');
        break;
      }
      case 'flatTyre': {
        a.stage = 'find';
        const at = this.openSpotNear(ped.pos.x, ped.pos.z, 18, 35);
        if (!at) return this.cantNow(r);
        a.items.push(this.groundItem('pump', at.x, at.z));
        toast('helpFindPump');
        break;
      }
      case 'litter':
      case 'plants': {
        a.stage = 'find';
        const n = kind === 'litter' ? 6 : 3;
        for (let i = 0; i < n; i++) {
          const at = this.openSpotNear(ped.pos.x, ped.pos.z, kind === 'litter' ? 6 : 5, kind === 'litter' ? 22 : 14);
          if (at) a.items.push(this.groundItem(kind === 'litter' ? (i % 2 ? 'can' : 'paper') : 'plant', at.x, at.z));
        }
        if (a.items.length === 0) return this.cantNow(r);
        toast(kind === 'litter' ? 'helpLitterHint' : 'helpPlantsHint');
        break;
      }
      case 'delivery': {
        const j = this.find(DELIVERY_TO);
        if (!j) return this.cantNow(r);
        a.stage = 'deliver';
        a.target = j;
        a.hand = this.handItem('soup');
        toast('helpDeliverHint');
        break;
      }
      case 'lonely': {
        a.stage = 'company';
        toast('helpCompanyHint');
        break;
      }
      case 'shopChoice':
        this.begin(a, false);
        this.dialogShop(r);
        return;
      case 'comfort':
        this.begin(a, false);
        this.dialogComfort(r);
        return;
      case 'reading':
        this.begin(a, false);
        this.dialogReading(r);
        return;
      case 'conflict':
        this.begin(a, false);
        this.dialogConflict(r);
        return;
    }
    this.begin(a);
  }

  private begin(a: Active, close = true): void {
    this.active = a;
    this.trail.length = 0;
    if (a.hand) this.player.hand.add(a.hand);
    if (close) {
      this.panel.hide();
      this.talking = null;
    }
    this.bubbles.say(a.who.ped.id, `${TASKS[a.kind].emoji}😊`, 2);
  }

  private cantNow(r: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.show(r, t('helpLater'), [{ label: `👋 ${t('talkBye')}`, pick: () => this.closeTalk() }]);
  }

  /** Stop the task (walked off, or you said you'd stop): nobody is cross, they'll ask again later. */
  private cancelTask(told: boolean): void {
    const a = this.active;
    if (!a) return;
    this.clearTask(a);
    a.who.cooldown = told ? 20 : 40;
    if (a.follower) {
      a.follower.ped.jog = false;
      a.follower.stay = true;
    }
    this.active = null;
  }

  private clearTask(a: Active): void {
    if (a.hand) {
      a.hand.removeFromParent();
      this.disposeObj(a.hand);
    }
    for (const it of a.items) {
      it.obj.removeFromParent();
      this.disposeObj(it.obj);
    }
    if (a.dog) {
      a.dog.model.root.removeFromParent();
      a.dog.model.root.traverse((n) => (n as THREE.Mesh).geometry?.dispose());
      a.dog.model.materials.forEach((m) => m.dispose());
    }
    this.beam.visible = false;
  }

  private updateTask(dt: number): void {
    const a = this.active;
    if (!a) return;
    const p = this.player.renderPosition;
    const who = a.who;
    // Gone far away (or the neighbour went home for the night): the task ends, no hard feelings.
    const anchor = a.follower ?? who;
    if (Math.hypot(anchor.ped.pos.x - p.x, anchor.ped.pos.z - p.z) > 220 && a.stage !== 'deliver') {
      this.cancelTask(false);
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'helpGaveUp' });
      return;
    }
    if (a.follower) this.follow(a.follower, dt);
    switch (a.stage) {
      case 'escort':
      case 'together': {
        const f = a.follower;
        const dest = a.stage === 'together' && a.target ? { x: a.target.ped.pos.x, z: a.target.ped.pos.z } : a.dest;
        if (a.stage === 'together') a.dest = dest;
        if (f && dest && Math.hypot(f.ped.pos.x - dest.x, f.ped.pos.z - dest.z) < (a.stage === 'together' ? 2.8 : 2.6)) {
          if (a.stage === 'together') this.makePeace(a);
          else this.complete();
        }
        break;
      }
      case 'find': {
        if (this.player.driving) break;
        if (a.dog) this.updateDog(a, dt);
        for (const it of a.items) {
          if (it.got) continue;
          it.obj.rotation.y += a.kind === 'plants' ? 0 : dt * 0.6;
          if (Math.hypot(it.x - p.x, it.z - p.z) < 1.3) {
            it.got = true;
            const y = this.groundY(it.x, it.z);
            if (a.kind === 'plants') {
              // Watered: the plant perks up.
              const leaf = it.obj.getObjectByName('leaves');
              if (leaf) leaf.scale.setScalar(1.6);
              this.engine.events.emit('npc:gift', { x: it.x, y: y + 0.8, z: it.z });
            } else if (a.kind === 'flatTyre') {
              it.obj.removeFromParent();
              it.obj.position.set(0, -0.1, 0.06);
              it.obj.rotation.set(0.3, 0, 0);
              this.player.hand.add(it.obj);
              a.hand = it.obj;
              a.items = [];
            } else {
              it.obj.removeFromParent();
              this.disposeObj(it.obj);
              this.engine.events.emit('npc:gift', { x: it.x, y: y + 0.5, z: it.z });
            }
            break;
          }
        }
        const allGot = a.items.every((i) => i.got) && (!a.dog || a.dog.found);
        if (allGot) {
          a.stage = 'return';
          if (a.kind === 'litter' || a.kind === 'plants') this.engine.events.emit('ui:toast', { icon: 'hand', text: 'helpAllDone' });
        }
        break;
      }
      case 'return': {
        if (a.dog) {
          this.updateDog(a, dt);
          // The dog runs to Lisa by itself once it sees her.
          if (Math.hypot(a.dog.x - who.ped.pos.x, a.dog.z - who.ped.pos.z) < 3.2) this.complete();
        }
        break;
      }
      case 'company': {
        const d = Math.hypot(who.ped.pos.x - p.x, who.ped.pos.z - p.z);
        if (d < 4.5 && this.speed < 1.6 && !this.player.driving) {
          a.timer += dt;
          who.ped.face = { x: p.x, z: p.z };
          a.place = null;
          if (Math.floor(a.timer / 4) !== Math.floor((a.timer - dt) / 4)) {
            this.bubbles.say(who.ped.id, this.rng.pick(['☕😊', '📷👵', '🌷', '🐦', '😄', '🎣', '⚽📻']), 2.6);
          }
          if (a.timer >= COMPANY_TIME) this.complete();
        } else if (d > 30) {
          this.cancelTask(false);
          this.engine.events.emit('ui:toast', { icon: 'help', text: 'helpGaveUp' });
        }
        break;
      }
      default:
        break;
    }
  }

  /** Someone walking with you: they follow your footsteps (so they go where you could go). */
  private follow(r: Resident, dt: number): void {
    const p = this.player.renderPosition;
    const ped = r.ped;
    const last = this.trail[this.trail.length - 1];
    if (!this.player.driving && (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.8)) this.trail.push({ x: p.x, z: p.z });
    if (this.trail.length > 500) this.trail.shift();
    while (this.trail.length > 0 && Math.hypot((this.trail[0]?.x ?? 0) - ped.pos.x, (this.trail[0]?.z ?? 0) - ped.pos.z) < 0.7) this.trail.shift();
    const d = Math.hypot(p.x - ped.pos.x, p.z - ped.pos.z);
    const next = this.trail[0];
    if (d < 1.9 || !next || this.player.driving || d > 45) {
      if (ped.state === 'walk') {
        ped.state = 'wait';
        ped.timer = 1e9;
        ped.path = [];
      }
      if (d > 45 && !this.bubbles.speaking(ped.id)) this.bubbles.say(ped.id, this.player.driving ? '🚗❌🙂' : '✋⏳', 2);
      ped.face = { x: p.x, z: p.z };
      return;
    }
    ped.face = null;
    ped.path = [{ x: next.x, z: next.z, crossing: false }];
    ped.wp = 0;
    ped.state = 'walk';
    ped.jog = d > 5.5;
    void dt;
  }

  private updateDog(a: Active, dt: number): void {
    const dog = a.dog;
    if (!dog) return;
    const p = this.player.renderPosition;
    let speed = 0;
    let want = dog.heading;
    if (!dog.found) {
      // Sniffing around where it got lost.
      if (Math.hypot(dog.x - p.x, dog.z - p.z) < 1.8) {
        dog.found = true;
        this.engine.events.emit('pet:sound', { x: dog.x, y: this.groundY(dog.x, dog.z), z: dog.z, kind: 'dog', size: 1 });
        this.engine.events.emit('ui:toast', { icon: 'hand', text: 'helpDogFound' });
      } else {
        want = dog.heading + Math.sin(this.time * 0.7) * 0.8;
        speed = 0.6 + Math.sin(this.time * 1.3) * 0.5;
      }
    } else {
      // Trotting after you (or to Lisa once she's close).
      const lisa = a.who.ped.pos;
      const toLisa = Math.hypot(lisa.x - dog.x, lisa.z - dog.z) < 10;
      const tx = toLisa ? lisa.x : p.x;
      const tz = toLisa ? lisa.z : p.z;
      const d = Math.hypot(tx - dog.x, tz - dog.z);
      if (d > (toLisa ? 0.9 : 1.6)) {
        want = Math.atan2(tx - dog.x, tz - dog.z);
        speed = Math.min(7, d * 1.6);
      }
    }
    dog.heading = dampAngle(dog.heading, want, 6, dt);
    const nx = dog.x + Math.sin(dog.heading) * speed * dt;
    const nz = dog.z + Math.cos(dog.heading) * speed * dt;
    if (dog.found || this.clear(nx, nz)) {
      dog.x = nx;
      dog.z = nz;
    } else dog.heading += Math.PI * 0.6;
    dog.walk += dt * speed * 9;
    const m = dog.model;
    m.root.position.set(dog.x, this.groundY(dog.x, dog.z), dog.z);
    m.root.rotation.y = dog.heading;
    m.legs.forEach((leg, i) => (leg.rotation.x = speed > 0.1 ? Math.sin(dog.walk + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 0.6 : 0));
    m.tail.rotation.z = Math.sin(this.time * (dog.found ? 18 : 6)) * 0.5;
  }

  /** The other side of the street next to (x, z), on open ground (null: no street close by). */
  private acrossRoad(x: number, z: number): { x: number; z: number } | null {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      let k = 1;
      while (k < 8 && !this.world.isRoad(x + dx * k, z + dz * k)) k++;
      if (k >= 8) continue;
      while (k < 30 && this.world.isRoad(x + dx * k, z + dz * k)) k++;
      if (k >= 30) continue;
      const tx = x + dx * (k + 1.8);
      const tz = z + dz * (k + 1.8);
      if (this.clear(tx, tz)) return { x: tx, z: tz };
    }
    return null;
  }

  private openSpotNear(x: number, z: number, r0: number, r1: number): { x: number; z: number } | null {
    for (let k = 0; k < 24; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(r0, r1);
      const tx = x + Math.sin(a) * r;
      const tz = z + Math.cos(a) * r;
      if (this.clear(tx, tz)) return { x: tx, z: tz };
    }
    return null;
  }

  // ---- little models for the tasks -----------------------------------------------------------------

  private mat(color: number, rough = 0.8): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness: rough });
  }

  private handItem(kind: 'bags' | 'box' | 'soup'): THREE.Object3D {
    const g = new THREE.Group();
    if (kind === 'bags') {
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.11), this.mat(0xc8a070));
      bag.position.y = -0.18;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12, Math.PI), this.mat(0x8a5a36));
      handle.position.y = -0.06;
      const bread = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.1, 3, 8), this.mat(0xd9a441));
      bread.position.set(0.04, -0.05, 0);
      bread.rotation.z = 0.3;
      g.add(bag, handle, bread);
    } else if (kind === 'box') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.28), this.mat(0xb8875a));
      box.position.set(0, -0.08, 0.12);
      const tape = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.262, 0.282), this.mat(0xe8d8b0));
      tape.position.copy(box.position);
      g.add(box, tape);
    } else {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.13, 16), this.mat(0xd8322a, 0.4));
      pot.position.set(0, -0.06, 0.1);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 16), this.mat(0xf4efe6, 0.4));
      lid.position.set(0, 0.015, 0.1);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), this.mat(0x2a2c30));
      knob.position.set(0, 0.035, 0.1);
      g.add(pot, lid, knob);
    }
    g.traverse((n) => (n.castShadow = true));
    return g;
  }

  private groundItem(kind: 'pump' | 'paper' | 'can' | 'plant', x: number, z: number): Item {
    const g = new THREE.Group();
    if (kind === 'pump') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 10), this.mat(0x3fa7ff, 0.4));
      body.position.y = 0.25;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 8), this.mat(0x2a2c30));
      handle.rotation.z = Math.PI / 2;
      handle.position.y = 0.5;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.06), this.mat(0x2a2c30));
      g.add(body, handle, foot);
      g.rotation.z = Math.PI / 2;
      g.position.y = 0.04;
    } else if (kind === 'paper') {
      g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), this.mat(0xf2f2ee)));
      g.children[0]?.position.set(0, 0.1, 0);
    } else if (kind === 'can') {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12), this.mat(0xd8322a, 0.35));
      can.rotation.z = Math.PI / 2;
      can.position.y = 0.05;
      g.add(can);
    } else {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.3, 14), this.mat(0xb8603a));
      pot.position.y = 0.15;
      const leaves = new THREE.Group();
      leaves.name = 'leaves';
      leaves.position.y = 0.3;
      const bush = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), this.mat(0x8a9a4a));
      bush.position.y = 0.12;
      leaves.add(bush);
      leaves.scale.setScalar(0.7);
      g.add(pot, leaves);
    }
    g.traverse((n) => (n.castShadow = true));
    const root = new THREE.Group();
    root.add(g);
    root.position.set(x, this.groundY(x, z), z);
    this.group.add(root);
    return { obj: root, x, z, got: false };
  }

  private disposeObj(o: THREE.Object3D): void {
    o.traverse((n) => {
      const m = n as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
  }

  // ---- talking tasks -------------------------------------------------------------------------------

  private dialogShop(r: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const ask = (text: string): void => this.show(r, text, [
      { label: `🖍️ ${t('shopChoiceA1')}`, pick: () => this.complete() },
      { label: `🦊 ${t('shopChoiceA2')}`, pick: () => this.complete() },
      { label: `🔩 ${t('shopChoiceA3')}`, pick: () => ask(t('shopChoiceWrong')) },
      { label: `💡 ${t('shopChoiceA4')}`, pick: () => this.complete() },
    ]);
    ask(t('shopChoiceQ'));
  }

  private dialogComfort(r: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    r.ped.waveTimer = 0;
    this.bubbles.say(r.ped.id, '😢', 2.5);
    const second = (): void => this.show(r, t('comfortQ2'), [
      { label: `🩹 ${t('comfortB1')}`, pick: () => this.complete() },
      { label: `🚶 ${t('comfortB2')}`, pick: () => this.complete() },
    ]);
    const first = (text: string): void => this.show(r, text, [
      { label: `🤗 ${t('comfortA1')}`, pick: second },
      { label: `😒 ${t('comfortA2')}`, pick: () => first(t('comfortBad')) },
    ]);
    first(t('comfortQ'));
  }

  private dialogReading(r: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.show(r, t('readingLetter'), [
      { label: `😊 ${t('readingNext')}`, pick: () => this.show(r, t('readingReplyQ'), [
        { label: `✍️ ${t('readingReplyYes')}`, pick: () => this.complete() },
        { label: `☎️ ${t('readingReplyNo')}`, pick: () => this.complete() },
      ]) },
    ]);
  }

  /** Bas is angry with Kees: what do you suggest? (Listening first leads to Kees, and to making peace.) */
  private dialogConflict(r: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const ask = (text: string): void => this.show(r, text, [
      { label: `👂 ${t('conflictListen')}`, pick: () => {
        const a = this.active;
        const kees = this.find(CONFLICT_WITH);
        if (!a || !kees) return this.closeTalk();
        a.stage = 'kees';
        a.target = kees;
        this.closeTalk();
        this.engine.events.emit('ui:toast', { icon: 'hand', text: 'conflictGoKees' });
      } },
      { label: `🚓 ${t('conflictPolice')}`, pick: () => ask(t('conflictPoliceReply')) },
      { label: `😤 ${t('conflictRevenge')}`, pick: () => ask(t('conflictRevengeReply')) },
    ]);
    ask(t('conflictBas'));
  }

  private talkKees(kees: Resident): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.show(kees, t('conflictKees'), [
      { label: `🤝 ${t('conflictBring')}`, pick: () => {
        const a = this.active;
        if (!a) return this.closeTalk();
        a.stage = 'together';
        a.follower = kees;
        a.target = a.who;
        this.trail.length = 0;
        this.closeTalk();
      } },
      { label: `🙂 ${t('conflictLater')}`, pick: () => this.closeTalk() },
    ]);
  }

  private makePeace(a: Active): void {
    const kees = a.follower;
    const bas = a.who;
    if (kees) {
      kees.hearts++;
      kees.ped.face = { x: bas.ped.pos.x, z: bas.ped.pos.z };
      kees.ped.waveTimer = 2;
      this.bubbles.say(kees.ped.id, '🙏 Sorry', 2.5);
    }
    bas.ped.face = kees ? { x: kees.ped.pos.x, z: kees.ped.pos.z } : null;
    bas.ped.waveTimer = 2;
    this.bubbles.say(bas.ped.id, '🤝😊', 2.5);
    this.complete(this.engine.i18n.t('conflictMake'));
  }

  /** The task is done: they thank you, you feel good, the neighbourhood grows closer. */
  private complete(thanks?: string): void {
    const a = this.active;
    if (!a) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const r = a.who;
    this.clearTask(a);
    if (a.follower) {
      a.follower.ped.jog = false;
      a.follower.stay = true;
    }
    if (a.kind === 'delivery' && a.target) {
      a.target.hearts++;
      this.bubbles.say(a.target.ped.id, '🍲😋', 2.5);
    }
    this.active = null;
    r.hearts++;
    r.helped[a.kind] = (r.helped[a.kind] ?? 0) + 1;
    r.taskIndex++;
    r.cooldown = TASK_COOLDOWN;
    this.change(8, 3);
    const pos = r.ped.pos;
    this.engine.events.emit('npc:gift', { x: pos.x, y: pos.y + 1.3 * r.ped.look.scale, z: pos.z });
    this.engine.events.emit('community:helped', { task: a.kind, resident: r.def.id });
    this.bubbles.say(r.ped.id, '❤️😊', 2.5);
    r.ped.danceTimer = r.def.age === 'kid' ? 2.5 : 0;
    this.show(r, thanks ?? t(TASKS[a.kind].thanks), [{ label: `😊 ${t('helpYoureWelcome')}`, pick: () => this.closeTalk() }]);
    this.engine.events.emit('ui:toast', { icon: 'hand', text: 'helpFeelsGood' });
    this.insight('help', true);
  }

  // ---- justice and mercy, and "did you know" ----------------------------------------------------------

  /**
   * The card after a choice: ⚖️ justice, ❤️ mercy, ✝️ together, plus a fact that fits (one you
   * haven't seen yet, if there is one) with how other traditions see it.
   * Cards after things that just happen around you (walking past, calling)
   * come at most once a minute per kind.
   */
  private insight(sit: Situation, force: boolean): void {
    const last = this.cardAt.get(sit);
    if (!force && last !== undefined && this.time - last < 60) return;
    this.cardAt.set(sit, this.time);
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const c = CONSEQUENCES[sit];
    const fitting = FAITH_FACTS.filter((f) => f.situations.includes(sit));
    const fresh = fitting.filter((f) => !this.facts.includes(f.id));
    const fact = fresh[0] ?? fitting[this.rng.int(0, Math.max(0, fitting.length - 1))];
    if (fact && !this.facts.includes(fact.id)) this.facts.push(fact.id);
    this.card.show({
      emoji: c.emoji,
      title: t(c.title),
      frame: t('csqPsalm'),
      justice: [t('csqJustice'), t(c.justice)],
      mercy: [t('csqMercy'), t(c.mercy)],
      together: [t('csqTogether'), t(c.together)],
      fact: fact ? { label: `📖 ${t('factDidYouKnow')}`, text: t(fact.text), source: t(fact.source), when: this.when(fact), othersLabel: `🤝 ${t('factOthers')}`, others: fact.others ? t(fact.others) : undefined } : undefined,
      ok: t('factOk'),
    });
  }

  /** "In the Bible", or the year (range). */
  when(f: FaithFact): string {
    return f.year === null ? this.engine.i18n.t('whenBible') : f.when ?? String(f.year);
  }

  /** Discovered facts in time order (Bible passages first), for the lab's timeline. */
  timeline(): Array<{ fact: FaithFact; when: string }> {
    return FAITH_FACTS.filter((f) => this.facts.includes(f.id))
      .sort((a, b) => (a.year ?? -10000) - (b.year ?? -10000))
      .map((fact) => ({ fact, when: this.when(fact) }));
  }

  /** The quote book (in the backpack): every pair of texts you swapped, with whom. */
  quoteBook(): Array<{ pair: QuotePair; with: string }> {
    return this.quotes
      .map((id) => QUOTE_PAIRS.find((q) => q.id === id))
      .filter((q): q is QuotePair => q !== undefined)
      .map((pair) => ({ pair, with: RESIDENTS.find((r) => FAITH_NEIGHBOURS[r.id] === pair.tradition)?.name ?? '' }));
  }

  // ---- talking about faith (swapping texts) ------------------------------------------------------------

  /**
   * "Shall we share something from our faith?": you share a Bible text, they
   * share one from their tradition on the same theme. Nobody wins; you both
   * get a little closer, and the pair goes into your quote book.
   */
  private dialogFaith(r: Resident, back: (text: string) => void): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const trad = FAITH_NEIGHBOURS[r.def.id];
    if (!trad) return;
    const pairs = QUOTE_PAIRS.filter((q) => q.tradition === trad);
    const pair = pairs.find((q) => !this.quotes.includes(q.id));
    if (!pair) {
      back(t('faithAllShared'));
      return;
    }
    const intro = `${t(trad === 'humanist' ? 'faithIntroHumanist' : 'faithIntro').replace('{trad}', t(TRADITION_NAME[trad]))} ${t('faithTheme')} ${t(pair.theme)}.`;
    this.show(r, intro, [
      { label: `✝️ ${t('faithShareMine')}`, pick: () => {
        const mine = `${t('faithYouSay')} «${t(pair.mine)}» – ${t(pair.mineSrc)}`;
        this.show(r, mine, [
          { label: `👂 ${t('faithListen')}`, pick: () => {
            const theirs = `«${t(pair.theirs)}» – ${t(pair.theirsSrc)}. ${t('faithTheirsEnd')}`;
            this.show(r, theirs, [
              { label: `📒 ${t('faithKeep')}`, pick: () => {
                if (!this.quotes.includes(pair.id)) this.quotes.push(pair.id);
                this.change(3, 2);
                r.hearts++;
                this.engine.events.emit('npc:gift', { x: r.ped.pos.x, y: r.ped.pos.y + 1.3 * r.ped.look.scale, z: r.ped.pos.z });
                this.engine.events.emit('ui:toast', { icon: 'hand', text: 'faithSaved' });
                back(t('faithThanks'));
              } },
            ]);
          } },
        ]);
      } },
      { label: `↩️ ${t('chatBack')}`, pick: () => back(t('resOkay')) },
    ]);
  }

  // ---- an owner whose things were stolen (the thief got away) ----------------------------------------

  /** Help them first, tell them why it happened if they want, and they can forgive. */
  private dialogVictim(s: { ref: object; id: string; name: string }, at: THREE.Vector3): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const def = ROBBERS.find((r) => r.id === s.id);
    this.engine.input.releasePointer();
    this.talkPos = at;
    const show = (text: string, choices: Choice[]): void => this.panel.show('🙁', t('victimName'), text, choices);
    const done = (police: boolean): void => {
      this.emergencies.comfortVictim(s.ref);
      this.sad.splice(this.sad.indexOf(s), 1);
      const rec = this.robbers.get(s.id);
      if (police) {
        this.change(3, 2);
        if (rec) rec.reported++;
        this.engine.events.emit('community:robber', { robber: s.id, choice: 'police', changed: false });
        this.insight('police', true);
        return;
      }
      this.change(5, 4);
      let changed = false;
      if (rec) {
        rec.inclination = respond(rec.inclination, 'forgive', this.beliefs, rec.forgiven);
        rec.forgiven++;
        if (!rec.changed && rec.inclination < CHANGED_BELOW) {
          rec.changed = true;
          changed = true;
          this.change(5, 5);
        }
      }
      this.engine.events.emit('community:robber', { robber: s.id, choice: 'forgive', changed });
      this.insight('victimForgives', true);
    };
    const forgive = (): void => show(t('victimForgives').replace(/\{name\}/g, s.name), [{ label: `💛 ${t('robberOk')}`, pick: () => {
      this.closeTalk();
      done(false);
    } }]);
    const why = (): void => show(`${t('victimWhyIntro').replace('{name}', s.name)} ${def ? t(def.story) : ''}`, [{ label: `🕊️ ${t('victimToForgive')}`, pick: forgive }]);
    const helped = (): void => show(t('victimHelped'), [
      { label: `💬 ${t('victimExplain').replace('{name}', s.name)}`, pick: why },
      { label: `📞 ${t('victimPolice')}`, pick: () => show(t('victimPoliceReply'), [{ label: `👍 ${t('robberOk')}`, pick: () => {
        this.closeTalk();
        done(true);
      } }]) },
    ]);
    show(t('victimSad'), [
      { label: `🤗 ${t('victimHelp')}`, pick: helped },
      { label: `👋 ${t('talkBye')}`, pick: () => this.closeTalk() },
    ]);
  }

  // ---- robbers --------------------------------------------------------------------------------------

  private freshRobber(inclination: number): RobberRecord {
    return { robbed: 0, forgiven: 0, reported: 0, restored: 0, changed: false, inclination, jail: 0, milestones: [] };
  }

  /** Who does the next theft: someone who still steals and isn't with the police (null: nobody). */
  private nextRobber(): { id: string; name: string; index: number } | null {
    const free = ROBBERS.map((def, index) => ({ def, index, rec: this.robbers.get(def.id) })).filter((q) => q.rec && !q.rec.changed && q.rec.jail <= 0);
    if (free.length === 0) return null;
    let total = 0;
    for (const q of free) total += q.rec?.inclination ?? 0;
    // Nobody inclined to steal anymore, really.
    if (total < 0.05) return null;
    let roll = this.rng.next() * total;
    let pick = free[0];
    for (const q of free) {
      roll -= q.rec?.inclination ?? 0;
      if (roll <= 0) {
        pick = q;
        break;
      }
    }
    if (!pick || !pick.rec) return null;
    // Stealing hurts the neighbourhood's trust a little.
    pick.rec.robbed++;
    this.change(0, -1);
    return { id: pick.def.id, name: pick.def.name, index: pick.index };
  }

  /** You stopped a known robber: what happens now? */
  private thiefStopped(ref: object, robber: { id: string; name: string }): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const rec = this.robbers.get(robber.id);
    const def = ROBBERS.find((r) => r.id === robber.id);
    if (!rec || !def) {
      this.emergencies.resolveThief(ref, 'police');
      return;
    }
    if (this.talking) this.closeTalk();
    this.deciding = { ref, id: robber.id, name: robber.name, time: this.time };
    this.engine.input.releasePointer();
    const known = rec.forgiven + rec.reported + rec.restored > 0
      ? ` ${t('robberKnown').replace(/\{name\}/g, robber.name).replace('{f}', String(rec.forgiven)).replace('{r}', String(rec.restored)).replace('{p}', String(rec.reported))}`
      : '';
    const choices = (withWhy: boolean): Choice[] => {
      const list: Choice[] = [
        { label: `🚓 ${t('robberPolice')}`, pick: () => this.decide('police') },
        { label: `🕊️ ${t('robberForgive')}`, pick: () => this.decide('forgive') },
        { label: `🔄 ${t('robberRestore')}`, pick: () => this.decide('restore') },
      ];
      if (withWhy) list.push({ label: `❓ ${t('robberWhy')}`, pick: () => this.panel.show('🦹', robber.name, t(def.story), choices(false)) });
      return list;
    };
    this.panel.show('🦹', robber.name, `${t('robberCaught').replace('{name}', robber.name)}${known}`, choices(true));
  }

  private endDecision(): void {
    const d = this.deciding;
    this.deciding = null;
    this.panel.hide();
    // Walked off from the thief who took your coins: a passer-by calls the police, and you get them back.
    const k = this.pick;
    if (d && k && d.ref === k) {
      this.settle(d.id, d.name, 'police');
      this.money?.earn(k.coins, 'moneyGivenBack');
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'pickBystander' });
      this.pickLeave(k, 0.5);
    }
  }

  private decide(choice: 'police' | 'forgive' | 'restore'): void {
    const d = this.deciding;
    if (!d) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.deciding = null;
    this.panel.hide();
    this.emergencies.resolveThief(d.ref, choice);
    const s = this.settle(d.id, d.name, choice);
    if (!s) return;
    const lines = s.lines;
    const k = this.pick && d.ref === this.pick ? this.pick : null;
    if (k) {
      // It was your own coins: you get them back, whatever you chose.
      this.money?.earn(k.coins, 'moneyGivenBack');
      this.bubbles.say(k.ped.id, choice === 'police' ? '😔' : '😔🙏', 3);
      this.pickLeave(k, choice === 'police' ? 1.5 : 4);
      const key: StringKey = choice === 'police' ? 'pickAfterPolice' : choice === 'forgive' ? 'pickAfterForgive' : 'pickAfterRestore';
      lines.unshift(t(key).replace(/\{name\}/g, d.name).replace(/\{n\}/g, String(k.coins)));
    } else if (lines.length === 0) {
      const key: StringKey = choice === 'police' ? 'robberAfterPolice' : choice === 'forgive' ? 'robberAfterForgive' : 'robberAfterRestore';
      lines.push(t(key).replace(/\{name\}/g, d.name));
    }
    this.panel.show(s.changed ? '🌱' : choice === 'police' ? '🚓' : choice === 'forgive' ? '🕊️' : '🔄', d.name, lines.join(' '), [{ label: `👍 ${t('robberOk')}`, pick: () => this.panel.hide() }]);
    this.insight(choice, true);
  }

  /**
   * What a choice does to a robber: the counts, their inclination (through
   * the same rule as the lab), whether they changed, and the forgiveness
   * milestones. Returns the lines worth saying about it (null: unknown robber).
   */
  private settle(id: string, name: string, choice: 'police' | 'forgive' | 'restore'): { changed: boolean; lines: string[] } | null {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const rec = this.robbers.get(id);
    if (!rec) return null;
    rec.inclination = respond(rec.inclination, choice === 'police' ? 'report' : choice, this.beliefs, rec.forgiven);
    if (choice === 'police') {
      rec.reported++;
      rec.jail = JAIL_TIME;
      this.change(1, 2);
    } else if (choice === 'forgive') {
      rec.forgiven++;
      this.change(3, 1);
    } else {
      rec.restored++;
      this.change(4, 3);
    }
    let changed = false;
    if (!rec.changed && rec.inclination < CHANGED_BELOW) {
      rec.changed = true;
      changed = true;
      this.change(5, 5);
    }
    this.engine.events.emit('community:robber', { robber: id, choice, changed });
    const lines: string[] = [];
    if (changed) lines.push(t('robberChanged').replace(/\{name\}/g, name));
    // Forgiving the same person again and again: at 7, 77 and 100 times there's a word about it.
    const milestone = FORGIVE_MILESTONES.find((m) => m === rec.forgiven);
    if (choice === 'forgive' && milestone !== undefined && !rec.milestones.includes(milestone)) {
      rec.milestones.push(milestone);
      const key: StringKey = milestone === 7 ? 'forgiveMilestone7' : milestone === 77 ? 'forgiveMilestone77' : 'forgiveMilestone100';
      lines.push(t(key).replace(/\{name\}/g, name).replace('{n}', String(milestone)));
    }
    return { changed, lines };
  }

  // ---- a thief takes something from you ---------------------------------------------------------------

  /** Can something happen to you right now (outside in Wonder City, on foot, nothing else going on)? */
  private freeForScene(): boolean {
    const p = this.player.renderPosition;
    return this.engine.states.is('playing') && !this.player.indoors && !this.player.busy && this.player.driving === null
      && !this.panel.open && !this.active && !this.deciding && this.residents.length > 0
      && Math.hypot(p.x - this.parkAt.x, p.z - this.parkAt.z) < 380;
  }

  /**
   * Now and then one of the town's robbers sneaks up and takes a few coins
   * from your pocket, then runs. Catch up (bump into them) and you choose,
   * as with any thief. If they get away, you choose too: report it (the
   * police find them later), forgive (later they come back, give it back
   * and say sorry), or say you're still angry (that's allowed).
   */
  private updatePick(dt: number): void {
    const p = this.player.renderPosition;
    if (this.policeBack) {
      this.policeBack.timer -= dt;
      if (this.policeBack.timer <= 0) {
        this.money?.earn(this.policeBack.coins, 'moneyGivenBack');
        this.engine.events.emit('ui:toast', { icon: 'help', text: 'pickPoliceFound' });
        this.policeBack = null;
      }
    }
    if (this.escaped) {
      this.escaped.timer -= dt;
      if (this.escaped.timer <= 0 && !this.panel.open && this.engine.states.is('playing')) {
        const e = this.escaped;
        this.escaped = null;
        this.escapedChoice(e);
      }
    }
    const k = this.pick;
    if (!k) {
      if (this.comeBack) {
        this.comeBack.timer -= dt;
        if (this.comeBack.timer <= 0 && this.freeForScene()) {
          const c = this.comeBack;
          this.comeBack = null;
          this.spawnPick(c, 'return');
        }
        return;
      }
      this.pickWait -= dt;
      const h = this.atmosphere.hour;
      const wallet = this.money?.wallet ?? 0;
      if (this.pickWait > 0 || h < 8 || h >= 20 || wallet < 3 || this.speed > 4 || this.escaped || !this.freeForScene()) return;
      this.pickWait = this.rng.range(360, 720);
      const robber = this.nextRobber();
      if (robber) this.spawnPick({ ...robber, coins: Math.min(wallet, 4 + Math.floor(this.rng.range(0, 5))) }, 'steal');
      return;
    }
    const ped = k.ped;
    ped.update(dt, this);
    k.timer += dt;
    const d = Math.hypot(p.x - ped.pos.x, p.z - ped.pos.z);
    const away = this.player.indoors || this.player.driving !== null;
    if (k.phase === 'sneak') {
      // Walk up to you (from behind to steal; openly to come and say sorry).
      if (k.timer - k.route > 0.5) {
        k.route = k.timer;
        ped.setRoute([{ x: p.x, z: p.z, crossing: false }], { kind: 'look', x: p.x, y: 0, z: p.z, facing: 0 });
      }
      if (away || d > 60 || k.timer > 25) {
        if (k.mode === 'return') this.comeBack = { id: k.id, name: k.name, index: k.index, coins: k.coins, timer: 30 };
        this.pickLeave(k, 0);
      } else if (d < 1.1) {
        if (k.mode === 'steal') this.steal(k);
        else this.cameBack(k);
      }
    } else if (k.phase === 'run') {
      // A second's head start (they grab it right next to you), then bump into them to stop them.
      if (k.timer > 1 && d < 1.3 && !away && Math.abs(p.y - 0.9 - ped.pos.y) < 1.6) this.caught(k);
      else if (k.timer > 15 || d > 38) {
        // Got away: you get to choose what you do about it.
        this.escaped = { id: k.id, name: k.name, index: k.index, coins: k.coins, timer: 1.2 };
        this.pickLeave(k, 2);
      }
    } else if (k.phase === 'gone') {
      k.leaveIn -= dt;
      if (k.leaveIn <= 0 && ped.state !== 'enter') {
        ped.jog = false;
        ped.target = { kind: 'door', x: ped.pos.x, y: ped.pos.y, z: ped.pos.z, facing: ped.heading };
        ped.state = 'enter';
      }
      if (ped.gone || d > 90) {
        this.bubbles.release(ped.id);
        this.pick = null;
      }
    }
  }

  private spawnPick(who: { id: string; name: string; index: number; coins: number }, mode: 'steal' | 'return'): void {
    const p = this.player.renderPosition;
    const back = this.player.facing + Math.PI;
    let at: { x: number; z: number } | null = null;
    for (const off of [0, 0.6, -0.6, 1.2, -1.2]) {
      for (const r of [12, 9]) {
        const x = p.x + Math.sin(back + off) * r;
        const z = p.z + Math.cos(back + off) * r;
        if (!at && this.clear(x, z, true)) at = { x, z };
      }
    }
    if (!at) {
      if (mode === 'return') this.comeBack = { ...who, timer: 20 };
      return;
    }
    const ped = new Pedestrian(72900, this.thiefLook(who.index), 2.1);
    ped.pos.set(at.x, this.groundY(at.x, at.z), at.z);
    ped.heading = Math.atan2(p.x - at.x, p.z - at.z);
    ped.state = 'wait';
    ped.timer = 1e9;
    this.pick = { ...who, ped, mode, phase: 'sneak', timer: 0, route: -1, leaveIn: 0 };
    if (mode === 'return') this.bubbles.say(ped.id, '🙋', 2.5);
  }

  /** A robber always looks the same, so you recognise them (as in `Emergencies`). */
  private thiefLook(index: number): NpcLook {
    return {
      skin: new THREE.Color([0xf2c9a0, 0xc8946a, 0x8a5a3a, 0xe8b890][index % 4] ?? 0xf2c9a0),
      top: new THREE.Color(0x2b2b36),
      bottom: new THREE.Color(0x1c1c24),
      shoes: new THREE.Color(0x18181c),
      hair: new THREE.Color([0x3a2a1a, 0xffd23f, 0xd8322a, 0x1c1c1c][index % 4] ?? 0x3a2a1a),
      scale: 1,
      hairStyle: [6, 2, 4, 1][index % 4] ?? 6,
      build: 1,
      skirt: false,
      glasses: false,
      accent: new THREE.Color(0x18181c),
      stubble: index % 2 ? 0 : 2,
    };
  }

  /** Away from you, along open ground (roads are fine). */
  private runDir(from: THREE.Vector3, p: THREE.Vector3): { x: number; z: number } {
    const base = Math.atan2(from.x - p.x, from.z - p.z);
    for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
      const x = Math.sin(base + off);
      const z = Math.cos(base + off);
      if ([8, 18, 30].every((s) => this.clear(from.x + x * s, from.z + z * s, true))) return { x, z };
    }
    return { x: Math.sin(base), z: Math.cos(base) };
  }

  private steal(k: Pick): void {
    const coins = Math.min(k.coins, this.money?.wallet ?? 0);
    if (coins <= 0 || !this.money?.spend(coins, 'moneyStolen')) {
      this.pickLeave(k, 0);
      return;
    }
    k.coins = coins;
    k.phase = 'run';
    k.timer = 0;
    const ped = k.ped;
    ped.jog = true;
    this.bubbles.say(ped.id, '😈💰', 2);
    this.change(-4, 0);
    this.engine.events.emit('ui:toast', { icon: 'help', text: 'pickToast' });
    const dir = this.runDir(ped.pos, this.player.renderPosition);
    const x = ped.pos.x + dir.x * 45;
    const z = ped.pos.z + dir.z * 45;
    ped.setRoute([{ x, z, crossing: false }], { kind: 'look', x, y: 0, z, facing: Math.atan2(dir.x, dir.z) });
  }

  /** You caught up with them: you decide, as with any thief you stop. */
  private caught(k: Pick): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const p = this.player.renderPosition;
    const ped = k.ped;
    k.phase = 'caught';
    ped.jog = false;
    ped.path = [];
    ped.state = 'wait';
    ped.timer = 1e9;
    ped.face = { x: p.x, z: p.z };
    this.bubbles.say(ped.id, '😳🙌', 2.5);
    if (this.talking) this.closeTalk();
    this.deciding = { ref: k, id: k.id, name: k.name, time: this.time };
    this.talkPos = ped.pos;
    this.engine.input.releasePointer();
    const def = ROBBERS.find((r) => r.id === k.id);
    const fill = (key: StringKey): string => t(key).replace(/\{name\}/g, k.name).replace(/\{n\}/g, String(k.coins));
    const choices = (withWhy: boolean): Choice[] => {
      const list: Choice[] = [
        { label: `🚓 ${t('robberPolice')}`, pick: () => this.decide('police') },
        { label: `🕊️ ${t('robberForgive')}`, pick: () => this.decide('forgive') },
        { label: `🔄 ${t('robberRestore')}`, pick: () => this.decide('restore') },
      ];
      if (withWhy && def) list.push({ label: `❓ ${t('robberWhy')}`, pick: () => this.panel.show('🦹', k.name, t(def.story), choices(false)) });
      return list;
    };
    this.panel.show('🦹', k.name, fill('pickCaught'), choices(true));
  }

  /** They got away with your coins: what do you do? */
  private escapedChoice(e: { id: string; name: string; index: number; coins: number }): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const def = ROBBERS.find((r) => r.id === e.id);
    const fill = (key: StringKey): string => t(key).replace(/\{name\}/g, e.name).replace(/\{n\}/g, String(e.coins));
    const show = (text: string, choices: Choice[]): void => this.panel.show('😢', t('pickYou'), text, choices);
    const ok: Choice = { label: `👍 ${t('robberOk')}`, pick: () => this.panel.hide() };
    this.engine.input.releasePointer();
    const report = (): void => {
      this.settle(e.id, e.name, 'police');
      this.change(1, 2);
      this.policeBack = { coins: e.coins, timer: 25 };
      show(fill('pickReportReply'), [ok]);
      this.insight('police', true);
    };
    const forgive = (): void => {
      // Counted when they come back to give it back and say sorry (forgiving goes with that).
      this.change(5, 2);
      this.comeBack = { id: e.id, name: e.name, index: e.index, coins: e.coins, timer: this.rng.range(45, 90) };
      show(fill('pickForgiveReply'), [ok]);
      this.insight('selfForgive', true);
    };
    const angry = (): void => show(fill('pickAngryReply'), [
      { label: `🕊️ ${t('pickForgiveAnyway')}`, pick: forgive },
      { label: `📞 ${t('pickReport')}`, pick: report },
      ok,
    ]);
    const choices = (withWhy: boolean): Choice[] => {
      const list: Choice[] = [
        { label: `📞 ${t('pickReport')}`, pick: report },
        { label: `🕊️ ${fill('pickForgive')}`, pick: forgive },
        { label: `😠 ${t('pickAngry')}`, pick: angry },
      ];
      if (withWhy && def) list.push({ label: `❓ ${fill('pickWhy')}`, pick: () => show(t(def.story), choices(false)) });
      return list;
    };
    show(fill('pickEscaped'), choices(true));
  }

  /** You forgave them after they got away: now they come to give it back and say sorry. */
  private cameBack(k: Pick): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const p = this.player.renderPosition;
    const ped = k.ped;
    k.phase = 'caught';
    ped.path = [];
    ped.state = 'wait';
    ped.timer = 1e9;
    ped.face = { x: p.x, z: p.z };
    ped.waveTimer = 1.2;
    this.bubbles.say(ped.id, '😔🙏', 3);
    this.money?.earn(k.coins, 'moneyGivenBack');
    const s = this.settle(k.id, k.name, 'forgive');
    this.engine.events.emit('npc:gift', { x: ped.pos.x, y: ped.pos.y + 1.4, z: ped.pos.z });
    if (this.talking) this.closeTalk();
    this.talkPos = ped.pos;
    this.engine.input.releasePointer();
    const text = [t('pickComeBack').replace(/\{name\}/g, k.name).replace(/\{n\}/g, String(k.coins)), ...(s?.lines ?? [])].join(' ');
    this.panel.show(s?.changed ? '🌱' : '🙏', k.name, text, [{ label: `🤝 ${t('pickShake')}`, pick: () => {
      this.panel.hide();
      this.bubbles.say(ped.id, '🙂🤝', 2.5);
    } }]);
    this.pickLeave(k, 6);
  }

  private pickLeave(k: Pick, after: number): void {
    k.phase = 'gone';
    k.leaveIn = after;
  }
}

/** A robber who came up to you: to steal a few coins, or (after you forgave them) to give them back. */
interface Pick {
  id: string;
  name: string;
  index: number;
  coins: number;
  ped: Pedestrian;
  mode: 'steal' | 'return';
  phase: 'sneak' | 'run' | 'caught' | 'gone';
  timer: number;
  /** When the route to you was last set. */
  route: number;
  leaveIn: number;
}
