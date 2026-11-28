// Isometric furniture & walls. Each object is assembled from volumes (see isokit.ts);
// faces carry flat textures drawn with the ordinary pixel toolkit, so screens, LEDs and
// stencils stay crisp. Footprints (w×h tiles) come from the shared object definitions,
// so one room-layout.json drives both the flat and the isometric view.

import { OBJECTS, screen, teamDisplay, type ObjDef } from '../art/objects.ts';
import { P, type OpPalette } from '../art/palette.ts';
import { box, canvas, disc, hline, line, px, rect, ring, rng, text, vline } from '../art/pixel.ts';
import { Iso, shade, tex, type Tex } from './isokit.ts';

export interface IsoGlow { x: number; y: number; z: number; r: number; color: string; modes?: number[]; pulse?: number }

export interface IsoObjDef {
  H: number;           // tallest point above the floor (px)
  extraTop?: number;   // spare room above H (holograms, antennas, smoke stacks)
  frames: number;
  fps: number;
  modes: number;
  glow?: IsoGlow[];
  build: (iso: Iso, f: number, mode: number) => void;
}

export interface IsoSheet {
  type: string;
  img: HTMLCanvasElement;
  cw: number;
  ch: number;
  ax: number;          // cell-local position of the footprint origin (x0, y0, z=0)
  ay: number;
  frames: number;
  fps: number;
  modes: number;
  glow: IsoGlow[];
  wall: boolean;
  def: ObjDef;
}

const tone = (mode: number, normal: string, alert: string) => (mode === 2 ? alert : normal);
const KEY = '#262924';

// ─── shared textures ────────────────────────────────────────────────────────────
const cabinetTex = (w: number, h: number, base: string) => tex(w, h, (g) => {
  rect(g, 0, 0, w, h, base); hline(g, 0, 0, w, shade(base, 1.2)); hline(g, 0, h - 1, w, shade(base, 0.7));
  const n = Math.max(1, Math.round(w / 16));
  for (let i = 0; i < n; i++) {
    const x = Math.floor((i * w) / n) + 2, ww = Math.floor(w / n) - 4;
    box(g, x, 2, ww, h - 4, shade(base, 0.92), shade(base, 0.7));
    hline(g, x + Math.floor(ww / 2) - 2, 4, 4, shade(base, 1.35));
  }
});

const ventTex = (w: number, h: number, base: string, label?: string) => tex(w, h, (g) => {
  rect(g, 0, 0, w, h, base); hline(g, 0, 0, w, shade(base, 1.2)); hline(g, 0, h - 1, w, shade(base, 0.7));
  for (let y = label ? 10 : 4; y < h - 3; y += 2) hline(g, 3, y, w - 6, shade(base, 0.68));
  if (label) text(g, label, 3, 3, P.cyanD);
});

function deskBase(iso: Iso, w: number) {
  iso.box(0, 3, 0, w, 11, 14, P.steelD, { left: cabinetTex(w, 14, P.steelD) });
  iso.box(0, 2, 14, w, 13, 2, P.steel, { top: P.steelL });
}

