// Procedural operator sprite sheets. One sheet per palette, laid out exactly like a
// custom PNG must be (see README → "Operator sheet layout"):
//   cell 16×24, anchor = feet (8, 23)
//   rows    = POSES × DIRS, in order  (idle_down, idle_up, idle_side, walk_down, …)
//   columns = animation frames (max 4)
// "side" faces LEFT; the engine mirrors it for right.

import { canvas, px, rect, hline, vline, type G } from './pixel.ts';
import type { OpPalette } from './palette.ts';

export const CELL_W = 16;
export const CELL_H = 24;
export const DIRS = ['down', 'up', 'side'] as const;
export type Dir = (typeof DIRS)[number];

export const POSES = {
  idle: { frames: 2, fps: 1.6 },
  walk: { frames: 4, fps: 8 },
  sit: { frames: 2, fps: 0.8 },
  type: { frames: 4, fps: 9 },
  scan: { frames: 4, fps: 1.5 },
  transmit: { frames: 4, fps: 4 },
  diagnose: { frames: 4, fps: 6 },
  coffee: { frames: 4, fps: 0.7 },
  lean: { frames: 2, fps: 0.7 },
  // asleep in a bunk: the bunk draws the sleeper, so this row is only a standing fallback
  sleep: { frames: 2, fps: 0.5 },
} as const;
export type Pose = keyof typeof POSES;
export const POSE_LIST = Object.keys(POSES) as Pose[];

export type Arm = 'down' | 'swingF' | 'swingB' | 'forward' | 'forwardUp' | 'up' | 'wave' | 'cup' | 'cupUp' | 'cross' | 'ear' | 'hip';

const INK = '#1b1d17';
const CHAIR = '#2b2e29';
const CHAIR_L = '#3b3f38';
const CUP = '#d8d3c4';

export interface Rig {
  b: number;          // upper-body vertical offset
  hx: number;         // head turn offset
  hy: number;         // extra head offset
  seated: boolean;
  legs: 'stand' | 'walkA' | 'walkB' | 'step' | 'cross';
  stepLeft: boolean;  // which leg leads in walk frames
  armL: Arm;          // viewer-left arm (down/up view) — the only arm in side view uses armL
  armR: Arm;
  led: boolean;
}

export function rig(pose: Pose, f: number): Rig {
  const r: Rig = { b: 0, hx: 0, hy: 0, seated: false, legs: 'stand', stepLeft: true, armL: 'down', armR: 'down', led: f % 2 === 0 };
  switch (pose) {
    case 'idle':
      r.b = f === 1 ? 1 : 0;
      break;
    case 'walk':
      r.legs = f % 2 === 0 ? 'walkA' : 'walkB';
      r.stepLeft = f === 1;
      r.b = f % 2 === 1 ? -1 : 0;
      r.armL = f === 1 ? 'swingB' : f === 3 ? 'swingF' : 'down';
      r.armR = f === 1 ? 'swingF' : f === 3 ? 'swingB' : 'down';
      break;
    case 'sit':
      r.seated = true;
      r.b = 3 + (f === 1 ? 1 : 0);
      break;
    case 'type':
      r.seated = true;
      r.b = 3;
      r.hy = f === 2 ? 1 : 0;
      r.armL = f === 0 || f === 2 ? 'forwardUp' : 'forward';
      r.armR = f === 1 || f === 3 ? 'forwardUp' : 'forward';
      r.led = true;
      break;
    case 'scan':
      r.hx = [0, -1, 0, 1][f];
      r.armL = 'forward';
      r.armR = f === 2 ? 'forwardUp' : 'forward';
      break;
    case 'transmit':
      r.armL = 'ear';
      r.armR = f % 2 ? 'forwardUp' : 'forward';
      r.hy = f === 3 ? 1 : 0;
      r.led = f % 2 === 1;
      break;
    case 'diagnose':
      r.armR = 'wave';
      r.armL = f % 2 ? 'up' : 'hip';
      r.b = f % 2 ? -1 : 0;
      r.hx = f % 2 ? 1 : -1;
      r.led = true;
      break;
    case 'coffee':
      r.armR = f >= 2 ? 'cupUp' : 'cup';
      r.hy = f >= 2 ? -1 : 0;
      break;
    case 'lean':
      r.legs = 'cross';
      r.armL = r.armR = 'cross';
      r.hx = f === 1 ? 1 : 0;
      break;
  }
  return r;
}

