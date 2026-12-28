/** Tunables for stamina and the explorer's little moves. */
export const ACTIONS = {
  /** Seconds of plain running / sprinting before running out of puff. */
  runSeconds: 30,
  sprintSeconds: 16,
  /** Recovery per second while walking / standing / sitting (fraction of the full bar). */
  recoverWalk: 1 / 16,
  recoverRest: 1 / 7,
  recoverSit: 1 / 3,
  /** Out of breath below `tiredBelow`, rested again above `restedAbove`. */
  tiredBelow: 0.02,
  restedAbove: 0.35,
  rollCost: 0.1,
  rollTime: 0.55,
  rollSpeed: 9,
  waveTime: 1.6,
  tumbleTime: 1.7,
} as const;

/**
 * Stamina and "special moves" state for the explorer: running tires you
 * out (then you walk slowly, puffing, until you've caught your breath),
 * a dodge roll, a friendly wave, sitting down, and the cartoon tumble after
 * running into a car. Pure state; the Player applies it.
 */
export class PlayerActions {
  stamina = 1;
  tired = false;
  /** Seconds left in the current roll / wave / tumble. */
  roll = 0;
  wave = 0;
  tumble = 0;
  /** Sitting on a bench (world feet position of the seat and the way it faces). */
  seat: { x: number; y: number; z: number; facing: number } | null = null;
  /** Riding a bus or taxi as a passenger (the ride system moves us). */
  riding = false;
  private rollQueued = false;

  /** Nothing to steer right now (sitting, riding, lying on the ground). */
  get locked(): boolean {
    return this.seat !== null || this.riding || this.tumble > 0;
  }

  requestRoll(): void {
    this.rollQueued = true;
  }

  /** Start a queued roll if allowed (on the ground, enough puff). */
  takeRoll(grounded: boolean): boolean {
    const want = this.rollQueued;
    this.rollQueued = false;
    if (!want || !grounded || this.roll > 0 || this.locked || this.stamina < ACTIONS.rollCost) return false;
    this.stamina -= ACTIONS.rollCost;
    this.roll = ACTIONS.rollTime;
    return true;
  }

  /**
   * Advance timers and stamina. Returns 'tired' / 'rested' when the state flips.
   * @param effort 0 = resting, 1 = walking, 2 = running, 3 = sprinting
   */
  update(dt: number, effort: 0 | 1 | 2 | 3): 'tired' | 'rested' | null {
    this.roll = Math.max(0, this.roll - dt);
    this.wave = Math.max(0, this.wave - dt);
    this.tumble = Math.max(0, this.tumble - dt);
    if (effort === 3) this.stamina -= dt / ACTIONS.sprintSeconds;
    else if (effort === 2) this.stamina -= dt / ACTIONS.runSeconds;
    else this.stamina += dt * (this.seat ? ACTIONS.recoverSit : effort === 0 ? ACTIONS.recoverRest : ACTIONS.recoverWalk);
    this.stamina = Math.min(1, Math.max(0, this.stamina));
    if (!this.tired && this.stamina <= ACTIONS.tiredBelow) {
      this.tired = true;
      return 'tired';
    }
    if (this.tired && this.stamina >= ACTIONS.restedAbove) {
      this.tired = false;
      return 'rested';
    }
    return null;
  }

  /** Eating or drinking something from the backpack. */
  refresh(amount: number): void {
    this.stamina = Math.min(1, this.stamina + amount);
    if (this.tired && this.stamina >= ACTIONS.restedAbove) this.tired = false;
  }
}
