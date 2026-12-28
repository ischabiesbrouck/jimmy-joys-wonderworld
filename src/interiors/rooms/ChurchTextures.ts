import * as THREE from 'three';
import { Random } from '../../core/Random';

/**
 * Textures for the church interiors, all painted at load time on a canvas
 * (no downloads): marble floors in three traditions (Flemish black-and-white
 * diamonds, the Roman polychrome of St Peter's, the Cosmatesque inlay of the
 * Lateran), coffered ceilings, the Lateran's golden apse mosaic, the giant
 * letters around St Peter's dome and the Gloria window with the dove.
 */

function make(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Soft marble veins over a rectangle. */
function veins(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rng: Random, color: string, n = 3): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = color;
  for (let i = 0; i < n; i++) {
    ctx.lineWidth = rng.range(0.6, 2.2);
    ctx.globalAlpha = rng.range(0.12, 0.35);
    ctx.beginPath();
    let px = x + rng.range(0, w);
    let py = y;
    ctx.moveTo(px, py);
    while (py < y + h) {
      const nx = px + rng.range(-w * 0.25, w * 0.25);
      const ny = py + rng.range(h * 0.1, h * 0.3);
      ctx.quadraticCurveTo(px + rng.range(-w * 0.2, w * 0.2), (py + ny) / 2, nx, ny);
      px = nx;
      py = ny;
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number): void {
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

/** Black and white marble diamonds (Flemish and French Gothic churches); one repeat = 2 × 2 tiles. */
export function diamondFloor(light = '#e9e3d6', dark = '#2b2a2c', seed = 3): THREE.CanvasTexture {
  return make(512, 512, (ctx) => {
    const rng = new Random(seed);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, 512, 512);
    // Diamonds: a checkerboard turned 45°.
    ctx.save();
    ctx.translate(256, 256);
    ctx.rotate(Math.PI / 4);
    const s = 512 / Math.SQRT2 / 2;
    for (let j = -3; j < 3; j++) {
      for (let i = -3; i < 3; i++) {
        ctx.fillStyle = (i + j) % 2 === 0 ? dark : light;
        ctx.fillRect(i * s, j * s, s, s);
        veins(ctx, i * s, j * s, s, s, rng, (i + j) % 2 === 0 ? '#8a8790' : '#9c9488', 2);
      }
    }
    ctx.strokeStyle = 'rgba(40,35,30,0.35)';
    ctx.lineWidth = 2;
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(i * s, -3 * s);
      ctx.lineTo(i * s, 3 * s);
      ctx.moveTo(-3 * s, i * s);
      ctx.lineTo(3 * s, i * s);
      ctx.stroke();
    }
    ctx.restore();
    grain(ctx, 512, 512, 10, seed);
  });
}

/** Light stone flags with old grave slabs here and there (St Bavo's). */
export function flagstoneFloor(seed = 5): THREE.CanvasTexture {
  return make(512, 512, (ctx) => {
    const rng = new Random(seed);
    const n = 4;
    const s = 512 / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const v = Math.round(rng.range(-14, 14));
        ctx.fillStyle = `rgb(${196 + v},${186 + v},${168 + v})`;
        ctx.fillRect(i * s, j * s, s, s);
        veins(ctx, i * s, j * s, s, s, rng, '#8f8470', 1);
      }
    }
    // A darker grave slab with a carved cross.
    ctx.fillStyle = '#5e5850';
    ctx.fillRect(s * 1 + 4, s * 2 + 4, s - 8, s * 2 - 8);
    ctx.strokeStyle = '#3c3832';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(s * 1.5, s * 2.3);
    ctx.lineTo(s * 1.5, s * 3.7);
    ctx.moveTo(s * 1.25, s * 2.7);
    ctx.lineTo(s * 1.75, s * 2.7);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(50,45,38,0.5)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath();
      ctx.moveTo(i * s, 0);
      ctx.lineTo(i * s, 512);
      ctx.moveTo(0, i * s);
      ctx.lineTo(512, i * s);
      ctx.stroke();
    }
    grain(ctx, 512, 512, 12, seed);
  });
}