// ─── heads ──────────────────────────────────────────────────────────────────────
function headDown(g: G, p: OpPalette, y: number, x: number) {
  const face = () => {
    rect(g, x + 4, y + 4, 8, 4, p.skin);
    px(g, x + 4, y + 7, p.skinD); px(g, x + 11, y + 7, p.skinD);
    px(g, x + 6, y + 5, INK); px(g, x + 9, y + 5, INK);
  };
  switch (p.head) {
    case 'helmet':
    case 'mask':
      face();
      rect(g, x + 4, y, 8, 4, p.gear); hline(g, x + 5, y, 5, p.gearL);
      rect(g, x + 3, y + 3, 10, 1, p.gearD);
      if (p.head === 'mask') {
        rect(g, x + 5, y + 5, 2, 1, '#2f3b3b'); rect(g, x + 9, y + 5, 2, 1, '#2f3b3b');
        px(g, x + 5, y + 5, p.accent); px(g, x + 9, y + 5, p.accent);
        rect(g, x + 6, y + 7, 4, 2, '#2a2a28'); px(g, x + 7, y + 8, '#4a4a44');
      } else {
        px(g, x + 3, y + 5, '#232521'); px(g, x + 3, y + 6, '#232521'); // headset
      }
      break;
    case 'beret':
      rect(g, x + 4, y + 2, 8, 6, p.skin);
      px(g, x + 6, y + 4, INK); px(g, x + 9, y + 4, INK);
      px(g, x + 4, y + 6, p.skinD); px(g, x + 11, y + 6, p.skinD);
      rect(g, x + 4, y + 2, 1, 2, p.hair); rect(g, x + 11, y + 2, 1, 2, p.hair);
      rect(g, x + 4, y, 8, 2, p.gear); rect(g, x + 3, y + 1, 3, 1, p.gear); px(g, x + 9, y, p.accent);
      break;
    case 'cap':
      face();
      rect(g, x + 4, y + 1, 8, 2, p.gear); hline(g, x + 5, y + 1, 4, p.gearL);
      rect(g, x + 4, y + 3, 8, 1, p.gearD);
      px(g, x + 4, y + 4, p.hair); px(g, x + 11, y + 4, p.hair);
      break;
    case 'hood':
      rect(g, x + 4, y, 8, 8, p.gear); rect(g, x + 3, y + 2, 1, 5, p.gear); rect(g, x + 12, y + 2, 1, 5, p.gear);
      hline(g, x + 5, y, 6, p.gearL);
      rect(g, x + 5, y + 4, 6, 3, '#121312'); hline(g, x + 5, y + 5, 6, p.accent);
      break;
  }
}

function headUp(g: G, p: OpPalette, y: number, x: number) {
  switch (p.head) {
    case 'helmet':
    case 'mask':
      rect(g, x + 5, y + 4, 6, 3, p.hair);
      rect(g, x + 6, y + 7, 4, 1, p.skinD);
      rect(g, x + 4, y, 8, 4, p.gear); hline(g, x + 5, y, 6, p.gearL); rect(g, x + 4, y + 3, 8, 1, p.gear);
      rect(g, x + 3, y + 4, 10, 1, p.gearD);
      if (p.head === 'mask') hline(g, x + 4, y + 5, 8, '#262622');
      break;
    case 'beret':
      rect(g, x + 4, y + 2, 8, 5, p.hair); rect(g, x + 6, y + 7, 4, 1, p.skinD);
      rect(g, x + 4, y, 8, 2, p.gear); rect(g, x + 3, y + 1, 3, 1, p.gear);
      break;
    case 'cap':
      rect(g, x + 4, y + 3, 8, 4, p.hair); rect(g, x + 6, y + 7, 4, 1, p.skinD);
      rect(g, x + 4, y + 1, 8, 3, p.gear); hline(g, x + 5, y + 1, 5, p.gearL);
      px(g, x + 7, y + 3, p.gearD); px(g, x + 8, y + 3, p.gearD);
      break;
    case 'hood':
      rect(g, x + 4, y, 8, 8, p.gear); rect(g, x + 3, y + 2, 1, 5, p.gear); rect(g, x + 12, y + 2, 1, 5, p.gear);
      hline(g, x + 5, y, 6, p.gearL); vline(g, x + 8, y + 2, 5, p.gearD);
      break;
  }
}

