// Paddock theme: what surrounds the map.
//
//   paddockBackground  a daylight sky (dithered gradient, a few slow clouds), a hazy far horizon (hills, two grandstands,
//                 floodlight masts, cypresses) and the infield grass below it. Baked once per view size.
//   paddockOverlay     the veil over the scene by flag: light daylight haze, amber for the yellow flag, red for 2 and 1.
//   paddockAmbient     (a) the white track lines and grid slots (rows 20-24, where nobody walks: drawn over everything);
//                 (b) cars of invented teams racing east (+x) every 6-15 s, sometimes two fighting, with a wake.
//                 Under a yellow flag they slow down and never fight; under a red flag the session is stopped.
// Everything is drawn once into canvases; a frame only blits them (no allocation per frame).
// ?car=18 freezes a pair of cars on the track with the leader's nose at x = 18 (for screenshots).

import { canvas, disc, hashXY, type G } from '../../art/pixel.ts';
import { Iso, rgba, shade, tex } from '../../iso/isokit.ts';
import { PD } from './palette.ts';

// ─── colour helpers (build time only) ────────────────────────────────────────────
function mix(a: string, b: string, t: number): string {
  const A = rgba(a), B = rgba(b);
  const c = (i: number) => Math.round(A[i] + (B[i] - A[i]) * t).toString(16).padStart(2, '0');
  return `#${c(0)}${c(1)}${c(2)}`;
}
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// ═══ background ═══════════════════════════════════════════════════════════════════
let bg: HTMLCanvasElement | null = null;
let bgW = 0, bgH = 0, horizon = 0;
const CLOUD_IMG: HTMLCanvasElement[] = [];
// per cloud: start x (fraction of the width), height (fraction of the sky), drift (px/s)
const CLOUD_AT = [[0.06, 0.2, 1.6], [0.52, 0.42, 1.1], [0.8, 0.12, 2.1], [0.3, 0.62, 0.8]];

function buildClouds() {
  const shapes: number[][][] = [
    [[8, 9, 6], [16, 6, 8], [26, 8, 7], [34, 10, 5]],
    [[6, 7, 5], [13, 5, 6], [21, 7, 5]],
    [[7, 9, 6], [15, 7, 7], [24, 5, 8], [33, 8, 6], [41, 10, 4]],
    [[5, 6, 4], [11, 5, 5], [17, 6, 4]],
  ];
  const shadeC = mix(PD.skyL, PD.skyD, 0.32);
  for (const s of shapes) {
    const w = Math.max(...s.map(([x, , r]) => x + r + 2)), h = 16;
    const c = tex(w, h, (g) => {
      for (const [x, y, r] of s) disc(g, x, y, r, PD.white);
      g.clearRect(0, 12, w, h - 12);                               // flat bottom
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = shadeC; g.fillRect(0, 10, w, 2);              // shaded underside
      g.fillStyle = PD.skyL; g.fillRect(0, 9, w, 1);
    });
    CLOUD_IMG.push(c);
  }
}

