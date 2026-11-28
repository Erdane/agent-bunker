// Paddock theme: the object catalogue.
//
// CONTRACT, do not change: the type names, w, h (footprint in tiles), solid, wall and modes.
// public/assets/room-layout-paddock.json places these objects and its stations face them.
//   modes 1 = one look · 3 = 0 idle, 1 in use (an operator works at it), 2 alert (an operator in ERROR there)
//   wall: true = decor on the TALL north facade (row 0): drawn flat by `draw`, then sheared onto the wall
//   by iso-objects.ts. Its flat cell is w·16 × (h·16 + top) px.
// Everything else needs a flat `draw` (editor, FLAT view) and an isometric builder in PADDOCK_ISO.
//
// How the art is made. Every floor object is SCULPTED in voxels (class Vox: boxes, cylinders, lines, and decals
// painted from small flat textures, so the 3×5 font and the peacock-eye logo land on any face). One model gives
// both views:
//   · isometric: one voxel = one pixel at (x − y, (x + y)/2 − z), drawn far → near; each voxel takes the tone of
//     the face the camera sees (top light, south face mid, east face dark); a '!' colour glows (no shading), an
//     rgba colour is see-through (glass);
//   · flat: the same voxels seen from the south at a steep angle.
// Wall decor (banners, timing tower, big screen) is drawn flat and sheared onto the facade by iso-objects.ts.
// Livery of the Scuderia Argos: navy, peacock blue, teal, gold; logo = peacock eye (gold oval, teal ring, navy heart).

import type { Glow, ObjDef } from '../../art/objects.ts';
import { canvas, hline, px, rect, rng, text, textWidth, vline, type G } from '../../art/pixel.ts';
import type { IsoGlow, IsoObjDef } from '../../iso/iso-objects.ts';
import { rgba, shade, tex, type Iso, type Tex } from '../../iso/isokit.ts';
import { PD } from './palette.ts';

type RGBA = [number, number, number, number];
type Paint = string | null | undefined | ((x: number, y: number, z: number) => string | null | undefined);

const TYRE = '#1f2128';
const ORANGE = '#ff8a1a';       // HV cables, hot metal
const GLASS = 'rgba(156,201,224,0.42)';

// ─── voxel kit ──────────────────────────────────────────────────────────────────
interface Mat { up: RGBA; south: RGBA; east: RGBA; solid: boolean }
const MATS: Mat[] = [{ up: [0, 0, 0, 0], south: [0, 0, 0, 0], east: [0, 0, 0, 0], solid: false }];
const MAT_ID = new Map<string, number>();

/** Material of a colour: shaded '#rrggbb', glowing '!#rrggbb', see-through 'rgba(…)'. */
function mat(c: string): number {
  let id = MAT_ID.get(c);
  if (id === undefined) {
    const lit = c.charCodeAt(0) === 33;
    const base = lit ? c.slice(1) : c;
    const v = rgba(base);
    const tone = (k: number): RGBA => {
      if (lit || k === 1) return [v[0], v[1], v[2], v[3]];
      const t = rgba(shade(base, k));
      return [t[0], t[1], t[2], v[3]];
    };
    MATS.push({ up: tone(1.2), south: tone(1), east: tone(0.72), solid: v[3] > 250 });
    id = MATS.length - 1;
    MAT_ID.set(c, id);
  }
  return id;
}

const hex2 = (n: number) => (n < 16 ? '0' : '') + n.toString(16);

function blend(d: Uint8ClampedArray, o: number, c: RGBA) {
  const a = c[3] / 255;
  if (a >= 1) { d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; return; }
  const da = d[o + 3] / 255, oa = a + da * (1 - a);
  if (oa <= 0) return;
  for (let k = 0; k < 3; k++) d[o + k] = (c[k] * a + d[o + k] * da * (1 - a)) / oa;
  d[o + 3] = oa * 255;
}

class Vox {
  readonly w: number;
  readonly d: number;
  readonly h: number;
  private readonly m: number;
  private readonly W: number;
  private readonly D: number;
  private readonly c: Uint16Array;

  /** Footprint w × d flat px, h px tall, with an `m` px margin around for overhangs. */
  constructor(w: number, d: number, h: number, m = 2) {
    this.w = w; this.d = d; this.h = h; this.m = m;
    this.W = w + m * 2; this.D = d + m * 2;
    this.c = new Uint16Array(this.W * this.D * h);
  }

  private at(x: number, y: number, z: number): number {
    const X = Math.floor(x) + this.m, Y = Math.floor(y) + this.m, Z = Math.floor(z);
    if (X < 0 || Y < 0 || Z < 0 || X >= this.W || Y >= this.D || Z >= this.h) return -1;
    return (Z * this.D + Y) * this.W + X;
  }
  has(x: number, y: number, z: number) { const i = this.at(x, y, z); return i >= 0 && this.c[i] !== 0; }
  set(x: number, y: number, z: number, p: Paint) {
    const i = this.at(x, y, z);
    if (i < 0) return;
    const c = typeof p === 'function' ? p(x, y, z) : p;
    if (c === null || c === undefined) return;
    this.c[i] = c === '' ? 0 : mat(c);
  }
  box(x: number, y: number, z: number, w: number, d: number, h: number, p: Paint) {
    for (let k = z; k < z + h; k++) for (let j = y; j < y + d; j++) for (let i = x; i < x + w; i++) this.set(i, j, k, p);
  }
  /** Upright cylinder, centre (cx, cy) in flat px (a voxel's centre is at +0.5). */
  cylZ(cx: number, cy: number, z: number, h: number, r: number, p: Paint) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > r * r) continue;
      for (let k = z; k < z + h; k++) this.set(x, y, k, p);
    }
  }
  /** Cylinder lying along y (wheels), centre (cx, cz). */
  cylY(cx: number, cz: number, y: number, d: number, r: number, p: Paint) {
    for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if ((x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2 > r * r) continue;
      for (let j = y; j < y + d; j++) this.set(x, j, z, p);
    }
  }
  line(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, p: Paint) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 1);
    for (let i = 0; i <= n; i++) this.set(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), Math.round(z0 + ((z1 - z0) * i) / n), p);
  }
  /**
   * Paints a flat texture on the first surface met along a view axis (transparent pixels leave it alone):
   * 'south' u → +x, v → down from z0, looking north from y0 · 'east' u → north from y0, v → down, looking west
   * from x0 · 'top' u → +x, v → +y, looking down from z0.
   */
  decal(side: 'south' | 'east' | 'top', x0: number, y0: number, z0: number, t: Tex, lit = false, depth = 10) {
    const img = t.getContext('2d')!.getImageData(0, 0, t.width, t.height).data;
    for (let v = 0; v < t.height; v++) for (let u = 0; u < t.width; u++) {
      const o = (v * t.width + u) * 4;
      if (img[o + 3] < 128) continue;
      const c = `${lit ? '!' : ''}#${hex2(img[o])}${hex2(img[o + 1])}${hex2(img[o + 2])}`;
      for (let k = 0; k < depth; k++) {
        const x = side === 'south' ? x0 + u : side === 'east' ? x0 - k : x0 + u;
        const y = side === 'south' ? y0 - k : side === 'east' ? y0 - u : y0 + v;
        const z = side === 'top' ? z0 - k : z0 - v;
        if (this.has(x, y, z)) { this.set(x, y, z, c); break; }
      }
    }
  }

  /** Isometric render into an Iso buffer (the footprint origin is the buffer's). */
  iso(iso: Iso, dz = 0) {
    const { W, D, h, m, c } = this, WD = W * D;
    for (let z = 0; z < h; z++) for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
      const i = (z * D + y) * W + x, id = c[i];
      if (!id) continue;
      const M = MATS[id];
      let col: RGBA;
      if (z + 1 >= h || !MATS[c[i + WD]].solid) col = M.up;
      else if (y + 1 >= D || !MATS[c[i + W]].solid) col = M.south;
      else if (x + 1 >= W || !MATS[c[i + 1]].solid) col = M.east;
      else continue;
      const fx = x - m, fy = y - m;
      iso.set(Math.floor(iso.ox + fx - fy), Math.floor(iso.oy + (fx + fy) / 2 - z - dz), col);
    }
  }

  /** Flat view: seen from the south, heights squashed by kz, drawn into a w × (d + top) cell. */
  flat(g: G, top: number, kz: number) {
    const { W, D, h, m, c } = this, WD = W * D, fw = this.w, fh = this.d + top;
    const img = new ImageData(fw, fh), d = img.data;
    for (let z = 0; z < h; z++) for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
      const i = (z * D + y) * W + x, id = c[i];
      if (!id) continue;
      const M = MATS[id];
      let col: RGBA;
      if (z + 1 >= h || !MATS[c[i + WD]].solid) col = M.up;
      else if (y + 1 >= D || !MATS[c[i + W]].solid) col = M.south;
      else continue;
      const X = x - m, Y = top + y - m - Math.round(z * kz);
      if (X < 0 || Y < 0 || X >= fw || Y >= fh) continue;
      blend(d, (Y * fw + X) * 4, col);
    }
    const [cv, cg] = canvas(fw, fh);
    cg.putImageData(img, 0, 0);
    g.drawImage(cv, 0, 0);
  }
}

