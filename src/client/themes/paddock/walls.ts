// Paddock theme: wall sprites.
// Contract: same keys as iso/iso-objects.ts buildWalls(): `${h}:${variant}` for h = WALL_TALL, WALL_MID, WALL_LOW,
// variants plain, bolts, vent, pipe, stripe, lightL, lightR for TALL, plain and bolts for MID and LOW.
//
//   TALL (60 px)  the motorhome facade: big blue-tinted glass panes in aluminium frames, two storeys, a livery band
//                 (navy, peacock, teal, gold) under the coping. Variants: plain (glass, pendant lamps inside),
//                 bolts (split panes, frosted band), vent (glass with a sky reflection), pipe (the team's kakemono),
//                 stripe (the peacock-eye logo), lightL / lightR (a wall sconce on the south / east face).
//   MID (20 px)   white garage panels, navy skirting, a teal pinstripe; bolts adds a small peacock-eye badge.
//                 Also the pit wall (row 19), whose south face looks at the track.
//   LOW (5 px)    a white planter along the east edge: clipped hedge (plain) or ornamental grasses (bolts).
// Faces are textures read left→right on screen (u = 0 on the screen-left edge of both visible faces).

import { hline, px, rect, vline, text, type G } from '../../art/pixel.ts';
import { Iso, shade, tex, type Tex } from '../../iso/isokit.ts';
import { WALL_LOW, WALL_MID, WALL_TALL, type WallSprite } from '../../iso/iso-objects.ts';
import { PD } from './palette.ts';

type Face = 'plain' | 'bolts' | 'vent' | 'pipe' | 'stripe' | 'light';

// ─── shared drawing helpers ──────────────────────────────────────────────────────
const BAYER = [0.125, 0.625, 0.875, 0.375];
const dith = (x: number, y: number) => BAYER[(y & 1) * 2 + (x & 1)];

/** Vertical colour ramp with 2×2 ordered dithering between steps. */
function ramp(g: G, x0: number, y0: number, w: number, h: number, cols: string[]) {
  for (let y = 0; y < h; y++) {
    const p = (y / Math.max(1, h - 1)) * (cols.length - 1);
    const i = Math.min(cols.length - 2, Math.floor(p)), f = p - i;
    for (let x = 0; x < w; x++) px(g, x0 + x, y0 + y, f > dith(x0 + x, y0 + y) ? cols[i + 1] : cols[i]);
  }
}

/** The Scuderia Argos peacock eye: gold oval, teal ring, navy heart (with a glint). */
export function peacockEye(g: G, cx: number, cy: number, rx: number, ry: number) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry, d = dx * dx + dy * dy;
    if (d > 1) continue;
    px(g, x, y, d < 0.2 ? PD.navy : d < 0.5 ? PD.teal : d < 0.78 ? PD.gold : PD.goldD);
  }
  px(g, Math.floor(cx - rx * 0.25), Math.floor(cy - ry * 0.25), PD.peacockL);
}

/** Warm light wash spreading down from a fixture (drawn once, so translucency is free). */
function wash(g: G, cx: number, y0: number, len: number, a0: number) {
  for (let i = 0; i < len; i++) {
    const a = a0 * (1 - i / len) * (1 - i / len);
    const half = 3 + Math.floor(i / 3);
    rect(g, cx - half, y0 + i, half * 2, 1, `rgba(255,236,186,${a.toFixed(3)})`);
  }
}

// ─── TALL: the motorhome facade ──────────────────────────────────────────────────
const GLASS_HI = [PD.glass, PD.glassD, shade(PD.glassD, 0.88), shade(PD.glassD, 0.78)];
const GLASS_LO = [shade(PD.glassD, 0.92), shade(PD.glassD, 0.8), shade(PD.glassD, 0.68), shade(PD.glassD, 0.6)];

