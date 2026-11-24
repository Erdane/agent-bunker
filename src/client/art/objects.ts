// Procedural bunker furniture. Each object becomes a sheet:
//   width  = frames × (w·16)          height = modes × (h·16 + top)
//   modes  = 0 normal · 1 active (an operator is working at it) · 2 alert
// `top` = extra pixels drawn above the footprint (2.5D height). A custom PNG for an
// object must follow the same layout (see README).

import { P } from './palette.ts';
import { box, canvas, disc, hline, line, px, rect, ring, rng, text, vline, type G } from './pixel.ts';

export interface Glow { x: number; y: number; r: number; color: string; modes?: number[]; pulse?: number }

export interface ObjDef {
  w: number;
  h: number;
  top: number;
  frames: number;
  fps: number;
  modes: number;          // 1 = static look, 3 = normal/active/alert
  solid: boolean;         // blocks walking on its footprint
  wall?: boolean;         // decoration mounted on a wall row
  glow?: Glow[];
  label?: string;
  draw: (g: G, f: number, mode: number) => void;
}

const S = 16;
const tone = (mode: number, normal: string, alert: string) => (mode === 2 ? alert : normal);

// ─── workstation ────────────────────────────────────────────────────────────────
function desk(g: G, y0: number) {
  box(g, 0, y0 + 2, 32, 10, P.steel, P.steelDD, P.steelL);
  rect(g, 1, y0 + 12, 30, 3, P.steelD);
  rect(g, 2, y0 + 15, 2, 1, P.steelDD); rect(g, 28, y0 + 15, 2, 1, P.steelDD);
}

export function screen(g: G, x: number, y: number, w: number, h: number, f: number, mode: number, seed: number) {
  rect(g, x, y, w, h, mode === 2 ? P.redDD : P.phosDD);
  if (mode === 0) {
    for (let i = 0; i < 2; i++) hline(g, x + 1, y + 2 + i * 2, 4 + i * 3, P.phosD);
    if (f % 2) rect(g, x + 1, y + 6, 2, 1, P.phos);
  } else if (mode === 1) {
    const r = rng(seed);
    const rows = Math.floor((h - 1) / 2);
    for (let i = 0; i < rows; i++) {
      const rr = rng(seed + ((i + f) * 7919));
      const indent = Math.floor(rr() * 3);
      const len = 2 + Math.floor(rr() * (w - 4 - indent));
      const c = rr() < 0.2 ? P.cyan : rr() < 0.3 ? P.amberL : P.phos;
      hline(g, x + 1 + indent, y + 1 + i * 2, len, c);
    }
    r();
  } else {
    if (f % 2 === 0) text(g, 'ERR', x + Math.floor((w - 11) / 2), y + Math.floor((h - 5) / 2), P.red);
    hline(g, x, y + h - 1, w, P.redD);
  }
}