// ─── objects ────────────────────────────────────────────────────────────────────
const DEFS: Record<string, IsoObjDef> = {
  terminalDesk: {
    H: 36, frames: 4, fps: 6, modes: 3,
    glow: [{ x: 16, y: 9, z: 26, r: 32, color: P.phos, modes: [1] }, { x: 16, y: 9, z: 26, r: 18, color: P.phos, modes: [0] }, { x: 16, y: 9, z: 26, r: 30, color: P.red, modes: [2], pulse: 2 }],
    build(iso, f, mode) {
      deskBase(iso, 32);
      iso.top(3, 9, 16.01, 6, 5, P.paper);
      iso.box(15, 5, 16, 4, 2, 2, P.steelDD);
      iso.box(6, 4, 18, 20, 3, 17, P.dark, { left: tex(20, 17, (g) => { rect(g, 0, 0, 20, 17, P.darker); hline(g, 0, 0, 20, '#2a2d29'); screen(g, 2, 2, 16, 12, f, mode, 11); px(g, 18, 15, mode === 2 ? P.red : P.phos); hline(g, 7, 15, 6, '#2a2d29'); }) });
      iso.box(10, 10, 16, 12, 4, 1, KEY, { top: tex(12, 4, (g) => { rect(g, 0, 0, 12, 4, KEY); for (let i = 0; i < 6; i++) { px(g, i * 2, 1, '#43473f'); px(g, i * 2 + 1, 3, '#43473f'); } }) });
      iso.cyl(27, 11, 16, 1.6, 3, P.white, '#4b3121');
    },
  },

  holoTable: {
    H: 16, extraTop: 38, frames: 8, fps: 6, modes: 3,
    glow: [{ x: 32, y: 24, z: 20, r: 58, color: P.cyan, modes: [0, 1], pulse: 0.7 }, { x: 32, y: 24, z: 20, r: 58, color: P.red, modes: [2], pulse: 2 }],
    build(iso, f, mode) {
      const c = tone(mode, P.cyan, P.red), cd = tone(mode, P.cyanD, P.redD), cdd = tone(mode, P.cyanDD, P.redDD);
      const grid = mode === 2 ? '#5a1a1c' : '#173f3c';
      iso.box(10, 8, 0, 44, 32, 11, P.steelDD);
      iso.box(2, 2, 11, 60, 44, 5, P.steel, {
        top: tex(60, 44, (g) => {
          rect(g, 0, 0, 60, 44, P.steelD); rect(g, 2, 2, 56, 40, cdd);
          for (let x = 2; x < 58; x += 7) vline(g, x, 2, 40, grid);
          for (let y = 2; y < 42; y += 7) hline(g, 2, y, 56, grid);
          ring(g, 18, 14, 7, cd); ring(g, 18, 14, 4, cd); ring(g, 42, 28, 8, cd); ring(g, 42, 28, 5, cd); ring(g, 42, 28, 2, cd);
          line(g, 4, 34, 16, 26, cd); line(g, 16, 26, 28, 32, cd); line(g, 28, 32, 46, 10, cd); line(g, 46, 10, 56, 14, cd);
          const a = (f / 8) * Math.PI * 2;
          for (let k = 0; k < 3; k++) line(g, 30, 22, 30 + Math.cos(a - k * 0.22) * 15, 22 + Math.sin(a - k * 0.22) * 15, k ? cd : c);
          const r = rng(42);
          for (let i = 0; i < (mode === 1 ? 9 : 5); i++) {
            const bx = 4 + Math.floor(r() * 52), by = 4 + Math.floor(r() * 36);
            if ((i + f) % 4 !== 0) rect(g, bx, by, 2, 2, mode === 2 ? P.red : i % 3 ? c : P.amber);
          }
        }),
      });
      // floating holo panels (translucent), standing over the table
      const [cr, cg, cb] = mode === 2 ? [255, 90, 95] : [111, 227, 214];
      const A = (a: number) => `rgba(${cr},${cg},${cb},${a})`;
      const panel = (w: number, h: number, seed: number) => tex(w, h, (g) => {
        rect(g, 0, 0, w, h, A(mode === 1 ? 0.3 : 0.2));
        rect(g, 0, 0, w, 1, A(0.9)); rect(g, 0, h - 1, w, 1, A(0.6)); rect(g, 0, 0, 1, h, A(0.6)); rect(g, w - 1, 0, 1, h, A(0.6));
        const r = rng(seed + (mode === 1 ? f : Math.floor(f / 2)) * 13);
        for (let y = 3; y < h - 2; y += 2) rect(g, 2, y, 2 + Math.floor(r() * (w - 6)), 1, A(0.85));
        rect(g, w - 5, 2, 3, 3, A(0.9));
      });
      for (let i = 0; i < 4; i++) { iso.px(12 + i * 13, 40, 17 + ((f + i) % 3), A(0.7)); iso.px(50, 8 + i * 9, 17 + ((f + i) % 4), A(0.7)); }
      const bob = f % 4 < 2 ? 0 : 1;
      iso.right(48, 6, 25 + bob, 20, 15, panel(20, 15, 5));
      iso.left(8, 30, 26 - bob, 22, 14, panel(22, 14, 9));
      iso.left(34, 44, 22 + bob, 16, 11, panel(16, 11, 2));
    },
  },

  radarConsole: {
    H: 38, frames: 8, fps: 5, modes: 3,
    glow: [{ x: 16, y: 8, z: 28, r: 22, color: P.phos, modes: [0, 1] }, { x: 16, y: 8, z: 28, r: 24, color: P.red, modes: [2], pulse: 2 }],
    build(iso, f, mode) {
      const c = tone(mode, P.phos, P.red), cd = tone(mode, P.phosD, P.redD);
      iso.box(0, 3, 0, 32, 12, 16, P.steel, { left: ventTex(32, 16, P.steel) });
      iso.box(0, 3, 17, 32, 4, 21, P.steelD, {
        left: tex(32, 21, (g) => {
          rect(g, 0, 0, 32, 21, P.steelD); hline(g, 0, 0, 32, P.steel); hline(g, 2, 19, 28, P.steelDD); g.translate(0, 2);
          disc(g, 16, 8, 8, P.darker); disc(g, 16, 8, 7, tone(mode, '#0d1f14', '#1f0b0c'));
          ring(g, 16, 8, 7, cd); ring(g, 16, 8, 4, cd); hline(g, 10, 8, 13, cd); vline(g, 16, 2, 13, cd);
          const a = (f / 8) * Math.PI * 2;
          line(g, 16, 8, 16 + Math.cos(a) * 6, 8 + Math.sin(a) * 6, c);
          line(g, 16, 8, 16 + Math.cos(a - 0.4) * 6, 8 + Math.sin(a - 0.4) * 6, cd);
          if (f % 4 < 2) px(g, 19, 5, P.amberL);
          if (mode === 1 && f % 3 === 0) px(g, 12, 11, c);
          for (let i = 0; i < 4; i++) { px(g, 3, 3 + i * 3, (i + f) % 4 ? P.phosD : P.amber); px(g, 28, 3 + i * 3, (i + f) % 3 ? '#2a2d29' : P.phos); }
        }),
      });
      iso.box(0, 7, 16, 32, 8, 1, P.steelL, { top: tex(32, 8, (g) => { rect(g, 0, 0, 32, 8, P.steel); rect(g, 3, 2, 8, 4, KEY); rect(g, 21, 2, 8, 4, KEY); for (let i = 0; i < 4; i++) px(g, 13 + i * 2, 3, (i + f) % 4 ? P.phosD : P.amber); }) });
    },
  },

  uplinkConsole: {
    H: 38, frames: 4, fps: 5, modes: 3,
    glow: [{ x: 24, y: 8, z: 28, r: 32, color: P.amber, modes: [1] }, { x: 24, y: 8, z: 28, r: 18, color: P.amber, modes: [0] }, { x: 24, y: 8, z: 28, r: 30, color: P.red, modes: [2], pulse: 2 }],
    build(iso, f, mode) {
      iso.box(0, 3, 0, 48, 12, 16, P.steel, { left: ventTex(48, 16, P.steel) });
      iso.box(0, 3, 17, 48, 4, 21, P.steelD, {
        left: tex(48, 21, (g) => {
          rect(g, 0, 0, 48, 21, P.steelD); hline(g, 0, 0, 48, P.steel); hline(g, 2, 19, 44, P.steelDD); g.translate(0, 2);
          const sc = tone(mode, P.phosDD, P.redDD), wc = tone(mode, P.phos, P.red);
          box(g, 2, 2, 21, 13, sc, P.darker); box(g, 25, 2, 21, 13, sc, P.darker);
          for (let x = 0; x < 19; x++) {
            const amp = mode === 0 ? 0.7 : 3.4;
            px(g, 3 + x, 8 + Math.round(Math.sin((x + f * 3) * 0.7) * amp * (mode === 1 ? Math.sin(x * 0.4 + f) * 0.5 + 0.7 : 1)), wc);
          }
          text(g, mode === 2 ? 'LOST' : 'UPLNK', 27, 4, tone(mode, P.amber, P.red));
          rect(g, 27, 11, 17, 1, '#2a2d29'); rect(g, 27, 11, mode === 1 ? 4 + f * 4 : mode === 2 ? 2 : 7, 1, tone(mode, P.amber, P.red));
        }),
      });
      iso.box(0, 7, 16, 48, 8, 1, P.steelL, { top: tex(48, 8, (g) => { rect(g, 0, 0, 48, 8, P.steel); for (let i = 0; i < 5; i++) { rect(g, 4 + i * 4, 1, 2, 6, KEY); rect(g, 4 + i * 4, 2 + ((i + f) % 3), 2, 2, P.steelL); } for (let i = 0; i < 7; i++) px(g, 27 + i * 3, 3, (i + f) % 3 === 0 ? tone(mode, P.phos, P.red) : '#2a2d29'); }) });
    },
  },

  dish: {
    H: 24, extraTop: 30, frames: 4, fps: 3, modes: 3,
    glow: [{ x: 30, y: 16, z: 48, r: 12, color: P.red, pulse: 1 }],
    build(iso, f, mode) {
      iso.box(4, 4, 0, 40, 40, 3, P.floorL, { top: tex(40, 40, (g) => { rect(g, 0, 0, 40, 40, '#4a4d45'); box(g, 0, 0, 40, 40, '#4a4d45', P.crack); for (let i = 0; i < 4; i++) { px(g, 3 + i * 11, 3, P.hazA); px(g, 3 + i * 11, 36, P.hazA); } }) });
      iso.cyl(24, 24, 3, 5, 3, P.steelDD);
      iso.cyl(24, 24, 6, 3, 15, P.steelD);
      iso.box(20, 20, 21, 8, 8, 3, P.steel);
      iso.billboard(24, 24, 22, tex(40, 32, (g) => {
        for (let y = -11; y <= 11; y++) { const w = Math.round(Math.sqrt(1 - (y / 11.5) ** 2) * 16); hline(g, 18 - w, 18 + y, w * 2, y < -6 ? P.steelL : y > 6 ? P.steelD : P.steel); }
        for (let y = -7; y <= 7; y++) { const w = Math.round(Math.sqrt(1 - (y / 7.5) ** 2) * 10); hline(g, 18 - w, 18 + y, w * 2, y < -2 ? '#757b70' : '#666c62'); }
        ring(g, 18, 18, 3, P.steelD);
        line(g, 18, 18, 30, 5, P.steelDD); line(g, 8, 11, 30, 5, P.steelDD); line(g, 27, 26, 30, 5, P.steelDD);
        rect(g, 28, 3, 4, 4, P.dark); px(g, 30, 2, f % 2 ? P.red : P.redD);
        if (mode === 1) for (let k = 0; k < 2; k++) { const rr = 4 + ((f + k * 2) % 4) * 3; for (let a = -1.5; a < 0.3; a += 0.1) px(g, Math.round(32 + Math.cos(a) * rr), Math.round(4 + Math.sin(a) * rr), P.amber); }
        if (mode === 2 && f % 2) { px(g, 34, 1, P.amberL); px(g, 36, 3, P.amber); }
      }));
    },
  },

  radioDesk: {
    H: 30, extraTop: 10, frames: 4, fps: 4, modes: 3,
    glow: [{ x: 16, y: 9, z: 22, r: 18, color: P.amber, modes: [0, 1] }, { x: 16, y: 9, z: 22, r: 20, color: P.red, modes: [2], pulse: 2 }],
    build(iso, f, mode) {
      deskBase(iso, 32);
      iso.box(6, 4, 16, 20, 6, 11, P.oliveD, {
        left: tex(20, 11, (g) => {
          rect(g, 0, 0, 20, 11, P.oliveD); hline(g, 0, 0, 20, P.olive);
          disc(g, 3, 7, 2, P.steelL); px(g, 3, 6, P.dark); disc(g, 16, 7, 2, P.steelL); px(g, 17, 7, P.dark);
          rect(g, 6, 2, 8, 4, P.darker);
          const lvl = mode === 1 ? [3, 6, 4, 7][f] : mode === 2 ? (f % 2 ? 8 : 0) : 2;
          rect(g, 6, 3, lvl, 2, mode === 2 ? P.red : lvl > 5 ? P.amberL : P.amber);
          for (let i = 0; i < 3; i++) px(g, 7 + i * 3, 8, (i + f) % 3 ? '#2a2d29' : P.phos);
        }),
      });
      iso.box(24, 5, 27, 1, 1, 12, '#2a2c27', { bevel: false });
      iso.box(3, 10, 16, 8, 3, 2, P.dark);
    },
  },

  serverRack: {
    H: 52, frames: 6, fps: 6, modes: 3,
    glow: [{ x: 8, y: 30, z: 28, r: 18, color: P.phos, modes: [0, 1] }, { x: 8, y: 30, z: 28, r: 26, color: P.red, modes: [2], pulse: 3 }],
    build(iso, f, mode) {
      iso.box(1, 1, 0, 14, 30, 52, '#262a27', {
        top: tex(14, 30, (g) => { rect(g, 0, 0, 14, 30, '#2e332f'); box(g, 0, 0, 14, 30, '#2e332f', '#1b1e1c'); for (let y = 4; y < 27; y += 3) hline(g, 3, y, 8, '#1b1e1c'); }),
        left: tex(14, 52, (g) => {
          rect(g, 0, 0, 14, 52, '#1b1e1c'); vline(g, 0, 0, 52, P.steelD); vline(g, 13, 0, 52, P.steelD);
          for (let i = 0; i < 10; i++) {
            const y = 1 + i * 5, open = mode === 2 && i === 3;
            rect(g, open ? 2 : 1, y, 12, 4, open ? '#3a1416' : '#2a2e2b'); hline(g, 1, y, 12, '#363a36');
            for (let k = 0; k < 4; k++) {
              const r = rng(i * 31 + k * 7 + Math.floor(f / (k % 2 ? 1 : 2)) * 101);
              const on = r() > (mode === 1 ? 0.25 : 0.45);
              px(g, 2 + k * 2, y + 2, mode === 2 ? (on ? P.red : P.redDD) : on ? (k === 3 ? P.amber : P.phos) : '#18301f');
            }
            hline(g, 10, y + 1, 2, '#151715'); hline(g, 10, y + 3, 2, '#151715');
          }
        }),
        right: tex(30, 52, (g) => {
          rect(g, 0, 0, 30, 52, '#2b2f2c'); box(g, 0, 0, 30, 52, '#2b2f2c', '#1b1e1c');
          box(g, 3, 3, 24, 46, '#262a27', '#1e211f');
          for (let y = 7; y < 28; y += 2) hline(g, 7, y, 16, '#191b19');
          rect(g, 6, 36, 8, 5, '#3a3f3a'); text(g, 'R', 8, 36, '#1b1e1c');
          px(g, 24, 38, mode === 2 ? P.red : P.phosD);
        }),
      });
    },
  },

  coolingUnit: {
    H: 26, frames: 4, fps: 10, modes: 1,
    build(iso, f) {
      iso.box(1, 1, 0, 30, 30, 25, P.steel, {
        left: ventTex(30, 25, P.steel, 'COOL'),
        right: ventTex(30, 25, P.steel),
        top: tex(30, 30, (g) => {
          rect(g, 0, 0, 30, 30, P.steelL); box(g, 0, 0, 30, 30, P.steelL, P.steelD);
          for (const cy of [8, 21]) {
            disc(g, 15, cy, 6, P.darker); ring(g, 15, cy, 6, P.steelD);
            for (let k = 0; k < 3; k++) { const a = (f / 4) * ((Math.PI * 2) / 3) + (k * Math.PI * 2) / 3; line(g, 15, cy, 15 + Math.cos(a) * 5, cy + Math.sin(a) * 5, P.steel); }
            px(g, 15, cy, P.steelDD);
          }
        }),
      });
    },
  },

  crates: {
    H: 30, frames: 1, fps: 1, modes: 1,
    build(iso) {
      const side = (w: number, h: number, label: string, c: string) => tex(w, h, (g) => {
        box(g, 0, 0, w, h, c, shade(c, 0.55), shade(c, 1.25), shade(c, 0.75));
        vline(g, 3, 1, h - 2, shade(c, 0.75)); vline(g, w - 4, 1, h - 2, shade(c, 0.75));
        if (label) text(g, label, Math.floor((w - label.length * 4 + 1) / 2), Math.floor((h - 5) / 2), '#c9c2a4');
      });
      const lid = (w: number, c: string) => tex(w, w, (g) => { box(g, 0, 0, w, w, shade(c, 1.15), shade(c, 0.6)); for (let i = 5; i < w - 2; i += 6) hline(g, 1, i, w - 2, shade(c, 0.9)); });
      iso.box(0, 0, 0, 30, 30, 16, P.olive, { left: side(30, 16, 'MRE', P.olive), right: side(30, 16, '', P.olive), top: lid(30, P.olive) });
      iso.box(3, 3, 16, 18, 18, 12, '#55603b', { left: side(18, 12, 'H2O', '#55603b'), right: side(18, 12, '', '#55603b'), top: lid(18, '#55603b') });
      iso.box(21, 22, 16, 8, 7, 6, '#7a2b2a', { top: tex(8, 7, (g) => { rect(g, 0, 0, 8, 7, '#8a3331'); rect(g, 3, 1, 2, 5, P.white); rect(g, 1, 3, 6, 1, P.white); }) });
    },
  },

  coffee: {
    H: 30, frames: 2, fps: 1, modes: 1,
    glow: [{ x: 8, y: 9, z: 24, r: 7, color: P.red, pulse: 0.5 }],
    build(iso, f) {
      iso.box(1, 1, 0, 14, 14, 15, P.woodD, { top: P.wood });
      iso.box(3, 2, 15, 9, 7, 14, '#2f332f', {
        left: tex(9, 14, (g) => {
          rect(g, 0, 0, 9, 14, '#2a2d2a'); hline(g, 0, 0, 9, '#3d413d'); rect(g, 1, 2, 7, 3, '#1b1d1b'); px(g, 6, 3, f ? P.red : P.redD);
          box(g, 2, 7, 5, 6, '#4b3121', P.darker); rect(g, 3, 9, 3, 3, '#2d1b11'); px(g, 3, 8, '#9a8a7a');
        }),
      });
      iso.cyl(4, 12, 15, 1.5, 3, P.white, '#3b2416');
      iso.cyl(12, 12, 15, 1.5, 3, '#b0ab9a', '#3b2416');
    },
  },

  messTable: {
    H: 16, frames: 1, fps: 1, modes: 1,
    build(iso) {
      for (const [x, y] of [[2, 2], [44, 2], [2, 28], [44, 28]]) iso.box(x, y, 0, 2, 2, 13, P.woodD);
      iso.box(1, 1, 13, 46, 30, 2, P.wood, {
        top: tex(46, 30, (g) => {
          rect(g, 0, 0, 46, 30, P.woodL); for (let y = 5; y < 30; y += 6) hline(g, 0, y, 46, P.wood);
          box(g, 0, 0, 46, 30, 'rgba(0,0,0,0)', P.woodD);
          box(g, 4, 3, 10, 8, P.steel, P.steelDD); rect(g, 6, 5, 3, 3, '#7d6a3a'); rect(g, 10, 6, 2, 3, '#4f6a3a');
          box(g, 31, 18, 10, 8, P.steel, P.steelDD); rect(g, 33, 20, 5, 3, '#7d6a3a');
          disc(g, 20, 8, 1, P.white); disc(g, 26, 22, 1, P.white);
          rect(g, 18, 17, 3, 5, P.paper); rect(g, 22, 16, 3, 5, '#d9d2bd'); px(g, 19, 19, P.redD); px(g, 23, 18, P.dark);
        }),
      });
    },
  },

  briefingTable: {
    H: 16, extraTop: 30, frames: 8, fps: 5, modes: 3,
    glow: [{ x: 32, y: 16, z: 18, r: 46, color: '#b89cf0', modes: [1], pulse: 0.8 }, { x: 32, y: 16, z: 18, r: 24, color: '#b89cf0', modes: [0] }, { x: 32, y: 16, z: 18, r: 44, color: P.red, modes: [2], pulse: 2 }],
    build(iso, f, mode) {
      iso.box(10, 7, 0, 44, 18, 11, P.steelDD);                          // pedestal
      iso.box(1, 1, 11, 62, 30, 4, P.steelD, {
        top: tex(62, 30, (g) => {
          rect(g, 0, 0, 62, 30, P.steel); box(g, 0, 0, 62, 30, 'rgba(0,0,0,0)', P.steelDD);
          hline(g, 1, 1, 60, P.steelL);
          teamDisplay(g, 7, 6, 48, 18, f, mode);
          rect(g, 9, 1, 6, 4, P.paper); hline(g, 10, 2, 4, P.steel);      // dossiers
          rect(g, 41, 1, 6, 4, '#d9d2bd'); px(g, 46, 1, P.redD);
          rect(g, 17, 25, 6, 4, P.paper); hline(g, 18, 26, 3, P.steel);
        }),
      });
      iso.cyl(37, 27, 15, 1.5, 3, P.white, '#4b3121');                  // mugs
      iso.cyl(29, 3, 15, 1.5, 3, '#b0ab9a', '#3b2416');
      iso.box(30, 14, 15, 4, 3, 2, P.dark, { bevel: false });            // projector
      if (mode !== 0) { // hologram: the team diagram standing over the table
        const [cr, cg, cb] = mode === 2 ? [255, 90, 95] : [184, 156, 240];
        const A = (a: number) => `rgba(${cr},${cg},${cb},${a})`;
        const bob = f % 4 < 2 ? 0 : 1;
        const holo = tex(24, 14, (g) => {
          rect(g, 0, 0, 24, 14, A(0.18));
          rect(g, 0, 0, 24, 1, A(0.85)); rect(g, 0, 13, 24, 1, A(0.5)); rect(g, 0, 0, 1, 14, A(0.5)); rect(g, 23, 0, 1, 14, A(0.5));
          const lit = (i: number) => (mode === 1 && (f + i) % 4 === 0 ? A(1) : A(0.8));
          rect(g, 10, 2, 4, 3, lit(0));                                  // lead
          for (let i = 0; i < 3; i++) { rect(g, 3 + i * 8, 9, 3, 3, lit(i + 1)); line(g, 12, 5, 4 + i * 8, 9, A(0.55)); }
        });
        iso.left(20, 16, 20 + bob, 24, 14, holo);
        for (let i = 0; i < 3; i++) iso.px(26 + i * 6, 16, 17 + ((f + i) % 3), A(0.7));
      }
    },
  },

  bunk: {
    H: 44, frames: 1, fps: 1, modes: 1,
    build(iso, f) { buildBunk(iso, f); },
  },

  gunRack: {
    H: 46, frames: 1, fps: 1, modes: 1,
    glow: [{ x: 29, y: 10, z: 19, r: 7, color: P.red, pulse: 0.6 }],
    build(iso) {
      const GUN = '#22251f', GUN_D = '#141613', STOCK = '#7a5532';
      // plinth with stencil, uprights, pegboard back
      iso.box(0, 4, 0, 32, 10, 6, P.steelD, { left: tex(32, 6, (g) => { rect(g, 0, 0, 32, 6, P.steelD); hline(g, 0, 0, 32, P.steel); text(g, 'ARMS', 9, 1, P.amberD); for (let x = 1; x < 32; x += 6) px(g, x, 4, P.steelDD); }) });
      iso.box(0, 2, 0, 2, 10, 38, P.steelD);
      iso.box(2, 3, 6, 28, 2, 32, P.steelD, {
        left: tex(28, 32, (g) => {
          rect(g, 0, 0, 28, 32, '#6a7062'); hline(g, 0, 0, 28, P.steelL); hline(g, 0, 31, 28, P.steelD);
          for (let y = 3; y < 31; y += 4) for (let x = 2; x < 28; x += 4) px(g, x, y, P.steelD);
          for (let i = 0; i < 5; i++) rect(g, 3 + i * 5, 7, 3, 1, P.steelDD); // barrel hooks
        }),
      });
      // five rifles, butts in the plinth slots, barrels against the board
      for (let i = 0; i < 5; i++) {
        const x = 4 + i * 5;
        iso.box(x, 8, 6, 3, 3, 6, i === 2 ? P.oliveD : STOCK);
        iso.box(x, 7, 12, 3, 2, 8, GUN, { top: '#3a3e36' });
        iso.box(x + 1, 9, 13, 1, 2, 4, GUN_D);
        iso.box(x, 7, 20, 3, 1, 3, i === 2 ? P.oliveD : '#2d302a');           // handguard
        iso.box(x + 1, 6, 23, 1, 1, 7, GUN_D, { bevel: false });               // barrel
        iso.px(x + 1, 6, 30, P.steelL);
      }
      // locking bar with a padlock
      iso.box(2, 10, 17, 28, 1, 1, P.steelL, { bevel: false });
      iso.box(27, 11, 15, 3, 1, 3, P.amberD, { bevel: false });
      iso.px(28, 12, 17, P.red);
      iso.box(30, 2, 0, 2, 10, 38, P.steelD);
      // top shelf: ammo cans
      iso.box(0, 2, 38, 32, 10, 2, P.steel, { top: P.steelL });
      iso.box(3, 4, 40, 9, 5, 5, P.olive, { left: tex(9, 5, (g) => { rect(g, 0, 0, 9, 5, P.olive); hline(g, 0, 0, 9, P.oliveL); rect(g, 3, 2, 3, 1, P.amber); }) });
      iso.box(13, 4, 40, 9, 5, 5, P.oliveD, { left: tex(9, 5, (g) => { rect(g, 0, 0, 9, 5, P.oliveD); hline(g, 0, 0, 9, P.olive); rect(g, 3, 2, 3, 1, P.amber); }) });
      iso.box(24, 5, 40, 5, 4, 3, '#7a2b2a');
    },
  },

  lockers: {
    H: 44, frames: 1, fps: 1, modes: 1,
    build(iso) {
      iso.box(0, 3, 0, 48, 12, 44, P.steel, {
        top: P.steelL,
        left: tex(48, 44, (g) => {
          for (let i = 0; i < 3; i++) {
            const x = i * 16;
            box(g, x, 0, 16, 44, P.steel, P.steelDD, P.steelL);
            for (let k = 0; k < 3; k++) hline(g, x + 4, 4 + k * 2, 8, P.steelDD);
            text(g, `0${i + 1}`, x + 5, 13, P.steelDD);
            rect(g, x + 12, 22, 1, 5, P.steelDD); px(g, x + 12, 22, P.steelL);
            for (let k = 0; k < 3; k++) hline(g, x + 4, 34 + k * 2, 8, P.steelDD);
            rect(g, x + 1, 40, 14, 3, P.steelD);
          }
        }),
      });
    },
  },

  sandbags: {
    H: 16, frames: 1, fps: 1, modes: 1,
    build(iso) {
      const bag = (x: number, z: number, c: string) => iso.box(x, 3, z, 10, 10, 5, c, { top: tex(10, 10, (g) => { rect(g, 0, 0, 10, 10, shade(c, 1.15)); box(g, 0, 0, 10, 10, shade(c, 1.15), shade(c, 0.7)); hline(g, 2, 5, 6, shade(c, 0.9)); }) });
      bag(1, 0, '#8a7a55'); bag(11, 0, '#7f704e'); bag(21, 0, '#8a7a55');
      bag(6, 5, '#857650'); bag(16, 5, '#8f7f5a');
      bag(11, 10, '#8a7a55');
    },
  },

  generator: {
    H: 30, extraTop: 6, frames: 4, fps: 8, modes: 1,
    glow: [{ x: 12, y: 27, z: 14, r: 9, color: P.amber, pulse: 4 }],
    build(iso, f) {
      const j = f % 2;
      iso.box(0, 3, 0, 32, 26, 3, P.dark);
      iso.box(2, 5, 3 + j, 19, 22, 16, P.olive, {
        left: tex(19, 16, (g) => {
          rect(g, 0, 0, 19, 16, P.olive); hline(g, 0, 0, 19, P.oliveL);
          disc(g, 5, 6, 3, P.paper); ring(g, 5, 6, 3, P.dark); line(g, 5, 6, 5 + (f % 3) - 1, 4, P.redD);
          rect(g, 10, 3, 7, 4, P.darker); rect(g, 11, 4, 2 + f, 2, P.amber);
          for (let i = 0; i < 5; i++) rect(g, i * 4, 13, 2, 3, i % 2 ? P.hazA : P.hazB);
        }),
        top: tex(19, 22, (g) => { rect(g, 0, 0, 19, 22, P.oliveL); for (let y = 3; y < 20; y += 3) hline(g, 2, y, 15, P.olive); box(g, 0, 0, 19, 22, 'rgba(0,0,0,0)', P.oliveD); }),
      });
      iso.box(21, 8, 3 + j, 9, 16, 12, P.steelD, {
        right: tex(16, 12, (g) => { rect(g, 0, 0, 16, 12, P.steelD); disc(g, 8, 6, 4, P.darker); ring(g, 8, 6, 4, P.steel); line(g, 8, 6, 8 + (j ? 3 : -3), 6 + (j ? 2 : -2), P.steelL); }),
      });
      iso.cyl(8, 11, 19 + j, 1.6, 11, P.steelDD);
    },
  },

  barrel: {
    H: 20, frames: 1, fps: 1, modes: 1,
    build(iso) {
      iso.cyl(8, 8, 0, 5, 18, '#6e4428', '#5a3820');
      iso.cyl(8, 8, 4, 5.3, 1, '#4f301c', '#4f301c');
      iso.cyl(8, 8, 13, 5.3, 1, '#4f301c', '#4f301c');
      iso.cyl(8, 8, 18, 3.8, 0, '#4a2c18', '#4a2c18');
      const [X, Y] = iso.pt(11, 11, 9);
      for (const [dx, dy] of [[0, -2], [-1, -1], [1, -1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0]]) iso.set(X + dx - 1, Y + dy, [197, 139, 42, 255]);
    },
  },

  blastDoor: {
    H: 30, frames: 6, fps: 0, modes: 1,
    glow: [{ x: 16, y: 14, z: 30, r: 14, color: P.amber, pulse: 1.5 }],
    build(iso, f) {
      const open = Math.round((f / 5) * 12);
      const haz = (w: number) => tex(Math.max(1, w), 19, (g) => {
        rect(g, 0, 0, w, 19, P.steelD); hline(g, 0, 0, w, P.steelL);
        for (let y = 3; y < 19; y++) for (let x = 0; x < w; x++) if (((x + y) >> 2) % 2 && y > 11) px(g, x, y, P.hazA);
      });
      const post = (x: number) => { iso.box(x, 10, 0, 3, 6, 28, P.steelD); iso.box(x, 11, 28, 3, 3, 2, open ? P.phos : P.amber, { bevel: false }); };
      post(0);
      if (13 - open > 0) {
        iso.box(3, 12, 0, 13 - open, 2, 19, P.steelD, { left: haz(13 - open) });
        iso.box(16 + open, 12, 0, 13 - open, 2, 19, P.steelD, { left: haz(13 - open) });
      }
      post(29);
    },
  },
};

