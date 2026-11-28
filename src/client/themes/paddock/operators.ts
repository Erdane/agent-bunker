// Paddock theme: the operator sheets.
// Contract: same sheet geometry as iso/iso-operator.ts (ICELL_W × ICELL_H cells, rows = isoRow(pose, view),
// IPOSES frame counts, anchor IANCHOR, head height IHEAD), because iso-render.ts reads it with those constants.
//
// The crew of the Scuderia Argos, painted pixel by pixel (no image). Three roles, read from the kit (kits.ts):
//   mechanic  (head 'helmet')  one-piece race suit, gloves, full-face helmet (visor down at work and on the move)
//   engineer  (head 'cap')     short-sleeved team polo, trousers, cap, headset with a boom mic
//   crew      (other heads)    long-sleeved team shirt, bare head with a headset
// Every kit wears the same marks: the diagonal "peacock sweep" across the chest with its gold piping, and the
// peacock-eye badge (small on the chest, big on the back), so the eight kits read as one team.
//
// Poses (same rig mechanics as the bunker painter): sit = aluminium bar stool, type = mesh office chair,
// scan = a tablet (looked at, then turned to show), transmit = hand on the headset, diagnose = wheel gun
// (mechanics) or torque wrench (the others) on the car, coffee = a paper cup (a mechanic takes the helmet off
// and holds it under the arm), lean = arms and ankles crossed.
//
// Body map (front view, standing, b = 0), as in the bunker painter:
//   head 2–17 · torso 19–29 · waist 30 · legs 31–40 · shoes 41–44
//   torso x 9–22 · arms 3 px at x 6–8 (far) and 23–25 (near) · legs x 10–14 and 16–20

import { POSE_LIST, outline, type Pose } from '../../art/operator.ts';
import type { OpPalette } from '../../art/palette.ts';
import { canvas, hline, line, px, rect, vline, type G } from '../../art/pixel.ts';
import { ICELL_H, ICELL_W, IFRAMES, IPOSES, IVIEWS, type IView } from '../../iso/iso-operator.ts';
import { shade } from '../../iso/isokit.ts';
import { PD } from './palette.ts';

// ─── fixed colours (all from palette.ts) ───────────────────────────────────────
const INK = PD.ink;
const OUTLINE = [11, 17, 33, 240]; // navy-black contour, cleaner than the bunker's olive-black
const VISOR = PD.navyD, VISOR_SKY = PD.skyD, VISOR_GLINT = PD.skyL;
const HS = PD.carbon, HS_L = PD.carbonL;              // headset cups, boom
const BAND = PD.steel, BAND_L = PD.steelL;            // headset band
const GLOVE = PD.carbon, GLOVE_L = PD.carbonL;
const TROUSER = PD.navy, TROUSER_L = PD.navyL;
const BELT = PD.carbonD, BUCKLE = PD.steelL;
const ALU = PD.steel, ALU_L = PD.steelL, ALU_D = PD.steelD;
const MESH = PD.carbon, MESH_L = PD.carbonL;
const TAB = PD.carbon, TAB_L = PD.carbonL;
const GUN = PD.gold, GUN_L = PD.goldL, GUN_D = PD.goldD;
const HOSE = PD.carbonL;

// ─── the look of a kit ───────────────────────────────────────────────────────────
type Role = 'mech' | 'eng' | 'crew';
type Hair = 'short' | 'tail' | 'curly';
interface Look {
  role: Role; hair: Hair;
  body: string; bodyD: string; bodyL: string;        // main garment
  trim: string; trimD: string; trimL: string;        // helmet / cap / collar / sweep
  stripe: string;                                    // piping
  legs: string; legsD: string;                       // lit leg, far leg
  shoe: string; shoeL: string; sole: string;
  fore: string; foreD: string;                       // forearms: sleeve or skin
  short: boolean; gloves: boolean;
}

