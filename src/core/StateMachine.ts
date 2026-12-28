/** One state in a {@link StateMachine}. All hooks are optional. */
export interface State<C, K extends string> {
  enter?(ctx: C, from: K | null): void;
  exit?(ctx: C, to: K): void;
  update?(ctx: C, dt: number): void;
}

/**
 * Minimal finite-state machine, reused for game flow now and for
 * NPC / animal behaviour (idle / wander / gentle-flee) in later phases.
 */
export class StateMachine<K extends string, C> {
  private currentKey: K | null = null;
  private readonly ctx: C;
  private readonly states: Record<K, State<C, K>>;
  private readonly onChange?: (from: K | null, to: K) => void;

  constructor(ctx: C, states: Record<K, State<C, K>>, onChange?: (from: K | null, to: K) => void) {
    this.ctx = ctx;
    this.states = states;
    this.onChange = onChange;
  }

  get current(): K | null {
    return this.currentKey;
  }

  is(key: K): boolean {
    return this.currentKey === key;
  }

  /** Switch state. Re-entering the current state is ignored. */
  transition(to: K): void {
    const from = this.currentKey;
    if (from === to) return;
    if (from !== null) this.states[from].exit?.(this.ctx, to);
    this.currentKey = to;
    this.states[to].enter?.(this.ctx, from);
    this.onChange?.(from, to);
  }

  update(dt: number): void {
    if (this.currentKey !== null) this.states[this.currentKey].update?.(this.ctx, dt);
  }
}