function facade(v: Face): Tex {
  const h = WALL_TALL; // 60: coping 0-1, band 2-11, upper glass 13-31, slab 32-36, ground glass 37-55, plinth 56-59
  return tex(16, h, (g) => {
    hline(g, 0, 0, 16, PD.steelL); hline(g, 0, 1, 16, PD.steel);
    hline(g, 0, 2, 16, PD.navyL); rect(g, 0, 3, 16, 5, PD.navy);
    hline(g, 0, 8, 16, PD.peacock); hline(g, 0, 9, 16, PD.teal); hline(g, 0, 10, 16, PD.gold); hline(g, 0, 11, 16, PD.navyD);
    hline(g, 0, 12, 16, PD.steelL);
    ramp(g, 0, 13, 16, 19, GLASS_HI);
    hline(g, 0, 13, 16, shade(PD.glassD, 0.7));          // shadow under the transom
    hline(g, 0, 32, 16, PD.steelL); rect(g, 0, 33, 16, 2, PD.white); hline(g, 0, 35, 16, PD.whiteD); hline(g, 0, 36, 16, PD.steel);
    ramp(g, 0, 37, 16, 19, GLASS_LO);
    hline(g, 0, 37, 16, shade(PD.glassD, 0.6));
    hline(g, 0, 56, 16, PD.steelL); rect(g, 0, 57, 16, 3, PD.carbonL); hline(g, 0, 59, 16, PD.carbon);

    if (v === 'plain' || v === 'bolts') {
      // inside the hospitality: a pendant lamp and the counter line
      vline(g, 8, 38, 3, shade(PD.glassD, 0.5));
      hline(g, 7, 41, 3, PD.sun); px(g, 8, 42, shade(PD.sun, 0.85));
      hline(g, 2, 50, 12, shade(PD.glassD, 0.52));
    }
    if (v === 'bolts') {
      vline(g, 7, 13, 19, PD.steel); vline(g, 8, 13, 19, PD.steelD);
      vline(g, 7, 37, 19, PD.steel); vline(g, 8, 37, 19, PD.steelD);
      rect(g, 1, 44, 14, 3, shade(PD.glass, 1.12)); hline(g, 1, 47, 14, shade(PD.glass, 0.9));
      for (let x = 2; x < 15; x += 3) px(g, x, 45, PD.goldL);
    }
    if (v === 'vent') {
      // the sky in the glass: two diagonal glints across both storeys
      const glint = (y0: number, len: number, off: number, wdt: number, c: string) => {
        for (let i = 0; i < len; i++) for (let k = 0; k < wdt; k++) {
          const x = off + Math.floor(i * 0.7) + k, y = y0 + len - 1 - i;
          if (x >= 1 && x < 15) px(g, x, y, c);
        }
      };
      glint(14, 17, 1, 3, PD.glassL); glint(14, 17, 6, 1, PD.glass);
      glint(38, 17, 2, 3, shade(PD.glass, 0.95)); glint(38, 17, 7, 1, shade(PD.glassD, 1.1));
    }
    if (v === 'stripe') {
      rect(g, 2, 14, 12, 17, shade(PD.glassD, 0.62));
      peacockEye(g, 8, 22.5, 5.6, 8);
    }
    if (v === 'pipe') {
      // the team kakemono hanging from the transom
      hline(g, 2, 13, 12, PD.steelL); px(g, 2, 13, PD.steelD); px(g, 13, 13, PD.steelD);
      ramp(g, 3, 14, 10, 43, [PD.navy, PD.navy, PD.navyL, PD.peacockD, PD.peacock]);
      vline(g, 3, 14, 43, PD.navyL); vline(g, 12, 14, 43, PD.navyD);
      hline(g, 3, 15, 10, PD.gold);
      peacockEye(g, 8, 20.5, 3.4, 4.6);
      'ARGOS'.split('').forEach((ch, i) => text(g, ch, 6, 26 + i * 6, PD.goldL));
      // swallowtail (the plinth shows through the notch) and the banner's shadow on the glass
      px(g, 7, 55, GLASS_LO[3]); px(g, 8, 55, GLASS_LO[3]); hline(g, 6, 56, 4, PD.steelL);
      vline(g, 13, 15, 41, shade(PD.glassD, 0.55));
    }
    if (v === 'light') {
      // wall sconce at the height of the engine's tube glow (z = 45 → v = 15)
      vline(g, 7, 13, 1, PD.steelD); vline(g, 8, 13, 1, PD.steelD);
      hline(g, 3, 14, 10, PD.steelL); hline(g, 3, 15, 10, PD.steel);
      hline(g, 4, 16, 8, shade(PD.sun, 1.4));
      wash(g, 8, 17, 14, 0.42);
    }
    // mullions: 2 px between panes (dark edge of one tile + lit edge of the next)
    vline(g, 0, 12, 45, PD.steelL); vline(g, 15, 12, 45, PD.steelD);
  });
}

function roof(): Tex {
  return tex(16, 16, (g) => {
    rect(g, 0, 0, 16, 16, PD.whiteD);
    for (let i = 0; i < 9; i++) px(g, (i * 7 + 3) % 14 + 1, (i * 5 + 2) % 13 + 1, shade(PD.whiteD, 0.96));
    hline(g, 0, 14, 16, PD.steelL); hline(g, 0, 15, 16, PD.steel);    // coping over the south face
    vline(g, 14, 0, 15, PD.steelL); vline(g, 15, 0, 16, PD.steel);    // coping over the east face
    hline(g, 0, 0, 14, shade(PD.whiteD, 0.93)); vline(g, 0, 0, 14, shade(PD.whiteD, 0.93));
  });
}

// ─── MID: garage panels and the pit wall ─────────────────────────────────────────
function panel(badge: boolean): Tex {
  return tex(16, WALL_MID, (g) => {
    rect(g, 0, 0, 16, 20, PD.white);
    hline(g, 0, 0, 16, shade(PD.white, 1.6));
    vline(g, 0, 1, 13, PD.whiteD); vline(g, 15, 1, 13, shade(PD.white, 0.97));
    hline(g, 0, 12, 16, shade(PD.whiteD, 1.02));
    hline(g, 0, 13, 16, PD.teal);
    hline(g, 0, 14, 16, PD.white);
    hline(g, 0, 15, 16, PD.navyL); rect(g, 0, 16, 16, 4, PD.navy); hline(g, 0, 19, 16, PD.navyD);
    if (badge) peacockEye(g, 8, 6.5, 3.2, 4.4);
  });
}

