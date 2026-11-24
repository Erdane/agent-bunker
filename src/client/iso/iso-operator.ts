// Isometric operator sheets: 3/4 views, 32×48 cells, anchor = feet (16, 45).
//   rows    = POSES × ['front', 'back']     (front faces down-right, back faces up-left)
//   columns = animation frames (up to 8)
// The engine mirrors a view to get the two other diagonals.
//
// Animation is authored here as a small rig per pose and frame (body bob, head turn,
// blink, lean, per-leg stride and lift, per-arm swing), then baked into the sheet.
// Walk frames are distance-driven by the engine, so feet do not slide.
//
// Body map (front view, standing, b = 0):
//   head 2–16 · neck 17–18 · torso 19–29 · belt 30 · legs 31–40 · boots 41–44
//   torso x 9–22 · arms 3 px at x 6–8 (far) and 23–25 (near) · legs x 10–14 and 16–20

import { POSE_LIST, outline, type Arm, type Pose } from '../art/operator.ts';
import type { OpPalette } from '../art/palette.ts';
import { canvas, hline, px, rect, vline, type G } from '../art/pixel.ts';
import { shade } from './isokit.ts';

export const ICELL_W = 32;
export const ICELL_H = 48;
export const IANCHOR: [number, number] = [16, 45];
/** Height of a standing operator's head top above the feet (markers, bubbles). */
export const IHEAD = 44;
export const IVIEWS = ['front', 'back'] as const;
export type IView = (typeof IVIEWS)[number];
export const IFRAMES = 8;

/** Frames and speed per pose. `walk` has fps 0: the engine picks its frame from distance walked. */
export const IPOSES: Record<Pose, { frames: number; fps: number }> = {
  idle: { frames: 8, fps: 2.4 },
  walk: { frames: 8, fps: 0 },
  sit: { frames: 6, fps: 1.6 },
  type: { frames: 8, fps: 11 },
  scan: { frames: 8, fps: 2.2 },
  transmit: { frames: 8, fps: 5 },
  diagnose: { frames: 8, fps: 9 },
  coffee: { frames: 8, fps: 1.3 },
  lean: { frames: 6, fps: 1.4 },
  sleep: { frames: 1, fps: 1 }, // drawn by the bunk (see buildBunkSheet)
};
/** Flat pixels walked per walk frame (8 frames = two steps). */
export const WALK_PX_PER_FRAME = 2.6;

const INK = '#1b1d17';
const CHAIR = '#2b2e29';
const CHAIR_L = '#3d423b';
const CHAIR_D = '#1d1f1b';
const CUP = '#d8d3c4';
const METAL = '#a89f7a';
const RADIO = '#232521';

// ─── rig ────────────────────────────────────────────────────────────────────────
interface ArmPose { k: Arm | 'swing'; s?: number; ph?: number }
interface Leg { f: number; lift: number }
interface IRig {
  b: number; hx: number; hy: number; lean: number;
  blink: boolean; seated: boolean; led: boolean;
  legs: 'stand' | 'walk' | 'cross';
  la: Leg; lb: Leg;           // la = screen-left leg, lb = screen-right leg
  armL: ArmPose; armR: ArmPose;
}

const STRIDE = [3, 2, 0, -2, -3, -2, 0, 2];
const LIFT = [0, 0, 0, 0, 0, 1, 2, 1];
const at = <T>(list: T[], f: number): T => list[f % list.length];
const SEAT_B = 5; // seated: the hips drop onto the chair