/** A theme's isometric builders (themes/index.ts): new types, or a new look for one of these. */
export function addIsoObjects(defs: Record<string, IsoObjDef>): void { Object.assign(DEFS, defs); }

// ─── bunk & sleepers ────────────────────────────────────────────────────────────
// The lower bed has its pillow at the south end: the upper bed hides the north half of
// it from the camera, so a sleeper there still shows a head and shoulders.
const LOWER_Z = 12, UPPER_Z = 34;

function buildBunk(iso: Iso, f: number, lower?: OpPalette, upper?: OpPalette) {
  const bed = (blanket: string, headSouth: boolean) => tex(30, 46, (g) => {
    rect(g, 0, 0, 30, 46, P.clothD);
    box(g, 2, headSouth ? 35 : 2, 26, 9, P.paper, '#9c9583');
    const by = headSouth ? 0 : 15;
    rect(g, 0, by, 30, 31, blanket); hline(g, 0, headSouth ? by + 30 : by, 30, shade(blanket, 1.25));
    for (let i = 0; i < 4; i++) hline(g, 2, by + 7 + i * 6, 26, shade(blanket, 0.8));
  });
  const post = (x: number, y: number) => iso.box(x, y, 0, 2, 2, 44, P.steelD);
  post(0, 0);
  iso.box(1, 1, 8, 30, 46, 4, P.steelD, { top: bed(P.cloth, true) });
  if (lower) sleeper(iso, lower, LOWER_Z, true, P.cloth, f);
  iso.box(1, 1, 30, 30, 46, 4, P.steelD, { top: bed(P.olive, false) });
  if (upper) sleeper(iso, upper, UPPER_Z, false, P.olive, f);
  post(30, 0); post(0, 46); post(30, 46);
  iso.box(30, 2, 39, 1, 44, 2, P.steel, { bevel: false });
  iso.box(2, 46, 39, 28, 1, 2, P.steel, { bevel: false });
}

