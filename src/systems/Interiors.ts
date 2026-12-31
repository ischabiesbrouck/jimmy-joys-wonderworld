import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DECOR, type DecorId, PAINTS, PET_NAMES } from '../config/decor';
import { PLAYER } from '../config/gameplay';
import { AIRPORT, SITES } from '../config/sites';
import type { CameraRig } from '../core/CameraRig';
import type { Engine, GameSystem } from '../core/Engine';
import type { StringKey } from '../core/I18n';
import { Random } from '../core/Random';
import type { Pedestrian } from '../entities/npc/Pedestrian';
import type { Player } from '../entities/Player';
import { type Entrance, LANDMARK_ENTRANCES, shopEntrance, towerEntrance } from '../interiors/Entrances';
import { INTERIOR_LAYER, InteriorKit } from '../interiors/InteriorKit';
import { roomDaylight } from '../interiors/RoomLight';
import { InteriorPeople } from '../interiors/InteriorPeople';
import { buildCabin } from '../interiors/rooms/Cabin';
import { buildChurch } from '../interiors/rooms/Church';
import { buildFireStation } from '../interiors/rooms/FireStation';
import { buildHome } from '../interiors/rooms/Home';
import { type Service, servicesFor } from '../interiors/Services';
import { FLOOR_NAME, type FloorTheme, type LiftCabin, type LiftDoors, buildFloor, buildLift, buildLiftCabin, liftSpot, setLiftDoors, upperFloors } from '../interiors/rooms/Floors';
import { CAMERA } from '../config/gameplay';
import { buildHall } from '../interiors/rooms/Hall';
import { buildHospital } from '../interiors/rooms/Hospital';
import { buildMall } from '../interiors/rooms/Mall';
import { buildLibrary } from '../interiors/rooms/Library';
import { buildMuseum } from '../interiors/rooms/Museum';
import { buildPoliceStation } from '../interiors/rooms/PoliceStation';
import type { RoomBuilder, RoomContent, RoomKind } from '../interiors/rooms/RoomTypes';
import { buildSchool } from '../interiors/rooms/School';
import { buildShop } from '../interiors/rooms/Shops';
import { buildTerminal } from '../interiors/rooms/Terminal';
import { buildTower } from '../interiors/rooms/Tower';
import { notices } from '../ui/dom';
import { icon } from '../ui/icons';
import { type Choice, ChoicePanel } from '../ui/ChoicePanel';
import { FlightView } from './FlightView';
import type { Money } from './Money';
import type { LoadingScreen } from '../ui/LoadingScreen';
import { TOP } from '../world/city/LandmarkKit';
import { onTowerRoof, portalTowers } from '../world/city/PortalTower';
import type { WorldGenerator } from '../world/WorldGenerator';
import type { Atmosphere } from './Atmosphere';

/** Interiors are built this high above their building, in a sealed room nobody outside can see. */
const INTERIOR_Y = 900;
const CENTER_OFFSET = PLAYER.halfHeight + PLAYER.radius;
/** Plane tickets (coins). */
const FLIGHT_PRICE = 15;
const ROUND_PRICE = 10;

const BUILDERS: Record<RoomKind, RoomBuilder> = {
  school: buildSchool,
  museum: buildMuseum,
  fire: buildFireStation,
  station: (ctx) => buildHall(ctx, false),
  terminal: buildTerminal,
  mall: buildMall,
  hospital: buildHospital,
  police: buildPoliceStation,
  tower: buildTower,
  cabin: buildCabin,
  home: buildHome,
  library: buildLibrary,
  church: buildChurch,
  toyshop: (ctx) => buildShop(ctx, 'toyshop'),
  bakery: (ctx) => buildShop(ctx, 'bakery'),
  icecream: (ctx) => buildShop(ctx, 'icecream'),
  bookshop: (ctx) => buildShop(ctx, 'bookshop'),
  grocery: (ctx) => buildShop(ctx, 'grocery'),
  petshop: (ctx) => buildShop(ctx, 'petshop'),
  flowers: (ctx) => buildShop(ctx, 'flowers'),
  sports: (ctx) => buildShop(ctx, 'sports'),
};

interface Inside {
  entrance: Entrance;
  kit: InteriorKit;
  people: InteriorPeople;
  content: RoomContent;
  /** 0 = ground floor (with the way out); upper floors come from `floors`. */
  floor: number;
  floors: FloorTheme[];
  liftDoors: LiftDoors | null;
}

/**
 * Riding the lift: the doors open, you step in, the doors close; inside the
 * car the display counts the floors (that's the "loading"), then the doors
 * open on the new floor and you step out.
 */
interface Ride {
  stage: 'open' | 'walkIn' | 'ride' | 'out';
  t: number;
  entrance: Entrance;
  from: number;
  /** A floor number, the roof, or (from the roof hut) down to the lobby. */
  to: number | 'roof';
  cabin: { kit: InteriorKit; view: LiftCabin } | null;
  /** Camera distance to restore after the ride. */
  distance: number;
}

/** A flight in progress (you're in the cabin). */
interface Flight {
  title: string;
  t: number;
  length: number;
  said: Set<string>;
  landed: boolean;
}

/** Who you meet behind the counter, per building (for talking). */
type TalkKind = 'library' | 'school' | 'museum' | 'fire' | 'station' | 'terminal' | 'mall' | 'hospital' | 'police' | 'tower' | 'cabin' | 'home' | 'church' | 'shop';
const TALK_EMOJI: Record<TalkKind, string> = {
  church: '🙏', library: '🧑‍🏫', school: '👩‍🏫', museum: '🧑‍🎨', fire: '🧑‍🚒', station: '🧑‍✈️', terminal: '🧑‍✈️', mall: '🧑‍💼', hospital: '🧑‍⚕️', police: '👮', tower: '💁', cabin: '💁', home: '👩‍🍳', shop: '🧑‍🍳',
};
const JOKES: StringKey[] = ['talkJoke1', 'talkJoke2', 'talkJoke3', 'talkJoke4', 'talkJoke5'];
const TALK_ROOMS: readonly string[] = ['library', 'school', 'museum', 'fire', 'station', 'terminal', 'mall', 'hospital', 'police', 'tower', 'cabin', 'home', 'church'];