function irig(pose: Pose, f: number): IRig {
  const r: IRig = {
    b: 0, hx: 0, hy: 0, lean: 0, blink: false, seated: false, led: f % 2 === 0, legs: 'stand',
    la: { f: 0, lift: 0 }, lb: { f: 0, lift: 0 }, armL: { k: 'swing', s: 0 }, armR: { k: 'swing', s: 0 },
  };
  const fwd: ArmPose = { k: 'forward' }, fwdUp: ArmPose = { k: 'forwardUp' };
  switch (pose) {
    case 'idle': // breathe, glance aside, blink, shift the hand
      r.b = at([0, 0, 1, 1, 1, 0, 0, 0], f); r.hx = at([0, 0, 0, 0, 1, 1, 0, 0], f); r.blink = f === 7;
      r.armR = { k: 'swing', s: at([0, 0, 0, 0, 0, 0, 1, 0], f) };
      break;
    case 'walk': { // contact · down · passing · up, twice; arms counter-swing
      r.legs = 'walk';
      r.la = { f: STRIDE[f], lift: LIFT[f] };
      r.lb = { f: STRIDE[(f + 4) % 8], lift: LIFT[(f + 4) % 8] };
      r.b = at([0, 1, 0, -1, 0, 1, 0, -1], f);
      r.armL = { k: 'swing', s: -STRIDE[f] };
      r.armR = { k: 'swing', s: STRIDE[f] };
      break;
    }
    case 'sit':
      r.seated = true; r.b = SEAT_B + at([0, 0, 1, 1, 0, 0], f); r.hx = at([0, 0, 0, 1, 1, 0], f); r.blink = f === 5;
      break;
    case 'type': // hands alternate, a nod, a short lean toward the screen
      r.seated = true; r.b = SEAT_B; r.led = true;
      r.armL = f % 2 === 0 ? fwdUp : fwd; r.armR = f % 2 === 0 ? fwd : fwdUp;
      r.hy = at([0, 0, 0, 1, 1, 0, 0, 0], f); r.lean = at([0, 0, 0, 0, 0, 0, 1, 1], f); r.blink = f === 2;
      break;
    case 'scan': // look left, look right, point at the map
      r.hx = at([0, -1, -1, 0, 0, 1, 1, 0], f); r.b = at([0, 0, 0, 0, 1, 1, 0, 0], f); r.blink = f === 7;
      r.armL = fwd; r.armR = f === 3 || f === 4 ? fwdUp : fwd;
      break;
    case 'transmit': // hand on the headset, other hand on the console
      r.armL = { k: 'ear' }; r.armR = f % 2 ? fwdUp : fwd;
      r.hy = at([0, 0, 1, 1, 0, 0, 0, 0], f); r.led = f % 4 < 2; r.blink = f === 6;
      break;
    case 'diagnose': // wave in an arc, hop, shake the head
      r.armR = { k: 'wave', ph: at([0, 1, 2, 1, 0, 1, 2, 1], f) };
      r.armL = { k: at(['hip', 'hip', 'up', 'up', 'hip', 'hip', 'up', 'up'] as Arm[], f) };
      r.b = at([0, -1, -1, 0, 0, -1, -1, 0], f); r.hx = at([-1, -1, 0, 1, 1, 1, 0, -1], f); r.led = true;
      break;
    case 'coffee': // hold, raise, sip, lower, glance aside
      r.armR = { k: at(['cup', 'cup', 'cupUp', 'cupUp', 'cupUp', 'cup', 'cup', 'cup'] as Arm[], f) };
      r.hy = at([0, 0, 0, -1, -1, 0, 0, 0], f); r.hx = at([0, 0, 0, 0, 0, 0, 1, 1], f); r.blink = f === 1;
      r.b = at([0, 1, 0, 0, 0, 0, 1, 0], f);
      break;
    case 'lean':
      r.legs = 'cross'; r.armL = { k: 'cross' }; r.armR = { k: 'cross' };
      r.hx = at([0, 0, 1, 1, 0, 0], f); r.b = at([0, 0, 0, 1, 1, 0], f); r.blink = f === 5;
      break;
  }
  return r;
}

