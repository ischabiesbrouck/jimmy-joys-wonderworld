import * as THREE from 'three';
import { Random } from '../core/Random';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

function canvasTexture(w: number, h: number, draw: Draw, repeat = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  draw(ctx, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number): void {
  const rng = new Random(seed);
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rng.next() - 0.5) * amount;
    img.data[i] = Math.max(0, Math.min(255, (img.data[i] ?? 0) + n));
    img.data[i + 1] = Math.max(0, Math.min(255, (img.data[i + 1] ?? 0) + n));
    img.data[i + 2] = Math.max(0, Math.min(255, (img.data[i + 2] ?? 0) + n));
  }
  ctx.putImageData(img, 0, 0);
}

/** Warm wooden planks (repeat about every 2 m). */
export function woodFloor(tint = '#b98a5a'): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const rng = new Random(7);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r * h) / rows;
      let x = -rng.range(0, w);
      while (x < w) {
        const len = rng.range(90, 200);
        const shade = rng.range(-18, 18);
        ctx.fillStyle = tint;
        ctx.fillRect(x, y, len, h / rows);
        ctx.fillStyle = `rgba(${shade > 0 ? 255 : 0},${shade > 0 ? 230 : 0},${shade > 0 ? 200 : 0},${Math.abs(shade) / 100})`;
        ctx.fillRect(x, y, len, h / rows);
        ctx.fillStyle = 'rgba(60,35,15,0.35)';
        ctx.fillRect(x, y, 2, h / rows);
        x += len;
      }
      ctx.fillStyle = 'rgba(60,35,15,0.4)';
      ctx.fillRect(0, y, w, 2);
    }
    noise(ctx, w, h, 16, 3);
  }, true);
}

/** Checkerboard tiles (school corridor, bakery). */
export function tiles(a = '#f2efe8', b = '#c9d8e8', count = 4): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const s = w / count;
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? a : b;
        ctx.fillRect(x * s, y * s, s, s);
      }
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= count; i++) {
      ctx.beginPath();
      ctx.moveTo(i * s, 0);
      ctx.lineTo(i * s, h);
      ctx.moveTo(0, i * s);
      ctx.lineTo(w, i * s);
      ctx.stroke();
    }
    noise(ctx, w, h, 10, 5);
  }, true);
}

/** Polished stone with soft veins (museum, station). */
export function marble(base = '#e9e4da'): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const rng = new Random(11);
    ctx.strokeStyle = 'rgba(120,110,100,0.18)';
    for (let i = 0; i < 14; i++) {
      ctx.lineWidth = rng.range(0.5, 2.5);
      ctx.beginPath();
      let x = rng.range(0, w);
      let y = rng.range(0, h);
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += rng.range(-40, 40);
        y += rng.range(10, 50);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.1)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, w, h);
    noise(ctx, w, h, 8, 9);
  }, true);
}

/** Soft carpet with a sprinkle of color. */
export function carpet(base = '#5a7fbf'): THREE.CanvasTexture {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 36, 13);
  }, true);
}