function buildBackground(vw: number, vh: number) {
  const [c, g] = canvas(vw, vh);
  const img = g.createImageData(vw, vh);
  const d = img.data;
  const hy = Math.round(vh * 0.36);
  horizon = hy;
  const put = (x: number, y: number, col: number[]) => {
    const o = (y * vw + x) * 4;
    d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
  };
  const band = (x: number, y: number, p: number, cols: number[][]) => {
    const q = Math.max(0, Math.min(cols.length - 1.001, p * (cols.length - 1)));
    const i = Math.floor(q);
    return q - i > BAYER4[(y & 3) * 4 + (x & 3)] ? cols[i + 1] : cols[i];
  };

  // sky: deeper blue overhead, hazy white-blue at the horizon
  const sky = [PD.skyD, mix(PD.skyD, PD.sky, 0.5), PD.sky, mix(PD.sky, PD.skyL, 0.55), PD.skyL].map(rgba);
  for (let y = 0; y < hy; y++) {
    const p = Math.pow(y / hy, 0.85);
    for (let x = 0; x < vw; x++) put(x, y, band(x, y, p, sky));
  }
  // infield grass: pale in the haze near the horizon, greener towards the viewer, wide mowing bands
  const field = [mix(PD.skyL, PD.grassL, 0.38), mix(PD.sky, PD.grassL, 0.6), mix(PD.grassL, PD.grass, 0.35), mix(PD.grass, PD.sky, 0.12)].map(rgba);
  const fieldL = field.map((col) => col.map((v, i) => (i < 3 ? Math.min(255, Math.round(v * 1.035 + 3)) : v)));
  for (let y = hy; y < vh; y++) {
    const s = (y - hy) / Math.max(1, vh - hy);
    const cols = Math.floor(Math.sqrt(s) * 11) % 2 ? fieldL : field;
    for (let x = 0; x < vw; x++) put(x, y, band(x, y, Math.pow(s, 0.7), cols));
  }

  // far hills (pale blue), nearer ridge (blue-green), both soft and low
  const far = rgba(mix(PD.skyL, PD.skyD, 0.38)), near = rgba(mix(PD.sky, PD.grassD, 0.3));
  for (let x = 0; x < vw; x++) {
    const hf = 9 + 5 * Math.sin(x * 0.012 + 1.3) + 3.5 * Math.sin(x * 0.031 + 0.4) + 1.5 * Math.sin(x * 0.07);
    const hn = 3 + 2.5 * Math.sin(x * 0.019 + 2.1) + 1.5 * Math.sin(x * 0.047 + 0.7);
    for (let y = Math.round(hy - hf); y < hy; y++) put(x, y, far);
    for (let y = Math.round(hy - hn); y < hy; y++) put(x, y, near);
  }
  // grandstands, masts and trees on the horizon, all in haze tones (nothing should catch the eye)
  const standC = rgba(mix(PD.skyL, PD.steelD, 0.42)), standD = rgba(mix(PD.skyL, PD.steelD, 0.58)), roofC = rgba(mix(PD.skyL, PD.navyL, 0.45));
  const crowd = [mix(PD.skyL, PD.kerbRed, 0.25), mix(PD.skyL, PD.peacock, 0.35), mix(PD.skyL, PD.gold, 0.35), mix(PD.skyL, PD.steelD, 0.5)].map(rgba);
  const stand = (x0: number, w: number, h: number) => {
    for (let x = x0; x < x0 + w && x < vw; x++) {
      if (x < 0) continue;
      for (let y = hy - h; y < hy; y++) {
        const r = y - (hy - h);
        let col = r < 2 ? roofC : r === 2 ? standD : standC;
        if (r > 2 && r < h - 2 && (r & 1)) col = crowd[Math.floor(hashXY(x, y, 5) * 4)];
        if (r >= h - 2) col = (x - x0) % 9 === 0 ? standD : standC;
        put(x, y, col);
      }
    }
  };
  stand(Math.round(vw * 0.05), Math.round(vw * 0.16), 10);
  stand(Math.round(vw * 0.74), Math.round(vw * 0.19), 9);
  const mast = rgba(mix(PD.skyL, PD.steelD, 0.5));
  for (const f of [0.03, 0.235, 0.71, 0.95]) {
    const x = Math.round(vw * f);
    if (x < 1 || x >= vw - 1) continue;
    for (let y = hy - 17; y < hy; y++) put(x, y, mast);
    put(x - 1, hy - 17, mast); put(x + 1, hy - 17, mast); put(x - 1, hy - 16, mast); put(x + 1, hy - 16, mast);
  }
  const tree = rgba(mix(PD.sky, PD.grassD, 0.45));
  for (let i = 0; i < 9; i++) {
    const x = Math.round(vw * (0.3 + i * 0.045 + hashXY(i, 2, 3) * 0.02)), h = 5 + Math.floor(hashXY(i, 3, 3) * 5);
    if (x < 1 || x >= vw - 1 || (i > 2 && i < 6)) continue;
    for (let y = hy - h; y < hy; y++) { put(x, y, tree); if (y > hy - h + 1) put(x + 1, y, tree); }
  }
  // a thin bright haze line where the land meets the sky
  const haze = rgba(mix(PD.skyL, PD.white, 0.5));
  for (let x = 0; x < vw; x++) if (hashXY(x, 1, 9) < 0.7) put(x, hy, haze);

  g.putImageData(img, 0, 0);
  bg = c; bgW = vw; bgH = vh;
}