function headSide(g: G, p: OpPalette, y: number, x: number) {
  const face = () => {
    rect(g, x + 5, y + 4, 5, 4, p.skin);
    px(g, x + 4, y + 6, p.skin); // nose
    px(g, x + 6, y + 5, INK);
    rect(g, x + 10, y + 4, 2, 3, p.hair);
    px(g, x + 9, y + 5, p.skinD);
  };
  switch (p.head) {
    case 'helmet':
    case 'mask':
      face();
      rect(g, x + 5, y, 7, 4, p.gear); hline(g, x + 6, y, 5, p.gearL);
      rect(g, x + 4, y + 3, 9, 1, p.gearD);
      if (p.head === 'mask') {
        px(g, x + 5, y + 5, '#2f3b3b'); px(g, x + 6, y + 5, p.accent);
        rect(g, x + 3, y + 6, 3, 2, '#2a2a28'); px(g, x + 3, y + 7, '#4a4a44');
      }
      break;
    case 'beret':
      rect(g, x + 5, y + 2, 5, 6, p.skin); px(g, x + 4, y + 5, p.skin); px(g, x + 6, y + 4, INK);
      rect(g, x + 9, y + 2, 3, 5, p.hair); px(g, x + 9, y + 4, p.skinD);
      rect(g, x + 5, y, 7, 2, p.gear); rect(g, x + 10, y + 1, 3, 1, p.gear);
      break;
    case 'cap':
      face();
      rect(g, x + 5, y + 1, 7, 3, p.gear); hline(g, x + 6, y + 1, 4, p.gearL);
      rect(g, x + 2, y + 3, 4, 1, p.gearD);
      break;
    case 'hood':
      rect(g, x + 5, y, 7, 8, p.gear); hline(g, x + 6, y, 5, p.gearL);
      rect(g, x + 4, y + 4, 3, 3, '#121312'); px(g, x + 4, y + 5, p.accent); px(g, x + 5, y + 5, p.accent);
      break;
  }
}

// ─── arms ───────────────────────────────────────────────────────────────────────
/** Front/back views. `x` is the shoulder column (3 or 12); `inward` points to the body centre. */
function armFB(g: G, p: OpPalette, a: Arm, x: number, b: number, inward: 1 | -1, back: boolean, wavePhase: number, patch: boolean) {
  const sh = 11 + b;
  const hand = (hx: number, hy: number) => { if (!back || a === 'up' || a === 'wave' || a === 'ear') px(g, hx, hy, p.skin); };
  switch (a) {
    case 'down': case 'swingB':
      rect(g, x, sh, 1, 4, p.uni); hand(x, sh + 4); break;
    case 'swingF':
      rect(g, x, sh, 1, 3, p.uni); hand(x, sh + 3); break;
    case 'forward':
      rect(g, x, sh, 1, 3, p.uni); px(g, x + inward, sh + 3, p.uniD); hand(x + inward * 2, sh + 3); break;
    case 'forwardUp':
      rect(g, x, sh, 1, 2, p.uni); px(g, x + inward, sh + 2, p.uniD); hand(x + inward * 2, sh + 2); break;
    case 'up':
      rect(g, x, sh - 5, 1, 6, p.uni); px(g, x, sh - 6, p.skin); break;
    case 'wave': {
      const wx = x + (wavePhase % 2 ? -inward : 0);
      rect(g, x, sh - 3, 1, 4, p.uni); rect(g, wx, sh - 5, 1, 2, p.uni); px(g, wx, sh - 6, p.skin); break;
    }
    case 'cup':
      rect(g, x, sh, 1, 2, p.uni); px(g, x + inward, sh + 2, p.uni);
      if (!back) { rect(g, x + inward * 3 - (inward > 0 ? 0 : 1), sh + 1, 2, 2, CUP); px(g, x + inward * 2, sh + 2, p.skin); }
      break;
    case 'cupUp':
      rect(g, x, sh - 2, 1, 3, p.uni); px(g, x + inward, sh - 3, p.uni);
      if (!back) { rect(g, x + inward * 3 - (inward > 0 ? 0 : 1), sh - 4, 2, 2, CUP); }
      break;
    case 'cross':
      rect(g, x, sh, 1, 3, p.uni);
      if (!back) { rect(g, 4, sh + 1, 8, 2, p.uniD); px(g, inward > 0 ? 4 : 11, sh + 1 + (inward > 0 ? 1 : 0), p.skin); }
      break;
    case 'ear':
      rect(g, x, sh - 3, 1, 4, p.uni); px(g, x, sh - 4, p.skin); px(g, x, sh - 5, '#232521'); break;
    case 'hip':
      rect(g, x, sh, 1, 2, p.uni); px(g, x - inward, sh + 2, p.uni); px(g, x, sh + 3, p.skin); break;
  }
  if (patch && a !== 'up' && a !== 'wave' && a !== 'ear') px(g, x, sh + 1, p.accent);
}

