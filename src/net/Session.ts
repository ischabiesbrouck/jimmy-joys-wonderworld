import { PLAYER_NAMES } from '../config/playerNames';
import { Link, publicAddress } from './Link';
import {
  type AvatarMove, hash, isIndex, isMove, MAX_PLAYERS, type Member, packState, type PlayerState, PROTOCOL, readMembers, readSky, readState, type Sky,
} from './protocol';
import { Signal, SignalError } from './Signal';

/**
 * - `found`: there is a game on this wifi, you may ask to join it;
 * - `asking`: waiting for the one who opened the game to say yes;
 * - `host`: your game is open to others; `guest`: you're in someone else's.
 */
export type Phase = 'off' | 'searching' | 'found' | 'asking' | 'guest' | 'host';
export type Note = 'offline' | 'noGame' | 'declined' | 'full' | 'ended' | 'noConnection';

interface Guest {
  link: Link;
  id: number;
  name: number;
  /** Connected, asked to come in, or playing along. */
  stage: 'new' | 'asking' | 'in';
}

const PREFIX = `jjww${PROTOCOL}`;
/** No letters or digits that look alike. */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const CONNECT_MS = 14_000;
/** Strangers at the door at the same time. */
const MAX_WAITING = 6;
const RETRY_MS = 10_000;

export const HOST_ID = 0;

/** What somebody typed, as a code: capitals, and no spaces or dashes. */
export const cleanCode = (text: string): string => [...text.toUpperCase()].filter((c) => LETTERS.includes(c)).join('').slice(0, CODE_LENGTH);
export const isCode = (code: string): boolean => code.length === CODE_LENGTH;

const wifiId = (address: string): string => `${PREFIX}-w-${hash(address).toString(16)}${hash(`wonderworld ${address}`, 0x9747b28c).toString(16)}`;
const codeId = (code: string): string => `${PREFIX}-c-${code}`;
const randomText = (length: number): string => Array.from(crypto.getRandomValues(new Uint8Array(length)), (v) => LETTERS[v % LETTERS.length]).join('');

/**
 * Playing together without a server of our own. Whoever starts first opens
 * a game under an id made from the internet address of the wifi, so the next
 * one on the same wifi finds it by itself; friends elsewhere use the code.
 * All others are connected to that first player, who passes things on and
 * decides who comes in.
 */
export class Session {
  phase: Phase = 'off';
  note: Note | null = null;
  /** To join from somewhere else. */
  code: string | null = null;
  /** Your place in the list of names. */
  name = Math.floor(Math.random() * PLAYER_NAMES.length);
  /** Everyone playing, you included. */
  members: Member[] = [];
  me = HOST_ID;
  /** Who opened the game that was found. */
  hostName = 0;

  onChange: (() => void) | null = null;
  onState: ((id: number, state: PlayerState) => void) | null = null;
  onMove: ((id: number, move: AvatarMove) => void) | null = null;
  onSky: ((sky: Sky) => void) | null = null;

  private readonly guests: Guest[] = [];
  private readonly boards: Signal[] = [];
  private host: Link | null = null;
  private nextId = 1;
  /** Goes up with every new start: whatever an earlier attempt still had running stops by itself. */
  private run = 0;

  /** People at the door. */
  get waiting(): Member[] {
    return this.guests.filter((g) => g.stage === 'asking').map(({ id, name }) => ({ id, name }));
  }

  get together(): boolean {
    return this.phase === 'host' || this.phase === 'guest';
  }

  /** Look for a game on this wifi; there is none: open one. */
  async start(): Promise<void> {
    const run = this.begin();
    const address = await publicAddress();
    if (run !== this.run) return;
    if (address) {
      const id = wifiId(address);
      try {
        const board = await Signal.open(id);
        if (run !== this.run) return board.close();
        return await this.openGame(run, board, id);
      } catch (e) {
        if (run !== this.run) return;
        if (!(e instanceof SignalError) || e.reason === 'offline') return this.stop('offline');
      }
      // Somebody is there already.
      if (await this.connect(run, id, false)) return;
      if (run !== this.run) return;
    }
    await this.openGame(run, null, '');
  }

  /** Open a game of your own, only for those who get the code. */
  async startOwn(): Promise<void> {
    await this.openGame(this.begin(), null, '');
  }

  async join(typed: string): Promise<void> {
    const code = cleanCode(typed);
    if (!isCode(code)) return this.stop('noGame');
    const run = this.begin();
    if ((await this.connect(run, codeId(code), true)) || run !== this.run) return;
    this.stop(this.note ?? 'noGame');
  }

  /** "May I join in?" */
  ask(): void {
    if (this.phase !== 'found') return;
    this.phase = 'asking';
    this.host?.send({ k: 'ask' });
    this.changed();
  }