const lum = (c: string) => {
  const n = parseInt(c.slice(1, 7), 16);
  return (((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255;
};

function look(p: OpPalette): Look {
  const role: Role = p.head === 'helmet' ? 'mech' : p.head === 'cap' ? 'eng' : 'crew';
  const suit = role === 'mech';
  return {
    role,
    hair: p.head === 'hood' ? 'tail' : p.head === 'mask' ? 'curly' : 'short',
    body: p.uni, bodyD: p.uniD, bodyL: p.uniL,
    trim: p.gear, trimD: p.gearD, trimL: p.gearL, stripe: p.accent,
    legs: suit ? p.uni : TROUSER_L, legsD: suit ? p.uniD : TROUSER,
    shoe: p.boot, shoeL: shade(p.boot, lum(p.boot) > 0.6 ? 1.2 : 1.45), sole: lum(p.boot) < 0.5 ? PD.white : PD.carbonL,
    fore: role === 'eng' ? p.skin : p.uni, foreD: role === 'eng' ? p.skinD : p.uniD,
    short: role === 'eng', gloves: suit,
  };
}

// ─── rig ────────────────────────────────────────────────────────────────────────
type AK = 'swing' | 'fwd' | 'fwdUp' | 'point' | 'ear' | 'cup' | 'cupUp' | 'cross' | 'hip' | 'helmet' | 'none';
interface ArmPose { k: AK; s?: number }
interface Leg { f: number; lift: number }
type Prop = 'none' | 'tablet' | 'show' | 'gun' | 'wrench';
interface R {
  b: number; hx: number; hy: number; lean: number;
  blink: boolean; talk: boolean; down: boolean;      // face
  visor: boolean; off: boolean;                      // mechanic: visor down, helmet off
  seat: 'none' | 'chair' | 'stool';
  legs: 'stand' | 'cross';
  la: Leg; lb: Leg;                                  // la = screen-left leg, lb = screen-right leg
  armL: ArmPose; armR: ArmPose;
  prop: Prop; pf: number;
}

const STRIDE = [3, 2, 0, -2, -3, -2, 0, 2];
const LIFT = [0, 0, 0, 0, 0, 1, 2, 1];
const at = <T>(list: T[], f: number): T => list[f % list.length];
const SEAT_B = 5; // seated: the hips drop onto the seat

function rig(pose: Pose, f: number, L: Look): R {
  const r: R = {
    b: 0, hx: 0, hy: 0, lean: 0, blink: false, talk: false, down: false, visor: false, off: false,
    seat: 'none', legs: 'stand', la: { f: 0, lift: 0 }, lb: { f: 0, lift: 0 },
    armL: { k: 'swing', s: 0 }, armR: { k: 'swing', s: 0 }, prop: 'none', pf: f,
  };
  const fwd: ArmPose = { k: 'fwd' }, fwdUp: ArmPose = { k: 'fwdUp' }, swing: ArmPose = { k: 'swing', s: 0 };
  switch (pose) {
    case 'idle': // breathe, glance aside, blink, shift the hand
      r.b = at([0, 0, 1, 1, 1, 0, 0, 0], f); r.hx = at([0, 0, 0, 0, 1, 1, 0, 0], f); r.blink = f === 7;
      r.armR = { k: 'swing', s: at([0, 0, 0, 0, 0, 0, 1, 0], f) };
      break;
    case 'walk': // contact · down · passing · up, twice; arms counter-swing
      r.la = { f: STRIDE[f], lift: LIFT[f] };
      r.lb = { f: STRIDE[(f + 4) % 8], lift: LIFT[(f + 4) % 8] };
      r.b = at([0, 1, 0, -1, 0, 1, 0, -1], f);
      r.armL = { k: 'swing', s: -STRIDE[f] };
      r.armR = { k: 'swing', s: STRIDE[f] };
      r.visor = true;
      break;
    case 'sit': // on a bar stool: chat, a hand on the table now and then
      r.seat = 'stool'; r.b = SEAT_B + at([0, 0, 1, 1, 0, 0], f); r.hx = at([0, 0, 0, 1, 1, 0], f); r.blink = f === 5;
      r.armR = f === 2 || f === 3 ? fwd : swing; r.talk = f === 2;
      break;
    case 'type': // office chair: hands alternate, a nod, a short lean toward the screen
      r.seat = 'chair'; r.b = SEAT_B;
      r.armL = f % 2 === 0 ? fwdUp : fwd; r.armR = f % 2 === 0 ? fwd : fwdUp;
      r.hy = at([0, 0, 0, 1, 1, 0, 0, 0], f); r.lean = at([0, 0, 0, 0, 0, 0, 1, 1], f); r.blink = f === 2;
      break;
    case 'scan': // read the tablet, then turn it round to show the screen
      r.prop = f === 3 || f === 4 ? 'show' : 'tablet';
      r.down = r.prop === 'tablet'; r.hy = r.down ? 1 : 0;
      r.hx = at([0, 0, 0, 1, 1, 0, 0, 0], f); r.b = at([0, 0, 1, 0, 0, 0, 1, 0], f); r.blink = f === 6;
      r.armL = { k: 'none' }; r.armR = { k: 'none' };
      break;
    case 'transmit': // a hand pressed on the headset, the other one explains
      r.armL = { k: 'ear' };
      r.armR = at([fwd, { k: 'point' }, { k: 'point' }, fwd, swing, swing, fwd, { k: 'point' }], f);
      r.talk = at([1, 0, 1, 1, 0, 0, 1, 0], f) === 1;
      r.hy = at([0, 0, 1, 1, 0, 0, 0, 0], f); r.blink = f === 6;
      break;
    case 'diagnose': // on the car, in a lunge: wheel gun for the mechanics, torque wrench for the others
      r.la = { f: -2, lift: 0 }; r.lb = { f: 2, lift: 0 };
      r.armL = { k: 'none' }; r.armR = { k: 'none' };
      if (L.role === 'mech') {
        r.prop = 'gun'; r.visor = true;
        r.b = 2 + at([0, 1, 0, 1, 0, 0, -1, 0], f);
      } else {
        r.prop = 'wrench'; r.down = true;
        r.b = 1 + at([0, 0, 1, 1, 1, 0, 0, 0], f); r.blink = f === 7;
      }
      break;
    case 'coffee': // hold, raise, sip, lower, glance aside
      r.armR = { k: at(['cup', 'cup', 'cupUp', 'cupUp', 'cupUp', 'cup', 'cup', 'cup'] as AK[], f) };
      r.hy = at([0, 0, 0, -1, -1, 0, 0, 0], f); r.hx = at([0, 0, 0, 0, 0, 0, 1, 1], f); r.blink = f === 1;
      r.b = at([0, 1, 0, 0, 0, 0, 1, 0], f);
      if (L.role === 'mech') { r.off = true; r.armL = { k: 'helmet' }; }
      break;
    case 'lean':
      r.legs = 'cross'; r.armL = { k: 'cross' }; r.armR = { k: 'cross' };
      r.hx = at([0, 0, 1, 1, 0, 0], f); r.b = at([0, 0, 0, 1, 1, 0], f); r.blink = f === 5;
      break;
  }
  return r;
}

// ─── small pieces ───────────────────────────────────────────────────────────────
/** Thick Bresenham stroke (limbs and tools at an angle). */
function stroke(g: G, x0: number, y0: number, x1: number, y1: number, w: number, c: string) {
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    rect(g, x0, y0, w, w, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** Peacock eye, 3×3 (chest badge). */
function badge(g: G, x: number, y: number, body: string) {
  const core = body === PD.teal ? PD.navy : PD.teal;
  px(g, x + 1, y, PD.gold); px(g, x, y + 1, PD.gold); px(g, x + 2, y + 1, PD.gold); px(g, x + 1, y + 2, PD.gold);
  px(g, x + 1, y + 1, core);
}

/** Peacock eye, 5×7 (back of the shirt): a gold drop, teal ring, navy heart. */
function badgeBig(g: G, x: number, y: number, body: string) {
  const ring = body === PD.teal ? PD.white : PD.teal;
  const rows = ['..G..', '.GTG.', 'GTTTG', 'GTNTG', 'GTNTG', '.GTG.', '..G..'];
  rows.forEach((row, j) => {
    for (let i = 0; i < 5; i++) {
      const ch = row[i];
      if (ch !== '.') px(g, x + i, y + j, ch === 'G' ? PD.gold : ch === 'T' ? ring : PD.navy);
    }
  });
  px(g, x + 1, y + 2, PD.goldL);
}

/** Paper cup with a lid and a gold sleeve, 4×6. */
function paperCup(g: G, x: number, y: number) {
  hline(g, x, y, 4, PD.navy); px(g, x + 1, y, PD.navyL);
  rect(g, x, y + 1, 4, 4, PD.white); vline(g, x + 3, y + 1, 4, PD.whiteD);
  rect(g, x, y + 2, 4, 2, PD.gold); vline(g, x + 3, y + 2, 2, PD.goldD);
  hline(g, x, y + 5, 3, PD.whiteD);
}

/** A small full-face helmet carried by hand, visor toward the viewer when `toward`. 7×7. */
function miniHelmet(g: G, p: OpPalette, x: number, y: number, toward: boolean) {
  hline(g, x + 1, y, 5, p.gear); rect(g, x, y + 1, 7, 5, p.gear); hline(g, x + 1, y + 6, 5, p.gearD);
  hline(g, x + 2, y, 2, p.gearL); px(g, x + 1, y + 1, PD.white);
  hline(g, x, y + 2, 7, p.accent);
  const vx = toward ? x + 3 : x;
  rect(g, vx, y + 3, 4, 2, VISOR); hline(g, vx, y + 3, 4, VISOR_SKY);
  px(g, x + (toward ? 0 : 6), y + 5, p.gearD);
}

/** Telemetry on a tablet screen: navy glass, a teal trace, a gold trace, a red marker. */
function screen(g: G, x: number, y: number, w: number, h: number) {
  rect(g, x, y, w, h, PD.navy);
  for (let i = 0; i < w; i++) {
    const t = Math.round((h - 2) * (0.5 + 0.5 * Math.sin(i * 1.3)));
    px(g, x + i, y + t, PD.tealL);
    if (i < w - 1) px(g, x + i, y + h - 1 - ((i * 2) % 3 === 0 ? 1 : 0), PD.gold);
  }
  px(g, x + w - 1, y, PD.red);
}

// ─── heads ──────────────────────────────────────────────────────────────────────
interface Face { blink: boolean; talk: boolean; down: boolean }

function faceFront(g: G, p: OpPalette, x: number, y: number, e: Face) {
  const sk = p.skin, skD = p.skinD;
  rect(g, x + 12, y + 3, 10, 11, sk);                                   // head x 12–21
  rect(g, x + 14, y + 14, 7, 1, sk); hline(g, x + 15, y + 15, 5, skD);  // jaw, under the chin
  hline(g, x + 15, y + 6, 6, shade(sk, 1.12));                           // forehead light
  rect(g, x + 13, y + 11, 1, 3, skD);                                    // jaw line
  vline(g, x + 22, y + 9, 2, sk); px(g, x + 21, y + 11, skD);            // nose
  const brow = shade(p.hair, 0.85);
  hline(g, x + 15, y + 7, 2, brow); hline(g, x + 19, y + 7, 2, brow);
  if (e.blink) { hline(g, x + 15, y + 9, 2, skD); hline(g, x + 19, y + 9, 2, skD); }
  else if (e.down) { hline(g, x + 15, y + 8, 2, skD); hline(g, x + 19, y + 8, 2, skD); px(g, x + 16, y + 9, INK); px(g, x + 20, y + 9, INK); }
  else {
    px(g, x + 16, y + 8, INK); px(g, x + 16, y + 9, INK); px(g, x + 15, y + 9, PD.white);
    px(g, x + 20, y + 8, INK); px(g, x + 20, y + 9, INK);
  }
  if (e.talk) { rect(g, x + 18, y + 12, 2, 2, shade(sk, 0.42)); px(g, x + 20, y + 12, shade(sk, 0.7)); }
  else hline(g, x + 18, y + 12, 3, shade(sk, 0.66));
}

function hairFront(g: G, p: OpPalette, style: Hair, x: number, y: number) {
  const h = p.hair, hL = shade(h, 1.4), hD = shade(h, 0.75);
  if (style === 'curly') {
    rect(g, x + 10, y + 1, 12, 5, h); hline(g, x + 12, y, 8, h); rect(g, x + 9, y + 3, 4, 9, h);
    for (const [cx, cy] of [[11, 1], [14, 0], [17, 0], [20, 1], [10, 4], [9, 7], [10, 10]]) px(g, x + cx, y + cy, hL);
    px(g, x + 21, y + 6, h); px(g, x + 13, y + 6, h);
    return;
  }
  hline(g, x + 12, y + 1, 7, h);
  rect(g, x + 10, y + 2, 11, 4, h);                     // top
  rect(g, x + 10, y + 6, 3, 7, h);                      // back of the head
  hline(g, x + 11, y + 13, 2, hD);
  px(g, x + 13, y + 6, h); px(g, x + 13, y + 7, hD);    // sideburn
  px(g, x + 20, y + 6, h); px(g, x + 21, y + 5, h);     // fringe
  hline(g, x + 12, y + 2, 5, hL); px(g, x + 11, y + 3, hL);
  if (style === 'tail') {
    rect(g, x + 8, y + 3, 2, 3, h); px(g, x + 9, y + 4, PD.gold);   // tie
    rect(g, x + 7, y + 6, 3, 4, h); rect(g, x + 7, y + 10, 2, 2, hD); px(g, x + 8, y + 12, hD);
    px(g, x + 8, y + 6, hL);
  }
}

function capFront(g: G, p: OpPalette, x: number, y: number) {
  const c = p.gear, cL = p.gearL, cD = p.gearD;
  rect(g, x + 10, y + 5, 3, 5, p.hair);                 // hair under the cap at the back
  hline(g, x + 12, y, 7, c);
  rect(g, x + 10, y + 1, 11, 5, c);                     // crown x 10–20, y 1–5
  hline(g, x + 12, y + 1, 5, cL); px(g, x + 11, y + 2, cL);
  rect(g, x + 10, y + 3, 2, 3, cD);                     // back panel in shade
  rect(g, x + 17, y + 2, 2, 2, p.accent);               // team badge
  hline(g, x + 17, y + 5, 7, cD); hline(g, x + 18, y + 6, 5, shade(cD, 0.75)); // brim
  hline(g, x + 15, y + 6, 3, p.skinD);                  // brim shadow on the forehead
}

function headsetFront(g: G, p: OpPalette, x: number, y: number, cap: boolean) {
  const t = cap ? -1 : 0;
  const band: [number, number][] = [[12, 6], [12, 5], [12, 4], [12, 3], [13, 2], [14, 1], [15, 0], [16, 0], [17, 0], [18, 1], [19, 2]];
  for (const [bx, by] of band) px(g, x + bx, y + by + t, BAND);
  px(g, x + 15, y + t, BAND_L); px(g, x + 16, y + t, BAND_L);
  rect(g, x + 11, y + 7, 3, 5, HS); vline(g, x + 11, y + 8, 3, HS_L);       // ear cup
  px(g, x + 12, y + 9, p.accent);
  px(g, x + 14, y + 11, HS); hline(g, x + 15, y + 12, 2, HS); px(g, x + 17, y + 12, HS_L); // boom mic
}

function helmetFront(g: G, p: OpPalette, x: number, y: number, e: Face, visor: boolean) {
  const S = p.gear, SL = p.gearL, SD = p.gearD, A = p.accent;
  hline(g, x + 12, y, 8, S);
  hline(g, x + 10, y + 1, 12, S);
  rect(g, x + 9, y + 2, 14, 10, S);
  rect(g, x + 10, y + 12, 12, 2, S);
  hline(g, x + 11, y + 14, 10, SD);
  rect(g, x + 9, y + 6, 2, 6, SD); hline(g, x + 10, y + 13, 11, SD); px(g, x + 10, y + 12, SD); // volume
  hline(g, x + 13, y, 4, SL); hline(g, x + 11, y + 1, 6, SL); px(g, x + 10, y + 2, SL);
  px(g, x + 11, y + 2, PD.white); px(g, x + 12, y + 2, PD.white);                              // glint
  hline(g, x + 9, y + 4, 14, A);                                                                // brow stripe
  px(g, x + 17, y + 1, A); hline(g, x + 15, y, 2, A);                                           // crown stripe
  if (visor) {
    rect(g, x + 15, y + 5, 8, 4, VISOR);
    hline(g, x + 15, y + 5, 8, VISOR_SKY);
    px(g, x + 19, y + 6, VISOR_GLINT); px(g, x + 20, y + 6, VISOR_SKY); px(g, x + 18, y + 7, PD.navy);
  } else {
    const sk = p.skin;
    rect(g, x + 15, y + 5, 8, 4, sk);
    hline(g, x + 15, y + 5, 8, p.skinD);
    if (e.blink) { hline(g, x + 16, y + 7, 2, p.skinD); hline(g, x + 20, y + 7, 2, p.skinD); }
    else { px(g, x + 17, y + 6, INK); px(g, x + 17, y + 7, INK); px(g, x + 16, y + 7, PD.white); px(g, x + 21, y + 6, INK); px(g, x + 21, y + 7, INK); }
    px(g, x + 22, y + 8, p.skinD);
    rect(g, x + 14, y + 2, 9, 2, VISOR); hline(g, x + 15, y + 2, 7, VISOR_SKY); px(g, x + 19, y + 2, VISOR_GLINT); // visor up
  }
  px(g, x + 14, y + 6, SD); px(g, x + 14, y + 7, SL);                                           // visor pivot
  hline(g, x + 19, y + 11, 2, SD);                                                              // chin vent
}

function headFront(g: G, L: Look, p: OpPalette, y: number, x: number, r: R) {
  const e: Face = { blink: r.blink, talk: r.talk, down: r.down };
  if (L.role === 'mech' && !r.off) { helmetFront(g, p, x, y, e, r.visor); return; }
  faceFront(g, p, x, y, e);
  if (L.role === 'eng') capFront(g, p, x, y);
  else hairFront(g, p, L.role === 'mech' ? 'short' : L.hair, x, y);
  if (L.role !== 'mech') headsetFront(g, p, x, y, L.role === 'eng');
}

function helmetBack(g: G, p: OpPalette, x: number, y: number, visor: boolean) {
  const S = p.gear, SL = p.gearL, SD = p.gearD, A = p.accent;
  hline(g, x + 11, y, 9, S);
  hline(g, x + 10, y + 1, 12, S);
  rect(g, x + 9, y + 2, 14, 10, S);
  rect(g, x + 10, y + 12, 12, 2, S);
  hline(g, x + 11, y + 14, 10, SD);
  rect(g, x + 20, y + 6, 3, 6, SD); hline(g, x + 11, y + 13, 11, SD);
  hline(g, x + 12, y + 1, 5, SL); px(g, x + 11, y + 2, PD.white); px(g, x + 12, y + 2, SL);
  hline(g, x + 9, y + 4, 14, A);
  rect(g, x + 15, y, 2, 4, A);                                                    // crown stripe
  if (visor) { rect(g, x + 9, y + 5, 1, 4, VISOR); px(g, x + 9, y + 5, VISOR_SKY); }
  else { rect(g, x + 9, y + 2, 2, 2, VISOR); px(g, x + 10, y + 2, VISOR_SKY); }
}

function headBack(g: G, L: Look, p: OpPalette, y: number, x: number, r: R) {
  if (L.role === 'mech' && !r.off) { helmetBack(g, p, x, y, r.visor); return; }
  const h = p.hair, hD = shade(h, 0.72), hL = shade(h, 1.35);
  const style: Hair = L.role === 'mech' ? 'short' : L.hair;
  rect(g, x + 14, y + 13, 4, 3, p.skinD);                                         // nape
  px(g, x + 9, y + 9, p.skinD); px(g, x + 9, y + 10, p.skinD);                    // ear
  hline(g, x + 11, y + 1, 9, h);
  rect(g, x + 10, y + 2, 11, 12, h);
  rect(g, x + 18, y + 5, 3, 9, hD); rect(g, x + 12, y + 11, 8, 3, hD);             // shade
  hline(g, x + 12, y + 2, 5, hL); px(g, x + 13, y + 3, hL);
  if (style === 'curly') {
    rect(g, x + 9, y + 1, 13, 12, h); hline(g, x + 11, y, 9, h);
    for (const [cx, cy] of [[11, 1], [14, 0], [17, 1], [10, 5], [20, 4], [12, 8], [18, 9], [15, 5]]) px(g, x + cx, y + cy, hL);
  } else for (const [sx, sy] of [[13, 7], [15, 8], [17, 6], [14, 10], [16, 11], [19, 9]]) px(g, x + sx, y + sy, hD);
  if (style === 'tail') {
    rect(g, x + 14, y + 4, 3, 2, PD.gold);                                        // tie
    rect(g, x + 14, y + 6, 3, 7, h); rect(g, x + 14, y + 13, 2, 3, hD); px(g, x + 15, y + 7, hL);
  }
  if (L.role === 'eng') {                                                         // cap, strap at the back
    hline(g, x + 12, y, 7, p.gear);
    rect(g, x + 10, y + 1, 11, 5, p.gear);
    hline(g, x + 12, y + 1, 5, p.gearL); rect(g, x + 18, y + 3, 3, 3, p.gearD);
    rect(g, x + 14, y + 5, 3, 1, h); px(g, x + 15, y + 4, ALU_L);
  }
  if (L.role === 'mech') return;
  const t = L.role === 'eng' ? -1 : 0;                                            // headset band and both cups
  vline(g, x + 9, y + 3 + t, 4 - t, BAND); px(g, x + 10, y + 2 + t, BAND); px(g, x + 11, y + 1 + t, BAND);
  hline(g, x + 12, y + t, 7, BAND); hline(g, x + 13, y + t, 4, BAND_L);
  px(g, x + 19, y + 1 + t, BAND); px(g, x + 20, y + 2 + t, BAND); vline(g, x + 21, y + 3 + t, 4 - t, BAND);
  rect(g, x + 8, y + 7, 2, 5, HS);
  rect(g, x + 20, y + 7, 3, 5, HS); vline(g, x + 22, y + 8, 3, HS_L); px(g, x + 21, y + 9, p.accent);
}

// ─── arms ───────────────────────────────────────────────────────────────────────
/** Painting kit for one arm. side: +1 = screen right (x 23–25), −1 = screen left (x 6–8). */
function armKit(g: G, L: Look, p: OpPalette, side: 1 | -1, back: boolean) {
  const lit = side > 0 !== back;
  const c = lit ? L.body : L.bodyD, cD = shade(c, 0.8);
  const fc = lit ? L.fore : L.foreD;
  return {
    c, cD, fc,
    /** Upper arm hanging from (ux, uy), h rows: sleeve (a short sleeve stops after 4 rows). */
    upper(ux: number, uy: number, h: number) {
      const s = L.short ? Math.min(h, 4) : h;
      rect(g, ux, uy, 3, s, c);
      if (L.short) { hline(g, ux, uy + s - 1, 3, cD); if (h > s) rect(g, ux, uy + s, 3, h - s, fc); }
    },
    fore(fx: number, fy: number, w: number, h: number) { rect(g, fx, fy, w, h, fc); },
    hand(hx: number, hy: number, w = 3, h = 2) {
      if (L.gloves) {
        hline(g, hx, hy - 1, w, L.stripe);
        rect(g, hx, hy, w, h, GLOVE); px(g, hx + (side > 0 ? w - 1 : 0), hy, GLOVE_L);
      } else {
        rect(g, hx, hy, w, h, lit ? p.skin : p.skinD);
        px(g, hx + (side > 0 ? 0 : w - 1), hy + h - 1, shade(p.skin, 0.75));
      }
    },
  };
}

function arm(g: G, L: Look, p: OpPalette, a: ArmPose, side: 1 | -1, b: number, back: boolean) {
  const x = side > 0 ? 23 : 6, sh = 19 + b;
  const K = armKit(g, L, p, side, back);
  const fx = back ? -1 : 1;
  const k = a.k;
  switch (k) {
    case 'swing': {
      // two-segment arm: the elbow follows at half the swing, the hand at full reach
      const s = a.s ?? 0;
      const e = Math.trunc(s / 2) * fx;
      const h = e + (Math.abs(s) >= 2 ? Math.sign(s) * fx : 0);
      const rise = Math.abs(s) >= 3 ? 1 : 0;
      K.upper(x, sh, 6);
      vline(g, side > 0 ? x + 2 : x, sh + 1, L.short ? 2 : 5, K.cD);
      K.fore(x + e, sh + 6, 3, 5 - rise);
      K.hand(x + h, sh + 11 - rise);
      break;
    }
    case 'fwd': case 'fwdUp': {
      const up = k === 'fwdUp' ? 1 : 0;
      K.upper(x, sh, 5);
      if (back) K.fore(x - side, sh + 4 - up, 3, 3);
      else if (side > 0) { K.fore(x + 1, sh + 5 - up, 5, 3); K.hand(x + 6, sh + 5 - up, 2, 3); }
      else { K.fore(x + 2, sh + 5 - up, 7, 3); K.hand(x + 9, sh + 5 - up, 3, 3); }
      break;
    }
    case 'point': // forearm up and forward, index out
      K.upper(x, sh, 5);
      if (back) K.fore(x - side, sh + 3, 3, 3);
      else { K.fore(x + 1, sh + 3, 3, 3); K.fore(x + 3, sh + 2, 2, 2); K.hand(x + 4, sh + 1, 2, 2); px(g, x + 6, sh + 1, L.gloves ? GLOVE : p.skin); }
      break;
    case 'cup':
      K.upper(x, sh, 5);
      if (!back) {
        K.fore(x - side * 3, sh + 5, 4, 2);
        paperCup(g, side > 0 ? x - 7 : x + 6, sh + 1);
        K.hand(side > 0 ? x - 4 : x + 3, sh + 4);
      } else K.fore(x - side, sh + 4, 3, 3);
      break;
    case 'cupUp':
      rect(g, x, sh - 2, 3, 5, K.c);
      if (!back) { K.fore(x - side * 2, sh - 6, 3, 5); paperCup(g, 19, sh - 11); K.hand(x - side * 2, sh - 7); }
      else K.fore(x - side, sh - 5, 3, 4);
      break;
    case 'cross':
      K.upper(x, sh, 5);
      if (!back && side > 0) {
        rect(g, 10, sh + 5, 13, 3, L.foreD); hline(g, 10, sh + 5, 13, L.fore);   // folded forearms
        K.hand(9, sh + 5, 2, 2); K.hand(21, sh + 6, 2, 2);
      }
      break;
    case 'hip':
      rect(g, x, sh, 3, 2, K.c); K.upper(x + side, sh + 1, 5); K.fore(x, sh + 6, 3, 2); K.hand(x - side, sh + 8);
      break;
    case 'helmet': // the mechanic's helmet, tucked under this arm
      miniHelmet(g, p, side > 0 ? x + 1 : x - 4, sh + 5, !back);
      K.upper(x, sh, 6); K.fore(x - side, sh + 6, 3, 3); K.hand(x - side * 2, sh + 9);
      break;
    case 'ear': case 'none':
      break; // 'ear' is painted over the head (armEar); 'none' by the prop
  }
  const raised = k === 'ear' || k === 'cupUp' || k === 'none';
  if (!raised) hline(g, x, sh, 3, back ? K.c : L.bodyL); // shoulder light
}

/** The far hand pressed on the headset cup (or the helmet's ear), painted over the head. */
function armEar(g: G, L: Look, p: OpPalette, b: number, back: boolean, hx: number) {
  const K = armKit(g, L, p, -1, back), sh = 19 + b;
  rect(g, 6, sh - 3, 3, 4, K.c);                         // upper arm, elbow out
  K.fore(7, sh - 7, 3, 5);
  if (L.short) hline(g, 6, sh - 3, 3, K.cD);
  K.hand(back ? 8 + hx : 9 + hx, sh - 9, 3, 3);
}

// ─── props held in both hands ─────────────────────────────────────────────────────
function propFront(g: G, L: Look, p: OpPalette, r: R) {
  const sh = 19 + r.b, f = r.pf;
  const near = armKit(g, L, p, 1, false), far = armKit(g, L, p, -1, false);
  switch (r.prop) {
    case 'tablet': { // screen toward the face: we see its back
      far.fore(10, sh + 7, 7, 2);
      rect(g, 16, sh + 4, 8, 6, TAB); hline(g, 16, sh + 4, 8, ALU_L); vline(g, 23, sh + 5, 5, TAB_L);
      px(g, 19, sh + 6, PD.gold); px(g, 20, sh + 6, PD.gold);
      far.hand(15, sh + 6);
      near.upper(23, sh, 5); near.fore(22, sh + 5, 3, 3); near.hand(22, sh + 8);
      hline(g, 23, sh, 3, L.bodyL);
      break;
    }
    case 'show': { // turned round, held out: telemetry for whoever is in front
      near.upper(23, sh, 5); hline(g, 23, sh, 3, L.bodyL);
      far.fore(11, sh + 4, 8, 2);
      rect(g, 21, sh, 9, 7, TAB); hline(g, 21, sh, 9, TAB_L);
      screen(g, 22, sh + 1, 7, 5);
      near.fore(24, sh + 5, 3, 3); near.hand(25, sh + 7);
      far.hand(19, sh + 3, 2, 2); px(g, 21, sh + 3, L.gloves ? GLOVE : p.skin);
      break;
    }
    case 'gun': { // wheel gun on the hub: it rattles, then pulls back for the next nut
      const gx = f < 5 ? f % 2 : f === 7 ? -1 : -2, gy = sh + 7;
      near.upper(23, sh, 5); hline(g, 23, sh, 3, L.bodyL);
      near.fore(22 + Math.min(0, gx), sh + 5, 3, 3);
      rect(g, 21 + gx, gy, 7, 3, GUN); hline(g, 21 + gx, gy, 7, GUN_L); hline(g, 21 + gx, gy + 2, 7, GUN_D);
      rect(g, 28 + gx, gy + 1, 2, 2, ALU_L); px(g, 29 + gx, gy + 2, ALU_D);                    // socket
      rect(g, 22 + gx, gy + 3, 2, 3, PD.carbon);                                                // grip
      hline(g, 24 + gx, gy - 1, 3, PD.carbon);                                                  // top handle
      if (f < 5 && f % 2 === 0) px(g, 30, gy + 3, PD.white);                                     // the nut spins
      near.hand(21 + gx, gy + 3); far.hand(24 + gx, gy - 2);
      break;
    }
    case 'wrench': { // torque wrench on a nut: pull, pull, return
      const G = at([[21, 3], [22, 5], [23, 7], [23, 8], [23, 7], [22, 5], [21, 3], [21, 3]], f);
      const gxp = G[0], gyp = sh + G[1], nx = 28, ny = sh + 14;
      stroke(g, gxp + 1, gyp + 1, nx, ny, 1, ALU_L); line(g, gxp + 2, gyp + 1, nx + 1, ny, ALU);
      rect(g, nx, ny, 2, 2, ALU_D); px(g, nx, ny, ALU);
      near.upper(23, sh, 4); hline(g, 23, sh, 3, L.bodyL);
      stroke(g, 23, sh + 4, gxp, gyp - 1, 2, near.fc);
      rect(g, gxp - 1, gyp, 3, 2, PD.teal);                                                     // grip
      near.hand(gxp, gyp - 1);
      far.fore(12, sh + 8, 6, 2); far.hand(17, sh + 9, 2, 2);                                   // braced on the knee
      break;
    }
  }
}

function propBack(g: G, L: Look, p: OpPalette, r: R) {
  const sh = 19 + r.b, f = r.pf;
  switch (r.prop) {
    case 'tablet': // held up in front: from behind, the screen shows over the shoulder
      rect(g, 1, sh - 1, 9, 7, TAB); hline(g, 1, sh - 1, 9, TAB_L);
      screen(g, 2, sh, 7, 5);
      break;
    case 'show': // turned toward someone ahead: we see its back
      rect(g, 1, sh - 3, 9, 7, TAB); hline(g, 1, sh - 3, 9, ALU_L); px(g, 5, sh, PD.gold); px(g, 6, sh, PD.gold);
      break;
    case 'gun': {
      const gx = f < 5 ? f % 2 : f === 7 ? -1 : -2, gy = sh + 7;
      rect(g, 3 - gx, gy, 7, 3, GUN); hline(g, 3 - gx, gy, 7, GUN_L); hline(g, 3 - gx, gy + 2, 7, GUN_D);
      rect(g, 1 - Math.min(gx, 0), gy + 1, 2, 2, ALU_L);
      break;
    }
    case 'wrench': {
      const G = at([[8, 3], [7, 5], [6, 7], [6, 8], [6, 7], [7, 5], [8, 3], [8, 3]], f);
      stroke(g, G[0], sh + G[1], 2, sh + 13, 1, ALU_L);
      rect(g, 1, sh + 13, 2, 2, ALU_D);
      rect(g, G[0] - 1, sh + G[1] - 1, 3, 2, PD.teal);
      break;
    }
  }
}

/** Back view: the arms reaching forward to the prop, before the torso hides them. */
function propArmsBack(g: G, L: Look, p: OpPalette, r: R) {
  const sh = 19 + r.b;
  const left = armKit(g, L, p, -1, true), right = armKit(g, L, p, 1, true);
  switch (r.prop) {
    case 'tablet': left.upper(6, sh, 4); left.fore(5, sh + 3, 3, 3); left.hand(4, sh + 5); break;
    case 'show': left.upper(6, sh, 4); left.fore(5, sh + 1, 3, 3); left.hand(4, sh + 2); break;
    case 'gun': left.upper(6, sh, 5); left.fore(7, sh + 5, 3, 3); left.hand(8, sh + 7); break;
    case 'wrench': left.upper(6, sh, 5); left.fore(6, sh + 4, 3, 3); left.hand(7, sh + 2); break;
  }
  right.upper(23, sh, 5); right.fore(22, sh + 4, 3, 3);
  hline(g, 6, sh, 3, left.c); hline(g, 23, sh, 3, right.c);
}

function hose(g: G, x0: number, y0: number, x1: number) {
  line(g, x0, y0, x1, 43, HOSE); line(g, x0 + 1, y0, x1 + 1, 43, PD.carbon);
  hline(g, x1, 44, 4, HOSE); px(g, x1 + 4, 43, HOSE);
}

// ─── legs ───────────────────────────────────────────────────────────────────────
function shoe(g: G, L: Look, bx: number, foot: number, fx: number, w = 6) {
  rect(g, bx, foot, w, 3, L.shoe);
  hline(g, bx, foot, w, L.shoeL);
  hline(g, bx, foot + 3, w, L.sole);
  px(g, bx + (fx > 0 ? w - 1 : 0), foot + 1, L.shoeL);
}

function legs(g: G, L: Look, r: R, back: boolean) {
  const top = 31 + Math.min(r.b, 0);
  const fx = back ? -1 : 1;
  const suit = L.role === 'mech';
  if (r.legs === 'cross') { // ankles crossed: the near leg over the far one
    rect(g, 10, top, 5, 10, L.legsD);
    rect(g, 15, top, 5, 5, L.legs); rect(g, 13, top + 5, 5, 5, L.legs); vline(g, 17, top + 5, 5, shade(L.legs, 0.82));
    if (suit) { vline(g, 19, top, 5, L.stripe); vline(g, 17, top + 5, 5, L.stripe); }
    shoe(g, L, 8, 41, -1); shoe(g, L, 13, 41, 1);
    return;
  }
  // A leg stepping "forward" moves along the facing diagonal: sideways AND toward/away
  // from the camera, so the foot also drops (front view) or rises (back view).
  const leg = (x: number, l: Leg, near: boolean) => {
    const c = near ? L.legs : L.legsD;
    const dx = l.f * fx;
    const depth = Math.round(l.f / 2) * (back ? -1 : 1);
    const foot = 41 + depth - l.lift;
    const knee = top + 5;
    const tx = x + Math.round(dx / 2), sx = x + dx, h = Math.max(1, foot - knee);
    rect(g, tx, top, 5, knee - top, c);
    rect(g, sx, knee, 5, h, c);
    vline(g, sx + (back ? 0 : 4), knee, h, shade(c, 0.8));
    if (suit) { const o = x > 12 ? 4 : 0; vline(g, tx + o, top, knee - top, L.stripe); vline(g, sx + o, knee, h, L.stripe); }
    else hline(g, sx, foot - 1, 5, shade(c, 0.8)); // trouser hem
    shoe(g, L, sx + (fx > 0 ? 0 : -1), foot, fx);
  };
  const aDepth = r.la.f * (back ? -1 : 1), bDepth = r.lb.f * (back ? -1 : 1);
  if (aDepth <= bDepth) { leg(10, r.la, false); leg(16, r.lb, true); }
  else { leg(16, r.lb, false); leg(10, r.la, true); }
}

function legsSeatedFront(g: G, L: Look) {
  rect(g, 12, 35, 11, 4, L.legsD); hline(g, 12, 35, 11, L.legs); hline(g, 13, 36, 9, L.legs); // thighs toward the desk
  rect(g, 21, 35, 3, 4, L.legs);                                                                // knees
  rect(g, 20, 39, 4, 2, L.legsD);                                                               // shins
  if (L.role === 'mech') hline(g, 12, 38, 10, L.stripe);
  shoe(g, L, 20, 41, 1, 7);
}

// ─── torso ──────────────────────────────────────────────────────────────────────
function torsoFront(g: G, L: Look, p: OpPalette, y: number) {
  rect(g, 9, y, 14, 11, L.body);
  rect(g, 9, y, 2, 11, L.bodyD);                         // far side in shadow
  hline(g, 11, y, 11, L.bodyL);                          // shoulders in the light
  // the peacock sweep: from the near shoulder down to the far hip, gold piping underneath
  for (let i = 0; i < 10; i++) {
    const sx = 20 - i;
    rect(g, sx, y + i, 3, 1, i === 0 ? L.trimL : L.trim);
    px(g, sx - 1, y + i, L.stripe);
  }
  rect(g, 9, y + 8, 2, 2, shade(L.trim, 0.8));
  badge(g, 12, y + 2, L.body);
  switch (L.role) {
    case 'mech': // stand-up collar, zip, elastic waist
      rect(g, 13, y - 1, 6, 1, L.trim); px(g, 16, y - 1, L.stripe);
      hline(g, 9, y + 10, 14, L.bodyD); px(g, 16, y + 10, L.stripe);
      break;
    case 'eng': // polo: neck, collar points, placket, belt
      rect(g, 14, y - 2, 4, 2, p.skin); px(g, 14, y - 1, p.skinD);
      rect(g, 12, y - 1, 3, 2, L.trim); rect(g, 17, y - 1, 3, 2, L.trim); px(g, 14, y, L.trim); px(g, 17, y, L.trimD);
      vline(g, 16, y, 3, L.bodyD); px(g, 16, y + 1, L.bodyL);
      rect(g, 9, y + 10, 14, 1, BELT); rect(g, 15, y + 10, 2, 1, BUCKLE);
      break;
    case 'crew': // shirt: neck, pointed collar, buttons, belt
      rect(g, 14, y - 2, 4, 2, p.skin); px(g, 14, y - 1, p.skinD);
      px(g, 13, y - 1, L.trim); rect(g, 13, y, 2, 1, L.trim); px(g, 18, y - 1, L.trim); rect(g, 17, y, 2, 1, L.trim);
      vline(g, 16, y + 1, 9, L.bodyD); px(g, 16, y + 4, L.bodyL); px(g, 16, y + 7, L.bodyL);
      rect(g, 9, y + 10, 14, 1, BELT); rect(g, 15, y + 10, 2, 1, BUCKLE);
      break;
  }
}

function torsoBack(g: G, L: Look, p: OpPalette, y: number) {
  rect(g, 9, y, 14, 11, L.body);
  rect(g, 21, y, 2, 11, L.bodyD);
  rect(g, 9, y, 14, 2, L.trim); hline(g, 9, y, 14, L.trimL); hline(g, 9, y + 2, 14, L.stripe); // shoulder yoke
  badgeBig(g, 13, y + 3, L.body);
  if (L.role === 'mech') { rect(g, 13, y - 1, 6, 1, L.trim); hline(g, 9, y + 10, 14, L.bodyD); }
  else {
    rect(g, 14, y - 2, 4, 1, p.skinD);
    rect(g, 12, y - 1, 8, 1, L.trim);
    rect(g, 9, y + 10, 14, 1, BELT);
  }
}

// ─── seats ──────────────────────────────────────────────────────────────────────
function mesh(g: G, x: number, y: number, w: number, h: number) {
  rect(g, x, y, w, h, MESH);
  for (let j = 0; j < h; j++) for (let i = (j % 2); i < w; i += 2) px(g, x + i, y + j, MESH_L);
}

/** Front view: the office chair behind the operator (mesh back, aluminium five-star base). */
function chairBehind(g: G) {
  hline(g, 7, 20, 9, ALU_L); rect(g, 6, 21, 11, 14, ALU); vline(g, 6, 21, 14, ALU_D);
  mesh(g, 7, 22, 9, 12);
  rect(g, 8, 35, 13, 2, MESH); hline(g, 8, 35, 13, MESH_L);
  rect(g, 13, 37, 2, 4, ALU_L); vline(g, 14, 37, 4, ALU);
  line(g, 14, 41, 7, 42, ALU); line(g, 14, 41, 21, 42, ALU); line(g, 14, 42, 10, 44, ALU_L); line(g, 14, 42, 19, 44, ALU_L);
  px(g, 7, 43, MESH); px(g, 21, 43, MESH); px(g, 10, 45, MESH); px(g, 19, 45, MESH);
}

/** Back view: the chair's back-rest between us and the operator. */
function chairFront(g: G) {
  hline(g, 10, 25, 12, ALU_L); rect(g, 9, 26, 14, 12, ALU); vline(g, 22, 26, 12, ALU_D);
  mesh(g, 10, 27, 12, 10);
  hline(g, 10, 32, 12, ALU);                                   // lumbar bar
  rect(g, 9, 38, 14, 1, MESH);
  rect(g, 15, 39, 2, 3, ALU_L);
  line(g, 16, 42, 9, 43, ALU); line(g, 16, 42, 23, 43, ALU); line(g, 16, 42, 12, 44, ALU_L); line(g, 16, 42, 20, 44, ALU_L);
  px(g, 9, 44, MESH); px(g, 23, 44, MESH); px(g, 12, 45, MESH); px(g, 20, 45, MESH);
}

/** Aluminium bar stool: round seat, post, foot ring, base. `cx` = post column. */
function stool(g: G, cx: number) {
  rect(g, cx - 5, 35, 12, 2, ALU_L); hline(g, cx - 5, 37, 12, ALU_D);
  rect(g, cx, 38, 2, 6, ALU); vline(g, cx, 38, 6, ALU_L);
  hline(g, cx - 3, 40, 8, ALU); px(g, cx - 4, 41, ALU); px(g, cx + 5, 41, ALU); hline(g, cx - 3, 42, 8, ALU_D);
  hline(g, cx - 3, 44, 8, ALU_D); hline(g, cx - 2, 45, 6, ALU_D);
}

// ─── public ─────────────────────────────────────────────────────────────────────
export function drawPaddockOperator(g: G, ox: number, oy: number, p: OpPalette, pose: Pose, view: IView, f: number) {
  const L = look(p);
  const r = rig(pose, f, L);
  const back = view === 'back';
  const fx = back ? -1 : 1;
  const headY = 3 + r.b + r.hy;
  const hx = Math.max(-1, Math.min(1, r.hx));
  const ty = 19 + r.b;
  g.save();
  g.translate(ox, oy);
  if (!back) {
    if (r.seat === 'chair') chairBehind(g);
    if (r.seat === 'stool') stool(g, 14);
    if (r.seat !== 'none') legsSeatedFront(g, L); else legs(g, L, r, false);
    if (r.prop === 'gun') hose(g, 23, 19 + r.b + 13, 25);
    g.translate(r.lean * fx, 0);
    arm(g, L, p, r.armL, -1, r.b, false);
    torsoFront(g, L, p, ty);
    headFront(g, L, p, headY, hx, r);
    if (r.armL.k === 'ear') armEar(g, L, p, r.b, false, hx);
    propFront(g, L, p, r);
    arm(g, L, p, r.armR, 1, r.b, false);
  } else {
    if (r.seat === 'stool') { stool(g, 15); rect(g, 10, 34, 12, 3, L.legsD); hline(g, 10, 36, 12, shade(L.legsD, 0.8)); }
    else if (r.seat === 'none') legs(g, L, r, true);
    g.save();
    g.translate(r.lean * fx, 0);
    propBack(g, L, p, r);
    if (r.prop !== 'none') propArmsBack(g, L, p, r);
    else { arm(g, L, p, r.armL, -1, r.b, true); arm(g, L, p, r.armR, 1, r.b, true); }
    torsoBack(g, L, p, ty);
    headBack(g, L, p, headY, Math.max(-1, Math.min(1, -r.hx)), r);
    if (r.armL.k === 'ear') armEar(g, L, p, r.b, true, -hx);
    if (r.prop === 'gun') hose(g, 21, ty + 9, 23);
    g.restore();
    if (r.seat === 'chair') chairFront(g);
  }
  g.restore();
}

export function buildPaddockOperatorSheet(p: OpPalette): HTMLCanvasElement {
  const rows = POSE_LIST.length * IVIEWS.length;
  const [c, g] = canvas(ICELL_W * IFRAMES, ICELL_H * rows);
  POSE_LIST.forEach((pose, pi) => {
    IVIEWS.forEach((view, vi) => {
      for (let f = 0; f < IPOSES[pose].frames; f++) drawPaddockOperator(g, f * ICELL_W, (pi * 2 + vi) * ICELL_H, p, pose, view, f);
    });
  });
  outline(g, c.width, c.height, ICELL_W, ICELL_H, OUTLINE);
  return c;
}