/** Face-up sleeper under a blanket: head on the pillow, shoulders, a breathing lump. */
function sleeper(iso: Iso, p: OpPalette, z: number, headSouth: boolean, blanket: string, f: number) {
  const b = [0, 1, 1, 0][f % 4]; // slow breath
  const crownC = p.head === 'beret' || p.head === 'cap' || p.head === 'helmet' ? p.hair : p.gear; // headgear off, except hood / mask
  // head: 6×6 with clipped corners, face up, crown toward the pillow end
  const face = tex(6, 6, (g) => {
    const row = (d: number) => (headSouth ? 5 - d : d); // d = distance from the crown
    for (let d = 0; d < 6; d++) rect(g, 0, row(d), 6, 1, d < 2 ? crownC : p.head === 'hood' ? '#121312' : p.skin);
    g.clearRect(0, row(0), 1, 1); g.clearRect(5, row(0), 1, 1); g.clearRect(0, row(5), 1, 1); g.clearRect(5, row(5), 1, 1);
    if (p.head === 'hood') { px(g, 1, row(3), shade(p.accent, 0.45)); px(g, 4, row(3), shade(p.accent, 0.45)); return; }
    px(g, 1, row(2), p.skinD); px(g, 4, row(2), p.skinD); // ears
    hline(g, 1, row(3), 2, p.skinD); hline(g, 3, row(3), 2, p.skinD); px(g, 3, row(3), p.skin); // closed eyes
    if (p.head === 'mask') rect(g, 1, row(4), 4, 2, '#2f3b3b');
    else px(g, 2, row(5), p.skinD);
  });
  const quilt = shade(blanket, 1.3), fold = shade(blanket, 0.82);
  const lumpTex = (w: number, d: number, sheet: boolean) => tex(w, d, (g) => {
    rect(g, 0, 0, w, d, quilt);
    vline(g, 0, 0, d, fold); vline(g, w - 1, 0, d, fold);
    if (sheet) rect(g, 0, headSouth ? d - 2 : 0, w, 2, P.paper); // turned-down sheet at the chest
    for (let y = 4; y < d - 1; y += 5) hline(g, 2, y, w - 4, fold);
  });
  // y spans (north → south) of each part, mirrored for a head-south sleeper
  const Y = (y0: number, d: number) => (headSouth ? 47 - y0 - d : y0);
  const head = () => iso.box(13, Y(4, 6), z, 6, 6, 4, crownC, { top: face, left: headSouth ? crownC : p.skinD, right: crownC });
  const shoulders = () => iso.box(9, Y(10, 4), z, 14, 4, 4 + b, p.uni, { top: p.uniL });
  const torso = () => iso.box(8, Y(14, 12), z, 16, 12, 5 + b, blanket, { top: lumpTex(16, 12, true) });
  const legs = () => iso.box(10, Y(26, 12), z, 12, 12, 4, blanket, { top: lumpTex(12, 12, false) });
  const feet = () => iso.box(10, Y(38, 4), z, 12, 4, 5, blanket, { top: lumpTex(12, 4, false) });
  // painter's order: far (north) first
  const parts = [head, shoulders, torso, legs, feet];
  for (const part of headSouth ? parts.reverse() : parts) part();
}