/** Screen-space background, drawn before the floor (vw × vh device pixels of the view). */
export function paddockBackground(g: G, vw: number, vh: number, t: number): void {
  if (!CLOUD_IMG.length) buildClouds();
  if (!bg || bgW !== vw || bgH !== vh) buildBackground(vw, vh);
  g.drawImage(bg!, 0, 0);
  g.globalAlpha = 0.92;
  for (let i = 0; i < CLOUD_AT.length; i++) {
    const img = CLOUD_IMG[i], a = CLOUD_AT[i];
    const span = vw + img.width;
    const x = Math.round(((a[0] * span + t * a[2]) % span) - img.width);
    const y = Math.round(horizon * a[1]) + 4;
    if (y + img.height < horizon - 6) g.drawImage(img, x, y);
  }
  g.globalAlpha = 1;
}

// ═══ overlay ══════════════════════════════════════════════════════════════════════
const VEIL_DAY = 'rgba(255,248,232,0.05)', VEIL_4 = 'rgba(226,236,246,0.08)', VEIL_YELLOW = 'rgba(255,178,36,0.13)';
const VEIL_RED2: string[] = [], VEIL_RED1: string[] = [];
for (let i = 0; i <= 16; i++) {
  const p = i / 16;
  VEIL_RED2.push(`rgba(228,24,16,${(0.13 + p * 0.05).toFixed(3)})`);
  VEIL_RED1.push(`rgba(168,6,12,${(0.24 + p * 0.08).toFixed(3)})`);
}
let flagNow = 5;

/** Ambient darkness over the scene, by flag level (defcon 5 = green … 1 = red flag). Daylight: light veil. */
export function paddockOverlay(defcon: number, pulse: number): string {
  flagNow = defcon;
  const k = Math.max(0, Math.min(16, Math.round(pulse * 16)));
  if (defcon === 1) return VEIL_RED1[k];
  if (defcon === 2) return VEIL_RED2[k];
  if (defcon === 3) return VEIL_YELLOW;
  if (defcon === 4) return VEIL_4;
  return VEIL_DAY;
}

// ═══ ambient: track lines and racing cars ═══════════════════════════════════════
// world → iso px, learnt once from the engine's projection (affine), so a frame never calls it
let ready = false;
let P0x = 0, P0y = 0, PXx = 0, PXy = 0, PYx = 0, PYy = 0;
const wx = (gx: number, gy: number) => P0x + gx * PXx + gy * PYx;
const wy = (gx: number, gy: number) => P0y + gx * PXy + gy * PYy;

const TRACK_X0 = 1, TRACK_X1 = 31, TRACK_Y0 = 20, TRACK_Y1 = 25; // rows 20-23 asphalt, 24 kerb
let lines: HTMLCanvasElement | null = null;
let linesX = 0, linesY = 0;
const clip = [0, 0, 0, 0, 0, 0, 0, 0];

function buildLines() {
  const w = (TRACK_X1 - TRACK_X0) * 16, d = (TRACK_Y1 - TRACK_Y0) * 16;
  const iso = new Iso(w, d, 0, 1);
  const paint = tex(w, 3, (g) => {
    g.fillStyle = PD.line; g.fillRect(0, 0, w, 3);
    for (let x = 0; x < w; x++) for (let y = 0; y < 3; y++) {
      const n = hashXY(x, y, 31);
      if (n < 0.06) { g.fillStyle = PD.whiteD; g.fillRect(x, y, 1, 1); }
    }
  });
  iso.top(0, 5, 0, w, 3, paint);           // along the pit wall (clear of its shadow)
  iso.top(0, 58, 0, w, 3, paint);          // track limit, a strip of asphalt before the kerb
  // starting grid behind the start line (x = 24): staggered slots, the leader on the north side
  const slot = (front: number, y0: number, y1: number) => {
    const x = (front - TRACK_X0) * 16;
    iso.top(x - 2, y0, 0, 2, y1 - y0, PD.line);
    iso.top(x - 9, y0, 0, 7, 1, PD.line);
    iso.top(x - 9, y1 - 1, 0, 7, 1, PD.line);
  };
  slot(23.3, 12, 29); slot(22.1, 34, 52); slot(20.5, 12, 29); slot(19.3, 34, 52);
  lines = iso.toCanvas();
  linesX = Math.round(wx(TRACK_X0, TRACK_Y0)) - iso.ox;
  linesY = Math.round(wy(TRACK_X0, TRACK_Y0)) - iso.oy;
  const corner = (i: number, gx: number, gy: number) => { clip[i] = wx(gx, gy); clip[i + 1] = wy(gx, gy); };
  corner(0, TRACK_X0, 18); corner(2, TRACK_X1, 18); corner(4, TRACK_X1, 26.5); corner(6, TRACK_X0, 26.5);
}

