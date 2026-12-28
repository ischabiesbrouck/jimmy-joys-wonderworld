// Draws the game's logo: node scripts/make-logo.mjs → public/art/logo.svg
// Every letter is a single line (100 high), drawn fat with round ends, with a dark edge and a solid side below it.
import { writeFileSync } from 'node:fs';

const GLYPHS = {
  J: [46, 'M46 0V68A22 30 0 0 1 2 74'],
  I: [0, 'M0 0V100'],
  M: [74, 'M0 100V0L37 58L74 0V100'],
  Y: [62, 'M0 0L31 50L62 0M31 50V100'],
  '&': [66, 'M66 100L17 34C5 16 14 0 29 0C46 0 50 20 35 33L16 48C-5 65 2 100 28 100C48 100 59 82 63 60'],
  O: [74, 'M37 0A37 50 0 1 1 36.9 0Z'],
  "'": [0, 'M0 0V20'],
  S: [58, 'M55 17C49 5 40 0 29 0C12 0 2 10 2 25C2 43 18 46 30 50C45 54 57 59 57 76C57 92 45 100 29 100C15 100 5 94 1 83'],
  W: [90, 'M0 0L20 100L45 34L70 100L90 0'],
  N: [62, 'M0 100V0L62 100V0'],
  D: [62, 'M0 0H20A42 50 0 0 1 20 100H0Z'],
  E: [50, 'M50 0H0V100H50M0 50H42'],
  R: [56, 'M0 100V0H28A27 27 0 0 1 28 54H0M28 54L56 100'],
  L: [48, 'M0 0V100H48'],
};
const FAT = 25;
const EDGE = 19;
const SIDE = 13;
const GAP = 40;
const INK = '#14262f';

/** One line of text: the letters with their place, and how wide it all is. */
const lay = (text, colour) => {
  let x = 0;
  const letters = [];
  [...text].forEach((ch, i) => {
    if (ch === ' ') {
      x += 26;
      return;
    }
    const [w, d] = GLYPHS[ch];
    // A little up and down, like letters set by hand.
    letters.push({ d, x, y: [0, -4, 3, -2, 4, -3][i % 6], turn: [-2, 1.5, -1, 2, -1.5, 1][i % 6], w, fill: colour(ch) });
    x += w + GAP;
  });
  return { letters, width: x - GAP };
};

const top = lay("JIMMY & JOY'S", (ch) => (ch === '&' ? '#f08a4b' : '#fffaf0'));
const bottom = lay('WONDERWORLD', () => '#f6bd3f');
const WIDTH = 900;
const scaleTop = (WIDTH - FAT) / top.width;
const scaleBottom = (WIDTH - FAT) / bottom.width;
const place = (line, scale, y) =>
  line.letters.map((l) => ({ ...l, t: `translate(${((WIDTH - line.width * scale) / 2).toFixed(1)} ${y}) scale(${scale.toFixed(4)}) translate(${l.x} ${l.y}) rotate(${l.turn} ${l.w / 2} 50)`, scale }));
const LINE = 100 * scaleTop + 46;
const all = [...place(top, scaleTop, 0), ...place(bottom, scaleBottom, LINE)];

const strokes = (extra, colour, dy) =>
  all.map((l) => `<path transform="translate(0 ${dy}) ${l.t}" d="${l.d}" stroke="${colour ?? l.fill}" stroke-width="${((FAT + extra) / 1).toFixed(1)}"/>`).join('');
let side = '';
for (let y = SIDE; y >= 0; y -= 3) side += strokes(EDGE, INK, y);
const pad = 26;
const height = LINE + 100 * scaleBottom + SIDE;
const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${WIDTH + pad * 2} ${(height + pad * 2).toFixed(0)}" fill="none" stroke-linecap="round" stroke-linejoin="round" role="img">` +
  `<title>Jimmy &amp; Joy's Wonderworld</title>${side}${strokes(0, null, 0)}</svg>\n`;
writeFileSync(new URL('../public/art/logo.svg', import.meta.url), svg);
console.log(svg.length, 'bytes');