/** Bunk sheet with sleepers in it (built on demand, cached by the renderer). */
export function buildBunkSheet(lower?: OpPalette, upper?: OpPalette): IsoSheet {
  return sheet('bunk', OBJECTS.bunk, { H: 44, frames: 4, fps: 0.9, modes: 1, build: (iso, f) => buildBunk(iso, f, lower, upper) });
}

/** Where a sleeper's head is, in flat px from the bunk's origin (for the Zzz). */
export const SLEEP_HEAD = { lower: { x: 16, y: 40, z: LOWER_Z + 4 }, upper: { x: 16, y: 7, z: UPPER_Z + 4 } };

// ─── sheets ─────────────────────────────────────────────────────────────────────
function sheet(type: string, flat: ObjDef, d: IsoObjDef): IsoSheet {
  const w = flat.w * 16, dd = flat.h * 16;
  const probe = new Iso(w, dd, d.H, 2, d.extraTop ?? 0);
  const [c, g] = canvas(probe.W * d.frames, probe.H * d.modes);
  for (let m = 0; m < d.modes; m++) for (let f = 0; f < d.frames; f++) {
    const iso = new Iso(w, dd, d.H, 2, d.extraTop ?? 0);
    d.build(iso, f, m);
    g.putImageData(iso.img, f * probe.W, m * probe.H);
  }
  return { type, img: c, cw: probe.W, ch: probe.H, ax: probe.ox, ay: probe.oy, frames: d.frames, fps: d.fps, modes: d.modes, glow: d.glow ?? [], wall: false, def: flat };
}