// ─── the cars ────────────────────────────────────────────────────────────────────
interface Team { body: string; accent: string; trim: string; helmet: string; tyre: string }
// invented liveries only: Scuderia Argos (home), then three rivals in colours no real team wears
const TEAMS: Team[] = [
  { body: PD.peacock, accent: PD.navy, trim: PD.gold, helmet: PD.goldL, tyre: PD.red },
  { body: shade(PD.purple, 0.72), accent: shade(PD.green, 1.45), trim: PD.white, helmet: PD.white, tyre: PD.yellow },
  { body: PD.yellow, accent: shade(PD.purple, 0.45), trim: PD.white, helmet: shade(PD.purple, 0.6), tyre: PD.white },
  { body: shade(PD.wood, 1.05), accent: PD.paverL, trim: PD.carbon, helmet: PD.paverL, tyre: PD.red },
];
const CAR_L = 70, CAR_W = 24, WAKE = 56, CAR_H = 17;
const SPR: HTMLCanvasElement[] = [];   // team × 2 wake frames
let sprOX = 0, sprOY = 0;

function tyre(iso: Iso, x0: number, y0: number, dy: number, D: number, band: string, side: boolean) {
  const r = D / 2;
  for (let i = 0; i < D; i++) {
    const dx = i + 0.5 - r, half = Math.sqrt(Math.max(0, r * r - dx * dx));
    const lo = Math.round(r - half), hi = Math.round(r + half);
    if (hi > lo) iso.box(x0 + i, y0, lo, 1, dy, hi - lo, PD.carbonL, { bevel: false });
  }
  if (!side) return;
  // sidewall facing the camera: compound ring and the rim
  const wall = tex(D, D, (g) => {
    for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
      const ddx = x + 0.5 - r, ddy = y + 0.5 - r, q = Math.sqrt(ddx * ddx + ddy * ddy);
      if (q > r) continue;
      g.fillStyle = q > r - 1 ? PD.carbon : q > r - 2 ? band : q > r - 3.2 ? PD.carbonD : q > 1.1 ? PD.steelD : PD.steel;
      g.fillRect(x, y, 1, 1);
    }
  });
  iso.left(x0, y0 + dy, 0, D, D, wall);
}