/** Side view (facing left): the near arm only. */
function armSide(g: G, p: OpPalette, a: Arm, b: number, wavePhase: number) {
  const sh = 11 + b;
  switch (a) {
    case 'down': rect(g, 7, sh, 2, 4, p.uniD); px(g, 7, sh + 4, p.skin); break;
    case 'swingF': rect(g, 6, sh, 2, 3, p.uniD); px(g, 5, sh + 3, p.skin); break;
    case 'swingB': rect(g, 8, sh, 2, 3, p.uniD); px(g, 9, sh + 3, p.skin); break;
    case 'forward': rect(g, 7, sh, 2, 2, p.uniD); rect(g, 4, sh + 2, 4, 1, p.uniD); px(g, 3, sh + 2, p.skin); break;
    case 'forwardUp': rect(g, 7, sh, 2, 2, p.uniD); rect(g, 4, sh + 1, 4, 1, p.uniD); px(g, 3, sh + 1, p.skin); break;
    case 'up': rect(g, 6, sh - 5, 2, 6, p.uniD); px(g, 6, sh - 6, p.skin); break;
    case 'wave': rect(g, 6, sh - 3, 2, 4, p.uniD); rect(g, 5 - (wavePhase % 2), sh - 5, 1, 2, p.uniD); px(g, 5 - (wavePhase % 2), sh - 6, p.skin); break;
    case 'cup': rect(g, 7, sh, 2, 2, p.uniD); rect(g, 5, sh + 2, 2, 1, p.uniD); rect(g, 3, sh + 1, 2, 2, CUP); break;
    case 'cupUp': rect(g, 6, sh - 2, 2, 3, p.uniD); rect(g, 4, sh - 3, 2, 1, p.uniD); rect(g, 3, sh - 5, 2, 2, CUP); break;
    case 'cross': rect(g, 6, sh + 1, 4, 2, p.uniD); px(g, 5, sh + 1, p.skin); break;
    case 'ear': rect(g, 8, sh - 3, 2, 4, p.uniD); px(g, 8, sh - 4, p.skin); break;
    case 'hip': rect(g, 8, sh, 2, 2, p.uniD); px(g, 10, sh + 2, p.uniD); break;
  }
}

// ─── legs ───────────────────────────────────────────────────────────────────────
function legsFB(g: G, p: OpPalette, r: Rig) {
  const top = 17 + Math.min(r.b, 0);
  const leg = (x: number, lift: number) => {
    rect(g, x, top, 3, 21 - top - lift, p.uniD);
    rect(g, x, 21 - lift, 3, 2, p.boot);
    px(g, x, 21 - lift, '#3a3730');
  };
  hline(g, 4, top, 8, p.uniD);
  if (r.legs === 'cross') {
    rect(g, 5, top, 3, 4, p.uniD); rect(g, 8, top + 1, 3, 3, p.uni);
    rect(g, 5, 21, 6, 2, p.boot);
    return;
  }
  const liftL = r.legs === 'walkB' && r.stepLeft ? 1 : 0;
  const liftR = r.legs === 'walkB' && !r.stepLeft ? 1 : 0;
  leg(4, liftL);
  leg(9, liftR);
}