  /** Let someone in (or not). */
  answer(id: number, yes: boolean): void {
    const g = this.guests.find((other) => other.id === id && other.stage === 'asking');
    if (!g) return;
    if (!yes || this.members.length >= MAX_PLAYERS) {
      g.link.send({ k: yes ? 'full' : 'no' });
      this.dismiss(g);
      return;
    }
    g.stage = 'in';
    this.members = [...this.members, { id: g.id, name: this.freeName(g.name) }];
    g.link.send({ k: 'in', id: g.id, code: this.code, members: this.members });
    this.tell({ k: 'members', members: this.members }, g.id);
    this.changed();
  }

  /** The host sends somebody away. */
  remove(id: number): void {
    const g = this.guests.find((other) => other.id === id);
    if (!g) return;
    g.link.send({ k: 'bye' });
    this.dismiss(g);
  }

  stop(note: Note | null = null): void {
    this.run++;
    this.tell({ k: 'bye' });
    this.host?.send({ k: 'bye' });
    this.close();
    this.phase = 'off';
    this.note = note;
    this.changed();
  }

  sendState(state: PlayerState): void {
    const packed = packState(state);
    if (this.phase === 'guest') this.host?.sendState(packed);
    else for (const g of this.guests) if (g.stage === 'in') g.link.sendState([HOST_ID, ...packed]);
  }

  sendMove(move: AvatarMove): void {
    if (this.phase === 'guest') this.host?.send({ k: 'move', m: move });
    else this.tell({ k: 'move', id: HOST_ID, m: move });
  }

  sendSky(sky: Sky): void {
    if (this.phase === 'guest') this.host?.send({ k: 'sky', sky });
    else this.tell({ k: 'sky', sky });
  }

  // ---- getting together ----------------------------------------------------------------------

  private begin(): number {
    this.close();
    this.phase = 'searching';
    this.note = null;
    this.changed();
    return ++this.run;
  }

  private close(): void {
    for (const b of this.boards.splice(0)) b.close();
    for (const g of this.guests.splice(0)) {
      g.link.onClose = null;
      // (A moment, so a last word still gets across.)
      window.setTimeout(() => g.link.close(), 250);
    }
    const host = this.host;
    this.host = null;
    if (host) {
      host.onClose = host.onMessage = host.onState = null;
      window.setTimeout(() => host.close(), 250);
    }
    this.members = [];
    this.code = null;
    this.me = HOST_ID;
  }

  private changed(): void {
    this.onChange?.();
  }

  private async openGame(run: number, wifi: Signal | null, id: string): Promise<void> {
    if (wifi) this.listen(run, wifi, id);
    for (let attempt = 0; attempt < 4 && !this.code; attempt++) {
      const code = randomText(CODE_LENGTH);
      try {
        const board = await Signal.open(codeId(code));
        if (run !== this.run) return board.close();
        this.listen(run, board, codeId(code));
        this.code = code;
      } catch (e) {
        if (run !== this.run) return;
        if (e instanceof SignalError && e.reason === 'taken') continue;
        break;
      }
    }
    if (!wifi && !this.code) return this.stop('offline');
    this.phase = 'host';
    this.nextId = 1;
    this.members = [{ id: HOST_ID, name: this.name }];
    this.changed();
  }

  /** Answer everyone who knocks; when the line to the board drops, go and stand there again. */
  private listen(run: number, board: Signal, id: string): void {
    this.boards.push(board);
    board.onMessage = (kind, from, sdp, call) => {
      if (kind === 'OFFER' && from && sdp) void this.welcome(run, board, from, sdp, call);
    };
    board.onLost = () => {
      this.boards.splice(this.boards.indexOf(board), 1);
      const again = (): void => {
        if (run !== this.run) return;
        Signal.open(id).then((b) => (run === this.run ? this.listen(run, b, id) : b.close()), () => window.setTimeout(again, RETRY_MS));
      };
      window.setTimeout(again, 1000);
    };
  }

  private async welcome(run: number, board: Signal, from: string, sdp: string, call: string): Promise<void> {
    if (this.guests.filter((g) => g.stage !== 'in').length >= MAX_WAITING) return;
    const link = new Link();
    const guest: Guest = { link, id: this.nextId++, name: 0, stage: 'new' };
    this.guests.push(guest);
    link.onClose = () => this.dismiss(guest);
    link.onMessage = (m) => this.fromGuest(guest, m as Record<string, unknown>);
    link.onState = (data) => {
      const state = guest.stage === 'in' ? readState(data) : null;
      if (!state) return;
      this.onState?.(guest.id, state);
      const packed = [guest.id, ...packState(state)];
      for (const g of this.guests) if (g !== guest && g.stage === 'in') g.link.sendState(packed);
    };
    // Someone who knocks and then says nothing doesn't keep a place taken.
    window.setTimeout(() => {
      if (!link.isOpen) link.close();
    }, CONNECT_MS);
    try {
      const reply = await link.answer(sdp);
      if (run === this.run) board.send('ANSWER', from, reply, call);
    } catch {
      link.close();
    }
  }

