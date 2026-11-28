// Paddock theme: floor tileset.
// Contract: same as art/tiles.ts buildTileset(): one row of 16×16 tiles in TILE_NAMES order.
//
// Daylight paddock: light stone slabs (floor0-3), fine-grained asphalt with rubber traces (grate0-1, pit lane and
// track), light satin resin in the garages (plate), a red and white kerb with a grass verge (hazard), the motorhome
// entrance mat (doorFloor). In the iso view a texel becomes 2×1 px, so seams are 1 texel and patterns stay simple.
// `void` is transparent: the background shows through the empty columns beside the pit lane and the track.

import { canvas, hashXY, hline, px, rect, vline, type G } from '../../art/pixel.ts';
import { TILE_NAMES, type TileName } from '../../art/tiles.ts';
import { shade } from '../../iso/isokit.ts';
import { PD } from './palette.ts';

const T = 16;

// ─── paddock stone ───────────────────────────────────────────────────────────────
function paver(g: G, seed: number) {
  const base = seed === 2 ? shade(PD.paver, 1.04) : PD.paver;
  const grainD = shade(base, 0.955), grainL = shade(base, 1.06), seam = shade(PD.paverD, 0.9);
  rect(g, 0, 0, T, T, base);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const n = hashXY(x, y, 40 + seed);
    if (n < 0.1) px(g, x, y, grainD);
    else if (n > 0.94) px(g, x, y, grainL);
  }
  // seams on the north and west edges, a lit lip just inside (crisp slabs, lit from the north-west)
  hline(g, 0, 0, T, seam); vline(g, 0, 0, T, seam);
  hline(g, 1, 1, T - 1, PD.paverL); vline(g, 1, 1, T - 1, shade(PD.paverL, 0.98));
  if (seed === 1) { hline(g, 0, 8, T, seam); hline(g, 1, 9, T - 1, PD.paverL); } // two half slabs
  if (seed === 3) {
    // a faint vein and a few darker inclusions in the stone
    for (const [x, y] of [[4, 11], [5, 11], [6, 10], [7, 10], [8, 10], [9, 9], [10, 9], [11, 8]]) px(g, x, y, grainD);
    for (const [x, y] of [[12, 4], [3, 5], [13, 13]]) px(g, x, y, PD.paverD);
  }
}

// ─── asphalt (pit lane and track) ────────────────────────────────────────────────
function asphalt(g: G, alt: boolean) {
  rect(g, 0, 0, T, T, PD.asphalt);
  const stone = shade(PD.asphaltL, 1.12), pit = shade(PD.asphaltD, 0.86);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const n = hashXY(x, y, alt ? 71 : 70);
    if (n < 0.2) px(g, x, y, PD.asphaltD);
    else if (n < 0.24) px(g, x, y, pit);
    else if (n > 0.95) px(g, x, y, stone);
    else if (n > 0.8) px(g, x, y, PD.asphaltL);
  }
  if (alt) {
    // rubber laid down by the cars: broken dark streaks along the direction of travel (+x)
    const rubber = shade(PD.asphaltD, 0.78);
    for (let x = 1; x < 14; x++) if (hashXY(x, 3, 72) > 0.22) px(g, x, 10, rubber);
    for (let x = 3; x < 12; x++) if (hashXY(x, 5, 72) > 0.4) px(g, x, 11, rubber);
    for (let x = 6; x < 15; x++) if (hashXY(x, 7, 72) > 0.45) px(g, x, 4, shade(PD.asphaltD, 0.9));
  }
}

// ─── garage resin ────────────────────────────────────────────────────────────────
function resin(g: G) {
  const base = PD.epoxyL;
  rect(g, 0, 0, T, T, base);
  // satin: a soft sheen band, then sparse flakes; saw-cut joints every tile
  const sheen = shade(base, 1.07), flakeD = shade(PD.epoxy, 1.02), flakeL = shade(base, 1.22);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const d = (x + y) - 15;
    if (d > -5 && d < 4 && hashXY(x, y, 80) < 0.55) px(g, x, y, sheen);
    const n = hashXY(x, y, 81);
    if (n < 0.035) px(g, x, y, flakeD);
    else if (n > 0.975) px(g, x, y, flakeL);
  }
  hline(g, 0, 0, T, shade(PD.epoxy, 0.96)); vline(g, 0, 0, T, shade(PD.epoxy, 0.98));
  hline(g, 1, 1, T - 1, shade(base, 1.1)); vline(g, 1, 1, T - 1, shade(base, 1.08));
}