/** Classroom blackboard with chalk drawings and letters. */
export function blackboard(): THREE.CanvasTexture {
  return canvasTexture(1024, 384, (ctx, w, h) => {
    ctx.fillStyle = '#23483a';
    ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 14, 17);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 5;
    ctx.font = 'bold 90px "Comic Sans MS", "Segoe UI", sans-serif';
    ctx.fillText('A B C', 60, 130);
    ctx.fillText('1 + 2 = 3', 60, 270);
    // A sun, a house and a flower in chalk.
    ctx.beginPath();
    ctx.arc(760, 110, 48, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(760 + Math.cos(a) * 62, 110 + Math.sin(a) * 62);
      ctx.lineTo(760 + Math.cos(a) * 88, 110 + Math.sin(a) * 88);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffd86b';
    ctx.strokeRect(600, 230, 120, 110);
    ctx.beginPath();
    ctx.moveTo(585, 232);
    ctx.lineTo(660, 175);
    ctx.lineTo(735, 232);
    ctx.stroke();
    ctx.strokeStyle = '#ff9ec7';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(880 + Math.cos(a) * 22, 250 + Math.sin(a) * 22, 16, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#9fe39f';
    ctx.beginPath();
    ctx.moveTo(880, 270);
    ctx.lineTo(880, 350);
    ctx.stroke();
  });
}

/** A cheerful painting (seeded): landscape, abstract shapes or a portrait of a cat. */
export function painting(seed: number): THREE.CanvasTexture {
  return canvasTexture(256, 320, (ctx, w, h) => {
    const rng = new Random(seed);
    const style = seed % 3;
    const colors = ['#ff6b6b', '#ffd23f', '#3fa7ff', '#6ccf5f', '#b07bff', '#ff9f43', '#2ec4b6'];
    ctx.fillStyle = '#6b4a2e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = style === 0 ? '#9fd8ff' : '#fff8ec';
    ctx.fillRect(16, 16, w - 32, h - 32);
    if (style === 0) {
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(rng.range(60, 190), 80, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5fae55';
      ctx.beginPath();
      ctx.moveTo(16, h - 16);
      for (let x = 16; x <= w - 16; x += 20) ctx.lineTo(x, h - 110 - Math.sin(x / 30 + seed) * 30);
      ctx.lineTo(w - 16, h - 16);
      ctx.fill();
    } else if (style === 1) {
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = rng.pick(colors);
        ctx.globalAlpha = 0.85;
        if (rng.chance(0.5)) ctx.fillRect(rng.range(20, 180), rng.range(20, 240), rng.range(30, 90), rng.range(30, 90));
        else {
          ctx.beginPath();
          ctx.arc(rng.range(40, 210), rng.range(40, 270), rng.range(15, 50), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = rng.pick(colors);
      ctx.fillRect(16, 16, w - 32, h - 32);
      ctx.fillStyle = '#f0a050';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2 + 20, 70, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w / 2 - 60, h / 2 - 20);
      ctx.lineTo(w / 2 - 40, h / 2 - 90);
      ctx.lineTo(w / 2 - 15, h / 2 - 40);
      ctx.moveTo(w / 2 + 60, h / 2 - 20);
      ctx.lineTo(w / 2 + 40, h / 2 - 90);
      ctx.lineTo(w / 2 + 15, h / 2 - 40);
      ctx.fill();
      ctx.fillStyle = '#1d2a44';
      ctx.beginPath();
      ctx.arc(w / 2 - 25, h / 2 + 5, 8, 0, Math.PI * 2);
      ctx.arc(w / 2 + 25, h / 2 + 5, 8, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/**
 * The view through the terminal's big window: sky, hills, the runway with
 * its lights, the control tower and a few airliners (one taking off).
 * `night` (0..1) darkens the sky and switches the lights on.
 */
export function apronView(night: number): THREE.CanvasTexture {
  return canvasTexture(2048, 512, (ctx, w, h) => {
    const day = 1 - night;
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
    sky.addColorStop(0, day > 0.5 ? '#5aa8f0' : '#0d1a3a');
    sky.addColorStop(1, day > 0.5 ? '#cfe8ff' : '#33406a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // Soft clouds or stars.
    const rng = new Random(91);
    for (let i = 0; i < (day > 0.5 ? 9 : 80); i++) {
      ctx.fillStyle = day > 0.5 ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,240,0.9)';
      const x = rng.range(0, w);
      const y = rng.range(10, h * 0.35);
      ctx.beginPath();
      if (day > 0.5) {
        for (let k = 0; k < 4; k++) ctx.arc(x + k * 26, y + Math.sin(k) * 6, 22 + k * 3, 0, Math.PI * 2);
      } else ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Hills.
    ctx.fillStyle = day > 0.5 ? '#7fae6a' : '#24382c';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.62);
    for (let x = 0; x <= w; x += 32) ctx.lineTo(x, h * 0.55 - Math.sin(x / 210) * 22 - Math.sin(x / 77) * 8);
    ctx.lineTo(w, h * 0.62);
    ctx.fill();
    // Apron and runway.
    ctx.fillStyle = day > 0.5 ? '#8e949a' : '#3a3f45';
    ctx.fillRect(0, h * 0.62, w, h * 0.38);
    ctx.fillStyle = day > 0.5 ? '#5a5f66' : '#22262b';
    ctx.fillRect(0, h * 0.64, w, h * 0.06);
    ctx.fillStyle = '#f2f2ee';
    for (let x = 20; x < w; x += 90) ctx.fillRect(x, h * 0.668, 46, 4);
    for (let x = 0; x < w; x += 40) {
      ctx.fillStyle = night > 0.3 ? '#ffe0a0' : '#f4f4f0';
      ctx.fillRect(x, h * 0.638, 5, 4);
      ctx.fillRect(x, h * 0.7, 5, 4);
    }
    // Control tower.
    ctx.fillStyle = '#e8e4dc';
    ctx.fillRect(w * 0.82, h * 0.3, 26, h * 0.32);
    ctx.fillStyle = night > 0.3 ? '#ffd890' : '#9fd0e8';
    ctx.fillRect(w * 0.82 - 18, h * 0.24, 62, 30);
    ctx.fillStyle = '#3a3f45';
    ctx.fillRect(w * 0.82 - 22, h * 0.235, 70, 6);
    // Airliners: parked big in front, one far away on the runway, one climbing out.
    const plane = (x: number, y: number, s: number, color: string, tilt = 0): void => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tilt);
      ctx.scale(s, s);
      ctx.fillStyle = '#f4f6f8';
      ctx.beginPath();
      ctx.ellipse(0, 0, 150, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillRect(-140, 2, 280, 6);
      ctx.beginPath();
      ctx.moveTo(-110, -10);
      ctx.lineTo(-150, -70);
      ctx.lineTo(-128, -70);
      ctx.lineTo(-80, -10);
      ctx.fill();
      ctx.fillStyle = '#d8dde3';
      ctx.beginPath();
      ctx.moveTo(-20, 4);
      ctx.lineTo(-60, 40);
      ctx.lineTo(-30, 40);
      ctx.lineTo(30, 4);
      ctx.fill();
      ctx.fillStyle = '#1c2a36';
      for (let k = -110; k < 120; k += 14) ctx.fillRect(k, -6, 7, 6);
      ctx.fillStyle = '#c8ccd2';
      ctx.beginPath();
      ctx.ellipse(-30, 30, 22, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    plane(w * 0.25, h * 0.8, 1.5, '#2f6fd6');
    plane(w * 0.66, h * 0.82, 1.3, '#d8322a');
    plane(w * 0.48, h * 0.655, 0.35, '#2f8f5b');
    plane(w * 0.9, h * 0.32, 0.4, '#f07830', -0.25);
    // Window mullions.
    ctx.fillStyle = 'rgba(60,70,80,0.9)';
    for (let x = 0; x <= w; x += w / 8) ctx.fillRect(x - 5, 0, 10, h);
    ctx.fillRect(0, 0, w, 10);
  });
}

/** A text board: title plus lines (departure boards, shop signs, labels). */
export function board(title: string, lines: string[], bg = '#1d2a44', fg = '#ffd23f', w = 1024, h = 512): THREE.CanvasTexture {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg;
    ctx.textBaseline = 'middle';
    const titleSize = lines.length === 0 ? h * 0.55 : h * 0.16;
    ctx.font = `900 ${Math.round(titleSize)}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(title, w / 2, lines.length === 0 ? h / 2 : h * 0.14);
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(h * 0.1)}px "Consolas", "Segoe UI", monospace`;
    lines.forEach((line, i) => ctx.fillText(line, w * 0.06, h * (0.36 + i * 0.15)));
  });
}
