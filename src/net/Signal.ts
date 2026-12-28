/**
 * The notice board where two games find each other before they talk
 * directly: the free public PeerJS server. A game puts itself there under an
 * id, others leave a message for that id. Only the technical connection
 * details pass through it, nothing about the players or the game.
 */
const SERVER = 'wss://0.peerjs.com/peerjs';
/** The server forgets us when it hears nothing for a minute. */
const HEARTBEAT_MS = 5000;
const OPEN_MS = 9000;

export type SignalKind = 'OFFER' | 'ANSWER' | 'EXPIRE' | 'LEAVE';

export class SignalError extends Error {
  readonly reason: 'taken' | 'offline';

  constructor(reason: 'taken' | 'offline') {
    super(reason);
    this.reason = reason;
  }
}

export class Signal {
  /** `sdp`: the connection details ("" for the other kinds); `call`: which attempt it belongs to. */
  onMessage: ((kind: SignalKind, from: string, sdp: string, call: string) => void) | null = null;
  /** The line dropped without us closing it. */
  onLost: (() => void) | null = null;
  private readonly socket: WebSocket;
  private readonly beat: number;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    this.beat = window.setInterval(() => this.post({ type: 'HEARTBEAT' }), HEARTBEAT_MS);
    socket.onmessage = (e) => {
      const m = read(e.data);
      if (m && (m.type === 'OFFER' || m.type === 'ANSWER' || m.type === 'EXPIRE' || m.type === 'LEAVE')) this.onMessage?.(m.type, m.src, m.sdp, m.call);
    };
    socket.onclose = () => {
      window.clearInterval(this.beat);
      this.onLost?.();
    };
  }

  /** Stand on the board under `id`; fails with 'taken' when someone else is there already. */
  static open(id: string): Promise<Signal> {
    return new Promise((resolve, reject) => {
      const token = Math.random().toString(36).slice(2, 14);
      let socket: WebSocket;
      try {
        socket = new WebSocket(`${SERVER}?key=peerjs&id=${encodeURIComponent(id)}&token=${token}&version=1.5.4`);
      } catch {
        reject(new SignalError('offline'));
        return;
      }
      const fail = (reason: 'taken' | 'offline'): void => {
        window.clearTimeout(timer);
        socket.onmessage = socket.onclose = socket.onerror = null;
        socket.close();
        reject(new SignalError(reason));
      };
      const timer = window.setTimeout(() => fail('offline'), OPEN_MS);
      socket.onerror = socket.onclose = () => fail('offline');
      socket.onmessage = (e) => {
        const m = read(e.data);
        if (m?.type === 'OPEN') {
          window.clearTimeout(timer);
          socket.onerror = null;
          resolve(new Signal(socket));
        } else if (m?.type === 'ID-TAKEN') fail('taken');
        else if (m?.type === 'ERROR' || m?.type === 'INVALID-KEY') fail('offline');
      };
    });
  }

  /** (The server hangs up on anything that doesn't look exactly like PeerJS's own messages.) */
  send(kind: 'OFFER' | 'ANSWER', to: string, sdp: string, call: string): void {
    const type = kind === 'OFFER' ? 'offer' : 'answer';
    const extra = kind === 'OFFER' ? { label: call, reliable: true, serialization: 'json' } : {};
    this.post({ type: kind, dst: to, payload: { sdp: { type, sdp }, type: 'data', connectionId: call, ...extra } });
  }

  close(): void {
    this.onLost = this.onMessage = null;
    window.clearInterval(this.beat);
    this.socket.close();
  }

  private post(message: object): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}

function read(data: unknown): { type: string; src: string; sdp: string; call: string } | null {
  if (typeof data !== 'string' || data.length > 40_000) return null;
  try {
    const m = JSON.parse(data) as { type?: unknown; src?: unknown; payload?: { sdp?: { sdp?: unknown } | null; connectionId?: unknown } | null } | null;
    if (typeof m?.type !== 'string') return null;
    const text = (v: unknown): string => (typeof v === 'string' ? v : '');
    return { type: m.type, src: text(m.src), sdp: text(m.payload?.sdp?.sdp), call: text(m.payload?.connectionId) };
  } catch {
    return null;
  }
}