function talkKind(room: RoomKind): TalkKind {
  return TALK_ROOMS.includes(room) ? (room as TalkKind) : 'shop';
}

/** How far into the building (from the door) the window snapshot is taken: inside it, so its own walls don't block the view. */
const INSET: Partial<Record<RoomKind, number>> = { church: 12, tower: 14, terminal: 10, mall: 10, hospital: 10, museum: 10, library: 8 };

/**
 * Going into buildings: near a public building's door, a shop front or an
 * office tower's revolving door, "E Go in" shows up. You walk up to the door
 * and through it while a loading card covers the switch; inside is a
 * furnished room with people (built on the fly, rendered on its own layer),
 * with windows that look out on the real street. Lifts go to more floors,
 * staff can be talked to, and the portal towers' lifts go up to the roof.
 * At the airport, the staff can put you on a flight: a walk-around cabin
 * that takes off, cruises above the clouds and lands in another town.
 */
export class Interiors implements GameSystem {
  private readonly engine: Engine;
  private readonly world: WorldGenerator;
  private readonly player: Player;
  private readonly cameraRig: CameraRig;
  private readonly atmosphere: Atmosphere;
  private readonly loading: LoadingScreen;
  private inside: Inside | null = null;
  private candidate: Entrance | null = null;
  private nearExit = false;
  /** Do you own this thing for your room already? (set by the home-decor system) */
  decorOwned: ((id: DecorId) => boolean) | null = null;
  /** Your pet's name, if you have one (set by the pet system). */
  petName: (() => string | null) | null = null;
  /** Seconds until the librarian shushes again. */
  private shush = 0;
  /** Seconds until the staff greet the explorer who just came in (−1: no greeting due). */
  private welcome = -1;
  private readonly welcomeRng = new Random(0x4e11);
  private nearby: Entrance[] = [];
  private scan = 0;
  private shownText: string | null = null;
  private env: THREE.Texture | null = null;
  private readonly panel: ChoicePanel;
  /** The staff member you're talking with (null: the lift panel, or nothing open). */
  private talking: Pedestrian | null = null;
  /** The view out of the windows of the room we're in. */
  private outsideRT: THREE.WebGLCubeRenderTarget | null = null;
  /** Walking up to a door before going in. */
  private approach: { e: Entrance; t: number } | null = null;
  private flight: Flight | null = null;
  private ride: Ride | null = null;
  private flightView: FlightView | null = null;
  /** Coins (shops cost money, flights need a ticket); set by main. */
  money: Money | null = null;
  /** Mass is being said in the church we're in: you can take a seat, and that's all. */
  mass: (() => boolean) | null = null;
  /** Something to know before going in ("Mass is on"). */
  doorNote: ((key: string) => string | null) | null = null;
  /** Watching the plane from outside (the cabin is still there). */
  private outside = false;
  private readonly outsideButton: HTMLButtonElement;

  constructor(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig, atmosphere: Atmosphere, loading: LoadingScreen) {
    this.engine = engine;
    this.world = world;
    this.player = player;
    this.cameraRig = cameraRig;
    this.atmosphere = atmosphere;
    this.loading = loading;
    // The explorer is drawn indoors too.
    player.mesh.traverse((o) => o.layers.enable(INTERIOR_LAYER));
    this.panel = new ChoicePanel(engine.uiRoot, () => this.closePanel());
    // During a flight: a button to watch the plane from outside (and back in).
    this.outsideButton = document.createElement('button');
    this.outsideButton.className = 'map-btn flight-view-btn';
    this.outsideButton.hidden = true;
    this.outsideButton.innerHTML = `${icon('camera')}${engine.i18n.t('flightOutside')}`;
    this.outsideButton.addEventListener('click', () => this.toggleOutside());
    notices(engine.uiRoot).appendChild(this.outsideButton);
    if (import.meta.env.DEV) engine.debug.set('interior', () => (this.inside ? `inside ${this.inside.entrance.room} f${this.inside.floor}${this.flight ? ` ✈ ${this.flight.t.toFixed(0)}/${this.flight.length.toFixed(0)}` : ''}` : this.candidate ? `door: ${this.candidate.key}` : ''));
  }

  get isInside(): boolean {
    return this.inside !== null;
  }

  /** The room you're in: which kind, its floor-center origin (world) and the storey (0 = with the street door). */
  get room(): { kind: RoomKind; key: string; origin: THREE.Vector3; floor: number } | null {
    const ins = this.inside;
    return ins ? { kind: ins.entrance.room, key: ins.entrance.key, origin: ins.kit.origin, floor: ins.floor } : null;
  }

  /** The room we're in, for whoever has something going on there (a service in church). */
  get hall(): { key: string; origin: THREE.Vector3; content: RoomContent; people: InteriorPeople } | null {
    const ins = this.inside;
    return ins && !this.loading.active ? { key: ins.entrance.key, origin: ins.kit.origin, content: ins.content, people: ins.people } : null;
  }

  /** A chat or lift panel is open (other systems keep their own prompts quiet meanwhile). */
  get panelOpen(): boolean {
    return this.panel.open;
  }

  /** On a plane right now. */
  get flying(): boolean {
    return this.flight !== null;
  }

  /** All entrances of public buildings (for the map). */
  get landmarks(): readonly Entrance[] {
    return LANDMARK_ENTRANCES;
  }