function legsSide(g: G, p: OpPalette, r: Rig) {
  const top = 17 + Math.min(r.b, 0);
  if (r.legs === 'walkB') {
    // stride: front leg forward-left, back leg behind
    rect(g, 4, top, 2, 21 - top, p.uniD); rect(g, 3, 21, 3, 2, p.boot);
    rect(g, 9, top, 2, 21 - top, p.uni); rect(g, 9, 21, 3, 2, p.boot);
    hline(g, 5, top, 5, p.uniD);
    return;
  }
  if (r.legs === 'cross') {
    rect(g, 6, top, 3, 4, p.uniD); rect(g, 4, top + 2, 3, 2, p.uni); rect(g, 4, 21, 6, 2, p.boot);
    return;
  }
  rect(g, 6, top, 3, 21 - top, p.uniD);
  rect(g, 5, 21, 4, 2, p.boot); px(g, 5, 21, '#3a3730');
}

// ─── torso ──────────────────────────────────────────────────────────────────────
function torsoFB(g: G, p: OpPalette, b: number, back: boolean, led: boolean) {
  const y = 10 + b;
  rect(g, 4, y, 8, 6, p.uni);
  vline(g, 4, y, 6, p.uniD); vline(g, 11, y, 6, p.uniD);
  if (!back) {
    rect(g, 5, y + 1, 6, 4, p.gear); hline(g, 5, y + 1, 6, p.gearL);
    rect(g, 5, y + 3, 2, 2, p.gearD); rect(g, 9, y + 3, 2, 2, p.gearD);
    hline(g, 6, y, 4, p.uniD);
  } else {
    rect(g, 5, y, 6, 5, p.gearD); hline(g, 5, y, 6, p.gear);
    px(g, 6, y + 2, '#222'); px(g, 7, y + 2, '#222');
    px(g, 9, y + 2, led ? p.accent : '#222');
    hline(g, 6, y + 4, 4, p.gear);
  }
  hline(g, 4, y + 6, 8, p.gearD);
  if (!back) { px(g, 7, y + 6, '#a89f7a'); px(g, 8, y + 6, '#a89f7a'); }
}

function torsoSide(g: G, p: OpPalette, b: number) {
  const y = 10 + b;
  rect(g, 5, y, 6, 6, p.uni);
  rect(g, 5, y + 1, 4, 4, p.gear); hline(g, 5, y + 1, 4, p.gearL);
  rect(g, 10, y, 3, 5, p.gearD); hline(g, 10, y, 3, p.gear);
  hline(g, 5, y + 6, 6, p.gearD);
}

// ─── chairs (seated poses) ──────────────────────────────────────────────────────
function chairBehindDown(g: G) {
  rect(g, 3, 11, 10, 8, CHAIR); hline(g, 3, 11, 10, CHAIR_L);
}
function chairFrontUp(g: G) {
  rect(g, 4, 16, 8, 4, CHAIR); hline(g, 4, 16, 8, CHAIR_L); vline(g, 4, 16, 4, '#232622'); vline(g, 11, 16, 4, '#232622');
  rect(g, 7, 20, 2, 2, '#1d1f1b'); hline(g, 4, 22, 8, '#1d1f1b'); px(g, 4, 23, '#111'); px(g, 11, 23, '#111'); px(g, 7, 23, '#111');
}
function chairSide(g: G) {
  rect(g, 11, 12, 2, 8, CHAIR); vline(g, 11, 12, 8, CHAIR_L);
  rect(g, 6, 19, 7, 2, CHAIR); hline(g, 6, 19, 7, CHAIR_L);
  rect(g, 9, 21, 2, 1, '#1d1f1b'); hline(g, 6, 22, 7, '#1d1f1b'); px(g, 6, 23, '#111'); px(g, 12, 23, '#111');
}
function legsSeated(g: G, p: OpPalette, dir: Dir) {
  if (dir === 'side') {
    rect(g, 4, 18, 6, 2, p.uniD); rect(g, 4, 20, 2, 2, p.uniD); rect(g, 2, 22, 4, 2, p.boot);
  } else if (dir === 'down') {
    rect(g, 4, 19, 3, 2, p.uniD); rect(g, 9, 19, 3, 2, p.uniD);
    rect(g, 4, 21, 3, 2, p.boot); rect(g, 9, 21, 3, 2, p.boot);
  }
}