function buildCar(team: Team, frame: number): Iso {
  const iso = new Iso(WAKE + CAR_L, CAR_W, CAR_H, 2);
  const X = WAKE;
  const body = rgba(team.body);
  // the wake: wing-tip vortices and speed lines in the livery colour, fading out behind the car
  for (let dd = 1; dd <= WAKE; dd++) {
    const x = X - dd, f = 1 - dd / WAKE;
    if ((dd + frame * 5) % 11 > 1) for (const y of [2, 21]) {
      const [sx, sy] = iso.pt(x, y, 14);
      iso.set(sx, sy, [246, 248, 250, Math.round(200 * f * f)]);
    }
    for (let j = 0; j < 6; j++) {
      const len = WAKE * (0.3 + 0.6 * hashXY(j, frame, 17));
      if (dd > len) continue;
      if ((dd + j * 3 + frame * 2) % 13 === 0) continue;
      const a = 0.55 * (1 - dd / len);
      const [sx, sy] = iso.pt(x, 6 + j * 2.4, 3 + (j % 3) * 2.5);
      iso.set(sx, sy, [body[0], body[1], body[2], Math.round(255 * a)]);
    }
  }
  // shadow on the asphalt
  iso.top(X + 3, 2, 0, CAR_L - 4, CAR_W - 2, 'rgba(10,12,20,0.32)');
  // far-side wheels
  tyre(iso, X + 7, 0, 6, 11, team.tyre, false);
  tyre(iso, X + 51, 1, 5, 10, team.tyre, false);
  // rear wing: endplates, beam, main plane in the livery
  iso.box(X, 2, 4, 7, 1, 12, PD.carbon, { bevel: false });
  iso.box(X + 1, 4, 6, 5, 16, 2, PD.carbonL, { bevel: false });
  iso.box(X, 3, 13, 7, 18, 2, team.body, { bevel: false });
  iso.top(X + 1, 3, 15, 2, 18, team.accent);
  // floor and plank
  iso.box(X + 6, 4, 1, 60, 16, 2, PD.carbonD, { bevel: false });
  // engine cover, shark fin, sidepods
  iso.box(X + 12, 8, 3, 32, 8, 8, team.body);
  iso.box(X + 15, 11, 11, 22, 2, 4, team.body, { bevel: false });
  iso.top(X + 15, 11, 15, 22, 2, team.accent);
  iso.box(X + 18, 6, 3, 6, 12, 5, team.body);
  iso.box(X + 24, 4, 3, 19, 16, 7, team.body);
  iso.top(X + 24, 4, 10, 19, 2, team.trim);
  iso.left(X + 24, 20, 6, 19, 2, team.accent);
  iso.left(X + 30, 20, 3, 8, 2, team.trim);
  // airbox, survival cell, driver and halo
  iso.box(X + 37, 9, 11, 6, 6, 5, team.body);
  iso.right(X + 43, 10, 12, 4, 3, PD.carbonD);
  iso.box(X + 43, 8, 3, 13, 8, 8, team.body);
  iso.top(X + 44, 10, 11, 8, 4, PD.carbonD);
  iso.cyl(X + 47.5, 12, 10, 2.4, 3, team.helmet);
  iso.left(X + 46, 14.5, 11.5, 4, 1, PD.carbonD);           // visor
  iso.top(X + 44, 9, 15, 9, 1, PD.carbon);
  iso.top(X + 44, 14, 15, 9, 1, PD.carbon);
  iso.box(X + 52, 11, 11, 1, 2, 4, PD.carbon, { bevel: false });
  // front suspension, nose and tip
  iso.box(X + 54, 3, 6, 3, 18, 1, PD.carbon, { bevel: false });
  iso.box(X + 56, 9, 3, 9, 6, 6, team.body);
  iso.top(X + 56, 11, 9, 9, 2, team.accent);
  iso.box(X + 65, 10, 2, 4, 4, 4, team.body);
  // near-side wheels
  tyre(iso, X + 7, 18, 6, 11, team.tyre, true);
  tyre(iso, X + 51, 18, 5, 10, team.tyre, true);
  // front wing with its endplates
  iso.box(X + 63, 1, 1, 7, 22, 2, team.accent, { bevel: false });
  iso.box(X + 66, 1, 3, 4, 22, 1, team.body, { bevel: false });
  iso.box(X + 63, 1, 1, 7, 1, 4, PD.carbon, { bevel: false });
  iso.box(X + 63, 22, 1, 7, 1, 4, PD.carbon, { bevel: false });
  // near rear-wing endplate last (it is in front of the wing)
  iso.box(X, 21, 4, 7, 1, 12, PD.carbon, { bevel: false });
  iso.left(X + 1, 22, 9, 5, 2, team.accent);
  return iso;
}

function buildCars() {
  for (const team of TEAMS) for (let f = 0; f < 2; f++) {
    const iso = buildCar(team, f);
    SPR.push(iso.toCanvas());
    sprOX = iso.ox; sprOY = iso.oy;
  }
}

interface Car { on: boolean; team: number; nose: number; speed: number; y: number; base: number; wob: number; phase: number }
const mkCar = (): Car => ({ on: false, team: 0, nose: 0, speed: 0, y: 22, base: 22, wob: 0, phase: 0 });
const cars: Car[] = [mkCar(), mkCar()];
let nextIn = 3 + Math.random() * 4;
const SPAN = CAR_L / 16;                         // tiles from the rear wing to the nose
const RUN = TRACK_X1 - TRACK_X0 + SPAN;          // distance for the whole car to cross

const FREEZE = (() => {
  try { const v = new URLSearchParams(location.search).get('car'); return v === null ? -1 : Number(v) || 18; } catch { return -1; }
})();

function launch(c: Car, team: number, nose: number, speed: number, y: number, wob: number) {
  c.on = true; c.team = team; c.nose = nose; c.speed = speed; c.base = y; c.y = y; c.wob = wob; c.phase = Math.random() * 6.28;
}