/** Soft contact shadow on the floor (z = 0), under everything drawn later. */
function shadow(iso: Iso, x0: number, y0: number, w: number, d: number, a = 0.2, round = false) {
  const c: RGBA = [10, 24, 44, Math.round(a * 255)];
  const minX = Math.floor(iso.ox + x0 - (y0 + d)), maxX = Math.ceil(iso.ox + x0 + w - y0);
  const minY = Math.floor(iso.oy + (x0 + y0) / 2), maxY = Math.ceil(iso.oy + (x0 + w + y0 + d) / 2);
  for (let Y = minY; Y <= maxY; Y++) for (let X = minX; X <= maxX; X++) {
    const sx = X + 0.5 - iso.ox, sy = Y + 0.5 - iso.oy;
    const x = sx / 2 + sy, y = sy - sx / 2;
    if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + d) continue;
    if (round) { const u = ((x - x0) / w) * 2 - 1, v = ((y - y0) / d) * 2 - 1; if (u * u + v * v > 1) continue; }
    iso.set(X, Y, c);
  }
}

// ─── flat drawing helpers (logo, big letters, circuit) ──────────────────────────
/** Peacock eye: gold oval, teal ring, navy heart (a pale glint when there is room). */
function eye(g: G, x: number, y: number, w: number, h: number) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (i + 0.5 - w / 2) / (w / 2), dy = (j + 0.5 - h / 2) / (h / 2), r = Math.sqrt(dx * dx + dy * dy);
    if (r <= 1) px(g, x + i, y + j, r > 0.7 ? PD.gold : r > 0.36 ? PD.teal : PD.navy);
  }
  if (w >= 7) px(g, x + Math.floor(w / 2) - 1, y + Math.floor(h / 2) - 1, PD.peacockL);
}
const eyeTex = (w: number, h: number) => tex(w, h, (g) => eye(g, 0, 0, w, h));
const textTex = (s: string, c: string) => tex(textWidth(s), 5, (g) => text(g, s, 0, 0, c));

/** The 3×5 font at k× scale. */
function bigText(g: G, s: string, x: number, y: number, c: string, k = 2) {
  const w = textWidth(s);
  const [, tg] = canvas(w, 5);
  text(tg, s, 0, 0, '#fff');
  const d = tg.getImageData(0, 0, w, 5).data;
  for (let j = 0; j < 5; j++) for (let i = 0; i < w; i++) if (d[(j * w + i) * 4 + 3] > 128) rect(g, x + i * k, y + j * k, k, k, c);
}