// ─── public ─────────────────────────────────────────────────────────────────────
export function drawOperator(g: G, ox: number, oy: number, p: OpPalette, pose: Pose, dir: Dir, f: number) {
  const r = rig(pose, f);
  g.save();
  g.translate(ox, oy);
  if (dir === 'down') {
    if (r.seated) { chairBehindDown(g); legsSeated(g, p, dir); } else legsFB(g, p, r);
    torsoFB(g, p, r.b, false, r.led);
    headDown(g, p, 2 + r.b + r.hy, r.hx);
    armFB(g, p, r.armL, 3, r.b, 1, false, f, true);
    armFB(g, p, r.armR, 12, r.b, -1, false, f, false);
  } else if (dir === 'up') {
    if (!r.seated) legsFB(g, p, r);
    torsoFB(g, p, r.b, true, r.led);
    // in back view the operator's right arm is on the viewer's left
    armFB(g, p, r.armR, 3, r.b, 1, true, f, false);
    armFB(g, p, r.armL, 12, r.b, -1, true, f, true);
    headUp(g, p, 2 + r.b + r.hy, -r.hx);
    vline(g, 12, 1 + r.b, 8, '#2a2c27'); px(g, 12, r.b, r.led ? p.accent : '#3a3c37'); // radio antenna
    if (r.seated) chairFrontUp(g);
  } else {
    if (r.seated) { chairSide(g); legsSeated(g, p, dir); } else legsSide(g, p, r);
    torsoSide(g, p, r.b);
    headSide(g, p, 2 + r.b + r.hy, Math.min(0, r.hx));
    armSide(g, p, r.armR === 'down' ? r.armL : r.armR, r.b, f);
  }
  g.restore();
}

/** Builds the full sheet for one palette, with a 1px dark outline for readability. */
export function buildOperatorSheet(p: OpPalette): HTMLCanvasElement {
  const rows = POSE_LIST.length * DIRS.length;
  const [c, g] = canvas(CELL_W * 4, CELL_H * rows);
  POSE_LIST.forEach((pose, pi) => {
    DIRS.forEach((dir, di) => {
      for (let f = 0; f < POSES[pose].frames; f++) drawOperator(g, f * CELL_W, (pi * 3 + di) * CELL_H, p, pose, dir, f);
    });
  });
  outline(g, c.width, c.height, CELL_W, CELL_H);
  return c;
}

export function outline(g: G, w: number, h: number, cw: number, ch: number, color = [16, 18, 14, 235]) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const solid = (x: number, y: number) => d[(y * w + x) * 4 + 3] > 128;
  const add: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (solid(x, y)) continue;
      const cx = x % cw, cy = y % ch;
      if ((cx > 0 && solid(x - 1, y)) || (cx < cw - 1 && solid(x + 1, y)) ||
          (cy > 0 && solid(x, y - 1)) || (cy < ch - 1 && solid(x, y + 1))) add.push(x, y);
    }
  }
  for (let i = 0; i < add.length; i += 2) {
    const o = (add[i + 1] * w + add[i]) * 4;
    d[o] = color[0]; d[o + 1] = color[1]; d[o + 2] = color[2]; d[o + 3] = color[3];
  }
  g.putImageData(img, 0, 0);
}

export const rowOf = (pose: Pose, dir: Dir) => POSE_LIST.indexOf(pose) * 3 + DIRS.indexOf(dir);