function panelTop(): Tex {
  return tex(16, 16, (g) => {
    rect(g, 0, 0, 16, 16, PD.white);
    hline(g, 0, 0, 16, PD.whiteD); vline(g, 0, 0, 16, PD.whiteD);
    hline(g, 1, 15, 15, shade(PD.white, 0.95)); vline(g, 15, 1, 15, shade(PD.white, 0.95));
    hline(g, 2, 7, 12, shade(PD.white, 0.97)); hline(g, 2, 8, 12, shade(PD.white, 1.3));
  });
}

// ─── LOW: planters on the east edge ──────────────────────────────────────────────
function planterSide(): Tex {
  return tex(16, WALL_LOW, (g) => {
    rect(g, 0, 0, 16, 5, PD.white);
    hline(g, 0, 0, 16, shade(PD.white, 1.6));
    vline(g, 0, 0, 5, PD.whiteD);
    hline(g, 0, 4, 16, PD.navy);
  });
}

function planterTop(): Tex {
  return tex(16, 16, (g) => {
    rect(g, 0, 0, 16, 16, PD.whiteD);
    rect(g, 1, 1, 14, 14, shade(PD.woodD, 0.55));
    for (let i = 0; i < 12; i++) px(g, 2 + ((i * 5) % 12), 2 + ((i * 7) % 12), shade(PD.woodD, 0.7));
    hline(g, 0, 15, 16, PD.white); vline(g, 15, 0, 16, PD.white);
  });
}

function leaves(w: number, h: number, seed: number, light: boolean): Tex {
  return tex(w, h, (g) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = Math.abs(Math.sin((x + 1) * 12.9898 + (y + 1) * 78.233 + seed) * 43758.5453) % 1;
      px(g, x, y, n < 0.22 ? PD.grassD : n > (light ? 0.6 : 0.8) ? PD.plantL : PD.plant);
    }
  });
}

function plants(iso: Iso, grasses: boolean) {
  const z = WALL_LOW;
  if (!grasses) {
    // clipped hedge, rounded off at the top corners
    iso.box(2, 2, z, 12, 12, 5, PD.plant, { bevel: false, top: leaves(12, 12, 1, true), left: leaves(12, 5, 2, false), right: leaves(12, 5, 3, false) });
    return;
  }
  // ornamental grasses: tufts of leaning blades with gold seed heads
  for (const [cx, cy, hh] of [[4.5, 4.5, 8], [11, 4, 7], [4, 11, 7], [11.5, 11.5, 9], [8, 8, 6]]) {
    for (let k = 0; k < 7; k++) {
      const lean = (k - 3) * 0.55, len = hh - Math.abs(k - 3);
      for (let s = 0; s < len; s++) {
        const f = s / len;
        iso.px(cx + lean * f * f * 2, cy - lean * f * 0.6, z + s, s < 2 ? PD.grassD : (k + s) % 3 ? PD.grass : PD.grassL);
      }
      if (k % 2) iso.px(cx + lean * 2, cy - lean * 0.6, z + len, PD.goldL);
    }
  }
}

// ─── assembly ────────────────────────────────────────────────────────────────────
export function buildPaddockWalls(): Record<string, WallSprite> {
  const out: Record<string, WallSprite> = {};
  const put = (key: string, iso: Iso) => { out[key] = { img: iso.toCanvas(), ax: iso.ox, ay: iso.oy }; };

  const top = roof(), plainFace = facade('plain'), lightFace = facade('light');
  for (const v of ['plain', 'bolts', 'vent', 'pipe', 'stripe'] as Face[]) {
    const iso = new Iso(16, 16, WALL_TALL, 0);
    const f = v === 'plain' ? plainFace : facade(v);
    iso.box(0, 0, 0, 16, 16, WALL_TALL, PD.white, { bevel: false, top, left: f, right: f });
    put(`${WALL_TALL}:${v}`, iso);
  }
  for (const side of ['L', 'R']) {
    const iso = new Iso(16, 16, WALL_TALL, 0);
    iso.box(0, 0, 0, 16, 16, WALL_TALL, PD.white, { bevel: false, top, left: side === 'L' ? lightFace : plainFace, right: side === 'R' ? lightFace : plainFace });
    put(`${WALL_TALL}:light${side}`, iso);
  }

  const capMid = panelTop();
  for (const v of ['plain', 'bolts']) {
    const iso = new Iso(16, 16, WALL_MID, 0);
    const f = panel(v === 'bolts');
    iso.box(0, 0, 0, 16, 16, WALL_MID, PD.white, { bevel: false, top: capMid, left: f, right: f });
    put(`${WALL_MID}:${v}`, iso);
  }

  const side = planterSide(), soil = planterTop();
  for (const v of ['plain', 'bolts']) {
    const iso = new Iso(16, 16, WALL_LOW, 0, 10);
    iso.box(0, 0, 0, 16, 16, WALL_LOW, PD.white, { bevel: false, top: soil, left: side, right: side });
    plants(iso, v === 'bolts');
    put(`${WALL_LOW}:${v}`, iso);
  }
  return out;
}