/** An invented circuit (closed loop, unit square). */
const CIRCUIT: [number, number][] = [
  [0.06, 0.72], [0.06, 0.34], [0.18, 0.1], [0.42, 0.1], [0.52, 0.36], [0.66, 0.2], [0.9, 0.22],
  [0.94, 0.56], [0.78, 0.9], [0.5, 0.78], [0.3, 0.92], [0.14, 0.9],
];
function track(x: number, y: number, w: number, h: number) {
  const pts = CIRCUIT.map(([u, v]) => [x + u * (w - 1), y + v * (h - 1)] as [number, number]);
  const len: number[] = [0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    len.push(len[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = len[len.length - 1];
  /** Point at fraction s of a lap. */
  const at = (s: number): [number, number] => {
    const t = (((s % 1) + 1) % 1) * total;
    let i = 0;
    while (i < pts.length - 1 && len[i + 1] < t) i++;
    const a = pts[i], b = pts[(i + 1) % pts.length], k = (t - len[i]) / (len[i + 1] - len[i] || 1);
    return [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k)];
  };
  /** Draws the loop, coloured by sector (sector colours optional). */
  const draw = (g: G, c: string | string[]) => {
    for (let k = 0; k < 160; k++) {
      const [px0, py0] = at(k / 160);
      rect(g, px0, py0, 1, 1, typeof c === 'string' ? c : c[Math.floor((k / 160) * c.length)]);
    }
  };
  return { at, draw };
}

// ─── object wiring ──────────────────────────────────────────────────────────────
const ISO: Record<string, IsoObjDef> = {};

interface VoxSpec {
  w: number; h: number; top: number; modes: number; label: string; solid?: boolean;
  frames?: number; fps?: number; H: number; extraTop?: number;
  glow?: IsoGlow[]; flatGlow?: Glow[];
  shadow?: [number, number, number, number, number?, boolean?]; // x, y, w, d, alpha, round
  shadow2?: [number, number, number, number, number?, boolean?];
  outline?: boolean;
  model: (mode: number, f: number) => Vox;
}

/** A voxel object: registers its isometric builder in ISO and returns its flat definition. */
function vox(type: string, s: VoxSpec): ObjDef {
  const frames = s.frames ?? 1, fps = s.fps ?? 1;
  ISO[type] = {
    H: s.H, extraTop: s.extraTop, frames, fps, modes: s.modes, glow: s.glow,
    build(iso, f, mode) {
      if (s.shadow2) shadow(iso, ...s.shadow2);
      if (s.shadow) shadow(iso, ...s.shadow);
      s.model(mode, f).iso(iso);
      if (s.outline !== false) iso.outline('rgba(8,20,40,0.45)');
    },
  };
  const kz = Math.min(1, s.top / s.H);
  return {
    w: s.w, h: s.h, top: s.top, frames, fps, modes: s.modes, solid: s.solid ?? true, label: s.label, glow: s.flatGlow,
    draw(g, f, mode) { s.model(mode, f).flat(g, s.top, kz); },
  };
}

// ─── wheels ─────────────────────────────────────────────────────────────────────
interface WheelLook { band: string; blanket?: boolean; led?: string }
/** A wheel lying along y, sidewall facing south (y0 + d − 1). Bare: tyre, compound band, rim, gold nut. */
function wheel(v: Vox, cx: number, cz: number, y0: number, d: number, r: number, k: WheelLook) {
  const face = y0 + d - 1, mid = y0 + (d >> 1);
  v.cylY(cx, cz, y0, d, r, (x, y, z) => {
    const dd = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
    if (k.blanket) { // heating blanket over the tyre, the rim left bare
      if (y !== face) return y === mid ? k.band : PD.navy;
      if (dd < r - 2.6) return dd < 1.3 ? PD.gold : PD.steelD;
      return dd > r - 1.1 ? PD.peacock : PD.navy;
    }
    if (y !== face || dd > r - 1) return TYRE;
    if (dd > r - 2) return k.band;
    if (dd > r - 3) return TYRE;
    return dd < 1.3 ? PD.gold : PD.steelD;
  });
  if (k.led) v.set(Math.floor(cx) + 2, face, Math.floor(cz + r - 2), k.led);
}

// ─── the car (5×2, nose east) ───────────────────────────────────────────────────
interface CarLook {
  wheels: 'blanket' | 'bare' | 'off';
  lift: number;        // body raised on stands (wheels off)
  cover: boolean;      // engine cover on
  radiators: boolean;  // sidepod panels off
  ers: string;         // ERS safety light on the airbox
  lamp: string;        // LED strip on the rear-wing endplate
  heat: number;        // 0 cold, 1 warm, 2 overheating (engine visible only)
  led?: string;        // blanket controller LED
  f: number;
}

function carModel(o: CarLook): Vox {
  const v = new Vox(80, 32, 26);
  const L = o.lift, N = PD.navy, PK = PD.peacock, TL = PD.teal, GD = PD.gold, CB = PD.carbon, CD = PD.carbonD;
  const sym = (y: number, s: number) => (s ? 31 - y : y);

  // floor, diffuser, gearbox
  v.box(20, 5, 1 + L, 37, 22, 1, (_x, y) => (y === 5 || y === 26 ? TL : CB));
  v.box(5, 9, 1 + L, 15, 14, 3, CB);
  v.box(5, 13, 3 + L, 12, 6, 5, CD);
  // rear wing: endplates (LED strip on the south one), beam wing, swan neck, main plane, DRS flap
  for (const y of [5, 26]) v.box(1, y, 5 + L, 8, 1, 15, (_x, _y, z) => (z === 19 + L ? GD : N));
  v.box(2, 26, 9 + L, 5, 1, 2, o.lamp);
  v.box(3, 9, 8 + L, 5, 14, 1, CB);
  v.box(6, 15, 8 + L, 2, 2, 7, CB);
  v.box(1, 6, 15 + L, 7, 20, 2, N);
  v.box(2, 6, 18 + L, 4, 20, 1, (x) => (x === 2 ? GD : PK));

  // engine cover (or the bare bay), airbox with its intake and the ERS light
  for (let x = 14; x < 41; x++) {
    const hw = x < 20 ? 3 : x < 26 ? 4 : 5;
    const top = o.cover ? (x < 30 ? 7 + Math.floor(((x - 14) * 6) / 16) : 13) : 6;
    v.box(x, 16 - hw, 3 + L, 1, hw * 2, top - 2, (_x, y, z) => (!o.cover ? CB : z === top + L && (y === 16 - hw || y === 15 + hw) ? GD : N));
  }
  v.box(34, 13, 3 + L, 7, 6, 14, (x, y, z) => (z === 16 + L && x < 38 ? PK : N));
  v.box(40, 14, 13 + L, 1, 4, 3, CD);
  v.box(37, 15, 17 + L, 1, 2, 1, o.ers);
  if (o.cover) v.decal('top', 14, 13, 13 + L, textTex('ARGOS', GD));
  else { // the power unit, cover off
    const hot = o.heat >= 2 ? (o.f % 2 ? '!#ffb347' : '!' + ORANGE) : o.heat === 1 ? '#b5654a' : PD.steel;
    v.box(18, 12, 7 + L, 14, 3, 3, PD.steelD);
    v.box(18, 17, 7 + L, 14, 3, 3, PD.steelD);
    v.box(18, 12, 10 + L, 14, 2, 1, PK);
    v.box(18, 18, 10 + L, 14, 2, 1, PK);
    v.box(18, 11, 6 + L, 14, 1, 4, GD);
    v.box(18, 20, 6 + L, 14, 1, 4, GD);
    v.box(20, 15, 9 + L, 10, 2, 3, PD.carbonL);
    v.box(14, 13, 6 + L, 4, 6, 4, hot);
    v.box(6, 15, 7 + L, 8, 2, 1, o.heat >= 2 ? hot : PD.steelD);
    v.line(31, 14, 8 + L, 36, 13, 6 + L, ORANGE);
    v.line(31, 17, 8 + L, 36, 18, 6 + L, TL);
  }

  // sidepods (coke-bottle taper), peacock tops with a gold pinstripe, inlets, undercut
  for (let x = 26; x < 48; x++) {
    const hw = x >= 38 ? 9 : 9 - Math.ceil((38 - x) / 3);
    const top = x >= 36 ? 9 : 9 - Math.ceil((36 - x) / 4);
    for (let y = 16 - hw; y < 16 + hw; y++) {
      const edge = y === 16 - hw || y === 15 + hw, zt = top - (edge ? 1 : 0);
      for (let z = 2; z <= zt; z++) {
        const rad = o.radiators && (y < 11 || y > 20);
        v.set(x, y, z + L, rad ? (x % 2 ? PD.steelL : PD.steelD) : z === zt ? (edge ? GD : PK) : N);
      }
    }
  }
  for (const y0 of [7, 21]) v.box(47, y0, 4 + L, 1, 4, 4, CD);
  for (const y0 of [7, 23]) v.box(40, y0, 2 + L, 8, 2, 2, '');
  if (!o.radiators) v.decal('south', 40, 24, 8 + L, eyeTex(5, 7));

  // survival cell, cockpit, headrest, steering wheel
  v.box(40, 11, 2 + L, 18, 10, 8, N);
  v.box(42, 13, 7 + L, 10, 6, 3, '');
  v.box(42, 13, 6 + L, 10, 6, 1, CD);
  v.box(42, 13, 7 + L, 2, 6, 2, TL);
  v.box(50, 14, 8 + L, 1, 4, 1, CB);
  v.set(50, 15, 9 + L, '!' + PD.green);
  // nose, number
  for (let x = 58; x < 78; x++) {
    const hw = x < 64 ? 4 : x < 70 ? 3 : 2;
    const top = 8 - Math.floor((x - 58) / 4);
    v.box(x, 16 - hw, 3 + L, 1, hw * 2, top - 2, x >= 75 ? GD : x >= 68 ? PK : N);
  }
  v.decal('top', 60, 13, 9 + L, textTex('17', PD.white));
  // front wing: main plane, two flaps, endplates, pylons
  v.box(72, 1, 1 + L, 8, 30, 1, N);
  for (const y0 of [1, 20]) { v.box(70, y0, 2 + L, 6, 11, 1, PK); v.box(69, y0, 3 + L, 4, 11, 1, TL); }
  for (const y of [1, 30]) v.box(69, y, 1 + L, 10, 1, 4, (_x, _y, z) => (z === 4 + L ? GD : N));
  v.box(73, 14, 2 + L, 3, 4, 1, CB);
  // halo (wishbone shape, front pillar), mirrors
  for (const s of [0, 1]) {
    for (let x = 42; x < 47; x++) v.set(x, sym(12, s), 12 + L, CB);
    for (let x = 47; x < 50; x++) v.set(x, sym(13, s), 12 + L, CB);
    for (let x = 50; x < 52; x++) v.set(x, sym(14, s), 12 + L, CB);
    v.box(42, sym(12, s), 10 + L, 1, 1, 2, CB);
    v.box(45, sym(8, s), 10 + L, 2, 1, 2, N);
  }
  v.box(52, 14, 12 + L, 1, 4, 1, CB);
  v.box(52, 15, 9 + L, 2, 2, 3, CB);
  // suspension arms
  for (const s of [0, 1]) {
    v.line(59, sym(11, s), 5 + L, 63, sym(7, s), 6 + L, CB);
    v.line(59, sym(11, s), 8 + L, 63, sym(7, s), 7 + L, CB);
    v.line(17, sym(13, s), 5 + L, 13, sym(7, s), 6 + L, CB);
    v.line(17, sym(13, s), 7 + L, 13, sym(7, s), 8 + L, CB);
  }

  // wheels: blankets, bare, or off (hubs, stands, and the four wheels standing beside the car)
  if (o.wheels === 'off') {
    for (const cx of [13.5, 63.5]) for (const s of [0, 1]) {
      v.cylY(cx, 6.5 + L, s ? 25 : 4, 3, 3, CD);
      v.set(Math.floor(cx), s ? 27 : 6, 6 + L, GD);
    }
    v.box(9, 14, 0, 3, 4, 3 + L, (_x, _y, z) => (z === 2 + L ? GD : PD.steelD));
    v.box(64, 14, 0, 3, 4, 3 + L, (_x, _y, z) => (z === 2 + L ? GD : PD.red));
    const bands = [PD.red, PD.red, PD.yellow, PD.yellow];
    [31.5, 45.5].forEach((cx, i) => { wheel(v, cx, 6.5, 0, 6, 6.5, { band: bands[i] }); wheel(v, cx, 6.5, 26, 6, 6.5, { band: bands[i + 2] }); });
  } else {
    const k: WheelLook = { band: PD.red, blanket: o.wheels === 'blanket', led: o.led };
    wheel(v, 13.5, 6.5, 0, 7, 6.5, k);
    wheel(v, 63.5, 6.5, 1, 6, 6.5, k);
    wheel(v, 13.5, 6.5, 25, 7, 6.5, k);
    wheel(v, 63.5, 6.5, 25, 6, 6.5, k);
  }
  return v;
}

const CAR_GLOW: IsoGlow[] = [{ x: 30, y: 16, z: 14, r: 34, color: PD.red, modes: [2], pulse: 2 }];

const pdCar = vox('pdCar', {
  w: 5, h: 2, top: 12, modes: 3, label: 'CAR', frames: 4, fps: 4, H: 24, glow: CAR_GLOW,
  shadow: [4, 3, 74, 26, 0.24],
  model: (mode, f) => carModel({
    wheels: mode === 1 ? 'off' : 'blanket', lift: mode === 1 ? 4 : 0, cover: true, radiators: mode === 1, heat: 0, f,
    ers: mode === 2 ? (f % 2 ? '!' + PD.red : '#5a1010') : mode === 1 && f % 2 ? '!' + PD.green : '!#2fae5c',
    lamp: mode === 2 && f % 2 ? '!' + PD.red : '#4a1418',
    led: mode === 2 ? (f % 2 ? '!' + PD.red : '#5a1010') : f % 2 ? '!' + PD.green : '#1d5a34',
  }),
});

const pdCarOpen = vox('pdCarOpen', {
  w: 5, h: 2, top: 12, modes: 3, label: 'CAR, COVER OFF', frames: 4, fps: 6, H: 24,
  glow: [{ x: 18, y: 16, z: 12, r: 30, color: ORANGE, modes: [2], pulse: 3 }, { x: 18, y: 16, z: 12, r: 12, color: PD.goldL, modes: [1] }],
  shadow: [4, 3, 74, 26, 0.24],
  model: (mode, f) => carModel({
    wheels: 'bare', lift: 0, cover: false, radiators: false, heat: mode, f,
    ers: mode === 2 ? (f % 2 ? '!' + PD.red : '#5a1010') : mode === 1 && f % 2 ? '!' + PD.green : '!#2fae5c',
    lamp: mode === 2 && f % 2 ? '!' + PD.red : '#4a1418',
  }),
});

// ─── garage, engineering, workshop ──────────────────────────────────────────────
const pdTyreRack = vox('pdTyreRack', {
  w: 2, h: 1, top: 20, modes: 1, label: 'TYRE RACK', H: 27, shadow: [0, 3, 32, 11],
  model: () => {
    const v = new Vox(32, 16, 28);
    for (const x of [0, 30]) for (const y of [3, 12]) v.box(x, y, 0, 2, 2, 27, PD.steelD);
    for (const z of [2, 14]) v.box(0, 3, z, 32, 11, 1, PD.steel);
    for (const y of [3, 12]) v.box(0, y, 26, 32, 2, 1, PD.steel);
    v.box(2, 12, 25, 28, 1, 1, PD.peacock);
    const low = [PD.red, PD.yellow, PD.white], up = [PD.yellow, PD.red, PD.white];
    for (let i = 0; i < 3; i++) {
      wheel(v, 6.5 + i * 9.5, 7.6, 5, 6, 4.6, { band: low[i], blanket: true });
      wheel(v, 6.5 + i * 9.5, 19.6, 5, 6, 4.6, { band: up[i] });
    }
    return v;
  },
});

const trolleyScreen = (f: number) => tex(11, 8, (g) => {
  rect(g, 0, 0, 11, 8, '#0c2340');
  for (let i = 0; i < 3; i++) {
    rect(g, 1, 1 + i * 2, 1, 1, [PD.gold, PD.red, PD.teal][i]);
    rect(g, 3, 1 + i * 2, 2 + ((i * 3 + f) % 5), 1, i === f % 3 ? PD.purple : PD.white);
  }
  rect(g, 1, 7, 9, 1, '#16304f');
  rect(g, 1, 7, 2 + f * 2, 1, PD.green);
});
const pdTrolley = vox('pdTrolley', {
  w: 1, h: 1, top: 16, modes: 1, label: 'TOOL TROLLEY', frames: 4, fps: 2, H: 29,
  glow: [{ x: 9, y: 5, z: 24, r: 10, color: PD.tealL }], shadow: [1, 2, 15, 13],
  model: (_m, f) => {
    const v = new Vox(16, 16, 30);
    for (const [x, y] of [[2, 3], [12, 3], [2, 12], [12, 12]]) v.box(x, y, 0, 2, 2, 1, PD.carbon);
    v.box(1, 2, 1, 14, 12, 14, PD.navy);
    v.decal('south', 1, 13, 14, tex(14, 14, (g) => {
      for (let i = 0; i < 4; i++) {
        rect(g, 1, 1 + i * 3, 12, 2, PD.peacock);
        hline(g, 5, 1 + i * 3, 4, PD.steelL);
      }
      hline(g, 0, 13, 14, PD.gold);
    }));
    v.decal('east', 14, 11, 11, eyeTex(5, 7));
    v.box(0, 1, 15, 16, 14, 1, PD.steelL);
    v.box(0, 4, 11, 1, 8, 1, PD.steelL);
    v.line(4, 10, 16, 9, 12, 16, PD.gold);            // torque wrench
    v.box(10, 10, 16, 3, 2, 2, PD.red);                // wheel gun
    v.box(12, 3, 16, 1, 1, 4, PD.steelD);
    v.box(3, 4, 19, 12, 1, 10, PD.carbon);
    v.decal('south', 3, 4, 28, tex(12, 10, (g) => { rect(g, 0, 0, 12, 10, PD.carbonD); g.drawImage(trolleyScreen(f), 1, 1); }), true);
    return v;
  },
});

/** One telemetry screen of the data desk (10 × 12, bezel included). */
function teleTex(i: number, mode: number, f: number): Tex {
  return tex(10, 12, (g) => {
    rect(g, 0, 0, 10, 12, PD.carbonD);
    const hot = mode === 2;
    rect(g, 1, 1, 8, 10, hot ? '#3a0b10' : mode === 1 ? '#0c2340' : '#101a26');
    if (mode === 0) { px(g, 7, 2, '#2a3a50'); px(g, 6, 3, '#2a3a50'); px(g, 8, 10, PD.tealD); return; }
    for (let x = 1; x < 9; x += 3) for (let y = 2; y < 11; y += 3) px(g, x, y, hot ? '#5a1a1e' : '#1a3658');
    const c = hot ? PD.red : [PD.tealL, PD.goldL, PD.white][i];
    if (i === 0) for (let x = 1; x < 9; x++) px(g, x, 6 + Math.round(3.4 * Math.sin((x + f * 1.5) * 0.85)), c);
    else if (i === 1) for (let k = 0; k < 4; k++) {
      const hgt = 2 + ((k * 3 + f * 2) % 7);
      rect(g, 1 + k * 2, 11 - hgt, 1, hgt, hot ? PD.red : k % 2 ? PD.red : PD.green);
    }
    else {
      const t = track(2, 2, 7, 7);
      t.draw(g, hot ? '#7a2026' : '#3d5a7a');
      const [x, y] = t.at(f / 6);
      px(g, x, y, c);
    }
    if (hot && f % 2 === 0 && i === 1) { rect(g, 1, 1, 8, 10, '#3a0b10'); text(g, '!', 4, 3, PD.red); }
  });
}
const pdDataDesk = vox('pdDataDesk', {
  w: 2, h: 1, top: 18, modes: 3, label: 'DATA DESK', frames: 6, fps: 4, H: 30,
  glow: [{ x: 16, y: 4, z: 23, r: 24, color: PD.tealL, modes: [1] }, { x: 16, y: 4, z: 23, r: 24, color: PD.red, modes: [2], pulse: 2 }],
  shadow: [0, 2, 32, 13],
  model: (mode, f) => {
    const v = new Vox(32, 16, 31);
    v.box(1, 3, 0, 4, 11, 12, PD.navy);
    v.box(27, 3, 0, 4, 11, 12, PD.navy);
    v.box(5, 3, 3, 22, 2, 9, PD.navyL);
    v.box(0, 2, 12, 32, 13, 2, (_x, y, z) => (z === 12 && y === 14 ? PD.gold : PD.white));
    v.box(15, 2, 14, 2, 1, 4, PD.steelD);
    for (let i = 0; i < 3; i++) {
      v.box(1 + i * 10, 3, 17, 10, 2, 12, PD.carbon);
      v.decal('south', 1 + i * 10, 4, 28, teleTex(i, mode, f), true);
    }
    v.box(5, 9, 14, 8, 3, 1, PD.carbonL);
    v.box(19, 9, 14, 8, 3, 1, PD.carbonL);
    v.box(14, 10, 14, 1, 2, 1, PD.steelL);
    v.cylZ(29.5, 11.5, 14, 2, 1.3, PD.white);
    v.box(1, 6, 14, 3, 3, 1, PD.gold);
    return v;
  },
});

const pdNoseRack = vox('pdNoseRack', {
  w: 2, h: 1, top: 14, modes: 1, label: 'NOSE RACK', H: 16, shadow: [1, 1, 30, 14],
  model: () => {
    const v = new Vox(32, 16, 17);
    for (const [x, y] of [[2, 3], [27, 3], [2, 11], [27, 11]]) v.box(x, y, 0, 2, 2, 1, PD.carbon);
    v.box(1, 3, 1, 30, 10, 1, PD.steel);
    for (const x of [5, 16]) { v.box(x, 7, 2, 2, 2, 6, PD.steelD); v.box(x - 1, 6, 8, 4, 4, 1, PD.gold); }
    for (let x = 2; x < 25; x++) {
      const hw = x < 9 ? 3 : x < 17 ? 2 : 1;
      const top = 15 - Math.floor((x - 2) / 5);
      v.box(x, 8 - hw, 9, 1, hw * 2, top - 8, x >= 22 ? PD.gold : x >= 15 ? PD.peacock : PD.navy);
    }
    v.decal('south', 4, 10, 14, textTex('17', PD.white));
    v.box(22, 0, 8, 9, 16, 1, PD.navy);
    for (const y0 of [0, 10]) v.box(20, y0, 9, 6, 6, 1, PD.peacock);
    for (const y of [0, 15]) v.box(20, y, 8, 11, 1, 4, (_x, _y, z) => (z === 11 ? PD.gold : PD.navy));
    return v;
  },
});

const pdPowerUnit = vox('pdPowerUnit', {
  w: 2, h: 1, top: 16, modes: 3, label: 'POWER UNIT', frames: 4, fps: 8, H: 18,
  glow: [{ x: 26, y: 8, z: 10, r: 10, color: ORANGE, modes: [1], pulse: 4 }, { x: 18, y: 8, z: 10, r: 26, color: ORANGE, modes: [2], pulse: 3 }],
  shadow: [1, 2, 30, 12],
  model: (mode, f) => {
    const v = new Vox(32, 16, 19);
    const j = mode === 1 ? f % 2 : 0, broken = mode === 2;
    for (const [x, y] of [[2, 3], [28, 3], [2, 11], [28, 11]]) v.box(x, y, 0, 2, 2, 2, PD.carbon);
    v.box(1, 2, 2, 30, 12, 1, PD.steel);
    v.box(1, 13, 1, 30, 1, 1, PD.gold);
    v.box(2, 4, 3, 4, 8, 6, PD.navy);
    v.set(5, 11, 7, broken ? (f % 2 ? '!' + PD.red : '#5a1010') : mode === 1 ? '!' + PD.green : '#1d5a34');
    v.line(5, 6, 9, 8, 6, 9 + j, ORANGE);
    v.box(7, 4, 3 + j, 17, 8, 5, PD.carbonL);
    v.box(7, 3, 8 + j, 17, 4, 4, PD.steelD);
    v.box(7, 9, 8 + j, 17, 4, 4, PD.steelD);
    v.box(7, 3, 12 + j, 17, 3, 1, PD.peacock);
    v.box(7, 10, 12 + j, 17, 3, 1, PD.peacock);
    v.box(8, 13, 4 + j, 15, 1, 6, PD.gold);
    v.box(9, 6, 11 + j, 13, 4, 4, PD.carbon);
    const turbo = broken ? (f % 2 ? '!#ff5a1a' : '!' + ORANGE) : mode === 1 ? '#b5654a' : PD.steel;
    v.box(24, 5, 4 + j, 5, 6, 6, turbo);
    v.box(25, 7, 10 + j, 6, 2, 2, PD.steelD);
    v.box(30, 7, 10 + j, 1, 2, 2, mode === 1 ? (f % 2 ? '!#ffd166' : '!' + ORANGE) : broken ? '!#ff5a1a' : PD.carbonD);
    if (broken) { v.line(10, 11, 7, 16, 11, 4, PD.carbonD); v.line(22, 13, 9, 26, 15, 3, PD.teal); }
    else v.line(22, 12, 10 + j, 25, 11, 8 + j, PD.teal);
    return v;
  },
});

const pdExtinguisher = vox('pdExtinguisher', {
  w: 1, h: 1, top: 14, modes: 1, label: 'EXTINGUISHER', H: 25, shadow: [2, 2, 13, 12, 0.22, true],
  model: () => {
    const v = new Vox(16, 16, 26);
    for (const y of [2, 12]) {
      v.cylY(5.5, 3, y, 2, 3, (x, _y, z) => (Math.hypot(x + 0.5 - 5.5, z + 0.5 - 3) < 1.4 ? PD.steelL : TYRE));
    }
    v.box(5, 4, 3, 1, 8, 1, PD.steelD);
    v.cylZ(9, 8, 2, 17, 4, (_x, _y, z) => (z >= 9 && z <= 11 ? PD.white : PD.red));
    v.cylZ(9, 8, 19, 1, 3, PD.red);
    v.cylZ(9, 8, 20, 1, 2, PD.red);
    v.box(8, 7, 21, 2, 2, 2, PD.steelD);
    v.box(8, 11, 15, 2, 1, 2, PD.white);
    v.set(9, 11, 16, PD.red);
    for (const y of [4, 11]) v.box(3, y, 4, 1, 1, 20, PD.steel);
    v.box(3, 4, 23, 1, 8, 1, PD.steelL);
    v.line(10, 9, 22, 13, 12, 18, TYRE);
    v.line(13, 12, 18, 13, 13, 7, TYRE);
    v.box(12, 13, 4, 2, 1, 3, PD.carbon);
    return v;
  },
});

// ─── pit wall and track ─────────────────────────────────────────────────────────
const standFront = (mode: number, f: number) => tex(64, 14, (g) => {
  rect(g, 0, 0, 64, 14, PD.navy);
  hline(g, 0, 0, 64, PD.gold);
  text(g, 'SCUDERIA ARGOS', 4, 3, PD.gold);
  rect(g, 0, 10, 64, 2, PD.peacock);
  for (let x = 0; x < 64; x += 2) {
    const on = mode === 1 ? ((x >> 1) + f * 3) % 8 < 3 : mode === 2 ? f % 2 === 0 : false;
    px(g, x, 12, mode === 2 ? (on ? PD.red : '#5a1010') : on ? PD.tealL : PD.tealD);
  }
});
const pdPitStand = vox('pdPitStand', {
  w: 4, h: 1, top: 30, modes: 3, label: 'PIT WALL STAND', frames: 4, fps: 4, H: 44,
  glow: [{ x: 32, y: 5, z: 24, r: 34, color: PD.tealL, modes: [1] }, { x: 32, y: 8, z: 24, r: 34, color: PD.red, modes: [2], pulse: 2 }, { x: 63, y: 15, z: 43, r: 8, color: PD.red, modes: [2], pulse: 4 }],
  shadow: [0, 2, 64, 14],
  model: (mode, f) => {
    const v = new Vox(64, 16, 45);
    // high stools on the north side (tucked under the worktop edge), the counter, its livery front
    for (let i = 0; i < 4; i++) { v.box(7 + i * 16, 1, 0, 1, 1, 13, PD.steelD); v.box(6 + i * 16, 0, 13, 3, 3, 1, PD.gold); }
    v.box(0, 4, 0, 64, 11, 2, PD.carbonD);
    v.box(0, 3, 2, 64, 13, 14, PD.navy);
    v.decal('south', 0, 15, 15, standFront(mode, f));
    v.box(0, 2, 16, 64, 14, 1, PD.white);
    // screens face the engineers (north): we see their backs, a status LED, the lit top edge
    const scr = mode === 2 ? '!' + PD.red : mode === 1 ? '!' + PD.tealL : '!#3d5a7a';
    for (let i = 0; i < 4; i++) {
      const x = 2 + i * 16;
      v.box(x + 5, 10, 17, 2, 2, 2, PD.steelD);
      v.box(x, 8, 19, 12, 2, 10, PD.navyL);
      v.box(x, 7, 19, 12, 1, 10, scr);
      v.set(x + 10, 9, 27, mode === 2 ? (f % 2 ? '!' + PD.red : '#5a1010') : mode === 1 ? '!' + PD.green : '#1d5a34');
      v.set(x + 5, 9, 24, PD.gold);
      v.box(x + 2, 4, 17, 8, 2, 1, PD.carbonL);
    }
    // sun shade: striped awning on three posts, scalloped gold valance on the track side
    for (const x of [0, 31, 62]) v.box(x, 14, 17, 2, 2, 16, PD.steel);
    v.box(0, 7, 33, 64, 9, 1, (x) => (Math.floor(x / 4) % 2 ? PD.white : PD.peacock));
    v.box(0, 15, 30, 64, 1, 3, (x, _y, z) => (z === 30 && (x % 4 === 0 || x % 4 === 3) ? null : z === 32 ? PD.gold : Math.floor(x / 4) % 2 ? PD.white : PD.peacock));
    // radio mast with a beacon
    v.box(63, 15, 34, 1, 1, 9, PD.steelD);
    v.set(63, 15, 43, mode === 2 ? (f % 2 ? '!' + PD.red : '#7a1414') : '!' + PD.white);
    return v;
  },
});

// floor markings: painted textures, no volume
function marking(type: string, w: number, h: number, label: string, paint: () => Tex): ObjDef {
  let t: Tex | undefined;
  const get = () => (t ??= paint());
  ISO[type] = { H: 1, frames: 1, fps: 1, modes: 1, build(iso) { iso.top(0, 0, 0, w * 16, h * 16, get()); } };
  return { w, h, top: 0, frames: 1, fps: 1, modes: 1, solid: false, label, draw(g) { g.drawImage(get(), 0, 0); } };
}

const pdPitBox = marking('pdPitBox', 5, 2, 'PIT BOX', () => tex(80, 32, (g) => {
  const Y = PD.yellow, W = PD.white;
  rect(g, 1, 1, 78, 2, Y); rect(g, 1, 29, 78, 2, Y); rect(g, 1, 1, 2, 30, Y); rect(g, 77, 1, 2, 30, Y);
  for (const [x, y] of [[13, 4], [13, 24], [63, 4], [63, 24]]) { rect(g, x - 4, y, 9, 1, W); rect(g, x, y + 1, 1, 3, W); }
  rect(g, 72, 6, 1, 20, W);
  eye(g, 22, 10, 9, 11);
  bigText(g, 'ARGOS', 34, 11, Y);
}));

const pdStartLine = marking('pdStartLine', 1, 5, 'START LINE', () => tex(16, 80, (g) => {
  rect(g, 2, 0, 1, 64, PD.white); rect(g, 13, 0, 1, 64, PD.white);
  for (let y = 0; y < 64; y += 3) for (let k = 0; k < 3; k++) rect(g, 4 + k * 3, y, 3, 3, (y / 3 + k) % 2 ? PD.ink : PD.white);
}));

// ─── paddock ────────────────────────────────────────────────────────────────────
const coffee = vox('coffee', {
  w: 2, h: 1, top: 16, modes: 1, label: 'ESPRESSO BAR', frames: 2, fps: 1, H: 27, shadow: [0, 1, 32, 15],
  model: (_m, f) => {
    const v = new Vox(32, 16, 28);
    v.box(1, 2, 0, 30, 13, 1, PD.carbonD);
    v.box(0, 1, 1, 32, 15, 12, PD.navy);
    v.decal('south', 0, 15, 12, tex(32, 12, (g) => {
      rect(g, 0, 0, 32, 12, PD.navy); hline(g, 0, 0, 32, PD.gold);
      eye(g, 13, 2, 6, 7);
      hline(g, 0, 11, 32, PD.tealL);
    }));
    v.box(0, 1, 13, 32, 15, 1, (x, y) => ((x * 3 + y * 5) % 23 === 0 ? PD.whiteD : PD.white));
    // chrome machine: body, cup-warmer rail, cups, front with two groups and a gauge
    v.box(2, 2, 14, 13, 7, 10, PD.steelL);
    v.box(2, 2, 24, 13, 7, 1, PD.gold);
    for (const x of [4, 7, 10]) v.box(x, 4, 25, 2, 2, 1, PD.white);
    v.decal('south', 2, 8, 23, tex(13, 10, (g) => {
      rect(g, 0, 0, 13, 10, PD.steelL); hline(g, 0, 0, 13, PD.white);
      eye(g, 5, 1, 3, 4);
      px(g, 10, 2, PD.white); px(g, 11, 2, PD.red);
      rect(g, 2, 5, 3, 2, PD.carbon); rect(g, 8, 5, 3, 2, PD.carbon);
      px(g, 1, 2, f ? PD.green : PD.tealD);
    }));
    for (const x of [3, 9]) { v.box(x, 9, 18, 3, 2, 1, PD.carbon); v.box(x + 1, 9, 15, 1, 1, 2, PD.white); }
    v.box(2, 9, 14, 13, 3, 1, PD.steelD);
    v.line(15, 7, 21, 16, 10, 16, PD.steel);
    // grinder with a glass hopper of beans, cups on saucers
    v.box(18, 3, 14, 4, 4, 7, PD.carbon);
    v.box(18, 3, 21, 4, 4, 3, (_x, _y, z) => (z === 21 ? '#5a3620' : GLASS));
    for (const x of [24, 28]) { v.box(x - 1, 10, 14, 4, 3, 1, PD.whiteD); v.box(x, 10, 15, 2, 2, 1, PD.white); v.set(x, 10, 16, '#4a2c1a'); }
    return v;
  },
});

const pdTable = vox('pdTable', {
  w: 1, h: 1, top: 30, modes: 1, label: 'TABLE', H: 50, shadow: [2, 2, 13, 13, 0.2, true], shadow2: [-1, -1, 18, 18, 0.1, true],
  model: () => {
    const v = new Vox(16, 16, 51, 3);
    v.cylZ(8, 8, 0, 1, 3, PD.steelD);
    v.box(7, 7, 1, 2, 2, 12, PD.steel);
    v.cylZ(8, 8, 12, 1, 5.6, PD.steelD);
    v.cylZ(8, 8, 13, 1, 5.6, PD.white);
    v.box(4, 9, 14, 1, 1, 1, PD.white);
    v.box(11, 6, 14, 1, 1, 1, PD.white);
    v.box(8, 8, 14, 1, 1, 34, PD.steelL);
    // parasol: eight panels, peacock and white, gold valance
    for (let y = -3; y < 19; y++) for (let x = -3; x < 19; x++) {
      const dx = x + 0.5 - 8, dy = y + 0.5 - 8, d = Math.hypot(dx, dy);
      if (d > 9.3) continue;
      const z = 49 - Math.round(d * 0.5), sec = Math.floor(((Math.atan2(dy, dx) + Math.PI) / Math.PI) * 4) % 8;
      v.box(x, y, z - 1, 1, 1, 2, sec % 2 ? PD.white : PD.peacock);
      if (d > 8.3) v.box(x, y, z - 3, 1, 1, 2, sec % 2 ? PD.gold : PD.peacockD);
    }
    v.set(8, 8, 50, PD.gold);
    return v;
  },
});

const pdSofa = vox('pdSofa', {
  w: 2, h: 1, top: 10, modes: 1, label: 'SOFA', H: 16, shadow: [0, 1, 32, 15],
  model: () => {
    const v = new Vox(32, 16, 17);
    v.box(1, 2, 0, 30, 13, 2, PD.carbon);
    v.box(1, 3, 2, 30, 12, 5, PD.navy);
    v.box(1, 1, 2, 30, 4, 13, PD.navy);
    for (const x of [0, 28]) v.box(x, 1, 2, 4, 14, 9, (_x, _y, z) => (z === 10 ? PD.navyL : PD.navy));
    for (const x of [4, 16]) { v.box(x, 5, 7, 12, 9, 1, PD.peacock); v.box(x, 4, 8, 12, 2, 6, PD.peacock); }
    v.box(5, 6, 8, 4, 2, 4, PD.gold);
    v.box(23, 6, 8, 4, 2, 4, PD.white);
    v.decal('south', 24, 7, 11, eyeTex(2, 3));
    return v;
  },
});

const pdPlanter = vox('pdPlanter', {
  w: 1, h: 1, top: 14, modes: 1, label: 'PLANTER', H: 27, shadow: [2, 2, 13, 13],
  model: () => {
    const v = new Vox(16, 16, 28);
    v.box(2, 2, 0, 12, 12, 9, PD.navy);
    v.box(2, 2, 9, 12, 12, 1, PD.gold);
    v.box(3, 3, 9, 10, 10, 1, '#4a3524');
    v.decal('south', 6, 13, 8, eyeTex(4, 7));
    v.box(7, 7, 10, 2, 2, 4, PD.wood);
    const r = rng(17);
    for (let z = 11; z < 27; z++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x + 0.5 - 8, y + 0.5 - 8, (z + 0.5 - 19) * 1.05);
      if (d > 7.2) continue;
      const n = r();
      v.set(x, y, z, n < 0.04 ? PD.goldL : n < 0.32 ? PD.plantL : n < 0.5 ? PD.grassD : PD.plant);
    }
    return v;
  },
});

/** Circuit map in the debrief table (36 × 20). */
const mapTex = (mode: number, f: number) => tex(36, 20, (g) => {
  const hot = mode === 2;
  rect(g, 0, 0, 36, 20, hot ? '#2a0a0e' : '#0a1830');
  for (let x = 2; x < 36; x += 6) for (let y = 2; y < 20; y += 6) px(g, x, y, hot ? '#4a1418' : '#16304f');
  const t = track(3, 2, 30, 16);
  if (mode === 0) { t.draw(g, '#3d5a7a'); return; }
  t.draw(g, hot ? (f % 2 ? PD.red : '#7a2026') : [PD.green, PD.purple, PD.yellow]);
  const [sx, sy] = t.at(0);
  rect(g, sx - 1, sy, 3, 1, PD.white);
  if (hot) { if (f % 2 === 0) { rect(g, 2, 7, 33, 7, PD.red); text(g, 'RED FLAG', 3, 8, PD.white); } return; }
  [[0, PD.white], [0.3, PD.red], [0.55, PD.tealL]].forEach(([o, c]) => { const [x, y] = t.at((o as number) + f / 8); px(g, x, y, c as string); });
  const [x, y] = t.at(0.12 + f / 8);
  rect(g, x, y, 2, 2, PD.goldL);
});
const pdBriefTable = vox('pdBriefTable', {
  w: 4, h: 2, top: 14, modes: 3, label: 'DEBRIEF TABLE', frames: 8, fps: 3, H: 20,
  glow: [{ x: 32, y: 16, z: 16, r: 30, color: PD.tealL, modes: [1], pulse: 0.6 }, { x: 32, y: 16, z: 16, r: 36, color: PD.red, modes: [2], pulse: 2 }],
  shadow: [1, 1, 62, 30, 0.16],
  model: (mode, f) => {
    const v = new Vox(64, 32, 21);
    for (const x of [10, 46]) v.box(x, 10, 0, 8, 12, 12, PD.navy);
    v.box(0, 0, 12, 64, 32, 2, (_x, y, z) => (z === 12 ? (y === 31 ? PD.gold : PD.navy) : PD.white));
    v.box(13, 5, 13, 38, 22, 1, PD.carbon);
    v.decal('top', 14, 6, 13, mapTex(mode, f), true);
    // laptops: the north ones show us their backs, the south ones their screens
    for (const x of [5, 37]) { v.box(x, 5, 14, 7, 4, 1, PD.carbonL); v.box(x, 4, 14, 7, 1, 6, PD.carbonL); v.set(x + 3, 4, 17, PD.gold); }
    for (const x of [21, 53]) {
      v.box(x, 24, 14, 7, 4, 1, PD.carbonL);
      v.box(x, 28, 14, 7, 1, 6, PD.carbon);
      v.decal('south', x, 28, 19, tex(7, 6, (g) => {
        rect(g, 0, 0, 7, 6, PD.carbon);
        rect(g, 1, 1, 5, 4, mode === 2 ? '#3a0b10' : mode === 1 ? '#0c2340' : '#101a26');
        if (mode) for (let k = 0; k < 2; k++) hline(g, 1, 2 + k * 2, 2 + ((k + f + x) % 4), mode === 2 ? PD.red : k ? PD.goldL : PD.tealL);
      }), true);
    }
    v.box(2, 5, 14, 6, 6, 1, PD.carbon);
    v.decal('top', 3, 6, 14, tex(4, 4, (g) => { rect(g, 0, 0, 4, 4, mode === 2 ? '#7a2026' : mode === 1 ? PD.peacockL : '#1a2a3a'); px(g, 1, 1, PD.white); }), true);
    v.box(56, 19, 14, 5, 6, 1, PD.white);
    v.box(57, 21, 14, 3, 1, 1, PD.steel);
    for (const [x, y] of [[14, 2], [44, 3], [30, 28], [61, 12]]) { v.box(x, y, 14, 1, 1, 2, PD.white); v.set(x, y, 15, '#4a2c1a'); }
    return v;
  },
});

// ─── the north facade: wall decor (flat, sheared onto the wall) ─────────────────
const pdBanner: ObjDef = {
  w: 3, h: 1, top: 16, frames: 1, fps: 1, modes: 1, solid: false, wall: true, label: 'BANNER',
  draw(g) {
    rect(g, 1, 1, 46, 1, PD.steelL); rect(g, 1, 2, 46, 1, PD.steelD);
    px(g, 0, 1, PD.gold); px(g, 47, 1, PD.gold);
    rect(g, 3, 3, 42, 27, PD.navy);
    vline(g, 3, 3, 27, PD.peacock); vline(g, 44, 3, 27, PD.peacock);
    hline(g, 3, 3, 42, PD.gold); hline(g, 3, 29, 42, PD.gold);
    for (const x of [6, 23, 41]) px(g, x, 2, PD.goldL);
    eye(g, 20, 5, 8, 7);
    bigText(g, 'ARGOS', 5, 13, PD.gold);
    text(g, 'SCUDERIA', 8, 24, PD.white);
    for (let x = 4; x < 44; x += 2) px(g, x, 30, PD.goldD);
  },
};

const TEAMS: [string, string][] = [['ARG', PD.gold], ['KAI', PD.red], ['VEX', '#ff8a1a'], ['NYX', PD.purple]];
const pdWallScreen: ObjDef = {
  w: 2, h: 1, top: 16, frames: 8, fps: 2, modes: 3, solid: false, wall: true, label: 'TIMING SCREEN',
  glow: [{ x: 16, y: 16, r: 18, color: PD.tealL, modes: [0, 1] }, { x: 16, y: 16, r: 20, color: PD.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    rect(g, 0, 0, 32, 32, PD.navyD);
    rect(g, 1, 1, 30, 30, PD.ink);
    const hot = mode === 2;
    rect(g, 1, 1, 30, 6, hot ? PD.red : PD.peacock);
    if (hot) { text(g, 'RED', 3, 1, PD.white); vline(g, 22, 1, 5, PD.white); rect(g, 23, 1, 5, 3, f % 2 ? PD.white : '#ffb3b3'); }
    else text(g, `LAP ${23 + (f >> 2)}`, 3, 1, PD.white);
    const order = f >= 4 && !hot ? [0, 2, 1, 3] : [0, 1, 2, 3];
    order.forEach((k, p) => {
      const y = 8 + p * 6, [code, c] = TEAMS[k];
      if (k === 0) rect(g, 1, y - 1, 30, 7, PD.navyL);
      text(g, String(p + 1), 2, y, hot ? '#8a8a96' : PD.white);
      rect(g, 6, y, 2, 5, hot ? '#7a2026' : c);
      const flash = !hot && ((k === 2 && f === 4) || (k === 1 && mode === 1 && f % 4 === 1));
      text(g, code, 9, y, hot ? '#8a8a96' : flash ? (k === 2 ? PD.green : PD.purple) : k === 0 ? PD.gold : PD.white);
      if (p) rect(g, 22, y + 2, 1 + ((k * 3 + (mode === 1 ? f : 0)) % 7), 1, hot ? PD.red : '#9aa3ad');
      else text(g, 'IN', 22, y, hot ? PD.red : PD.green);
    });
  },
};

const pdBigScreen: ObjDef = {
  w: 3, h: 1, top: 24, frames: 16, fps: 5, modes: 3, solid: false, wall: true, label: 'BIG SCREEN',
  glow: [{ x: 24, y: 22, r: 26, color: PD.tealL, modes: [0, 1] }, { x: 24, y: 22, r: 28, color: PD.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    const hot = mode === 2;
    rect(g, 0, 4, 48, 34, PD.navyD);
    rect(g, 2, 6, 44, 30, '#0a1830');
    rect(g, 2, 6, 44, 7, hot ? PD.red : PD.navy);
    rect(g, 3, 8, 2, 2, f % 4 < 2 ? PD.red : '#6a1010');
    text(g, hot ? 'STOP' : 'LIVE', 7, 7, PD.white);
    text(g, 'L23', 34, 7, hot ? PD.white : PD.gold);
    const t = track(4, 14, 40, 21);
    t.draw(g, hot ? PD.red : mode === 1 ? [PD.green, PD.purple, PD.yellow] : '#c9d6e3');
    const [sx, sy] = t.at(0);
    rect(g, sx - 1, sy - 1, 3, 3, PD.white); px(g, sx, sy, PD.ink);
    const cars: [number, string][] = [[0.04, PD.red], [0.22, PD.white], [0.4, PD.tealL], [0.62, PD.purple], [0.82, '#ff8a1a']];
    const s = hot ? 0 : f / 16;
    for (const [o, c] of cars) { const [x, y] = t.at(o + s); rect(g, x, y, 2, 1, c); }
    const [x, y] = t.at(0.12 + s);
    rect(g, x - 1, y - 1, 3, 3, PD.navy); rect(g, x, y, 2, 2, PD.gold);
    if (hot && f % 4 < 2) { rect(g, 6, 22, 36, 7, PD.red); text(g, 'RED FLAG', 9, 23, PD.white); }
    rect(g, 10, 38, 2, 2, PD.steelD); rect(g, 36, 38, 2, 2, PD.steelD);
  },
};

// ─── the motorhome entrance (spawn door): sliding glass doors under a lintel ─────
const lintelTex = () => tex(32, 12, (g) => {
  rect(g, 0, 0, 32, 12, PD.navy);
  hline(g, 0, 0, 32, PD.gold); hline(g, 0, 11, 32, PD.gold);
  eye(g, 3, 2, 6, 8);
  text(g, 'ARGOS', 11, 4, PD.gold);
});
function doorModel(f: number): Vox {
  const v = new Vox(32, 16, 61, 0);
  const s = Math.round((f / 5) * 13);
  // the lobby behind: back wall, warm ceiling light, a glowing logo
  v.box(3, 0, 0, 26, 2, 48, (_x, _y, z) => (z >= 45 ? '!' + PD.goldL : z < 2 ? PD.carbon : PD.navyD));
  v.decal('south', 10, 1, 36, eyeTex(12, 14), true);
  v.box(0, 0, 0, 3, 16, 48, PD.steelL);
  v.box(29, 0, 0, 3, 16, 48, PD.steelL);
  v.box(0, 0, 48, 32, 16, 12, PD.navy);
  v.decal('south', 0, 15, 59, lintelTex());
  v.box(3, 14, 0, 26, 2, 1, PD.steelD);
  // two leaves sliding into the jambs
  const leaf = (x0: number, x1: number) => {
    for (let x = Math.max(3, x0); x < Math.min(29, x1); x++) for (let z = 0; z < 48; z++) {
      const edge = x === x0 || x === x1 - 1 || z === 0 || z === 47;
      v.set(x, 13, z, edge ? PD.steelL : z >= 19 && z <= 21 ? 'rgba(240,246,250,0.8)' : (x + z) % 19 < 2 ? 'rgba(230,245,252,0.7)' : GLASS);
    }
  };
  leaf(3 - s, 16 - s);
  leaf(16 + s, 29 + s);
  return v;
}
const DOOR: IsoObjDef = {
  H: 60, frames: 6, fps: 0, modes: 1,
  glow: [{ x: 16, y: 6, z: 32, r: 20, color: PD.goldL }],
  build(iso, f) { doorModel(f).iso(iso); },
};

// ─── catalogue ──────────────────────────────────────────────────────────────────
export const PADDOCK_OBJECTS: Record<string, ObjDef> = {
  // hospitality (IDLE)
  coffee,                      // type kept: the engine adds steam to 'coffee'
  pdTable, pdSofa, pdPlanter,
  // debrief (BRIEFING)
  pdBriefTable,
  // garage (CODING)
  pdCar, pdTyreRack, pdTrolley,
  // engineering (SCANNING)
  pdDataDesk, pdNoseRack,
  // workshop (ERROR)
  pdCarOpen, pdPowerUnit, pdExtinguisher,
  // pit lane and track (DEPLOYING)
  pdPitStand, pdPitBox, pdStartLine,
  // north facade (wall decor)
  pdBanner, pdWallScreen, pdBigScreen,
};

/** Isometric builders (non-wall types), plus 'blastDoor': the motorhome entrance in the facade. */
export const PADDOCK_ISO: Record<string, IsoObjDef> = { ...ISO, blastDoor: DOOR };

/** Particles per object and mode (smoke, sparks, steam). `emit(gx, gy, z, n, kind)` in tile units, z in px. */
export function paddockEmit(
  type: string, mode: number, o: { x: number; y: number }, dt: number,
  emit: (gx: number, gy: number, z: number, n: number, kind: 'spark' | 'steam' | 'smoke') => void,
): void {
  const R = Math.random;
  if (type === 'pdCarOpen') {
    if (mode === 2) {
      if (R() < dt * 12) emit(o.x + 1 + R() * 1.1, o.y + 0.8 + R() * 0.4, 12 + R() * 4, 1, 'smoke');
      if (R() < dt * 1.5) emit(o.x + 1, o.y + 1, 10, 3, 'spark');
    } else if (mode === 1 && R() < dt * 0.8) emit(o.x + 0.4, o.y + 1, 9, 1, 'steam');
  } else if (type === 'pdPowerUnit') {
    if (mode === 2) {
      if (R() < dt * 10) emit(o.x + 0.5 + R() * 1.1, o.y + 0.4 + R() * 0.3, 16, 1, 'smoke');
      if (R() < dt * 2) emit(o.x + 1.6, o.y + 0.5, 9, 3, 'spark');
    } else if (mode === 1 && R() < dt * 1.2) emit(o.x + 1.9, o.y + 0.5, 13, 1, 'steam');
  } else if (type === 'pdCar' && mode === 2) {
    if (R() < dt * 9) emit(o.x + 0.9 + R() * 1.2, o.y + 1 + (R() - 0.5) * 0.3, 14 + R() * 3, 1, 'smoke');
  }
}
