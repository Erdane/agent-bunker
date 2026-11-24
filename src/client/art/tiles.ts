// Procedural tileset: one row of 16×16 tiles. A custom tileset PNG replaces it if it
// keeps the same order (TILE_NAMES) — or map names to [col,row] in sprites.json.

import { P } from './palette.ts';
import { canvas, hashXY, hline, px, rect, vline, type G } from './pixel.ts';

export const TILE_NAMES = [
  'floor0', 'floor1', 'floor2', 'floor3', 'grate0', 'grate1', 'hazard', 'plate', 'doorFloor',
  'wallCap', 'wallFace0', 'wallFace1', 'wallFace2', 'wallFace3', 'void',
] as const;
export type TileName = (typeof TILE_NAMES)[number];

const T = 16;

function concrete(g: G, seed: number) {
  rect(g, 0, 0, T, T, P.floor);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const n = hashXY(x, y, seed);
    if (n < 0.08) px(g, x, y, P.floorD);
    else if (n > 0.95) px(g, x, y, P.floorL);
  }
  hline(g, 0, 0, T, P.floorD); vline(g, 0, 0, T, P.floorD); // slab seams
  if (seed === 1) { px(g, 4, 6, P.crack); px(g, 5, 7, P.crack); px(g, 6, 7, P.crack); px(g, 7, 8, P.crack); px(g, 7, 9, P.crack); }
  if (seed === 2) { rect(g, 8, 9, 4, 3, P.stain); px(g, 12, 10, P.stain); px(g, 7, 10, P.stain); }
  if (seed === 3) { px(g, 3, 3, P.bolt); px(g, 12, 12, P.bolt); }
}

function grate(g: G, alt: boolean) {
  rect(g, 0, 0, T, T, P.grateD);
  for (let y = 1; y < T; y += 3) hline(g, 0, y, T, P.grate);
  for (let x = alt ? 2 : 0; x < T; x += 4) vline(g, x, 0, T, P.grateL);
  hline(g, 0, 0, T, '#181b19');
}

function draw(g: G, name: TileName) {
  switch (name) {
    case 'floor0': concrete(g, 0); break;
    case 'floor1': concrete(g, 1); break;
    case 'floor2': concrete(g, 2); break;
    case 'floor3': concrete(g, 3); break;
    case 'grate0': grate(g, false); break;
    case 'grate1': grate(g, true); break;
    case 'hazard':
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) px(g, x, y, ((x + y) >> 2) % 2 ? P.hazA : P.hazB);
      for (let i = 0; i < 12; i++) px(g, (i * 7) % T, (i * 5) % T, '#3a3324');
      break;
    case 'plate':
      rect(g, 0, 0, T, T, '#2a2e2a'); rect(g, 1, 1, 14, 14, '#3a3f3a'); hline(g, 1, 1, 14, '#444a44');
      for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13]]) px(g, x, y, '#4f554e');
      for (let i = 3; i < 13; i += 3) { px(g, i, 7, '#454b44'); px(g, i + 1, 8, '#2f332f'); }
      break;
    case 'doorFloor':
      rect(g, 0, 0, T, T, P.steelDD); for (let y = 2; y < T; y += 4) hline(g, 1, y, 14, P.steelD);
      break;
    case 'wallCap':
      rect(g, 0, 0, T, T, P.wallTop);
      for (let i = 0; i < 6; i++) px(g, (i * 5 + 3) % T, (i * 7 + 2) % T, P.wallTopL);
      break;
    case 'wallFace0': case 'wallFace1': case 'wallFace2': case 'wallFace3': {
      rect(g, 0, 0, T, 4, P.wallTopL); hline(g, 0, 3, T, P.wallFaceL);
      rect(g, 0, 4, T, 10, P.wallFace);
      hline(g, 0, 9, T, P.wallFaceD);
      rect(g, 0, 14, T, 2, P.wallBase);
      px(g, 2, 6, P.bolt); px(g, 13, 6, P.bolt); px(g, 2, 11, P.bolt); px(g, 13, 11, P.bolt);
      if (name === 'wallFace1') { rect(g, 4, 5, 8, 7, P.wallFaceD); for (let y = 6; y < 12; y += 2) hline(g, 5, y, 6, '#23251f'); }
      if (name === 'wallFace2') { rect(g, 0, 6, T, 2, P.steelD); hline(g, 0, 6, T, P.steel); rect(g, 7, 5, 2, 4, P.steelDD); }
      if (name === 'wallFace3') for (let x = 0; x < T; x++) { px(g, x, 12, ((x >> 1) % 2) ? P.stripe : P.wallFaceD); px(g, x, 13, ((x >> 1) % 2) ? P.wallFaceD : P.stripe); }
      break;
    }
    case 'void': rect(g, 0, 0, T, T, P.void); break;
  }
}

export function buildTileset(): HTMLCanvasElement {
  const [c, g] = canvas(T * TILE_NAMES.length, T);
  TILE_NAMES.forEach((n, i) => {
    g.save(); g.translate(i * T, 0); draw(g, n); g.restore();
  });
  return c;
}