// ─── head ───────────────────────────────────────────────────────────────────────
// y = top of the head box (helmet crown), x = head turn offset (−1 … 1)
function headFront(g: G, p: OpPalette, y: number, x: number, blink: boolean) {
  const skinL = shade(p.skin, 1.12);
  // back of the skull (hair) on the left, face turned 3/4 to the right
  rect(g, x + 10, y + 4, 5, 9, p.hair);
  rect(g, x + 13, y + 5, 9, 9, p.skin);
  rect(g, x + 14, y + 14, 7, 1, p.skin); rect(g, x + 15, y + 15, 5, 1, p.skinD);  // jaw, chin shadow
  hline(g, x + 15, y + 5, 6, skinL);                                                  // forehead light
  rect(g, x + 13, y + 8, 2, 3, p.skinD); px(g, x + 13, y + 9, shade(p.skin, 0.7));    // ear
  vline(g, x + 22, y + 9, 2, p.skin); px(g, x + 21, y + 11, p.skinD);                 // nose
  hline(g, x + 15, y + 7, 2, p.hair); hline(g, x + 19, y + 7, 2, p.hair);             // brows
  if (blink) { hline(g, x + 15, y + 9, 2, p.skinD); hline(g, x + 19, y + 9, 2, p.skinD); }
  else {
    px(g, x + 16, y + 8, INK); px(g, x + 16, y + 9, INK); px(g, x + 15, y + 9, '#e8e4d8');
    px(g, x + 20, y + 8, INK); px(g, x + 20, y + 9, INK);
  }
  hline(g, x + 18, y + 12, 3, shade(p.skin, 0.72));                                   // mouth
  rect(g, x + 14, y + 10, 1, 3, p.skinD);                                             // cheek shade
  switch (p.head) {
    case 'helmet': case 'mask':
      rect(g, x + 12, y, 8, 1, p.gear); rect(g, x + 10, y + 1, 12, 4, p.gear); rect(g, x + 10, y + 5, 3, 3, p.gear);
      hline(g, x + 13, y + 1, 5, p.gearL); hline(g, x + 12, y + 2, 3, p.gearL);
      hline(g, x + 9, y + 5, 14, p.gearD);                                            // rim
      rect(g, x + 15, y + 2, 6, 2, '#2f3b3b'); px(g, x + 16, y + 2, p.accent); px(g, x + 19, y + 2, p.accent); // goggles up
      vline(g, x + 14, y + 6, 8, '#2a2a26');                                          // chin strap
      if (p.head === 'mask') {
        rect(g, x + 15, y + 7, 7, 4, '#2f3b3b'); rect(g, x + 16, y + 8, 2, 2, p.accent); rect(g, x + 19, y + 8, 2, 2, p.accent);
        rect(g, x + 17, y + 11, 5, 4, '#2a2a28'); hline(g, x + 18, y + 12, 3, '#55554e'); px(g, x + 22, y + 13, '#55554e');
      } else { rect(g, x + 11, y + 8, 2, 4, RADIO); px(g, x + 11, y + 8, '#3a3c37'); } // headset cup
      break;
    case 'beret':
      rect(g, x + 10, y + 2, 12, 3, p.gear); rect(g, x + 9, y + 3, 3, 3, p.gear); hline(g, x + 12, y + 2, 7, p.gearL);
      hline(g, x + 10, y + 5, 12, p.gearD); px(g, x + 19, y + 3, p.accent); px(g, x + 20, y + 3, p.accent);
      rect(g, x + 10, y + 6, 3, 4, p.hair);
      break;
    case 'cap':
      rect(g, x + 10, y + 1, 11, 4, p.gear); hline(g, x + 12, y + 1, 6, p.gearL);
      rect(g, x + 17, y + 5, 7, 1, p.gearD); hline(g, x + 18, y + 6, 5, shade(p.gearD, 0.8)); // brim
      rect(g, x + 10, y + 5, 3, 3, p.hair);
      break;
    case 'hood':
      rect(g, x + 10, y, 12, 16, p.gear); rect(g, x + 9, y + 3, 1, 10, p.gear); hline(g, x + 12, y, 7, p.gearL);
      vline(g, x + 12, y + 2, 12, p.gearD);
      rect(g, x + 15, y + 5, 7, 8, '#121312');
      hline(g, x + 15, y + 8, 7, blink ? '#3a1416' : p.accent); px(g, x + 22, y + 8, p.accent);
      break;
  }
}

