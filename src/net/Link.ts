import { parse } from './protocol';

/** These only answer the question "what is my address on the internet?"; no game data goes through them. */
const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const GATHER_MS = 2500;
/** More messages a second than any honest game sends. */
const FLOOD = 90;

/** Wait until the browser knows all the ways it can be reached (or long enough). */
function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = window.setTimeout(resolve, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState !== 'complete') return;
      window.clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * A direct line between two games (WebRTC): one channel that never loses a
 * message, and a fast one for "I'm here now", where only the latest counts.
 */
export class Link {
  onOpen: (() => void) | null = null;
  /** A message, already parsed (but not yet checked). */
  onMessage: ((message: unknown) => void) | null = null;
  onState: ((state: unknown) => void) | null = null;
  onClose: (() => void) | null = null;
  private readonly pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  private readonly sure: RTCDataChannel;
  private readonly fast: RTCDataChannel;
  private closed = false;
  private count = 0;
  private second = 0;

  constructor() {
    this.sure = this.pc.createDataChannel('sure', { negotiated: true, id: 0 });
    this.fast = this.pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    this.sure.onopen = () => this.onOpen?.();
    this.sure.onclose = () => this.close();
    this.sure.onmessage = (e) => this.take(e.data, (m) => this.onMessage?.(m));
    this.fast.onmessage = (e) => this.take(e.data, (m) => this.onState?.(m));
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed') this.close();
    };
  }

  get isOpen(): boolean {
    return this.sure.readyState === 'open';
  }

  /** The caller's half of the handshake. */
  async offer(): Promise<string> {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await gathered(this.pc);
    return this.pc.localDescription?.sdp ?? '';
  }

  /** The other half: take an offer and answer it. */
  async answer(sdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await gathered(this.pc);
    return this.pc.localDescription?.sdp ?? '';
  }

  async accept(sdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  send(message: object): void {
    if (this.sure.readyState === 'open') this.sure.send(JSON.stringify(message));
  }

  /** Skipped when the line is still busy with earlier ones: a fresh one follows in a moment. */
  sendState(state: readonly number[]): void {
    if (this.fast.readyState === 'open' && this.fast.bufferedAmount < 8000) this.fast.send(JSON.stringify(state));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.pc.close();
    this.onClose?.();
  }

  private take(data: unknown, use: (message: unknown) => void): void {
    const now = Math.floor(performance.now() / 1000);
    if (now !== this.second) [this.second, this.count] = [now, 0];
    // (The host passes on what up to seven others do.)
    if (++this.count > FLOOD * 8) return this.close();
    const message = parse(data);
    if (message !== null) use(message);
  }
}

/** An IPv6 address's network (its first four groups): the part that everyone at home shares. */
function network6(ip: string): string {
  const [head = '', tail = ''] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return groups.slice(0, 4).map((g) => parseInt(g || '0', 16).toString(16)).join(':');
}

/**
 * The address this connection has on the internet, which is the same for
 * everyone on one wifi. Null when it can't be found out (offline, or a
 * network that doesn't allow it).
 */
export async function publicAddress(): Promise<string | null> {
  if (typeof RTCPeerConnection !== 'function') return null;
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const v4: string[] = [];
  const v6: string[] = [];
  pc.onicecandidate = (e) => {
    const parts = e.candidate?.candidate.split(' ') ?? [];
    const ip = parts[4];
    if (!ip || parts[7] !== 'srflx') return;
    (ip.includes(':') ? v6 : v4).push(ip);
  };
  try {
    pc.createDataChannel('address');
    await pc.setLocalDescription(await pc.createOffer());
    const end = performance.now() + 4000;
    while (!v4.length && pc.iceGatheringState !== 'complete' && performance.now() < end) await new Promise((r) => setTimeout(r, 60));
  } catch {
    return null;
  } finally {
    pc.close();
  }
  // The old kind of address first: every device at home has the same one.
  return v4[0] ?? (v6[0] ? network6(v6[0]) : null);
}