  update(dt: number): void {
    if (this.loading.active) return;
    const input = this.engine.input.snapshot;
    if (this.ride) {
      if (dt > 0) this.stepRide(dt);
      this.inside?.people.update(dt, this.player, this.atmosphere.hour);
      return;
    }
    if (this.inside) {
      this.updateInside(dt, input.interactPressed);
      return;
    }
    if (dt <= 0) return;
    // Walking up to the door: go in once there (or after a moment).
    if (this.approach) {
      this.approach.t -= dt;
      if (this.approach.t <= 0 || !this.player.autoWalking) {
        const e = this.approach.e;
        this.approach = null;
        void this.enter(e);
      }
      return;
    }
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    // On a portal tower's roof: the lift hut takes you back down.
    const p = this.player.renderPosition;
    const roof = !this.player.driving ? onTowerRoof(p.x, p.y - CENTER_OFFSET, p.z) : undefined;
    const atHut = roof && Math.hypot(p.x - roof.hutX, p.z - (roof.hutZ + 0.6)) < 1.8;
    if (atHut && roof) {
      this.prompt(t('liftDown'));
      if (input.interactPressed && this.engine.prompts.isTop('door')) {
        const e = LANDMARK_ENTRANCES.find((x) => x.key === `portalTower${roof.site}`);
        if (e) {
          // Walk into the hut, then ride down.
          this.prompt(null);
          this.player.walkTo(roof.hutX, roof.hutZ - 1.2, 1.4);
          this.ride = { stage: 'walkIn', t: 0, entrance: e, from: upperFloors('tower').length + 1, to: 0, cabin: null, distance: this.cameraRig.distance };
        }
      }
      return;
    }
    this.findCandidate(dt);
    const show = this.candidate && !this.player.driving && !this.player.busy;
    const note = show && this.candidate ? this.doorNote?.(this.candidate.key) : null;
    this.prompt(show && this.candidate ? `${t('goIn')}: ${t(this.candidate.title)}${note ? ` (${note})` : ''}` : null);
    if (show && this.candidate && input.interactPressed && this.engine.prompts.isTop('door')) this.walkIn(this.candidate);
  }