/** Wall-mounted decor: the flat sheet is sheared onto the wall's south face. */
function wallSheet(type: string, flat: ObjDef, flatImg: HTMLCanvasElement): IsoSheet {
  const w = flat.w * 16, fh = flat.h * 16 + flat.top;
  const probe = new Iso(w, 0, fh, 1);
  const [c, g] = canvas(probe.W * flat.frames, probe.H * flat.modes);
  for (let m = 0; m < flat.modes; m++) for (let f = 0; f < flat.frames; f++) {
    const [fc, fg] = canvas(w, fh);
    fg.drawImage(flatImg, f * w, m * fh, w, fh, 0, 0, w, fh);
    const iso = new Iso(w, 0, fh, 1);
    iso.left(0, 0, 0, w, fh, fc);
    g.putImageData(iso.img, f * probe.W, m * probe.H);
  }
  const glow = (flat.glow ?? []).map((gl) => ({ x: gl.x, y: 0, z: fh - gl.y, r: gl.r, color: gl.color, modes: gl.modes, pulse: gl.pulse }));
  return { type, img: c, cw: probe.W, ch: probe.H, ax: probe.ox, ay: probe.oy, frames: flat.frames, fps: flat.fps, modes: flat.modes, glow, wall: true, def: flat };
}

export function buildIsoObjects(flatSheets: Record<string, HTMLCanvasElement>): Record<string, IsoSheet> {
  const out: Record<string, IsoSheet> = {};
  for (const [type, flat] of Object.entries(OBJECTS)) {
    if (flat.wall) out[type] = wallSheet(type, flat, flatSheets[type]);
    else if (DEFS[type]) out[type] = sheet(type, flat, DEFS[type]);
  }
  return out;
}