/** St Peter's: cream marble with porphyry discs in green and white frames (one repeat ≈ 8 m). */
export function polychromeFloor(seed = 11): THREE.CanvasTexture {
  return make(1024, 1024, (ctx) => {
    const rng = new Random(seed);
    ctx.fillStyle = '#e8dfcb';
    ctx.fillRect(0, 0, 1024, 1024);
    veins(ctx, 0, 0, 1024, 1024, rng, '#b5a88c', 6);
    // Frames.
    ctx.fillStyle = '#2f5a45';
    ctx.fillRect(40, 40, 944, 30);
    ctx.fillRect(40, 954, 944, 30);
    ctx.fillRect(40, 40, 30, 944);
    ctx.fillRect(954, 40, 30, 944);
    ctx.fillStyle = '#c7b48a';
    ctx.fillRect(90, 90, 844, 16);
    ctx.fillRect(90, 918, 844, 16);
    ctx.fillRect(90, 90, 16, 844);
    ctx.fillRect(918, 90, 16, 844);
    // The great porphyry disc in the middle and four small ones.
    const disc = (x: number, y: number, r: number): void => {
      ctx.fillStyle = '#f2ece0';
      ctx.beginPath();
      ctx.arc(x, y, r + 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f5a45';
      ctx.beginPath();
      ctx.arc(x, y, r + 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7a2230';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      veins(ctx, x - r, y - r, r * 2, r * 2, rng, '#a8505c', 3);
    };
    disc(512, 512, 200);
    for (const [x, y] of [[230, 230], [794, 230], [230, 794], [794, 794]]) disc(x as number, y as number, 60);
    grain(ctx, 1024, 1024, 8, seed);
  });
}

/** The Lateran's Cosmatesque floor: white marble, interlaced circles of small red, green and gold stones. */
export function cosmatiFloor(seed = 13): THREE.CanvasTexture {
  return make(1024, 1024, (ctx) => {
    const rng = new Random(seed);
    ctx.fillStyle = '#ece6da';
    ctx.fillRect(0, 0, 1024, 1024);
    veins(ctx, 0, 0, 1024, 1024, rng, '#b9b0a0', 5);
    const colors = ['#8a2230', '#2f5a45', '#c9a24a', '#8a2230', '#1e2f4a'];
    // A band of little triangles along a circle.
    const band = (x: number, y: number, r: number, wdt: number): void => {
      const n = Math.round((Math.PI * 2 * r) / 16);
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        ctx.fillStyle = colors[i % colors.length] ?? '#8a2230';
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r);
        ctx.lineTo(x + Math.cos(a1) * r, y + Math.sin(a1) * r);
        ctx.lineTo(x + Math.cos((a0 + a1) / 2) * (r - wdt), y + Math.sin((a0 + a1) / 2) * (r - wdt));
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#f4efe6';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    // A quincunx: four circles around a central one, linked by a guilloche ring.
    band(512, 512, 250, 30);
    ctx.fillStyle = '#6e1e28';
    ctx.beginPath();
    ctx.arc(512, 512, 150, 0, Math.PI * 2);
    ctx.fill();
    veins(ctx, 362, 362, 300, 300, rng, '#a84a56', 3);
    band(512, 512, 165, 20);
    for (const [x, y] of [[170, 170], [854, 170], [170, 854], [854, 854]]) {
      band(x as number, y as number, 120, 22);
      ctx.fillStyle = '#2f5a45';
      ctx.beginPath();
      ctx.arc(x as number, y as number, 70, 0, Math.PI * 2);
      ctx.fill();
    }
    // Border of diamonds.
    for (let i = 0; i < 32; i++) {
      for (const [x, y] of [[i * 32 + 16, 12], [i * 32 + 16, 1012], [12, i * 32 + 16], [1012, i * 32 + 16]]) {
        ctx.fillStyle = colors[(i + Math.round(x as number)) % colors.length] ?? '#8a2230';
        ctx.beginPath();
        ctx.moveTo(x as number, (y as number) - 10);
        ctx.lineTo((x as number) + 10, y as number);
        ctx.lineTo(x as number, (y as number) + 10);
        ctx.lineTo((x as number) - 10, y as number);
        ctx.closePath();
        ctx.fill();
      }
    }
    grain(ctx, 1024, 1024, 8, seed);
  });
}

/** One coffer of a ceiling: a stepped frame, a recessed square and a golden rosette. */
export function cofferTexture(frame = '#f2ece0', recess = '#2a3a66', gold = '#d4a838'): THREE.CanvasTexture {
  return make(256, 256, (ctx) => {
    ctx.fillStyle = frame;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = gold;
    ctx.fillRect(18, 18, 220, 220);
    ctx.fillStyle = '#c9c0ae';
    ctx.fillRect(28, 28, 200, 200);
    ctx.fillStyle = recess;
    ctx.fillRect(48, 48, 160, 160);
    // Rosette: two rings of petals around a gold centre.
    ctx.fillStyle = gold;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(128 + Math.cos(a) * 34, 128 + Math.sin(a) * 34, 22, 9, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f0d68a';
    ctx.beginPath();
    ctx.arc(128, 128, 16, 0, Math.PI * 2);
    ctx.fill();
    // Egg-and-dart hint on the gold frame.
    ctx.fillStyle = '#9c7a2a';
    for (let i = 0; i < 11; i++) {
      for (const [x, y] of [[24 + i * 20, 23], [24 + i * 20, 233], [23, 24 + i * 20], [233, 24 + i * 20]]) {
        ctx.beginPath();
        ctx.arc(x as number, y as number, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    grain(ctx, 256, 256, 8, 21);
  });
}

/** St Peter's dome inside: sixteen ribs, rows of coffers and mosaic medallions (mapped on a hemisphere). */
export function domeTexture(): THREE.CanvasTexture {
  return make(2048, 1024, (ctx) => {
    ctx.fillStyle = '#e9e0cc';
    ctx.fillRect(0, 0, 2048, 1024);
    const ribs = 16;
    const cw = 2048 / ribs;
    for (let i = 0; i < ribs; i++) {
      const x0 = i * cw;
      // Six rows of panels between the ribs: gold-framed mosaics, getting smaller to the top.
      for (let r = 0; r < 6; r++) {
        const y0 = 1024 - (r + 1) * 150 - 40;
        const h = 120 - r * 8;
        ctx.fillStyle = '#c99a2e';
        ctx.fillRect(x0 + 14, y0, cw - 28, h);
        ctx.fillStyle = r % 2 === 0 ? '#2b4f8a' : '#7a2c2c';
        ctx.fillRect(x0 + 22, y0 + 8, cw - 44, h - 16);
        ctx.fillStyle = '#f0d68a';
        ctx.beginPath();
        ctx.arc(x0 + cw / 2, y0 + h / 2, Math.min(cw, h) * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f3e7cf';
        ctx.beginPath();
        ctx.arc(x0 + cw / 2, y0 + h / 2 - 6, Math.min(cw, h) * 0.08, 0, Math.PI * 2);
        ctx.fill();
      }
      // The ribs: gold bands with white edges.
      ctx.fillStyle = '#f4efe2';
      ctx.fillRect(x0 - 10, 0, 20, 1024);
      ctx.fillStyle = '#d4a838';
      ctx.fillRect(x0 - 6, 0, 12, 1024);
    }
    // Stars of the sky near the top (the lantern).
    ctx.fillStyle = '#2b4f8a';
    ctx.fillRect(0, 0, 2048, 70);
    ctx.fillStyle = '#f0d68a';
    for (let i = 0; i < 60; i++) {
      ctx.beginPath();
      ctx.arc((i * 2048) / 60 + 17, 35, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    grain(ctx, 2048, 1024, 8, 31);
  }, false);
}

/** The giant letters around the base of St Peter's dome: "TU ES PETRUS …" in gold on blue. */
export function inscriptionTexture(text: string): THREE.CanvasTexture {
  const t = make(4096, 128, (ctx) => {
    ctx.fillStyle = '#1f3a6e';
    ctx.fillRect(0, 0, 4096, 128);
    ctx.fillStyle = '#d4a838';
    ctx.fillRect(0, 0, 4096, 10);
    ctx.fillRect(0, 118, 4096, 10);
    ctx.fillStyle = '#f0d07a';
    ctx.textBaseline = 'middle';
    let size = 84;
    ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
    const spaced = text.split('').join(' ');
    while (ctx.measureText(spaced).width > 4000 && size > 30) {
      size -= 2;
      ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
    }
    const w = ctx.measureText(spaced).width;
    ctx.fillText(spaced, (4096 - w) / 2, 66);
  }, false);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** The Lateran apse mosaic: gold, a starry sky with the jewelled cross and the dove, saints, and the river of life with deer and lambs. */
export function apseMosaic(): THREE.CanvasTexture {
  return make(2048, 1024, (ctx) => {
    const rng = new Random(41);
    // Gold ground made of little tesserae.
    for (let y = 0; y < 1024; y += 8) {
      for (let x = 0; x < 2048; x += 8) {
        const v = rng.range(-18, 18);
        ctx.fillStyle = `rgb(${205 + v},${160 + v},${60 + v * 0.5})`;
        ctx.fillRect(x, y, 7, 7);
      }
    }
    // Blue starry sky around the cross.
    ctx.fillStyle = '#1e3a7a';
    ctx.beginPath();
    ctx.arc(1024, 360, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4e6b0';
    for (let i = 0; i < 40; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(30, 240);
      ctx.fillRect(1024 + Math.cos(a) * r, 360 + Math.sin(a) * r, 6, 6);
    }
    // The jewelled cross.
    ctx.fillStyle = '#f3d77a';
    ctx.fillRect(1004, 170, 40, 380);
    ctx.fillRect(900, 290, 248, 40);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#b3202a' : '#2f7d3a';
      ctx.beginPath();
      ctx.arc(1024, 190 + i * 36, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    // The dove above it.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(1024, 135, 26, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(1000, 130);
    ctx.lineTo(960, 100);
    ctx.lineTo(1010, 122);
    ctx.moveTo(1048, 130);
    ctx.lineTo(1088, 100);
    ctx.lineTo(1038, 122);
    ctx.fill();
    // Saints on both sides: robes, haloes.
    for (let i = 0; i < 4; i++) {
      for (const side of [-1, 1]) {
        const x = 1024 + side * (380 + i * 150);
        ctx.fillStyle = '#f0d68a';
        ctx.beginPath();
        ctx.arc(x, 520, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e7d6c0';
        ctx.beginPath();
        ctx.arc(x, 520, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ['#f4f0e6', '#2b4f8a', '#7a2c2c', '#2f5a45'][i] ?? '#f4f0e6';
        ctx.beginPath();
        ctx.moveTo(x - 48, 800);
        ctx.lineTo(x + 48, 800);
        ctx.lineTo(x + 24, 550);
        ctx.lineTo(x - 24, 550);
        ctx.closePath();
        ctx.fill();
      }
    }
    // The river of life with deer and lambs drinking.
    ctx.fillStyle = '#2b5d9a';
    ctx.fillRect(0, 860, 2048, 90);
    ctx.strokeStyle = '#9cc4e8';
    ctx.lineWidth = 4;
    for (let x = 0; x < 2048; x += 60) {
      ctx.beginPath();
      ctx.arc(x + 30, 905, 22, Math.PI, 0);
      ctx.stroke();
    }
    for (const x of [520, 760, 1288, 1528]) {
      ctx.fillStyle = x % 2 === 0 ? '#f4f0e6' : '#c98a4a';
      ctx.beginPath();
      ctx.ellipse(x, 840, 40, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x + (x < 1024 ? 40 : -40), 852, 12, 10, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#3a6a2a';
    ctx.fillRect(0, 950, 2048, 74);
  }, false);
}

/** St Peter's Gloria window: golden alabaster with the dove of the Holy Spirit. */
export function gloriaTexture(): THREE.CanvasTexture {
  return make(512, 512, (ctx) => {
    ctx.fillStyle = '#f2b544';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#f7d27a';
    ctx.beginPath();
    ctx.ellipse(256, 256, 200, 230, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fbe6aa';
    ctx.beginPath();
    ctx.ellipse(256, 256, 120, 140, 0, 0, Math.PI * 2);
    ctx.fill();
    // Twelve lines dividing the alabaster panes.
    ctx.strokeStyle = 'rgba(150,100,30,0.6)';
    ctx.lineWidth = 6;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(a) * 60, 256 + Math.sin(a) * 70);
      ctx.lineTo(256 + Math.cos(a) * 256, 256 + Math.sin(a) * 300);
      ctx.stroke();
    }
    // The dove with spread wings.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(256, 256, 34, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(230, 250);
    ctx.quadraticCurveTo(150, 170, 120, 220);
    ctx.quadraticCurveTo(170, 230, 232, 266);
    ctx.moveTo(282, 250);
    ctx.quadraticCurveTo(362, 170, 392, 220);
    ctx.quadraticCurveTo(342, 230, 280, 266);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(256, 228, 14, 0, Math.PI * 2);
    ctx.fill();
  }, false);
}

/** A plain plaque texture: title on the first line, smaller lines under it (artwork labels). */
export function plaqueTexture(title: string, lines: string[]): THREE.CanvasTexture {
  return make(1024, 300, (ctx) => {
    ctx.fillStyle = '#2b241c';
    ctx.fillRect(0, 0, 1024, 300);
    ctx.strokeStyle = '#c9a24a';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 1004, 280);
    ctx.fillStyle = '#f0dca0';
    ctx.textBaseline = 'top';
    let size = 64;
    ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
    while (ctx.measureText(title).width > 960 && size > 28) {
      size -= 2;
      ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
    }
    ctx.fillText(title, 32, 34);
    ctx.fillStyle = '#e8e0cc';
    ctx.font = `36px Georgia, 'Times New Roman', serif`;
    lines.forEach((l, i) => {
      let s = 36;
      while (ctx.measureText(l).width > 960 && s > 18) {
        s -= 2;
        ctx.font = `${s}px Georgia, 'Times New Roman', serif`;
      }
      ctx.fillText(l, 32, 60 + size + i * 48);
      ctx.font = `36px Georgia, 'Times New Roman', serif`;
    });
  }, false);
}