  private updateInside(dt: number, pressed: boolean): void {
    const ins = this.inside;
    if (!ins) return;
    ins.people.update(dt, this.player, this.atmosphere.hour);
    if (this.flight) this.fly(dt);
    if (this.welcome >= 0 && dt > 0) {
      this.welcome -= dt;
      if (this.welcome < 0) {
        const p = this.player.renderPosition;
        const host = ins.people.nearestStaff(p.x, p.z, 40);
        const quiet = ins.entrance.room === 'library';
        if (host) ins.people.greet(host, p.x, p.z, quiet ? '👋🤫📚' : this.welcomeRng.pick(['👋😊', '🙋', '😃👋', '👋🙂']));
      }
    }
    // Running in the library? The librarian looks up: "Ssst!"
    this.shush = Math.max(0, this.shush - dt);
    if (ins.entrance.room === 'library' && dt > 0 && this.shush <= 0 && Math.hypot(this.player.velocity.x, this.player.velocity.z) > PLAYER.walkSpeed + 0.8) {
      this.shush = 8;
      const p = this.player.renderPosition;
      const librarian = ins.people.nearestStaff(p.x, p.z, 60);
      if (librarian) ins.people.greet(librarian, p.x, p.z, '🤫');
      this.engine.events.emit('ui:toast', { icon: 'book', text: 'libraryShh' });
    }
    ins.content.animate?.(dt, this.altitude());
    const { kit } = ins;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const p = this.player.renderPosition;
    const o = kit.origin;
    const dz = p.z - (o.z + kit.size.depth / 2);
    const lift = liftSpot(kit.size.width, kit.size.depth);
    const canLeave = ins.floor === 0 && (!this.flight || this.flight.landed);
    this.nearExit = canLeave && Math.abs(p.x - o.x) < 2.2 && dz > -2.4;
    const nearLift = ins.floors.length > 0 && Math.abs(p.x - (o.x + lift.x)) < 1.8 && dz > -2.8;
    // (Which storey: compare the explorer's feet with the seat's or toilet's floor.)
    const feet = p.y - CENTER_OFFSET - o.y;
    const toilet = ins.content.toilets?.find((q) => Math.abs(p.x - (o.x + q.x)) < q.hx && Math.abs(p.z - (o.z + q.z)) < q.hz && Math.abs(feet - (q.y ?? 0)) < 1.5);
    const sitting = this.player.busy;
    const mass = this.mass?.() ?? false;
    const seat = !sitting ? this.seatNear(ins, p.x - o.x, p.z - o.z, feet, mass ? 2.6 : 0.75) : undefined;
    // Things to look at (a church's artworks, its info stand, a candle stand).
    const exhibit = this.nearExit || nearLift || toilet || seat || mass ? undefined : ins.content.exhibits?.find((e) => Math.hypot(p.x - (o.x + e.x), p.z - (o.z + e.z)) < e.radius && Math.abs(feet) < 1.5);
    const staff = this.nearExit || nearLift || toilet || seat || exhibit || mass ? null : ins.people.nearestStaff(p.x, p.z, 2.6);
    // Walk away and the conversation (or the lift panel) closes.
    if (this.panel.open && (this.talking ? Math.hypot(this.talking.pos.x - p.x, this.talking.pos.z - p.z) > 3.6 : !nearLift)) this.closePanel();
    if (this.panel.open) {
      this.prompt(null);
      if (pressed && dt > 0) this.closePanel();
      return;
    }
    this.prompt(this.nearExit ? t(this.flight ? 'flightExit' : 'goOut') : nearLift ? t('useLift') : toilet ? t('flightFlush') : seat ? t('sitDown') : exhibit ? exhibit.prompt : staff ? t('talkTo') : null);
    if (!pressed || dt <= 0 || !this.engine.prompts.isTop('door')) return;
    if (this.nearExit) void this.exit();
    else if (nearLift) this.openLift();
    else if (exhibit) {
      ins.content.onExhibit?.(exhibit.id);
      this.engine.events.emit('interior:exhibit', { key: ins.entrance.key, id: exhibit.id });
    }
    else if (toilet) {
      this.engine.events.emit('building:door', { revolving: true });
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'flightToilet' });
    } else if (seat) this.player.sit({ x: o.x + seat.x, y: o.y + (seat.y ?? 0), z: o.z + seat.z, facing: seat.facing });
    else if (staff) this.talk(staff);
  }

  /** The nearest free place to sit within reach. */
  private seatNear(ins: Inside, x: number, z: number, feet: number, reach: number): { x: number; z: number; facing: number; y?: number } | undefined {
    let best: { x: number; z: number; facing: number; y?: number } | undefined;
    let bestD = reach;
    for (const s of ins.content.seats ?? []) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d >= bestD || Math.abs(feet - (s.y ?? 0)) > 1.5 || (ins.content.sanctuary && ins.people.seatTaken(s.x, s.z))) continue;
      best = s;
      bestD = d;
    }
    return best;
  }

  /** Step up to the door and through it (the loading card fades in as you go). */
  private walkIn(e: Entrance): void {
    const inward = e.exitFacing + Math.PI;
    this.player.walkTo(e.x + Math.sin(inward) * 1.6, e.z + Math.cos(inward) * 1.6, 1.1);
    this.approach = { e, t: 0.75 };
    this.prompt(null);
    this.engine.events.emit('building:door', { revolving: e.room === 'tower' });
  }

  dispose(): void {
    this.leaveRoom();
    this.panel.root.remove();
    this.outsideButton.remove();
    this.env?.dispose();
  }

  /** Go straight into a building (dev tools / tests). */
  async enter(entrance: Entrance): Promise<void> {
    if (this.inside || this.loading.active) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    await this.loading.run(t(entrance.title), entrance.icon, () => this.build(entrance));
  }

  async exit(): Promise<void> {
    const inside = this.inside;
    if (!inside || this.loading.active) return;
    const e = inside.entrance;
    const arriving = this.flight !== null;
    this.engine.events.emit('building:door', { revolving: e.room === 'tower' });
    await this.loading.run(arriving ? this.flight?.title ?? '' : this.engine.i18n.t('outside'), arriving ? 'plane' : 'door', async () => {
      this.leaveRoom();
      await this.world.preload(e.exitX, e.exitZ);
      // Appear in the doorway and step out onto the street as the card fades.
      const f = e.exitFacing;
      const doorX = e.exitX - Math.sin(f) * 1.2;
      const doorZ = e.exitZ - Math.cos(f) * 1.2;
      const free = !arriving && !this.world.city.isInsideSolid(doorX, e.exitY + 0.9, doorZ);
      const sx = free ? doorX : e.exitX;
      const sz = free ? doorZ : e.exitZ;
      this.player.teleport(new THREE.Vector3(sx, e.exitY + CENTER_OFFSET + 0.05, sz), f);
      this.player.walkTo(e.exitX + Math.sin(f) * 1.4, e.exitZ + Math.cos(f) * 1.4, 1.6);
      this.cameraRig.setTarget(this.player, true);
    }, 900);
    if (arriving) this.engine.events.emit('ui:toast', { icon: 'plane', text: 'flightArrived' });
  }

  /** Leave the building instantly (map travel does its own loading card and teleport). */
  leaveNow(): void {
    this.leaveRoom();
  }

  private prompt(text: string | null): void {
    if (text === this.shownText) return;
    this.shownText = text;
    this.engine.prompts.set('door', text, 'door');
  }

  private findCandidate(dt: number): void {
    const p = this.player.renderPosition;
    const feetY = p.y - CENTER_OFFSET;
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.3;
      const pois = this.world.city.poisNear(p.x, p.z, 12);
      // Shop fronts, and office towers' lobby doors (but not the public buildings' own lobbies).
      const towers = pois.filter((q) => q.kind === 'lobby' && !LANDMARK_ENTRANCES.some((e) => Math.hypot(e.x - q.x, e.z - q.z) < 9) && this.world.map.layout.siteAt(q.x, q.z) >= 0);
      this.nearby = [...pois.filter((q) => q.kind === 'shop').map(shopEntrance), ...towers.map(towerEntrance)];
    }
    this.candidate = null;
    let best = Infinity;
    for (const e of [...LANDMARK_ENTRANCES, ...this.nearby]) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < e.radius && d < best && Math.abs(feetY - e.y) < 2) {
        best = d;
        this.candidate = e;
      }
    }
  }

  private roomEnvironment(): THREE.Texture {
    if (!this.env) {
      const pmrem = new THREE.PMREMGenerator(this.engine.renderer);
      this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    return this.env;
  }

  /**
   * A 360° snapshot of the city at the building (cube map), for the windows:
   * taken inside the building (its own walls are see-through from inside),
   * higher up for upper floors.
   */
  private captureOutside(entrance: Entrance, height: number, floor = 0): THREE.WebGLCubeRenderTarget {
    const tower = entrance.room === 'tower';
    const rt = new THREE.WebGLCubeRenderTarget(tower ? 768 : 384, { type: THREE.HalfFloatType });
    const inward = entrance.exitFacing + Math.PI;
    // Ground floor: from just outside the door (the street, trees and people right up close; the
    // building itself is behind, where these rooms have no windows). Higher up: from inside the
    // building, with the near plane reaching past its own walls so they're clipped away.
    const inset = floor === 0 ? -0.5 : (INSET[entrance.room] ?? 6) + 1.5;
    const cam = new THREE.CubeCamera(floor === 0 ? 0.5 : inset + (tower ? 10 : 6), 4000, rt);
    for (const c of cam.children) c.layers.set(0);
    cam.position.set(entrance.exitX + Math.sin(inward) * inset, entrance.exitY + height, entrance.exitZ + Math.cos(inward) * inset);
    // Clearer air for the view (the haze is thinned while the snapshot is taken).
    const fog = this.engine.scene.fog;
    const far = fog instanceof THREE.Fog ? fog.far : 0;
    const density = fog instanceof THREE.FogExp2 ? fog.density : 0;
    if (fog instanceof THREE.Fog) fog.far = far * 2.5;
    if (fog instanceof THREE.FogExp2) fog.density = density * 0.35;
    const playerVisible = this.player.mesh.visible;
    this.player.mesh.visible = false;
    // The sky dome follows the main camera (which may be up in an interior): bring it here for the snapshot.
    const camera = this.engine.camera;
    const saved = camera.position.clone();
    camera.position.copy(cam.position);
    this.engine.graphics.follow(cam.position);
    this.engine.scene.add(cam);
    cam.update(this.engine.renderer, this.engine.scene);
    this.engine.scene.remove(cam);
    camera.position.copy(saved);
    this.engine.graphics.follow(this.player.renderPosition);
    this.player.mesh.visible = playerVisible;
    if (fog instanceof THREE.Fog) fog.far = far;
    if (fog instanceof THREE.FogExp2) fog.density = density;
    return rt;
  }

  /**
   * Build floor `floor` of the building (0: the ground floor from its own
   * builder; higher: a themed upper floor) and put the explorer in it, at the
   * entrance or (`byLift`) in front of the lift.
   */
  private build(entrance: Entrance, floor = 0, byLift = false): void {
    const origin = new THREE.Vector3(entrance.x, INTERIOR_Y, entrance.z);
    this.outsideRT?.dispose();
    this.outsideRT = entrance.room === 'cabin' ? null : this.captureOutside(entrance, entrance.room === 'tower' ? 6 + floor * 40 : 2 + floor * 4.5, floor);
    const kit = new InteriorKit(this.engine.physics, this.roomEnvironment(), origin, this.atmosphere.night, this.outsideRT?.texture ?? null, entrance.exitFacing);
    const rng = new Random(entrance.seed + floor * 101);
    const floors = upperFloors(entrance.room);
    const theme = floors[floor - 1];
    const quality = this.engine.graphics.quality;
    kit.quality = quality;
    const ctx = { kit, i18n: this.engine.i18n, rng, seed: entrance.seed, quality, camera: this.engine.camera, viewportHeight: window.innerHeight };
    const content = theme ? buildFloor(ctx, entrance.room, theme) : BUILDERS[entrance.room](ctx);
    const liftDoors = floors.length > 0 ? buildLift(kit, floor, this.engine.i18n.t('lift')) : null;
    // Sunbeams, dust and mirroring floors, as in the churches.
    const daylight = roomDaylight(kit, entrance.room, quality, this.engine.camera, window.innerHeight);
    if (daylight) {
      const animate = content.animate;
      const dispose = content.dispose;
      content.animate = (dt, alt) => {
        daylight.update(dt);
        animate?.(dt, alt);
      };
      content.dispose = () => {
        daylight.dispose();
        dispose?.();
      };
    }
    kit.finish();
    const people = new InteriorPeople(origin, content, new Random(entrance.seed ^ 0x51f ^ (floor * 7919)), this.engine.i18n);
    people.listen((x, y, z, kid, text, id) => this.engine.events.emit('npc:say', { x, y, z, kid, text, id }));
    const shops: readonly RoomKind[] = ['toyshop', 'bakery', 'icecream', 'bookshop', 'grocery', 'petshop', 'flowers', 'sports'];
    people.counter = entrance.room === 'library' ? 'library' : !theme && shops.includes(entrance.room) ? 'shop' : null;
    this.engine.scene.add(kit.group, people.group);
    this.inside = { entrance, kit, people, content, floor: theme ? floor : 0, floors, liftDoors };
    // Step in through the door (or out of the lift), facing into the room; only the interior layer is drawn now.
    this.engine.camera.layers.set(INTERIOR_LAYER);
    this.player.indoors = true;
    this.player.setQuiet(entrance.room === 'church');
    this.player.saveOverride = { x: entrance.exitX, y: entrance.exitY, z: entrance.exitZ, facing: entrance.exitFacing };
    const lift = liftSpot(kit.size.width, kit.size.depth);
    const at = byLift ? new THREE.Vector3(origin.x + lift.x, 0, origin.z + lift.z - 0.45) : new THREE.Vector3(origin.x, 0, origin.z + kit.size.depth / 2 - 0.9);
    this.player.teleport(at.setY(origin.y + CENTER_OFFSET + 0.05), Math.PI);
    this.player.walkTo(at.x, at.z - 2.4, 1.6);
    this.cameraRig.setTarget(this.player, true);
    this.engine.events.emit('interior:changed', { inside: true, room: entrance.room, key: entrance.key });
    if (entrance.room === 'church') window.setTimeout(() => this.player.quiet && this.player.remindQuiet(), 1600);
    // Coming in through the front door: whoever works here looks up and says hello.
    this.welcome = !byLift && entrance.room !== 'cabin' ? 0.9 : -1;
  }

  // ---- the lift (and the roof) ------------------------------------------------------------

  private floorName(ins: Inside, floor: number): string {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const theme = ins.floors[floor - 1];
    return theme ? t(FLOOR_NAME[theme]) : `${t('floorGround')} · ${t(ins.entrance.title)}`;
  }

  private openLift(): void {
    const ins = this.inside;
    if (!ins) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    this.engine.input.releasePointer();
    this.talking = null;
    const choices = [0, ...ins.floors.map((_, i) => i + 1)].reverse().map((f) => ({
      label: `${f}  ${this.floorName(ins, f)}`,
      current: f === ins.floor,
      pick: (): void => {
        this.closePanel();
        if (f !== ins.floor) this.startRide(f);
      },
    }));
    const roof = ins.entrance.roof;
    if (roof) choices.unshift({ label: `🌀 ${t('floorRoof')}`, current: false, pick: () => {
      this.closePanel();
      this.startRide('roof');
    } });
    this.engine.events.emit('phone:beep', {});
    this.panel.show('🛗', t('lift'), t('liftAsk'), choices);
  }

  /** Press a button in the lift lobby: the doors open and in you go. */
  private startRide(to: number | 'roof'): void {
    const ins = this.inside;
    if (!ins || this.ride) return;
    this.prompt(null);
    this.engine.events.emit('phone:beep', {});
    this.ride = { stage: 'open', t: 0, entrance: ins.entrance, from: ins.floor, to, cabin: null, distance: this.cameraRig.distance };
  }

  private stepRide(dt: number): void {
    const r = this.ride;
    if (!r) return;
    r.t += dt;
    const ins = this.inside;
    const doors = ins?.liftDoors ?? null;
    switch (r.stage) {
      case 'open': {
        if (doors) setLiftDoors(doors, r.t / 0.7);
        if (r.t >= 0.7 && ins) {
          // Step into the lift.
          const lift = liftSpot(ins.kit.size.width, ins.kit.size.depth);
          this.player.walkTo(ins.kit.origin.x + lift.x, ins.kit.origin.z + lift.z + 0.4, 1.8);
          r.stage = 'walkIn';
          r.t = 0;
        }
        break;
      }
      case 'walkIn':
        if (r.t > 0.5 && doors) setLiftDoors(doors, 1 - (r.t - 0.5) / 0.6);
        if (!this.player.autoWalking || r.t > 1.9) this.enterCabin(r);
        break;
      case 'ride': {
        // The display counts the floors on the way.
        const top = upperFloors(r.entrance.room).length + 1;
        const to = r.to === 'roof' ? top : r.to;
        const dur = 1.4 + Math.abs(to - r.from) * 0.7;
        const n = Math.round(r.from + (to - r.from) * Math.min(1, r.t / dur));
        const label = r.to === 'roof' && n === top ? '🌀' : `${n}`;
        r.cabin?.view.show(label, r.t < dur ? (to > r.from ? 'up' : 'down') : 'none');
        if (r.t >= dur + 0.5) this.leaveCabin(r);
        break;
      }
      case 'out': {
        if (doors) setLiftDoors(doors, r.t < 1.6 ? r.t / 0.6 : 1 - (r.t - 1.6) / 0.6);
        if (r.t >= 2.3) {
          if (doors) setLiftDoors(doors, 0);
          this.ride = null;
        }
        break;
      }
    }
  }

  /** Into the lift car: the room you left is taken down, the doors are shut, the ride begins. */
  private enterCabin(r: Ride): void {
    this.leaveRoom(true);
    const e = r.entrance;
    const origin = new THREE.Vector3(e.x, INTERIOR_Y + 400, e.z);
    const kit = new InteriorKit(this.engine.physics, this.roomEnvironment(), origin, this.atmosphere.night);
    const view = buildLiftCabin(kit, this.engine.i18n);
    kit.finish();
    this.engine.scene.add(kit.group);
    r.cabin = { kit, view };
    this.engine.camera.layers.set(INTERIOR_LAYER);
    this.player.indoors = true;
    // Turn round to face the doors; the camera looks back at you (with the mirror behind).
    this.player.teleport(new THREE.Vector3(origin.x, origin.y + CENTER_OFFSET + 0.05, origin.z - 0.3), 0);
    this.cameraRig.setTarget(this.player, true);
    this.cameraRig.yaw = 0.35;
    this.cameraRig.pitch = 0.12;
    this.cameraRig.distance = CAMERA.minDistance;
    this.engine.events.emit('building:door', { revolving: false });
    r.stage = 'ride';
    r.t = 0;
  }

  /** Ding! Out of the car onto the new floor (or the roof). */
  private leaveCabin(r: Ride): void {
    this.engine.events.emit('phone:beep', {});
    r.cabin?.kit.dispose();
    r.cabin = null;
    this.cameraRig.distance = r.distance;
    if (r.to === 'roof') {
      const roof = r.entrance.roof;
      this.ride = null;
      this.player.indoors = false;
      this.engine.camera.layers.set(0);
      if (!roof) return;
      this.player.teleport(new THREE.Vector3(roof.x, roof.y + CENTER_OFFSET + 0.05, roof.z - 0.6), roof.facing);
      this.player.walkTo(roof.x, roof.z + 1.8, 1.6);
      this.cameraRig.setTarget(this.player, true);
      this.engine.events.emit('interior:changed', { inside: false, room: null, key: null });
      this.engine.events.emit('ui:toast', { icon: 'map', text: 'portalHint' });
      return;
    }
    this.build(r.entrance, r.to, true);
    r.stage = 'out';
    r.t = 0;
  }

  private async goToFloor(floor: number): Promise<void> {
    const ins = this.inside;
    if (!ins || this.loading.active) return;
    const entrance = ins.entrance;
    await this.loading.run(this.floorName(ins, floor), 'door', () => {
      this.leaveRoom();
      this.build(entrance, floor, true);
    }, 700);
  }

  /** Out of the lift hut onto the portal tower's roof. */
  private async goToRoof(): Promise<void> {
    const roof = this.inside?.entrance.roof;
    if (!roof || this.loading.active) return;
    await this.loading.run(this.engine.i18n.t('floorRoof'), 'door', async () => {
      this.leaveRoom();
      await this.world.preload(roof.x, roof.z);
      this.player.teleport(new THREE.Vector3(roof.x, roof.y + CENTER_OFFSET + 0.05, roof.z), roof.facing);
      this.player.walkTo(roof.x, roof.z + 1.6, 1.4);
      this.cameraRig.setTarget(this.player, true);
    }, 800);
    this.engine.events.emit('ui:toast', { icon: 'map', text: 'portalHint' });
  }

  // ---- flying ------------------------------------------------------------------------------

  /** The airport staff's flight list: every town (landing at its little airfield) or a sightseeing round trip. */
  private flightChoices(): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const choices: Choice[] = SITES.map((site, s) => ({ label: `✈️ ${t(site.name)} · 🪙${FLIGHT_PRICE}`, pick: () => void this.board(s) }));
    choices.push({ label: `🔁 ${t('flightRound')} · 🪙${ROUND_PRICE}`, pick: () => void this.board(-1) });
    choices.push({ label: `👋 ${t('talkBye')}`, pick: () => this.closePanel() });
    this.panel.show('🧑‍✈️', t('talkStaff_terminal'), t('flightAsk'), choices);
  }

  /** Board a flight to town `site` (-1: a round trip back to this airport). */
  private async board(site: number): Promise<void> {
    if (this.loading.active) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    // A ticket first.
    const price = site >= 0 ? FLIGHT_PRICE : ROUND_PRICE;
    if (this.money && !this.money.spend(price, 'moneyTicket')) {
      this.panel.show('🧑‍✈️', t('talkStaff_terminal'), `${t('moneyNotEnough')} (🪙${this.money.wallet} / ${price})`, [{ label: `👋 ${t('talkBye')}`, pick: () => this.closePanel() }]);
      return;
    }
    this.closePanel();
    // You land at the destination's airfield; the shuttle drops you on the plaza by its portal tower.
    const tower = site >= 0 ? portalTowers()[site] : undefined;
    const term = AIRPORT.terminal;
    const home = { x: (term.x0 + term.x1) / 2, z: term.z0 - 8, y: this.world.heightAt((term.x0 + term.x1) / 2, term.z0 - 8) };
    const dest = tower ? { x: tower.doorX + 6, z: tower.doorZ + 6, y: TOP } : home;
    const name = site >= 0 ? t(SITES[site]?.name ?? 'siteWonder') : t('flightRound');
    const cabin: Entrance = {
      key: 'flight', room: 'cabin', title: 'flightTitle', icon: 'plane',
      x: (term.x0 + term.x1) / 2, y: home.y, z: term.z1 + 40, radius: 0,
      exitX: dest.x, exitY: Math.max(dest.y, this.world.heightAt(dest.x, dest.z)), exitZ: dest.z, exitFacing: Math.PI,
      seed: 4242 + site,
    };
    const dist = tower ? Math.hypot(tower.x - home.x, tower.z - home.z) : 2000;
    const length = Math.min(120, 60 + dist / 70);
    this.flight = { title: `🛬 ${name}`, t: 0, length, said: new Set(), landed: false };
    await this.loading.run(`${t('flightTitle')} → ${name}`, 'plane', () => {
      this.leaveRoom(true);
      this.build(cabin);
      // The real plane out there (window views, the outside camera); the world streams around it.
      const view = new FlightView(this.engine, this.world, tower ? new THREE.Vector3(tower.x, 0, tower.z) : null, length);
      this.flightView = view;
      this.world.follow(view.target);
      this.atmosphere.follow(view.target);
      const pane = this.inside?.content.windowMaterial;
      if (pane) {
        pane.map = view.windowTexture;
        pane.emissiveMap = view.windowTexture;
        pane.emissiveIntensity = 1.1;
        pane.needsUpdate = true;
      }
      this.inside?.people.setHold(true);
      this.outsideButton.hidden = false;
    }, 1200);
  }

  /** Switch between sitting in the cabin and watching the plane fly from outside. */
  private toggleOutside(): void {
    const view = this.flightView;
    if (!view) return;
    this.outside = !this.outside;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    if (this.outside) {
      this.engine.camera.layers.set(0);
      this.cameraRig.setTarget(view.target, true);
    } else {
      this.engine.camera.layers.set(INTERIOR_LAYER);
      this.cameraRig.setTarget(this.player, true);
    }
    this.outsideButton.innerHTML = this.outside ? `${icon('seat')}${t('flightInside')}` : `${icon('camera')}${t('flightOutside')}`;
  }

  /** The flight's over: no more plane out there, the world follows the explorer again. */
  private endFlightView(): void {
    const view = this.flightView;
    if (!view) return;
    if (this.outside) this.toggleOutside();
    view.dispose();
    this.flightView = null;
    this.world.follow(this.player);
    this.atmosphere.follow(this.player);
    this.outsideButton.hidden = true;
    this.engine.events.emit('flight:sound', { on: false, thrust: 0, rumble: 0 });
  }

  /** 0 on the ground … 1 cruising (for the window view). */
  private altitude(): number {
    const f = this.flight;
    if (!f) return 0;
    const up = THREE.MathUtils.smoothstep(f.t, 8, 22);
    const down = 1 - THREE.MathUtils.smoothstep(f.t, f.length - 22, f.length - 6);
    return Math.min(up, down);
  }

  /** The flight's script: doors close, take-off, cruising (walk around!), descent, landing. */
  private fly(dt: number): void {
    const f = this.flight;
    if (!f || dt <= 0) return;
    f.t += dt;
    const say = (key: StringKey, at: number, seatbelts?: boolean): void => {
      if (f.t >= at && !f.said.has(key)) {
        f.said.add(key);
        this.engine.events.emit('flight:chime', {});
        this.engine.events.emit('ui:toast', { icon: 'plane', text: key });
        if (seatbelts !== undefined) this.inside?.people.setHold(seatbelts);
      }
    };
    say('flightWelcome', 1, true);
    say('flightTakeoff', 8);
    say('flightCruise', 26, false);
    say('flightDescend', f.length - 24, true);
    say('flightLanded', f.length - 2);
    if (f.t >= f.length - 2 && !f.landed) {
      f.landed = true;
      this.engine.events.emit('flight:landed', {});
      // Back to your seat for getting off.
      if (this.outside) this.toggleOutside();
    }
    this.flightView?.update(dt, Math.min(f.t, f.length));
    // Engine power and the wheels on the runway, for the cabin sound.
    const len = f.length;
    const thrust = f.t < 8 ? 0.25 : f.t < 24 ? 1 : f.t < len - 22 ? 0.55 : f.t < len - 6 ? 0.3 : f.t < len - 3 ? 0.85 : 0.2;
    const rumble = f.t < 20 || (f.t > len - 6 && f.t < len) ? (f.t < 8 ? 0.3 : 0.7) : 0;
    this.engine.events.emit('flight:sound', { on: true, thrust, rumble });
    // A gentle rumble on the runway and a little turbulence up high (inside only).
    if (this.outside) return;
    const a = this.altitude();
    const shake = (f.t < 22 && f.t > 6 ? 0.03 : 0) + (a > 0.9 ? Math.sin(f.t * 1.7) * 0.004 : 0) + (f.t > len - 8 && f.t < len - 3 ? 0.04 : 0);
    if (shake) this.engine.camera.position.y += (Math.random() - 0.5) * shake;
  }

  // ---- talking with staff ------------------------------------------------------------------

  private talk(staff: Pedestrian): void {
    const ins = this.inside;
    if (!ins) return;
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const kind = talkKind(ins.entrance.room);
    const p = this.player.renderPosition;
    this.engine.input.releasePointer();
    this.talking = staff;
    ins.people.greet(staff, p.x, p.z, '👋😊');
    const show = (text: string): void => {
      const choices = [
        { label: `❓ ${t('talkAskJob')}`, pick: () => show(t(`talkJob_${kind}` as StringKey)) },
        { label: `💡 ${t('talkAskTip')}`, pick: () => show(t(`talkTip_${kind}` as StringKey)) },
        { label: `😂 ${t('talkAskJoke')}`, pick: () => show(t(JOKES[Math.floor(Math.random() * JOKES.length)] ?? 'talkJoke1')) },
        { label: `👋 ${t('talkBye')}`, pick: () => this.closePanel() },
      ];
      // What you can ask for here (a loaf of bread, a check-up, a story…).
      for (const svc of [...servicesFor(ins.entrance.room, ins.entrance.seed)].reverse()) {
        const owned = svc.decor !== undefined && (this.decorOwned?.(svc.decor) ?? false);
        const label = svc.decor
          ? `🛍️ ${DECOR[svc.decor].emoji} ${t(DECOR[svc.decor].name)}${owned ? ' ✓' : ` · 🪙${svc.price ?? 0}`}`
          : `🙋 ${t(svc.ask)}${svc.price ? ` · 🪙${svc.price}` : ''}`;
        choices.unshift({ label, pick: () => this.serve(svc, staff, show) });
      }
      // At the airport you can book a flight.
      if (kind === 'terminal') choices.unshift({ label: `✈️ ${t('talkFly')}`, pick: () => this.flightChoices() });
      // In a church the guide can tell you its story (opens the museum panel).
      if (kind === 'church') choices.unshift({ label: `📖 ${t('talkReadChurch')}`, pick: () => {
        this.closePanel();
        this.engine.events.emit('interior:exhibit', { key: ins.entrance.key, id: 'info' });
      } });
      this.panel.show(TALK_EMOJI[kind], t(`talkStaff_${kind}` as StringKey), text, choices);
      this.engine.events.emit('npc:say', { x: staff.pos.x, y: staff.pos.y + 1.6, z: staff.pos.z, kid: false, text: '💬', id: staff.id });
    };
    show(t(`talkGreet_${kind}` as StringKey));
  }

  /** Do what was asked: hand something over, give you your energy back, put you to bed… */
  private serve(svc: Service, staff: Pedestrian, show: (text: string) => void): void {
    const t = this.engine.i18n.t.bind(this.engine.i18n);
    const ins = this.inside;
    const money = this.money;
    // Things you have already: no need to buy them twice.
    if (svc.decor && this.decorOwned?.(svc.decor)) {
      show(t('decorAlready'));
      return;
    }
    const pet = this.petName?.() ?? null;
    if (svc.pet && pet) {
      show(`${t('petAlready')} ${pet} ❤️`);
      return;
    }
    // Paying first (not enough in your wallet: a friendly tip where to get some).
    if (svc.price && money && !money.spend(svc.price, svc.decor ? 'svcDecorAsk' : svc.ask)) {
      show(`${t('moneyNotEnough')} (🪙${money.wallet} / ${svc.price})`);
      return;
    }
    if (ins) this.engine.events.emit('service:used', { room: ins.entrance.room, ask: svc.ask });
    // Something for your room: it's delivered home, ready to put in place.
    if (svc.decor) {
      staff.waveTimer = 1.2;
      this.engine.events.emit('decor:bought', { id: svc.decor });
      this.engine.events.emit('item:used', { id: 'decor', action: 'gift' });
      show(`${DECOR[svc.decor].emoji} ${t('svcDecorDone')}`);
      return;
    }
    // A pet: pick a name, and it's yours.
    if (svc.pet) {
      const kind = svc.pet;
      const emoji = kind === 'dog' ? '🐶' : '🐱';
      this.panel.show(emoji, t(kind === 'dog' ? 'petDog' : 'petCat'), t('svcPetName'), PET_NAMES[kind].map((name) => ({
        label: `${emoji} ${name}`,
        pick: () => {
          this.engine.events.emit('pet:adopt', { kind, name });
          this.engine.events.emit('npc:gift', { x: staff.pos.x, y: staff.pos.y + 1.6, z: staff.pos.z });
          show(`${emoji} ${name}! ${t('svcPetAdopted')}`);
        },
      })));
      return;
    }
    // Painting your room: choose a color.
    if (svc.effect === 'paint') {
      this.panel.show('🎨', t('talkStaff_home'), t('svcPaintAsk'), PAINTS.map((p) => ({
        label: `${p.emoji} ${t(p.name)}`,
        pick: () => {
          this.engine.events.emit('decor:paint', { color: p.color });
          show(`🎨 ${t('svcPaintDone')}`);
        },
      })));
      return;
    }
    // The bank, and pocket money at home.
    if (svc.money && money) {
      const coins = (n: number): string => `🪙 ${n}`;
      if (svc.money === 'deposit') {
        const n = money.deposit();
        show(n > 0 ? `${t('bankDeposit')} ${coins(n)} → ${t('moneyBank')}: ${coins(money.bank)}` : t('bankNothing'));
      } else if (svc.money === 'withdraw') {
        const n = money.withdraw(20);
        show(n > 0 ? `${t('bankWithdraw')} ${coins(n)}. ${t('moneyBank')}: ${coins(money.bank)}` : t('bankEmpty'));
      } else if (svc.money === 'balance') {
        show(`${t('moneyWallet')}: ${coins(money.wallet)} · ${t('moneyBank')}: ${coins(money.bank)}. ${t('bankInterestTip')}`);
      } else {
        const n = money.allowance();
        show(n > 0 ? `${t('svcPocket')} ${coins(n)}` : t('svcPocketDone'));
      }
      staff.waveTimer = 1.2;
      return;
    }
    staff.waveTimer = 1.2;
    ins?.people.greet(staff, this.player.renderPosition.x, this.player.renderPosition.z, svc.item ? '🎁😊' : '😊👍');
    if (svc.item) this.engine.events.emit('item:receive', { id: svc.item });
    if (svc.effect === 'energy') {
      this.player.actions.stamina = 1;
      this.engine.events.emit('ui:toast', { icon: 'help', text: 'svcEnergyToast' });
    }
    if (svc.effect === 'hearts') this.engine.events.emit('npc:gift', { x: staff.pos.x, y: staff.pos.y + 1.6, z: staff.pos.z });
    if (svc.effect === 'sleep') {
      this.closePanel();
      void this.loading.run(t('svcSleeping'), 'moon', () => {
        this.atmosphere.hour = 7.5;
        this.player.actions.stamina = 1;
      }, 2400).then(() => this.engine.events.emit('ui:toast', { icon: 'sun', text: 'svcSlept' }));
      return;
    }
    show(t(svc.answer));
  }

  private closePanel(): void {
    this.panel.hide();
    this.talking = null;
  }

  /** `keepFlight`: boarding a plane from inside the terminal (the flight was just set up). */
  private leaveRoom(keepFlight = false): void {
    this.closePanel();
    if (!keepFlight) {
      this.flight = null;
      this.endFlightView();
    }
    if (!this.inside) return;
    this.outsideRT?.dispose();
    this.outsideRT = null;
    this.inside.content.dispose?.();
    this.inside.people.dispose();
    this.inside.kit.dispose();
    this.inside = null;
    this.engine.camera.layers.set(0);
    this.player.indoors = false;
    this.player.setQuiet(false);
    this.player.saveOverride = null;
    this.prompt(null);
    this.engine.events.emit('interior:changed', { inside: false, room: null, key: null });
  }
}
