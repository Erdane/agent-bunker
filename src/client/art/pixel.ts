// Tiny pixel-drawing toolkit for the procedural art. Everything is drawn at 1:1 into
// offscreen canvases, then blitted with smoothing off, so every pixel stays crisp.

export type G = CanvasRenderingContext2D;

export function canvas(w: number, h: number): [HTMLCanvasElement, G] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return [c, g];
}

export const rect = (g: G, x: number, y: number, w: number, h: number, c: string) => {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
};
export const px = (g: G, x: number, y: number, c: string) => rect(g, x, y, 1, 1, c);
export const hline = (g: G, x: number, y: number, w: number, c: string) => rect(g, x, y, w, 1, c);
export const vline = (g: G, x: number, y: number, h: number, c: string) => rect(g, x, y, 1, h, c);

/** Rectangle with 1px outline and optional top highlight / bottom shade. */
export function box(g: G, x: number, y: number, w: number, h: number, fill: string, edge: string, hi?: string, lo?: string) {
  rect(g, x, y, w, h, edge);
  rect(g, x + 1, y + 1, w - 2, h - 2, fill);
  if (hi) hline(g, x + 1, y + 1, w - 2, hi);
  if (lo) hline(g, x + 1, y + h - 2, w - 2, lo);
}

/** Filled pixel circle (midpoint-ish, crisp). */
export function disc(g: G, cx: number, cy: number, r: number, c: string) {
  g.fillStyle = c;
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt(r * r - y * y + r * 0.8));
    g.fillRect(cx - w, cy + y, w * 2 + 1, 1);
  }
}

export function ring(g: G, cx: number, cy: number, r: number, c: string) {
  g.fillStyle = c;
  for (let a = 0; a < 360; a += 4) {
    const t = (a * Math.PI) / 180;
    g.fillRect(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r), 1, 1);
  }
}

/** Bresenham line. */
export function line(g: G, x0: number, y0: number, x1: number, y1: number, c: string) {
  g.fillStyle = c;
  x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    g.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** Deterministic PRNG (mulberry32) so procedural art is identical on every load. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hashXY = (x: number, y: number, s = 0) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ─── 3×5 stencil font (floor labels, rack numbers, tiny UI on screens) ───────────
const GLYPHS: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
  Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111', '0': '111101101101111', '1': '010110010010111',
  '2': '110001010100111', '3': '110001010001110', '4': '101101111001001', '5': '111100110001110',
  '6': '011100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001110',
  '-': '000000111000000', '&': '010101010101011', '/': '001001010100100', '.': '000000000000010', ':': '000010000010000',
  '>': '100010001010100', '!': '010010010000010', '#': '101111101111101', ' ': '000000000000000',
};

export function text(g: G, s: string, x: number, y: number, c: string, spacing = 1) {
  g.fillStyle = c;
  let cx = x;
  for (const ch of s.toUpperCase()) {
    const glyph = GLYPHS[ch] ?? GLYPHS[' '];
    for (let i = 0; i < 15; i++) if (glyph[i] === '1') g.fillRect(cx + (i % 3), y + ((i / 3) | 0), 1, 1);
    cx += 3 + spacing;
  }
  return cx - x - spacing;
}

export const textWidth = (s: string, spacing = 1) => s.length * (3 + spacing) - spacing;