// ─── walls ──────────────────────────────────────────────────────────────────────
export const WALL_TALL = 60, WALL_MID = 20, WALL_LOW = 5;
export type WallVariant = 'plain' | 'bolts' | 'vent' | 'pipe' | 'stripe' | 'light';

function wallFace(h: number, v: WallVariant, seed: number, side: boolean): Tex {
  return tex(16, h, (g) => {
    const base = P.wallFace;
    rect(g, 0, 0, 16, h, base);
    hline(g, 0, 0, 16, P.wallFaceL); hline(g, 0, 1, 16, shade(base, 1.08));
    vline(g, 0, 0, h, P.wallFaceD);
    if (h > 12) {
      hline(g, 0, Math.floor(h / 2), 16, P.wallFaceD);
      rect(g, 0, h - 4, 16, 4, P.wallBase); hline(g, 0, h - 4, 16, shade(P.wallBase, 1.3));
      const r = rng(seed);
      for (let i = 0; i < 5; i++) px(g, Math.floor(r() * 16), h - 5 - Math.floor(r() * 6), P.wallFaceD);
      for (let i = 0; i < 3; i++) px(g, Math.floor(r() * 16), 3 + Math.floor(r() * (h - 10)), shade(base, 1.1));
    }
    if (h < 30) return;
    // tall back walls: continuous conduit near the top, then the variant detail
    rect(g, 0, 7, 16, 2, P.steelD); hline(g, 0, 7, 16, P.steel);
    if (v === 'bolts') for (const [x, y] of [[3, 14], [12, 14], [3, h - 9], [12, h - 9]]) px(g, x, y, P.bolt);
    if (v === 'vent') { box(g, 3, 15, 10, 9, P.wallFaceD, '#23251f'); for (let y = 17; y < 23; y += 2) hline(g, 5, y, 6, '#1a1c17'); }
    if (v === 'pipe') { rect(g, 6, 9, 3, h - 13, P.steelD); vline(g, 6, 9, h - 13, P.steel); rect(g, 5, 9, 5, 2, P.steelDD); rect(g, 5, Math.floor(h / 2) + 3, 5, 2, P.steelDD); }
    if (v === 'stripe') for (let x = 0; x < 16; x++) { px(g, x, h - 7, (x >> 1) % 2 ? P.stripe : P.wallFaceD); px(g, x, h - 6, (x >> 1) % 2 ? P.wallFaceD : P.stripe); }
    if (v === 'light') {
      rect(g, 1, 13, 14, 1, P.steelDD); rect(g, 2, 14, 12, 3, '#fff6d8'); hline(g, 2, 17, 12, '#d9c88f');
      px(g, 1, 15, P.steelD); px(g, 14, 15, P.steelD);
      for (let y = 18; y < Math.min(h - 4, 34); y++) { const a = 0.3 * (1 - (y - 18) / 16); rect(g, 1, y, 14, 1, `rgba(255,236,170,${a.toFixed(3)})`); }
      rect(g, 1, 10, 14, 3, 'rgba(255,236,170,0.16)');
    }
    void side;
  });
}