function headBack(g: G, p: OpPalette, y: number, x: number) {
  const hD = shade(p.hair, 0.72), hL = shade(p.hair, 1.3);
  rect(g, x + 10, y + 4, 11, 10, p.hair);
  rect(g, x + 18, y + 5, 3, 9, hD); rect(g, x + 12, y + 11, 8, 3, hD);                  // shade: away side + lower crown
  hline(g, x + 12, y + 5, 5, hL); px(g, x + 13, y + 6, hL);                            // shine
  for (const [sx, sy] of [[13, 8], [15, 9], [17, 7], [14, 11], [16, 12], [19, 10]]) px(g, x + sx, y + sy, hD); // strands
  hline(g, x + 12, y + 14, 2, hD); hline(g, x + 15, y + 14, 3, hD); px(g, x + 19, y + 14, hD); // ragged hairline
  // no face skin from behind (it reads as a face looking at us): just an ear edge
  px(g, x + 10, y + 9, p.skinD); px(g, x + 10, y + 10, p.skinD);
  switch (p.head) {
    case 'helmet': case 'mask':
      rect(g, x + 11, y, 9, 1, p.gear); rect(g, x + 10, y + 1, 12, 5, p.gear); rect(g, x + 18, y + 5, 3, 3, p.gear);
      hline(g, x + 12, y + 1, 4, p.gearL); hline(g, x + 9, y + 6, 13, p.gearD);
      hline(g, x + 10, y + 3, 12, '#2a2a26');                                           // goggle strap
      rect(g, x + 15, y + 2, 2, 2, p.accent);                                           // ident patch
      if (p.head === 'mask') hline(g, x + 10, y + 10, 11, '#262622');
      else rect(g, x + 20, y + 8, 2, 4, RADIO);
      break;
    case 'beret':
      rect(g, x + 10, y + 1, 12, 4, p.gear); rect(g, x + 19, y + 3, 4, 3, p.gear); hline(g, x + 11, y + 1, 6, p.gearL);
      hline(g, x + 10, y + 5, 11, p.gearD);
      break;
    case 'cap':
      rect(g, x + 10, y + 1, 11, 5, p.gear); hline(g, x + 12, y + 1, 6, p.gearL);
      rect(g, x + 14, y + 5, 3, 1, p.gearD); px(g, x + 15, y + 4, METAL);              // strap
      break;
    case 'hood':
      rect(g, x + 10, y, 12, 16, p.gear); rect(g, x + 22, y + 3, 1, 10, p.gear); hline(g, x + 11, y, 8, p.gearL);
      vline(g, x + 16, y + 2, 13, p.gearD);
      break;
  }
}

