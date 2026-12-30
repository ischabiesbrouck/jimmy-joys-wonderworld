import { CABLE, PISTE } from '../../config/alps';
import { CIRCUIT, TRACK } from '../../config/circuit';

/**
 * The race track with its paddock, the sledge run and the cable car, in world
 * metres (`px`: how many metres one pixel is, so thin lines stay visible).
 */
export function drawSights(ctx: CanvasRenderingContext2D, px: number): void {
  const { paddock } = CIRCUIT;
  ctx.fillStyle = '#a9adb0';
  ctx.fillRect(paddock.x0, paddock.z0, paddock.x1 - paddock.x0, paddock.z1 - paddock.z0);
  ctx.lineJoin = 'round';
  const track = (style: string, width: number): void => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    TRACK.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
    ctx.closePath();
    ctx.stroke();
  };
  const wide = Math.max(CIRCUIT.half * 2, 4 * px);
  track('#ffffff', wide + 2 * px);
  track('#5a6068', wide);

  // (Blue, like the signs along it: white would vanish in the snow.)
  ctx.strokeStyle = '#2f6fd6';
  ctx.lineWidth = Math.max(6, 3 * px);
  ctx.beginPath();
  PISTE.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(x, z) : ctx.lineTo(x, z)));
  ctx.stroke();

  ctx.strokeStyle = '#c4342c';
  ctx.lineWidth = Math.max(2, 2 * px);
  ctx.beginPath();
  ctx.moveTo(CABLE.valley.x, CABLE.valley.z);
  ctx.lineTo(CABLE.top.x, CABLE.top.z);
  ctx.stroke();
}