export interface WallSprite { img: HTMLCanvasElement; ax: number; ay: number }

export function buildWalls(): Record<string, WallSprite> {
  const out: Record<string, WallSprite> = {};
  const variants: WallVariant[] = ['plain', 'bolts', 'vent', 'pipe', 'stripe', 'light'];
  const topTex = tex(16, 16, (g) => { rect(g, 0, 0, 16, 16, '#33362e'); for (let i = 0; i < 6; i++) px(g, (i * 5 + 3) % 16, (i * 7 + 2) % 16, '#3d4037'); });
  for (const h of [WALL_TALL, WALL_MID, WALL_LOW]) {
    for (const v of h === WALL_TALL ? variants : (['plain', 'bolts'] as WallVariant[])) {
      // light fixtures can sit on either visible face: L = south face, R = east face
      for (const face of v === 'light' ? ['L', 'R'] : ['']) {
        const iso = new Iso(16, 16, h, 0);
        iso.box(0, 0, 0, 16, 16, h, P.wallFace, {
          bevel: false, top: topTex,
          left: wallFace(h, face === 'R' ? 'plain' : v, h * 7 + variants.indexOf(v), false),
          right: wallFace(h, face === 'L' ? 'plain' : v === 'pipe' || v === 'vent' ? 'plain' : v, h * 11 + variants.indexOf(v) + 3, true),
        });
        out[`${h}:${v}${face}`] = { img: iso.toCanvas(), ax: iso.ox, ay: iso.oy };
      }
    }
  }
  return out;
}