// ─── arms ───────────────────────────────────────────────────────────────────────
/** side: +1 = arm on the screen right (x 23–25), −1 = screen left (x 6–8). */
function arm(g: G, p: OpPalette, a: ArmPose, side: 1 | -1, b: number, back: boolean, patch: boolean) {
  const x = side > 0 ? 23 : 6, w = 3, sh = 19 + b;
  const c = side > 0 !== back ? p.uni : p.uniD; // lit side
  const cD = shade(c, 0.82);
  const glove = (gx: number, gy: number, h = 2) => { rect(g, gx, gy, w, h, p.gearD); px(g, gx + (side > 0 ? 2 : 0), gy, p.gear); };
  // "forward" = toward what the operator faces: down-right in front view, up-left in back view
  const fx = back ? -1 : 1;
  const k = a.k;
  switch (k) {
    case 'swing': case 'down': case 'swingF': case 'swingB': {
      // two-segment arm: the elbow follows at half the swing, the hand at full reach
      const s = k === 'swingF' ? 2 : k === 'swingB' ? -2 : a.s ?? 0;
      const e = Math.trunc(s / 2) * fx;
      const h = e + (Math.abs(s) >= 2 ? Math.sign(s) * fx : 0);
      const rise = Math.abs(s) >= 3 ? 1 : 0;
      rect(g, x, sh, w, 6, c);
      vline(g, side > 0 ? x + 2 : x, sh + 1, 5, cD);
      rect(g, x + e, sh + 6, w, 5 - rise, c);
      glove(x + h, sh + 11 - rise);
      break;
    }
    case 'forward': case 'forwardUp': {
      const up = k === 'forwardUp' ? 1 : 0;
      rect(g, x, sh, w, 5, c);
      if (back) { rect(g, x - side, sh + 4 - up, w, 3, c); }
      else if (side > 0) { rect(g, x + 1, sh + 5 - up, 5, 3, c); glove(x + 6, sh + 5 - up, 3); }
      else { rect(g, x + 2, sh + 5 - up, 7, 3, p.uniD); glove(x + 9, sh + 5 - up, 3); }
      break;
    }
    case 'up':
      rect(g, x, sh - 3, w, 4, c); rect(g, x + side, sh - 10, w, 8, c); vline(g, x + side + (side > 0 ? 2 : 0), sh - 9, 7, cD);
      glove(x + side, sh - 12);
      break;
    case 'wave': { // forearm sweeps through three positions, always clear of the head
      const wx = x + side * (1 + (a.ph ?? 0));
      rect(g, x, sh - 1, w, 3, c); rect(g, x + side, sh - 4, w, 4, c); rect(g, wx, sh - 10, w, 6, c); glove(wx, sh - 12);
      break;
    }
    case 'cup':
      rect(g, x, sh, w, 5, c);
      if (!back) {
        rect(g, x - side * 3, sh + 5, 4, 2, c);
        const cx = side > 0 ? x - 7 : x + 5;
        rect(g, cx, sh + 2, 4, 5, CUP); hline(g, cx, sh + 2, 4, '#f4f0e6'); px(g, cx + (side > 0 ? 4 : -1), sh + 4, '#a9a291');
        glove(side > 0 ? x - 4 : x + 3, sh + 4);
      } else rect(g, x - side, sh + 4, w, 3, c);
      break;
    case 'cupUp':
      rect(g, x, sh - 2, w, 5, c);
      if (!back) { rect(g, x - side * 2, sh - 6, w, 5, c); rect(g, 19, sh - 10, 4, 5, CUP); hline(g, 19, sh - 10, 4, '#f4f0e6'); glove(x - side * 2, sh - 7); }
      else rect(g, x - side, sh - 5, w, 4, c);
      break;
    case 'cross':
      rect(g, x, sh, w, 5, c);
      if (!back) { rect(g, 10, sh + 5, 13, 3, p.uniD); hline(g, 10, sh + 5, 13, p.uni); rect(g, side > 0 ? 10 : 20, sh + 5 + (side > 0 ? 1 : 0), 2, 2, p.gearD); }
      break;
    case 'ear': rect(g, x, sh - 6, w, 7, c); glove(x, sh - 8); px(g, x + 1, sh - 9, RADIO); break;
    case 'hip': rect(g, x, sh, w, 5, c); rect(g, x - side, sh + 5, w, 3, c); glove(x - side, sh + 8); break;
  }
  const raised = k === 'up' || k === 'wave' || k === 'ear' || k === 'cupUp';
  if (patch && !raised) { rect(g, x, sh + 2, w, 2, p.accent); px(g, x + 1, sh + 2, shade(p.accent, 0.7)); }
  if (!raised) hline(g, x, sh, w, p.uniL); // shoulder
}