  private fromGuest(g: Guest, m: Record<string, unknown>): void {
    if (m.k === 'hello' && g.stage === 'new' && isIndex(m.name, PLAYER_NAMES.length)) {
      g.name = m.name;
      g.link.send({ k: 'host', name: this.name });
    } else if (m.k === 'ask' && g.stage === 'new') {
      if (this.members.length >= MAX_PLAYERS) {
        g.link.send({ k: 'full' });
        this.dismiss(g);
        return;
      }
      g.stage = 'asking';
      this.changed();
    } else if (m.k === 'bye') this.dismiss(g);
    else if (g.stage !== 'in') return;
    else if (m.k === 'move' && isMove(m.m)) {
      this.onMove?.(g.id, m.m);
      this.tell({ k: 'move', id: g.id, m: m.m }, g.id);
    } else if (m.k === 'sky') {
      const sky = readSky(m.sky);
      if (sky) this.onSky?.(sky);
    }
  }

  /** To everyone in the game (except one). */
  private tell(message: object, except = -1): void {
    for (const g of this.guests) if (g.stage === 'in' && g.id !== except) g.link.send(message);
  }

  private dismiss(g: Guest): void {
    const i = this.guests.indexOf(g);
    if (i < 0) return;
    this.guests.splice(i, 1);
    g.link.onClose = null;
    window.setTimeout(() => g.link.close(), 250);
    if (g.stage === 'in') {
      this.members = this.members.filter((m) => m.id !== g.id);
      this.tell({ k: 'members', members: this.members });
    }
    if (g.stage !== 'new') this.changed();
  }

  /** Two foxes in one game is confusing: the second gets the next free name. */
  private freeName(wanted: number): number {
    let name = wanted;
    while (this.members.some((m) => m.name === name)) name = (name + 1) % PLAYER_NAMES.length;
    return name;
  }

  /** Connect to the game under `id`. True once we're talking to it. */
  private async connect(run: number, id: string, ask: boolean): Promise<boolean> {
    let board: Signal;
    try {
      board = await Signal.open(`${PREFIX}-g-${randomText(16)}`);
    } catch {
      if (run === this.run) this.note = 'offline';
      return false;
    }
    if (run !== this.run) {
      board.close();
      return false;
    }
    const link = new Link();
    const met = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => {
        this.note = 'noConnection';
        resolve(false);
      }, CONNECT_MS);
      const done = (ok: boolean): void => {
        window.clearTimeout(timer);
        resolve(ok);
      };
      board.onMessage = (kind, _from, sdp) => {
        if (kind === 'EXPIRE') return done(false);
        if (kind === 'ANSWER' && sdp) link.accept(sdp).catch(() => done(false));
      };
      link.onOpen = () => link.send({ k: 'hello', name: this.name });
      link.onClose = () => done(false);
      link.onMessage = (m) => {
        const { k, name } = m as Record<string, unknown>;
        if (k !== 'host' || !isIndex(name, PLAYER_NAMES.length)) return;
        this.hostName = name;
        done(true);
      };
      link.offer().then((sdp) => board.send('OFFER', id, sdp, `dc_${randomText(12)}`), () => done(false));
    });
    board.close();
    if (!met || run !== this.run) {
      link.onClose = null;
      link.close();
      return false;
    }
    this.note = null;
    this.host = link;
    link.onClose = () => this.stop('ended');
    link.onMessage = (m) => this.fromHost(m as Record<string, unknown>);
    link.onState = (data) => {
      if (this.phase !== 'guest' || !Array.isArray(data)) return;
      const id2: unknown = data[0];
      const state = readState(data.slice(1));
      if (state && isIndex(id2, 1e6) && id2 !== this.me) this.onState?.(id2, state);
    };
    this.phase = 'found';
    this.changed();
    if (ask) this.ask();
    return true;
  }

  private fromHost(m: Record<string, unknown>): void {
    if (m.k === 'no') this.stop('declined');
    else if (m.k === 'full') this.stop('full');
    else if (m.k === 'bye') this.stop('ended');
    else if (m.k === 'in' && this.phase === 'asking') {
      const members = readMembers(m.members, PLAYER_NAMES.length);
      if (!members || !isIndex(m.id, 1e6)) return;
      this.me = m.id;
      this.members = members;
      this.code = typeof m.code === 'string' && isCode(cleanCode(m.code)) ? cleanCode(m.code) : null;
      this.phase = 'guest';
      this.changed();
    } else if (this.phase !== 'guest') return;
    else if (m.k === 'members') {
      const members = readMembers(m.members, PLAYER_NAMES.length);
      if (!members) return;
      this.members = members;
      this.changed();
    } else if (m.k === 'move' && isIndex(m.id, 1e6) && isMove(m.m)) this.onMove?.(m.id, m.m);
    else if (m.k === 'sky') {
      const sky = readSky(m.sky);
      if (sky) this.onSky?.(sky);
    }
  }
}