const terminalDesk: ObjDef = {
  w: 2, h: 1, top: 12, frames: 4, fps: 6, modes: 3, solid: true, label: 'TERMINAL',
  glow: [{ x: 16, y: 6, r: 26, color: P.phos, modes: [1] }, { x: 16, y: 6, r: 14, color: P.phos, modes: [0] }, { x: 16, y: 6, r: 24, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    desk(g, 12);
    box(g, 7, 0, 18, 14, P.dark, P.darker);
    screen(g, 9, 2, 14, 9, f, mode, 11);
    rect(g, 14, 14, 4, 1, P.steelDD);
    rect(g, 10, 17, 12, 3, '#262924'); for (let i = 0; i < 5; i++) px(g, 11 + i * 2, 18, '#43473f');
    rect(g, 3, 16, 5, 4, P.paper); hline(g, 4, 17, 3, P.steel); hline(g, 4, 18, 2, P.steel);
    rect(g, 26, 16, 2, 2, P.white); px(g, 28, 16, '#a9a291');
  },
};

// ─── command ────────────────────────────────────────────────────────────────────
const holoTable: ObjDef = {
  w: 4, h: 3, top: 10, frames: 8, fps: 6, modes: 3, solid: true, label: 'HOLO-MAP',
  glow: [{ x: 32, y: 28, r: 44, color: P.cyan, modes: [0, 1], pulse: 0.7 }, { x: 32, y: 28, r: 44, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    const c = tone(mode, P.cyan, P.red), cd = tone(mode, P.cyanD, P.redD), cdd = tone(mode, P.cyanDD, P.redDD);
    rect(g, 8, 48, 48, 9, P.steelD); hline(g, 8, 48, 48, P.steel); rect(g, 8, 56, 48, 1, P.steelDD);
    box(g, 1, 12, 62, 37, P.steelD, P.steelDD, P.steelL);
    rect(g, 4, 15, 56, 31, cdd);
    for (let x = 4; x < 60; x += 7) vline(g, x, 15, 31, mode === 2 ? '#5a1a1c' : '#173f3c');
    for (let y = 15; y < 46; y += 6) hline(g, 4, y, 56, mode === 2 ? '#5a1a1c' : '#173f3c');
    ring(g, 20, 26, 6, cd); ring(g, 20, 26, 3, cd); ring(g, 44, 36, 7, cd); ring(g, 44, 36, 4, cd); ring(g, 44, 36, 1, cd);
    line(g, 6, 40, 18, 33, cd); line(g, 18, 33, 30, 38, cd); line(g, 30, 38, 46, 22, cd); line(g, 46, 22, 58, 24, cd);
    const a = (f / 8) * Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const ak = a - k * 0.22;
      line(g, 32, 30, 32 + Math.cos(ak) * 14, 30 + Math.sin(ak) * 10, k ? cd : c);
    }
    const r = rng(42);
    const n = mode === 1 ? 7 : 4;
    for (let i = 0; i < n; i++) {
      const bx = 6 + Math.floor(r() * 52), by = 17 + Math.floor(r() * 27);
      if ((i + f) % 4 !== 0) { px(g, bx, by, mode === 2 ? P.red : i % 3 ? c : P.amber); }
    }
    // floating projection
    g.globalAlpha = mode === 1 ? 0.85 : 0.55;
    const h = 2 + ((f % 4) > 1 ? 1 : 0);
    for (let i = 0; i < 4; i++) vline(g, 20 + i * 8, 4 + i % 2, 9, cdd);
    ring(g, 32, 6 + h - 2, 5, c); hline(g, 26, 6 + h - 2, 13, cd); vline(g, 32, 1 + h - 2, 11, cd);
    g.globalAlpha = 1;
    hline(g, 1, 12, 62, P.steelL);
  },
};

const radarConsole: ObjDef = {
  w: 2, h: 1, top: 14, frames: 8, fps: 5, modes: 3, solid: true, label: 'RADAR',
  glow: [{ x: 16, y: 10, r: 18, color: P.phos, modes: [0, 1] }, { x: 16, y: 10, r: 20, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    box(g, 0, 8, 32, 22, P.steel, P.steelDD, P.steelL);
    rect(g, 1, 24, 30, 5, P.steelD);
    const c = tone(mode, P.phos, P.red), cd = tone(mode, P.phosD, P.redD);
    disc(g, 16, 11, 9, P.darker);
    disc(g, 16, 11, 8, tone(mode, '#0d1f14', '#1f0b0c'));
    ring(g, 16, 11, 8, cd); ring(g, 16, 11, 5, cd); hline(g, 9, 11, 15, cd); vline(g, 16, 4, 15, cd);
    const a = (f / 8) * Math.PI * 2;
    line(g, 16, 11, 16 + Math.cos(a) * 7, 11 + Math.sin(a) * 7, c);
    line(g, 16, 11, 16 + Math.cos(a - 0.35) * 7, 11 + Math.sin(a - 0.35) * 7, cd);
    if (f % 4 < 2) px(g, 20, 8, P.amberL);
    if (mode === 1 && f % 3 === 0) px(g, 12, 14, c);
    for (let i = 0; i < 5; i++) px(g, 4 + i * 5, 26, (i + f) % 5 === 0 ? P.amber : i % 2 ? P.phosD : '#2a2d29');
    rect(g, 3, 20, 5, 2, '#262924'); rect(g, 24, 20, 5, 2, '#262924');
  },
};

// ─── comms ──────────────────────────────────────────────────────────────────────
const uplinkConsole: ObjDef = {
  w: 3, h: 1, top: 14, frames: 4, fps: 5, modes: 3, solid: true, label: 'UPLINK',
  glow: [{ x: 24, y: 8, r: 28, color: P.amber, modes: [1] }, { x: 24, y: 8, r: 16, color: P.amber, modes: [0] }, { x: 24, y: 8, r: 26, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    box(g, 0, 10, 48, 20, P.steel, P.steelDD, P.steelL);
    rect(g, 1, 25, 46, 4, P.steelD);
    box(g, 2, 0, 21, 13, P.dark, P.darker);
    box(g, 25, 0, 21, 13, P.dark, P.darker);
    const sc = tone(mode, P.phosDD, P.redDD);
    rect(g, 4, 2, 17, 9, sc); rect(g, 27, 2, 17, 9, sc);
    const wc = tone(mode, P.phos, P.red);
    for (let x = 0; x < 17; x++) {
      const amp = mode === 0 ? 0.6 : 3.2;
      const y = 6 + Math.round(Math.sin((x + f * 3) * 0.7) * amp * (mode === 1 ? Math.sin(x * 0.4 + f) * 0.5 + 0.7 : 1));
      px(g, 4 + x, y, wc);
    }
    text(g, mode === 2 ? 'LOST' : 'UPLNK', 28, 3, tone(mode, P.amber, P.red));
    const fill = mode === 1 ? 3 + f * 3 : mode === 2 ? 2 : 6;
    rect(g, 28, 9, 15, 1, '#2a2d29'); rect(g, 28, 9, fill, 1, tone(mode, P.amber, P.red));
    for (let i = 0; i < 4; i++) {
      rect(g, 5 + i * 5, 16, 2, 6, '#262924'); rect(g, 5 + i * 5, 17 + ((i + f) % 3) * 1, 2, 2, P.steelL);
    }
    for (let i = 0; i < 6; i++) px(g, 27 + i * 3, 18, (i + f) % 3 === 0 ? tone(mode, P.phos, P.red) : '#2a2d29');
    rect(g, 27, 21, 16, 2, '#262924');
  },
};

const dish: ObjDef = {
  w: 3, h: 3, top: 12, frames: 4, fps: 3, modes: 3, solid: true, label: 'DISH',
  glow: [{ x: 33, y: 4, r: 10, color: P.red, pulse: 1 }],
  draw(g, f, mode) {
    box(g, 4, 38, 40, 20, P.floorL, P.crack, '#4d5048');
    for (let i = 0; i < 5; i++) px(g, 8 + i * 8, 54, P.hazA);
    rect(g, 20, 28, 8, 14, P.steelD); vline(g, 20, 28, 14, P.steel); rect(g, 17, 40, 14, 3, P.steelDD);
    // dish (tilted ellipse)
    for (let y = -11; y <= 11; y++) {
      const w = Math.round(Math.sqrt(1 - (y / 11.5) ** 2) * 16);
      hline(g, 22 - w, 20 + y, w * 2, y < -6 ? P.steelL : y > 6 ? P.steelD : P.steel);
    }
    for (let y = -6; y <= 6; y++) {
      const w = Math.round(Math.sqrt(1 - (y / 6.5) ** 2) * 9);
      hline(g, 22 - w, 20 + y, w * 2, '#6a7066');
    }
    line(g, 22, 20, 33, 6, P.steelDD); line(g, 12, 12, 33, 6, P.steelDD); line(g, 32, 28, 33, 6, P.steelDD);
    rect(g, 31, 3, 4, 4, P.dark);
    px(g, 33, 2, f % 2 ? P.red : P.redD);
    if (mode === 1) {
      const c = P.amber;
      for (let k = 0; k < 2; k++) {
        const rr = 4 + ((f + k * 2) % 4) * 3;
        for (let a = -1.4; a < 0.2; a += 0.12) px(g, Math.round(35 + Math.cos(a) * rr), Math.round(4 + Math.sin(a) * rr), c);
      }
    }
    if (mode === 2 && f % 2) { px(g, 36, 1, P.amberL); px(g, 38, 3, P.amber); }
  },
};

const radioDesk: ObjDef = {
  w: 2, h: 1, top: 10, frames: 4, fps: 4, modes: 3, solid: true, label: 'RADIO',
  glow: [{ x: 16, y: 6, r: 16, color: P.amber, modes: [0, 1] }, { x: 16, y: 6, r: 18, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    desk(g, 10);
    box(g, 4, 0, 24, 13, P.oliveD, P.dark, P.olive);
    disc(g, 9, 8, 2, P.steelL); px(g, 9, 7, P.dark);
    disc(g, 23, 8, 2, P.steelL); px(g, 24, 8, P.dark);
    rect(g, 12, 3, 8, 4, P.darker);
    const lvl = mode === 1 ? [3, 6, 4, 7][f] : mode === 2 ? (f % 2 ? 8 : 0) : 2;
    rect(g, 12, 4, lvl, 2, mode === 2 ? P.red : lvl > 5 ? P.amberL : P.amber);
    for (let i = 0; i < 3; i++) px(g, 13 + i * 3, 9, (i + f) % 3 ? '#2a2d29' : P.phos);
    rect(g, 3, 15, 7, 3, P.dark); px(g, 3, 14, P.dark); px(g, 9, 14, P.dark);
    line(g, 9, 16, 14, 12, '#2a2c27');
  },
};

// ─── server room ────────────────────────────────────────────────────────────────
const serverRack: ObjDef = {
  w: 1, h: 2, top: 14, frames: 6, fps: 6, modes: 3, solid: true, label: 'RACK',
  glow: [{ x: 8, y: 22, r: 14, color: P.phos, modes: [0, 1] }, { x: 8, y: 22, r: 22, color: P.red, modes: [2], pulse: 3 }],
  draw(g, f, mode) {
    box(g, 0, 0, 16, 46, '#1f2220', P.darker);
    vline(g, 1, 1, 44, P.steelD); vline(g, 14, 1, 44, P.steelD);
    for (let i = 0; i < 8; i++) {
      const y = 2 + i * 5;
      const open = mode === 2 && i === 3;
      rect(g, open ? 3 : 2, y, 12, 4, open ? '#3a1416' : '#2a2e2b');
      hline(g, 2, y, 12, '#343834');
      for (let k = 0; k < 4; k++) {
        const r = rng(i * 31 + k * 7 + Math.floor(f / (k % 2 ? 1 : 2)) * 101);
        const on = r() > (mode === 1 ? 0.25 : 0.45);
        const c = mode === 2 ? (on ? P.red : P.redDD) : on ? (k === 3 ? P.amber : P.phos) : '#18301f';
        px(g, 3 + k * 2, y + 2, c);
      }
      hline(g, 11, y + 1, 2, '#1a1c1a'); hline(g, 11, y + 3, 2, '#1a1c1a');
    }
    rect(g, 1, 42, 14, 3, P.steelDD);
    if (mode === 2 && f % 3 === 0) { px(g, 13, 16, P.amberL); px(g, 14, 15, P.white); }
  },
};

const coolingUnit: ObjDef = {
  w: 2, h: 2, top: 6, frames: 4, fps: 10, modes: 1, solid: true, label: 'COOLING',
  draw(g, f) {
    box(g, 0, 0, 32, 38, P.steel, P.steelDD, P.steelL);
    rect(g, 1, 33, 30, 4, P.steelD);
    for (const cx of [9, 23]) {
      disc(g, cx, 14, 6, P.darker); ring(g, cx, 14, 6, P.steelD);
      for (let k = 0; k < 3; k++) {
        const a = (f / 4) * (Math.PI * 2 / 3) + (k * Math.PI * 2) / 3;
        line(g, cx, 14, cx + Math.cos(a) * 5, 14 + Math.sin(a) * 5, P.steelL);
      }
      px(g, cx, 14, P.steelDD);
    }
    for (let i = 0; i < 5; i++) hline(g, 4, 24 + i * 2, 24, P.steelD);
    text(g, 'COOL', 9, 2, P.cyanD);
  },
};

// ─── supply / mess ──────────────────────────────────────────────────────────────
function crate(g: G, x: number, y: number, w: number, h: number, label: string, c: string = P.olive) {
  box(g, x, y, w, h, c, P.dark, P.oliveL, P.oliveD);
  hline(g, x + 1, y + Math.floor(h / 2), w - 2, P.oliveD);
  vline(g, x + 3, y + 1, h - 2, P.oliveD); vline(g, x + w - 4, y + 1, h - 2, P.oliveD);
  text(g, label, x + Math.floor((w - label.length * 4 + 1) / 2), y + 2, '#c9c2a4');
}
const crates: ObjDef = {
  w: 2, h: 2, top: 10, frames: 1, fps: 1, modes: 1, solid: true, label: 'SUPPLY',
  draw(g) {
    crate(g, 0, 18, 32, 24, 'MRE');
    crate(g, 3, 4, 20, 16, 'H2O', '#55603b');
    rect(g, 24, 10, 7, 8, P.redD); box(g, 24, 10, 7, 8, '#7a2b2a', P.dark); rect(g, 27, 11, 1, 6, P.white); rect(g, 25, 13, 5, 1, P.white);
  },
};

const coffee: ObjDef = {
  w: 1, h: 1, top: 14, frames: 2, fps: 1, modes: 1, solid: true, label: 'COFFEE',
  glow: [{ x: 11, y: 6, r: 6, color: P.red, pulse: 0.5 }],
  draw(g, f) {
    box(g, 0, 16, 16, 13, P.woodD, P.dark, P.wood);
    box(g, 3, 1, 10, 16, '#2a2d2a', P.darker, '#3a3d3a');
    rect(g, 4, 3, 8, 3, '#1e201e');
    px(g, 11, 4, f ? P.red : P.redD);
    box(g, 5, 9, 6, 6, '#4b3121', P.darker); rect(g, 6, 11, 4, 3, '#2d1b11'); px(g, 6, 10, '#8a7a6a');
    rect(g, 1, 20, 3, 3, P.white); rect(g, 12, 21, 3, 3, '#b0ab9a');
  },
};

const messTable: ObjDef = {
  w: 3, h: 2, top: 4, frames: 1, fps: 1, modes: 1, solid: true, label: 'MESS',
  draw(g) {
    box(g, 0, 6, 48, 26, P.wood, P.dark, P.woodL);
    for (let y = 11; y < 31; y += 5) hline(g, 1, y, 46, P.woodD);
    rect(g, 1, 32, 46, 3, P.woodD);
    box(g, 5, 9, 9, 7, P.steel, P.steelDD); rect(g, 7, 11, 3, 2, '#7d6a3a'); rect(g, 10, 12, 2, 2, '#4f6a3a');
    box(g, 32, 20, 9, 7, P.steel, P.steelDD); rect(g, 34, 22, 4, 2, '#7d6a3a');
    rect(g, 20, 14, 2, 2, P.white); rect(g, 26, 24, 2, 2, P.white);
    rect(g, 22, 22, 3, 4, P.paper); rect(g, 25, 21, 3, 4, '#d9d2bd');
  },
};

const bunk: ObjDef = {
  w: 2, h: 3, top: 6, frames: 1, fps: 1, modes: 1, solid: true, label: 'BUNK',
  draw(g) {
    box(g, 0, 2, 32, 52, P.steelD, P.dark);
    rect(g, 2, 4, 28, 48, P.clothD);
    box(g, 4, 6, 24, 8, P.paper, '#9c9583');
    rect(g, 2, 20, 28, 32, P.cloth); hline(g, 2, 20, 28, P.oliveL);
    for (let i = 0; i < 4; i++) hline(g, 4, 26 + i * 6, 24, P.clothD);
    for (const x of [0, 30]) for (const y of [2, 52]) rect(g, x, y, 2, 2, P.steelL);
    rect(g, 0, 54, 32, 2, P.shadow);
  },
};

const lockers: ObjDef = {
  w: 3, h: 1, top: 20, frames: 1, fps: 1, modes: 1, solid: true, label: 'LOCKERS',
  draw(g) {
    for (let i = 0; i < 3; i++) {
      const x = i * 16;
      box(g, x, 0, 16, 34, P.steel, P.steelDD, P.steelL);
      for (let k = 0; k < 3; k++) hline(g, x + 4, 4 + k * 2, 8, P.steelDD);
      text(g, `0${i + 1}`, x + 5, 12, P.steelDD);
      rect(g, x + 12, 18, 1, 4, P.steelDD);
      rect(g, x + 1, 30, 14, 3, P.steelD);
    }
  },
};

const sandbags: ObjDef = {
  w: 2, h: 1, top: 6, frames: 1, fps: 1, modes: 1, solid: true, label: 'SANDBAGS',
  draw(g) {
    const bag = (x: number, y: number) => { box(g, x, y, 11, 7, '#8a7a55', '#4a412c', '#a39270', '#6f6244'); };
    bag(0, 13); bag(10, 13); bag(20, 13); bag(5, 7); bag(16, 7); bag(10, 1);
  },
};

const gunRack: ObjDef = {
  w: 2, h: 1, top: 18, frames: 1, fps: 1, modes: 1, solid: true, label: 'GUN RACK',
  glow: [{ x: 29, y: 17, r: 5, color: P.red, pulse: 0.6 }],
  draw(g) {
    box(g, 0, 0, 32, 30, P.steelD, P.steelDD, P.steel);
    rect(g, 2, 2, 28, 4, P.steel); hline(g, 2, 2, 28, P.steelL);                 // top shelf
    rect(g, 4, 0, 8, 3, P.olive); rect(g, 14, 0, 8, 3, P.oliveD); rect(g, 24, 1, 4, 2, '#7a2b2a');
    rect(g, 2, 6, 28, 18, '#272a25');
    for (let i = 0; i < 5; i++) {
      const x = 4 + i * 5;
      vline(g, x + 1, 7, 6, '#1d201c');                                              // barrel
      rect(g, x, 13, 3, 6, '#30342f'); px(g, x + 1, 17, '#1d201c');                  // receiver + mag
      rect(g, x, 19, 3, 5, i === 2 ? P.oliveD : '#4a3826');                          // stock
    }
    hline(g, 2, 16, 28, P.steelL); rect(g, 27, 16, 3, 3, P.amberD); px(g, 28, 17, P.red);
    rect(g, 0, 24, 32, 6, P.steelD); hline(g, 0, 24, 32, P.steel); text(g, 'ARMS', 9, 25, P.amberD);
    rect(g, 0, 30, 32, 2, P.shadow);
  },
};

const generator: ObjDef = {
  w: 2, h: 2, top: 12, frames: 4, fps: 8, modes: 1, solid: true, label: 'GENERATOR',
  glow: [{ x: 24, y: 18, r: 8, color: P.amber, pulse: 4 }],
  draw(g, f) {
    const j = f % 2;
    box(g, 0, 10 + j, 32, 32 - j, P.olive, P.dark, P.oliveL, P.oliveD);
    for (let i = 0; i < 8; i++) rect(g, 1 + i * 4, 38, 2, 3, i % 2 ? P.hazA : P.hazB);
    disc(g, 9, 21, 4, P.paper); ring(g, 9, 21, 4, P.dark); line(g, 9, 21, 9 + (f % 3) - 1, 18, P.redD);
    rect(g, 18, 16, 10, 5, P.darker); rect(g, 19, 17, 3 + f, 3, P.amber);
    for (let i = 0; i < 4; i++) hline(g, 17, 26 + i * 2, 12, P.oliveD);
    rect(g, 4, 2 + j, 4, 9, P.steelDD); rect(g, 3, 2 + j, 6, 2, P.steelD);
    g.globalAlpha = 0.5; rect(g, 4 + (f % 2), 0, 3, 2, '#9a9a90'); g.globalAlpha = 1;
  },
};

const barrel: ObjDef = {
  w: 1, h: 1, top: 8, frames: 1, fps: 1, modes: 1, solid: true, label: 'BARREL',
  draw(g) {
    rect(g, 2, 2, 12, 20, '#6e4428'); vline(g, 2, 2, 20, '#4f301c'); vline(g, 13, 2, 20, '#4f301c'); vline(g, 4, 3, 18, '#88573a');
    hline(g, 2, 6, 12, '#4f301c'); hline(g, 2, 17, 12, '#4f301c');
    rect(g, 3, 1, 10, 2, '#5a3820'); disc(g, 8, 1, 1, '#3a2414');
    line(g, 8, 8, 5, 14, P.hazA); line(g, 8, 8, 11, 14, P.hazA); hline(g, 5, 14, 7, P.hazA); px(g, 8, 11, P.dark);
    rect(g, 1, 22, 14, 2, P.shadow);
  },
};

// ─── briefing ───────────────────────────────────────────────────────────────────
// Team display: the lead node in the middle, linked to its crew. Active (someone is
// briefing) → orders pulse along the links. Shared with the isometric table top.
const BRIEF = { c: '#b89cf0', d: '#6a55a0', dd: '#231c38', grid: '#30284a' };
export function teamDisplay(g: G, x: number, y: number, w: number, h: number, f: number, mode: number) {
  const c = tone(mode, BRIEF.c, P.red), cd = tone(mode, BRIEF.d, P.redD);
  rect(g, x, y, w, h, tone(mode, BRIEF.dd, P.redDD));
  for (let i = 4; i < w; i += 6) vline(g, x + i, y, h, tone(mode, BRIEF.grid, '#5a1a1c'));
  for (let j = 3; j < h; j += 5) hline(g, x, y + j, w, tone(mode, BRIEF.grid, '#5a1a1c'));
  const cx = x + Math.floor(w / 2), cy = y + Math.floor(h / 2);
  const nodes: [number, number][] = [[x + 6, y + 3], [x + 6, y + h - 4], [x + w - 7, y + 3], [x + w - 7, y + h - 4]];
  nodes.forEach(([nx, ny], i) => {
    line(g, cx, cy, nx, ny, cd);
    if (mode === 1) { // an order travelling out to each crew node
      const k = ((f + i * 2) % 8) / 8;
      px(g, Math.round(cx + (nx - cx) * k), Math.round(cy + (ny - cy) * k), P.white);
    }
    rect(g, nx - 1, ny - 1, 3, 3, mode === 1 && (f + i) % 4 === 0 ? P.white : c);
  });
  ring(g, cx, cy, 3, c); px(g, cx, cy, mode === 1 && f % 2 ? P.white : c);
}

const briefingTable: ObjDef = {
  w: 4, h: 2, top: 12, frames: 8, fps: 5, modes: 3, solid: true, label: 'BRIEFING',
  glow: [{ x: 32, y: 26, r: 34, color: BRIEF.c, modes: [1], pulse: 0.8 }, { x: 32, y: 26, r: 18, color: BRIEF.c, modes: [0] }, { x: 32, y: 26, r: 30, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    rect(g, 6, 40, 52, 3, P.steelDD);                                   // pedestal shadow
    box(g, 0, 12, 64, 28, P.steelD, P.steelDD, P.steelL);                // table top
    rect(g, 1, 38, 62, 2, P.steelDD);
    teamDisplay(g, 8, 17, 48, 17, f, mode);
    // dossiers and mugs at the seats
    rect(g, 10, 13, 6, 3, P.paper); hline(g, 11, 14, 4, P.steel);
    rect(g, 42, 13, 6, 3, '#d9d2bd'); px(g, 47, 13, P.redD);
    rect(g, 18, 35, 6, 3, P.paper); hline(g, 19, 36, 3, P.steel);
    rect(g, 36, 35, 2, 2, P.white); rect(g, 28, 13, 2, 2, '#b0ab9a');
    // projector + hologram over the table
    rect(g, 30, 24, 4, 2, P.dark);
    if (mode !== 0) {
      const c = tone(mode, BRIEF.c, P.red);
      g.globalAlpha = 0.6;
      const bob = f % 4 < 2 ? 0 : 1;
      vline(g, 32, 6 + bob, 18, c);
      ring(g, 32, 5 + bob, 4, c); hline(g, 27, 5 + bob, 11, c);
      g.globalAlpha = 1;
    }
  },
};

// ─── walls ──────────────────────────────────────────────────────────────────────
const tacticalBoard: ObjDef = {
  w: 6, h: 1, top: 0, frames: 4, fps: 1.5, modes: 1, solid: false, wall: true, label: 'BOARD',
  draw(g, f) {
    box(g, 2, 3, 92, 12, '#22322a', P.darker);
    const r = rng(7);
    for (let i = 0; i < 6; i++) line(g, 4 + i * 15, 6 + Math.floor(r() * 6), 18 + i * 15, 6 + Math.floor(r() * 6), P.phosD);
    text(g, 'SECTOR 7', 6, 5, P.phos);
    for (let i = 0; i < 5; i++) px(g, 40 + i * 11, 6 + ((i * 5) % 7), (i + f) % 4 ? P.red : P.amberL);
    rect(g, 82, 5, 9, 7, P.paper); hline(g, 83, 7, 6, P.steel); hline(g, 83, 9, 4, P.steel);
  },
};

const wallScreen: ObjDef = {
  w: 2, h: 1, top: 0, frames: 4, fps: 2, modes: 3, solid: false, wall: true, label: 'STATUS',
  glow: [{ x: 16, y: 9, r: 12, color: P.phos, modes: [0, 1] }, { x: 16, y: 9, r: 14, color: P.red, modes: [2], pulse: 2 }],
  draw(g, f, mode) {
    box(g, 3, 4, 26, 11, P.dark, P.darker);
    rect(g, 5, 6, 22, 7, mode === 2 ? P.redDD : P.phosDD);
    for (let i = 0; i < 6; i++) {
      const hgt = 1 + ((i * 3 + f * (mode ? 2 : 1)) % 6);
      rect(g, 6 + i * 3, 12 - hgt, 2, hgt, mode === 2 ? P.red : i === 4 ? P.amber : P.phos);
    }
  },
};

const blastDoor: ObjDef = {
  w: 2, h: 1, top: 10, frames: 6, fps: 0, modes: 1, solid: false, label: 'BLAST DOOR',
  glow: [{ x: 16, y: 3, r: 10, color: P.amber, pulse: 1.5 }],
  draw(g, f) {
    rect(g, 0, 0, 32, 26, P.steelDD);
    const open = Math.round((f / 5) * 13);
    const panel = (x: number, w: number) => {
      if (w <= 0) return;
      rect(g, x, 3, w, 22, P.steelD);
      for (let y = 5; y < 23; y += 4) for (let k = 0; k < w; k += 4) { px(g, x + k, y, P.hazA); px(g, x + k + 1, y + 1, P.hazA); }
      vline(g, x, 3, 22, P.steel);
    };
    rect(g, 3, 3, 26, 22, P.void);
    panel(3, 13 - open);
    panel(16 + open, 13 - open);
    rect(g, 0, 0, 32, 3, P.steel); hline(g, 0, 0, 32, P.steelL);
    px(g, 15, 1, open ? P.phos : P.amber); px(g, 16, 1, open ? P.phos : P.amber);
  },
};

export const OBJECTS: Record<string, ObjDef> = {
  terminalDesk, holoTable, radarConsole, uplinkConsole, dish, radioDesk, serverRack, coolingUnit,
  crates, coffee, messTable, bunk, lockers, sandbags, gunRack, generator, barrel, tacticalBoard, wallScreen, blastDoor,
  briefingTable,
};

export function buildObjectSheet(def: ObjDef): HTMLCanvasElement {
  const fw = def.w * S, fh = def.h * S + def.top;
  const [c, g] = canvas(fw * def.frames, fh * def.modes);
  for (let m = 0; m < def.modes; m++) {
    for (let f = 0; f < def.frames; f++) {
      g.save();
      g.translate(f * fw, m * fh);
      g.beginPath(); g.rect(0, 0, fw, fh); g.clip();
      def.draw(g, f, m);
      g.restore();
    }
  }
  return c;
}