// ─── legs ───────────────────────────────────────────────────────────────────────
function legs(g: G, p: OpPalette, r: IRig, back: boolean) {
  const top = 31 + Math.min(r.b, 0);
  const fx = back ? -1 : 1;
  const bootL = shade(p.boot, 1.5);
  if (r.legs === 'cross') {
    rect(g, 10, top, 5, 10, p.uniD); rect(g, 15, top, 5, 10, p.uni); vline(g, 15, top, 10, shade(p.uniD, 0.85));
    if (!back) rect(g, 16, top + 5, 4, 2, p.gearD);
    rect(g, 9, 41, 12, 3, p.boot); hline(g, 9, 41, 12, bootL); hline(g, 9, 44, 12, '#141310');
    return;
  }
  // A leg stepping "forward" moves along the facing diagonal: sideways AND toward/away
  // from the camera, so the foot also drops (front view) or rises (back view).
  const leg = (x: number, l: Leg, c: string, near: boolean) => {
    const dx = l.f * fx;
    const depth = Math.round(l.f / 2) * (back ? -1 : 1);
    const foot = 41 + depth - l.lift;                 // top of the boot
    const knee = top + 5;
    rect(g, x + Math.round(dx / 2), top, 5, knee - top, c);
    rect(g, x + dx, knee, 5, Math.max(1, foot - knee), c);
    vline(g, x + dx + (back ? 0 : 4), knee, Math.max(1, foot - knee), shade(c, 0.82));
    if (!back && near) rect(g, x + dx + 1, knee, 3, 2, p.gearD);                       // knee pad
    else if (!back) rect(g, x + dx + 1, knee, 3, 2, shade(p.gearD, 0.85));
    const bx = x + dx + (fx > 0 ? 0 : -1);
    rect(g, bx, foot, 6, 3, p.boot); hline(g, bx, foot, 6, bootL); hline(g, bx, foot + 3, 6, '#141310');
    px(g, bx + (fx > 0 ? 5 : 0), foot + 1, bootL);                                    // toe cap
  };
  // the leg further from the camera first
  const aDepth = r.la.f * (back ? -1 : 1), bDepth = r.lb.f * (back ? -1 : 1);
  if (aDepth <= bDepth) { leg(10, r.la, p.uniD, false); leg(16, r.lb, p.uni, true); }
  else { leg(16, r.lb, p.uniD, false); leg(10, r.la, p.uni, true); }
}

// ─── torso ──────────────────────────────────────────────────────────────────────
function torso(g: G, p: OpPalette, b: number, back: boolean, led: boolean) {
  const y = 19 + b;
  rect(g, 9, y, 14, 11, p.uni);
  if (back) { rect(g, 12, y - 2, 8, 2, p.uniD); hline(g, 12, y - 2, 8, p.uni); } // raised collar
  else rect(g, 14, y - 2, 4, 2, p.skin);                                  // neck
  if (!back) {
    rect(g, 9, y, 2, 11, p.uniD);                                         // far side in shadow
    rect(g, 8, y + 1, 1, 8, p.gearD);                                     // pack strap seen from the front
    hline(g, 12, y, 8, p.uniD); px(g, 15, y, p.uniL); px(g, 16, y, p.uniL); // collar
    // plate carrier
    rect(g, 11, y + 1, 11, 8, p.gear); hline(g, 11, y + 1, 11, p.gearL);
    rect(g, 11, y, 2, 1, p.gear); rect(g, 20, y, 2, 1, p.gear);          // shoulder straps
    hline(g, 15, y + 3, 5, METAL);                                        // name tape
    rect(g, 12, y + 2, 2, 3, RADIO); px(g, 12, y + 2, led ? p.accent : '#3a3c37');
    for (let i = 0; i < 3; i++) { const px0 = 12 + i * 3; rect(g, px0, y + 6, 3, 3, p.gearD); hline(g, px0, y + 6, 3, p.gear); }
    rect(g, 9, y + 10, 14, 1, p.gearD); rect(g, 15, y + 10, 2, 1, METAL); // belt + buckle
  } else {
    rect(g, 21, y, 2, 11, p.uniD);
    // backpack
    rect(g, 10, y, 12, 10, p.gearD); hline(g, 10, y, 12, p.gear);
    rect(g, 11, y + 3, 10, 6, p.gear); hline(g, 11, y + 3, 10, p.gearL); hline(g, 11, y + 6, 10, p.gearD);
    rect(g, 13, y + 4, 4, 2, RADIO); px(g, 13, y + 4, led ? p.accent : '#3a3c37'); px(g, 15, y + 4, '#3a3c37');
    vline(g, 10, y + 1, 9, shade(p.gearD, 0.8)); vline(g, 21, y + 1, 9, shade(p.gearD, 0.8));
    rect(g, 9, y + 10, 14, 1, p.gearD);
  }
}