function spawn() {
  if (flagNow === 1) return;                                 // red flag: session stopped
  const yellow = flagNow === 3;
  const crossing = yellow ? 2.1 + Math.random() * 0.5 : 1 + Math.random() * 0.5;
  const speed = RUN / crossing;
  const a = Math.random() < 0.35 ? 0 : Math.floor(Math.random() * TEAMS.length);
  if (!yellow && Math.random() < 0.32) {
    let b = Math.floor(Math.random() * TEAMS.length);
    if (b === a) b = (a + 1 + Math.floor(Math.random() * (TEAMS.length - 1))) % TEAMS.length;
    const north = Math.random() < 0.5;
    const gap = 0.6 + Math.random() * 2.2;
    launch(cars[0], a, TRACK_X0, speed, north ? 21.15 : 22.85, 0.04);
    launch(cars[1], b, TRACK_X0 - gap, speed * (1 + (Math.random() - 0.3) * 0.06), north ? 22.85 : 21.15, 0.16);
  } else launch(cars[0], a, TRACK_X0, speed, 21 + Math.random() * 2, 0.03);
}

function step(dt: number) {
  if (FREEZE >= 0) {
    if (!cars[0].on) { launch(cars[0], 0, FREEZE, 0, 21.2, 0); launch(cars[1], 1, FREEZE - 2.2, 0, 22.8, 0); }
    return;
  }
  const busy = cars[0].on || cars[1].on;
  if (!busy) {
    nextIn -= dt;
    if (nextIn <= 0) { spawn(); nextIn = 6 + Math.random() * 9; }
  }
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (!c.on) continue;
    c.nose += c.speed * dt;
    c.phase += dt * 7;
    c.y = c.base + Math.sin(c.phase) * c.wob;
    if (c.nose - SPAN - WAKE / 16 > TRACK_X1) c.on = false;
  }
}

function drawCar(g: G, c: Car, t: number, i: number) {
  const gx = c.nose - (CAR_L + WAKE) / 16, gy = c.y - CAR_W / 32;
  const frame = (Math.floor(t * 18) + i) & 1;
  g.drawImage(SPR[c.team * 2 + frame], Math.round(wx(gx, gy)) - sprOX, Math.round(wy(gx, gy)) - sprOY);
}

/** World-space animation drawn after objects and operators (the track is the front-most area). */
export function paddockAmbient(g: G, t: number, dt: number, proj: (gx: number, gy: number, z?: number) => [number, number]): void {
  if (!ready) {
    const o = proj(0, 0, 0), ax = proj(1, 0, 0), ay = proj(0, 1, 0);
    P0x = o[0]; P0y = o[1]; PXx = ax[0] - o[0]; PXy = ax[1] - o[1]; PYx = ay[0] - o[0]; PYy = ay[1] - o[1];
    buildLines();
    buildCars();
    ready = true;
  }
  g.drawImage(lines!, linesX, linesY);
  step(dt);
  const a = cars[0], b = cars[1];
  if (!a.on && !b.on) return;
  g.save();
  g.beginPath();
  g.moveTo(clip[0], clip[1]); g.lineTo(clip[2], clip[3]); g.lineTo(clip[4], clip[5]); g.lineTo(clip[6], clip[7]);
  g.closePath();
  g.clip();
  // the car further north first (it is further from the camera)
  const aFirst = !b.on || (a.on && a.y <= b.y);
  if (aFirst) { if (a.on) drawCar(g, a, t, 0); if (b.on) drawCar(g, b, t, 1); }
  else { drawCar(g, b, t, 1); if (a.on) drawCar(g, a, t, 0); }
  g.restore();
}

// ═══ floor slab ═══════════════════════════════════════════════════════════════════
/** The two visible sides of the floor slab (len × h px): light concrete under a navy rule, left out under empty
 *  cells (the board has no floor there, the background shows through). */
export function paddockSlab(len: number, h: number, empty: (cell: number) => boolean): HTMLCanvasElement {
  return tex(len, h, (g) => {
    for (let y = 0; y < h; y++) { g.fillStyle = `rgb(${196 - y * 3},${200 - y * 3},${206 - y * 3})`; g.fillRect(0, y, len, 1); }
    g.fillStyle = PD.line; g.fillRect(0, 0, len, 1);
    g.fillStyle = PD.navy; g.fillRect(0, 1, len, 1);
    g.fillStyle = '#9aa1aa';
    for (let x = 0; x < len; x += 16) g.fillRect(x, 2, 1, h - 2);
    for (let c = 0; c * 16 < len; c++) if (empty(c)) g.clearRect(c * 16, 0, 16, h);
  });
}
