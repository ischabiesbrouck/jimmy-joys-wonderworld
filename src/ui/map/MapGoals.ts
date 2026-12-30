/**
 * Something worth walking to, shown on the mini map (and the island map):
 * - `task`: where your current task takes you (the golden beam), always pointed at from the rim;
 * - `help`: someone in trouble right now (112 situations, a cat on a roof, a lost teddy);
 * - `friend`: someone you're playing together with, always pointed at from the rim;
 * - `game`: a small game you can play there;
 * - `ask`: a neighbour who has something to ask you (talk to them to start a task).
 */
export type MapGoalKind = 'task' | 'help' | 'ask' | 'friend' | 'game';

export interface MapGoal {
  x: number;
  z: number;
  kind: MapGoalKind;
  emoji: string;
}

/** A system that knows about goals; asked a few times a second. */
export type MapGoalSource = () => MapGoal[];

export const GOAL_COLORS: Record<MapGoalKind, { fill: string; ring: string }> = {
  task: { fill: '#ffd23f', ring: '#1d2a44' },
  help: { fill: '#ff5a4f', ring: '#ffffff' },
  ask: { fill: '#ffffff', ring: '#2f6fd6' },
  friend: { fill: '#dff0e0', ring: '#3c7a4b' },
  game: { fill: '#f6e3c5', ring: '#b5431f' },
};

export const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

/**
 * A round pin with the goal's picture, centered on (x, y) in canvas pixels.
 * The task pin gets a ring that swells and fades every second, so it's the
 * first thing you see.
 */
export function drawGoalPin(ctx: CanvasRenderingContext2D, x: number, y: number, goal: MapGoal, r: number, time: number): void {
  const c = GOAL_COLORS[goal.kind];
  if (goal.kind === 'task') {
    const t = time % 1.2 / 1.2;
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = c.fill;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 2 + t * r * 1.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = c.fill;
  ctx.strokeStyle = c.ring;
  ctx.lineWidth = Math.max(2, r * 0.18);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(r * 1.15)}px ${EMOJI_FONT}`;
  ctx.fillText(goal.emoji, x, y + r * 0.08);
}