// ─── seated ─────────────────────────────────────────────────────────────────────
function chairBehind(g: G) { // front view: back-rest behind the operator
  rect(g, 6, 21, 12, 15, CHAIR); hline(g, 6, 21, 12, CHAIR_L); vline(g, 6, 22, 14, CHAIR_D);
  rect(g, 8, 36, 13, 3, CHAIR); hline(g, 8, 36, 13, CHAIR_L);
  rect(g, 13, 39, 3, 3, CHAIR_D); hline(g, 8, 42, 13, CHAIR_D); px(g, 8, 43, '#111'); px(g, 20, 43, '#111'); px(g, 14, 43, '#111');
}
function chairFront(g: G) { // back view: back-rest between us and the operator
  rect(g, 9, 27, 14, 11, CHAIR); hline(g, 9, 27, 14, CHAIR_L); vline(g, 9, 27, 11, CHAIR_D); vline(g, 22, 27, 11, CHAIR_D);
  hline(g, 11, 31, 10, CHAIR_D);
  rect(g, 15, 38, 3, 3, CHAIR_D); hline(g, 9, 41, 14, CHAIR_D); px(g, 9, 42, '#111'); px(g, 22, 42, '#111'); px(g, 15, 42, '#111');
}
function legsSeatedFront(g: G, p: OpPalette) {
  rect(g, 12, 35, 11, 4, p.uniD); hline(g, 13, 35, 10, p.uni);              // thighs toward the desk
  rect(g, 21, 35, 3, 2, p.gearD);                                           // knee pads
  rect(g, 20, 39, 4, 2, p.uniD);                                            // shins
  rect(g, 20, 41, 7, 3, p.boot); hline(g, 20, 41, 7, shade(p.boot, 1.5)); hline(g, 20, 44, 7, '#141310');
}

// ─── public ─────────────────────────────────────────────────────────────────────
export function drawIsoOperator(g: G, ox: number, oy: number, p: OpPalette, pose: Pose, view: IView, f: number) {
  const r = irig(pose, f);
  const back = view === 'back';
  const fx = back ? -1 : 1;
  const headY = 3 + r.b + r.hy;
  g.save();
  g.translate(ox, oy);
  if (!back) {
    if (r.seated) { chairBehind(g); legsSeatedFront(g, p); } else legs(g, p, r, false);
    g.translate(r.lean * fx, 0);
    arm(g, p, r.armL, -1, r.b, false, false);
    torso(g, p, r.b, false, r.led);
    headFront(g, p, headY, Math.max(-1, Math.min(1, r.hx)), r.blink);
    arm(g, p, r.armR, 1, r.b, false, true);
  } else {
    if (!r.seated) legs(g, p, r, true);
    g.save();
    g.translate(r.lean * fx, 0);
    vline(g, 20, 4 + r.b, 15, '#2a2c27'); px(g, 20, 3 + r.b, r.led ? p.accent : '#3a3c37'); // pack antenna
    arm(g, p, r.armL, -1, r.b, true, true);
    arm(g, p, r.armR, 1, r.b, true, false);
    torso(g, p, r.b, true, r.led);
    headBack(g, p, headY, Math.max(-1, Math.min(1, -r.hx)));
    g.restore();
    if (r.seated) chairFront(g);
  }
  g.restore();
}

export function buildIsoOperatorSheet(p: OpPalette): HTMLCanvasElement {
  const rows = POSE_LIST.length * IVIEWS.length;
  const [c, g] = canvas(ICELL_W * IFRAMES, ICELL_H * rows);
  POSE_LIST.forEach((pose, pi) => {
    IVIEWS.forEach((view, vi) => {
      for (let f = 0; f < IPOSES[pose].frames; f++) drawIsoOperator(g, f * ICELL_W, (pi * 2 + vi) * ICELL_H, p, pose, view, f);
    });
  });
  outline(g, c.width, c.height, ICELL_W, ICELL_H);
  return c;
}

export const isoRow = (pose: Pose, view: IView) => POSE_LIST.indexOf(pose) * 2 + IVIEWS.indexOf(view);
