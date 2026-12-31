import type { IconName } from '../ui/icons';
import type { StringKey } from './I18n';
import type { InputDevice } from './Input';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/**
 * Every event in the game and its payload type. Systems talk to each other
 * only through these events (plus read-only access to Engine services).
 * Add new events here as phases introduce new systems.
 */
export interface GameEvents {
  'state:changed': { from: string | null; to: string };
  'ui:pauseToggle': Record<string, never>;
  /** Another choice in the menu lit up. */
  'ui:move': Record<string, never>;
  'input:device': { device: InputDevice };
  'player:jump': { position: Vec3Like };
  'player:land': { impactSpeed: number; position: Vec3Like; roll: boolean };
  'player:doubleJump': { position: Vec3Like };
  /** Hard turn at speed, or a running footstep: a little dust. */
  'player:dust': { position: Vec3Like; amount: number };
  'player:glide': { open: boolean };
  'player:climb': { height: number };
  'player:respawn': { position: Vec3Like };
  'player:water': { inWater: boolean };
  /** The jetpack went on/off the explorer's back. */
  'player:jetpack': { on: boolean };
  /** The jetpack started or stopped firing. */
  'player:thrust': { on: boolean };
  /** A lightsaber swing (harmless: whoosh and sparkles). */
  'player:swing': { position: Vec3Like; color: number };
  /** The lightsaber was switched on or off. */
  'saber:toggle': { on: boolean; color: number; position: Vec3Like };
  /** A lightsaber show: a trick, and the end of a show (what the audience gave). */
  'saber:trick': { name: string; points: number };
  'saber:show': { points: number; audience: number; coins: number };
  /** The phone was opened or closed. */
  'phone:open': { open: boolean };
  /** The phone is ringing out (calling someone), or a key was tapped. */
  'phone:ring': Record<string, never>;
  'phone:beep': Record<string, never>;
  /** Someone on the phone said something (the voice babbles along). */
  'phone:say': { text: string };
  /** A damaged car puffs smoke from under the hood (amount 0..1). */
  'vehicle:smoke': { x: number; y: number; z: number; amount: number };
  /** A wrench at work (garage repairs, the breakdown mechanic). */
  'garage:clink': { x: number; y: number; z: number };
  /** A vehicle door opens as the explorer climbs in or out. */
  'vehicle:door': { x: number; y: number; z: number };
  /** Inside a flying plane (every frame): engine power and wheel rumble 0..1; on = false when the flight's over. */
  'flight:sound': { on: boolean; thrust: number; rumble: number };
  /** The two-tone chime before a cabin announcement. */
  'flight:chime': Record<string, never>;
  /** A garbage truck's compactor crunches a load. */
  'city:compactor': { x: number; y: number; z: number };
  /** Money changed (wallet and bank balance; `delta`: change in the wallet, for the HUD pop). */
  'money:changed': { wallet: number; bank: number; delta: number; reason: string };
  /** Someone gives the explorer money (a reward, a thank-you). */
  'money:reward': { amount: number; reason: string };
  /** Tried to pay but there wasn't enough in the wallet. */
  'money:short': { amount: number };
  /** A coin picked up from the ground. */
  'money:coin': { x: number; y: number; z: number; value: number };
  /** Put an item in the explorer's backpack (given by someone). */
  'item:receive': { id: string };
  /** Whoosh through a portal (sparkles where you leave and where you arrive). */
  'portal:travel': { x: number; y: number; z: number };
  /** The explorer steps through a building's door (on the way in or out). */
  'building:door': { revolving: boolean };
  /** The car being driven was repaired (garage or mechanic). */
  'vehicle:repaired': { x: number; y: number; z: number };
  /** A cat stuck up a tree meows. */
  'emergency:meow': { x: number; y: number; z: number };
  /** A car from the dealer floated down and landed. */
  'car:delivered': { x: number; y: number; z: number };
  /** A jump on a secret stone (count 1, 2, 3 within the time window). */
  'secret:hop': { count: number; position: Vec3Like };
  /** The lightsaber was found for the very first time. */
  'secret:found': { position: Vec3Like };
  /** The player changed into another figure. */
  'player:figure': { figure: import('../entities/AvatarFigures').FigureId };
  'graphics:quality': { quality: string; automatic: boolean };
  /** What pressing "use" would do right now (for the on-screen prompt). */
  'vehicle:prompt': { action: 'enter' | 'exit' | 'slowDown' | 'land' | null };
  /** The "E …" action prompt currently shown (null: none). */
  'action:prompt': { prompt: import('./Prompts').PromptEntry | null };
  'player:wave': { position: Vec3Like };
  /** Something happened near you in town and you called for help, helped yourself, or left it to others. */
  'community:incident': { kind: string; outcome: 'called' | 'ignored' | 'helped' };
  /** You helped a neighbour (task kind and who). */
  'community:helped': { task: string; resident: string };
  /** What you decided about a robber you stopped. */
  'community:robber': { robber: string; choice: 'police' | 'forgive' | 'restore'; changed: boolean };
  /** The neighbourhood's level (0..100), for quests. */
  'community:society': { level: number };
  /** The web hero swings or flies by (people look up), and things the web hero does. */
  'hero:fly': { position: Vec3Like; speed: number };
  'hero:web': { x: number; y: number; z: number; on: boolean };
  'hero:trick': { name: string; points: number };
  'hero:land': { points: number; combo: number };
  'hero:rescue': { kind: string };
  'hero:powers': { on: boolean };
  /** Your pet barks or meows (for the sound). */
  'pet:sound': { x: number; y: number; z: number; kind: 'dog' | 'cat'; size: number };
  /** A pet came home with you from the pet shop. */
  'pet:adopt': { kind: 'dog' | 'cat'; name: string };
  /** Something for your room was bought / placed (count: how many spots are filled). */
  'decor:bought': { id: string };
  'decor:placed': { count: number };
  /** The bedroom walls get a new color (0: plain again). */
  'decor:paint': { color: number };
  /** You got on a fun park ride. */
  'park:ride': { ride: string };
  /** You asked staff for something (room kind and what you asked). */
  'service:used': { room: string; ask: string };
  /** A flight landed with you on board. */
  'flight:landed': Record<string, never>;
  /** A shift is finished (`kinds`: how many different jobs you have done). */
  'job:done': { id: string; kinds: number };
  /** A quest was completed. */
  'quest:done': { id: string };
  /** Switched between first and third person. */
  /** The round mini map was shown or put away. */
  'ui:miniMap': { shown: boolean };
  'camera:mode': { firstPerson: boolean };
  /** The explorer starts dancing (people nearby may join in). */
  'player:dance': { position: Vec3Like };
  /** The explorer ran into something solid at speed and tumbled (cartoon, harmless). */
  'player:tumble': { position: Vec3Like };
  'player:tired': { tired: boolean };
  'player:sled': { on: boolean };
  'player:slip': { position: Vec3Like };
  /** The explorer bumped into a pedestrian (they react). */
  'player:bumpPerson': { position: Vec3Like; speed: number };
  /** Riding a bus or taxi as a passenger. */
  'ride:changed': { kind: 'bus' | 'taxi' | null };
  'backpack:changed': Record<string, never>;
  /** Someone said something (a speech bubble appeared): voices babble along. */
  'npc:say': { x: number; y: number; z: number; kid: boolean; text: string; id: number };
  /** A brass band or a dance in the street (`turn`: which bar of the tune), and you lent someone a hand there. */
  'street:sound': { kind: 'band' | 'beat'; x: number; y: number; z: number; turn: number };
  'street:helped': { kind: string };
  /** A present was handed to someone (hearts!). */
  'npc:gift': { x: number; y: number; z: number };
  /** A bus or taxi opened its doors at the curb. */
  'transit:doors': { kind: 'bus' | 'taxi'; x: number; y: number; z: number; summoned: boolean };
  /** The explorer used something from the backpack. */
  'item:used': { id: string; action: string };
  'backpack:open': { open: boolean };
  'ball:bounce': { x: number; y: number; z: number; speed: number };
  /** Pigeons took off. */
  'birds:flutter': { x: number; y: number; z: number };
  'interior:changed': { inside: boolean; room: string | null; key: string | null };
  /** Pressed E at something to look at inside (a church's artwork, info stand or candles). */
  'interior:exhibit': { key: string; id: string };
  /** A real church was visited (count: how many different ones so far). */
  'church:visited': { id: string; count: number };
  /** You sat through Mass until the blessing; a service begins or ends in the church you're in; what you hear of it. */
  'church:mass': { id: string };
  'church:service': { on: boolean };
  'church:sound': { kind: 'organ' | 'chant' | 'altarBell'; x: number; y: number; z: number; turn?: number };
  /** A place was reached for the first time (it now shows on the map). */
  'map:discovered': { id: string };
  'vehicle:enter': { kind: string };
  'vehicle:exit': { kind: string };
  /** A soft, harmless bump (stars pop out). */
  'vehicle:bump': { x: number; y: number; z: number; strength: number };
  /** Tidy driving: something you did well or not so well, and every hundred points. */
  'drive:tidy': { kind: 'speed' | 'red' | 'bump' | 'road' | 'side' | 'waited' | 'rank' };
  'drive:points': { points: number };
  /** Racing: on the grid, and over the line. */
  'race:start': { mode: 'race' | 'trial' };
  'race:done': { mode: 'race' | 'trial'; place: number; of: number };
  /** A small game was played to the end (`total`: all your stars together). */
  'game:done': { id: string; stars: number; total: number };
  /** A story or mission came to one of its endings (`found`: how many of its endings you've seen; `missions`: short ones played). */
  'story:end': { script: string; ending: string; found: number; of: number; missions: number };
  /** Sounds of a race or a small game (`note`: which key, for the bells). */
  'play:sound': { kind: 'tick' | 'go' | 'good' | 'bad' | 'win' | 'note'; note?: number };
  /** You got into the cable car; the chapel bell strikes. */
  'alps:cable': { up: boolean };
  'bell:ring': Vec3Like;
  /** A short, friendly notice (icon + translated text) shown at the top of the screen. */
  'ui:toast': { icon: IconName; text: StringKey };
  /** About once a second: time of day and weather for the HUD. */
  'atmosphere:status': { clock: string; weather: string; night: boolean; cycle: boolean; snow: boolean };
  'save:written': { ok: boolean };
  'save:loaded': { found: boolean };
}

export type EventName = keyof GameEvents;
type Handler<T> = (payload: T) => void;

/** Small, typed publish/subscribe bus. */
export class EventBus {
  private readonly handlers = new Map<EventName, Set<Handler<unknown>>>();

  /** Subscribe; returns an unsubscribe function. */
  on<K extends EventName>(type: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<unknown>);
    return () => this.off(type, handler);
  }

  /** Subscribe for exactly one delivery. */
  once<K extends EventName>(type: K, handler: Handler<GameEvents[K]>): () => void {
    const off = this.on(type, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off<K extends EventName>(type: K, handler: Handler<GameEvents[K]>): void {
    this.handlers.get(type)?.delete(handler as Handler<unknown>);
  }

  emit<K extends EventName>(type: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    // Copy so handlers may unsubscribe while we iterate.
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[EventBus] handler for "${type}" failed`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