// ─── kerb: red and white blocks along the track (+x), raised crest, grass verge on the outside ─────────
function kerb(g: G) {
  for (let x = 0; x < T; x++) {
    const c = x < 8 ? PD.kerbRed : PD.kerbWhite;
    vline(g, x, 0, 1, shade(c, 0.72));            // inner lip, in the shade of the crest
    vline(g, x, 1, 2, shade(c, 0.9));
    vline(g, x, 3, 1, shade(c, 1.12));            // crest catches the sun
    vline(g, x, 4, 7, c);
    vline(g, x, 11, 1, shade(c, 0.84));           // outer slope
  }
  // rubber specks on the white, worn paint on the red
  for (const [x, y] of [[9, 6], [12, 8], [14, 5], [10, 9]]) px(g, x, y, PD.whiteD);
  for (const [x, y] of [[2, 7], [5, 5]]) px(g, x, y, shade(PD.kerbRed, 0.88));
  hline(g, 0, 12, T, PD.grassD);                  // shadow line at the kerb's foot
  for (let y = 13; y < T; y++) for (let x = 0; x < T; x++) {
    const n = hashXY(x, y, 90);
    px(g, x, y, n < 0.3 ? PD.grassD : n > 0.78 ? PD.grassL : PD.grass);
  }
}

// ─── motorhome entrance: alu threshold, navy mat with gold borders (continuous across the 2-tile door) ──
function entrance(g: G) {
  rect(g, 0, 0, T, 2, PD.carbon);
  hline(g, 0, 2, T, PD.steelL); hline(g, 0, 3, T, PD.steel); hline(g, 0, 4, T, PD.steelD);
  rect(g, 0, 5, T, 11, PD.navy);
  for (let x = 0; x < T; x += 2) vline(g, x, 7, 7, PD.navyL); // ribbed mat
  hline(g, 0, 6, T, PD.gold); hline(g, 0, 14, T, PD.goldD);
  hline(g, 0, 15, T, PD.navyD);
}

// ─── wall tiles (FLAT view only; the iso view draws its own walls) ───────────────
function wallCap(g: G) {
  rect(g, 0, 0, T, T, PD.whiteD);
  rect(g, 1, 1, T - 2, T - 2, PD.white);
  hline(g, 0, T - 1, T, PD.steel);
  for (let i = 0; i < 5; i++) px(g, (i * 5 + 3) % T, (i * 7 + 2) % T, PD.whiteD);
}

function wallFace(g: G, name: TileName) {
  rect(g, 0, 0, T, 4, PD.whiteD); hline(g, 0, 0, T, PD.white); hline(g, 0, 3, T, PD.steel);
  rect(g, 0, 4, T, 8, PD.white);
  vline(g, 0, 4, 8, PD.whiteD);
  hline(g, 0, 12, T, PD.teal);
  rect(g, 0, 13, T, 3, PD.navy); hline(g, 0, 13, T, PD.navyL);
  if (name === 'wallFace1') { // a glass panel of the motorhome
    rect(g, 2, 4, 12, 8, PD.glassD); rect(g, 2, 4, 12, 3, PD.glass); px(g, 4, 5, PD.glassL); px(g, 5, 4, PD.glassL);
    vline(g, 2, 4, 8, PD.steelL); vline(g, 13, 4, 8, PD.steelD);
  }
  if (name === 'wallFace2') { // peacock eye badge
    rect(g, 6, 5, 4, 6, PD.gold); rect(g, 7, 4, 2, 8, PD.gold);
    rect(g, 7, 6, 2, 4, PD.teal); px(g, 7, 7, PD.navy); px(g, 8, 8, PD.navy);
  }
  if (name === 'wallFace3') { // livery band
    hline(g, 0, 5, T, PD.navy); hline(g, 0, 6, T, PD.peacock); hline(g, 0, 7, T, PD.gold);
  }
}

function draw(g: G, name: TileName) {
  switch (name) {
    case 'floor0': paver(g, 0); break;
    case 'floor1': paver(g, 1); break;
    case 'floor2': paver(g, 2); break;
    case 'floor3': paver(g, 3); break;
    case 'grate0': asphalt(g, false); break;
    case 'grate1': asphalt(g, true); break;
    case 'hazard': kerb(g); break;
    case 'plate': resin(g); break;
    case 'doorFloor': entrance(g); break;
    case 'wallCap': wallCap(g); break;
    case 'wallFace0': case 'wallFace1': case 'wallFace2': case 'wallFace3': wallFace(g, name); break;
    case 'void': break; // transparent: the background shows through
  }
}

export function buildPaddockTileset(): HTMLCanvasElement {
  const [c, g] = canvas(T * TILE_NAMES.length, T);
  TILE_NAMES.forEach((n, i) => {
    g.save(); g.translate(i * T, 0); draw(g, n); g.restore();
  });
  return c;
}
