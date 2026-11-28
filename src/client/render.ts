// Renderer: baked floor layer → y-sorted objects & operators → particles → lighting.
// Everything is drawn at native resolution (640×384) and scaled up by whole pixels.

import { theme } from './themes/theme.ts';
import { drawObjectFrame, drawOperatorFrame, type Assets } from './assets.ts';
import { canvas, hashXY, text, textWidth, type G } from './art/pixel.ts';
import { OPERATORS, P, STATE_COLOR, type OpPalette } from './art/palette.ts';
import { CLIMB_S, WAKE_S, type Operator } from './operators.ts';
import type { PlacedObject, World } from './world.ts';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; g: number }

export interface Scene {
  world: World;
  assets: Assets;
  ops: Map<string, Operator>;
  selected?: string;
  hover?: string;
  defcon: number; // 5 calm … 1 maximum alarm (effective)
  editor: boolean;
  editSel?: { kind: 'station' | 'object'; id: string };
}

export class Renderer {
  W: number;
  H: number;
  base: HTMLCanvasElement;
  g: G;
  light: HTMLCanvasElement;
  lg: G;
  floor!: HTMLCanvasElement;
  particles: Particle[] = [];
  doorOpen = 0;
  emitAcc = 0;

  constructor(world: World) {
    this.W = world.w * world.T;
    this.H = world.h * world.T;
    [this.base, this.g] = canvas(this.W, this.H);
    [this.light, this.lg] = canvas(this.W, this.H);
  }

  /** Bake tiles, wall faces and stencilled zone names into one static canvas. */
  bakeFloor(world: World, assets: Assets) {
    const T = world.T;
    const [c, g] = canvas(this.W, this.H);
    const tile = (name: string, x: number, y: number) => {
      const [col, row] = assets.tileIndex[name] ?? assets.tileIndex.void;
      g.drawImage(assets.tileset, col * T, row * T, T, T, x * T, y * T, T, T);
    };
    for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
      const k = world.tileKind(x, y);
      const n = hashXY(x, y, 3);
      if (k === 'wall') {
        const below = world.tileKind(x, y + 1);
        if (below !== 'wall' && below !== 'void' && y + 1 < world.h) tile(n < 0.15 ? 'wallFace1' : n < 0.3 ? 'wallFace2' : n < 0.4 ? 'wallFace3' : 'wallFace0', x, y);
        else tile('wallCap', x, y);
      } else if (k === 'floor') tile(`floor${n < 0.6 ? 0 : n < 0.75 ? 1 : n < 0.88 ? 2 : 3}`, x, y);
      else if (k === 'grate') tile(n < 0.5 ? 'grate0' : 'grate1', x, y);
      else if (k === 'plate') tile('plate', x, y);
      else if (k === 'hazard') tile('hazard', x, y);
      else if (k === 'door') tile('doorFloor', x, y);
      else tile('void', x, y);
    }
    // wall edges: a lighter rim where a wall cap meets floor on its side, shadow under faces
    for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
      if (world.tileKind(x, y) === 'wall') {
        const open = (k: string) => k !== 'wall' && k !== 'void';
        if (open(world.tileKind(x - 1, y))) { g.fillStyle = P.wallTopL; g.fillRect(x * T, y * T, 1, T); }
        if (open(world.tileKind(x + 1, y))) { g.fillStyle = P.wallTopL; g.fillRect(x * T + T - 1, y * T, 1, T); }
        if (open(world.tileKind(x, y - 1))) { g.fillStyle = P.wallTopL; g.fillRect(x * T, y * T, T, 1); }
      } else if (world.tileKind(x, y - 1) === 'wall' && world.tileKind(x, y) !== 'void') {
        g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x * T, y * T, T, 3);
      }
    }
    // zone stencils
    for (const z of world.layout.zones) {
      const s = theme().zoneName?.(z.name) ?? z.name;
      const w = textWidth(s);
      const x = z.x * T + Math.floor((z.w * T - w) / 2);
      const y = (z.y + z.h) * T - 9;
      const zl = theme().zoneLabel;
      g.globalAlpha = zl?.alpha ?? 0.42;
      text(g, s, x, y, zl?.color ?? '#c8c0a0');
      g.globalAlpha = 1;
    }
    this.floor = c;
  }

  emit(x: number, y: number, n: number, kind: 'spark' | 'steam' | 'smoke') {
    for (let i = 0; i < n; i++) {
      if (kind === 'spark') this.particles.push({ x, y, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 50 - 10, life: 0, max: 0.35 + Math.random() * 0.3, color: Math.random() < 0.5 ? P.amberL : P.white, g: 160 });
      else if (kind === 'steam') this.particles.push({ x: x + (Math.random() - 0.5) * 3, y, vx: (Math.random() - 0.5) * 4, vy: -8 - Math.random() * 5, life: 0, max: 1.4, color: 'rgba(220,220,210,0.5)', g: 0 });
      else this.particles.push({ x: x + Math.random() * 2, y, vx: 2 + Math.random() * 3, vy: -6 - Math.random() * 4, life: 0, max: 2.2, color: 'rgba(120,120,110,0.45)', g: 0 });
    }
  }

  frame(s: Scene, t: number, dt: number) {
    const { world, assets } = s;
    const T = world.T;
    const g = this.g;
    const alarm = s.defcon <= 2;
    g.drawImage(this.floor, 0, 0);

    // which objects are in use, and how
    const using = new Map<string, number>(); // object id → mode
    const errorAt: PlacedObject[] = [];
    for (const op of s.ops.values()) {
      if (!op.arrived || !op.station || op.info.leaving) continue;
      const o = world.objectFor(op.station);
      if (!o) continue;
      const mode = op.info.state === 'ERROR' ? 2 : op.info.state === 'IDLE' ? 0 : 1;
      using.set(o.id, Math.max(using.get(o.id) ?? 0, mode));
      if (mode === 2) errorAt.push(o);
    }

    // blast door opens when someone is near it
    const sp = world.layout.spawn;
    const near = [...s.ops.values()].some((o) => Math.abs(o.x - (sp.x * T + T)) < T * 2.5 && Math.abs(o.y - (sp.y * T + T)) < T * 2.5);
    this.doorOpen = Math.max(0, Math.min(1, this.doorOpen + (near ? dt * 2 : -dt * 1.2)));

    // sleepers: top-down only the top bed shows, so the upper sleeper wins
    const beds = new Map<string, { op: Operator; upper: boolean }>();
    for (const op of s.ops.values()) {
      if (op.asleepFor(t) < CLIMB_S) continue;
      const o = world.objectFor(op.sleepIn!);
      if (o?.type !== 'bunk') continue;
      const upper = op.sleepIn!.bunk === 'upper';
      if (!beds.has(o.id) || upper) beds.set(o.id, { op, upper });
    }

    // y-sorted drawables
    type D = { y: number; draw: () => void };
    const list: D[] = [];
    for (const o of world.layout.objects) {
      const sheet = assets.objects[o.type];
      if (!sheet) continue;
      const d = sheet.def;
      let mode = using.get(o.id) ?? 0;
      if (alarm && d.modes === 3 && (o.type === 'wallScreen' || o.type === 'holoTable' || o.type === 'radarConsole' || o.type === 'briefingTable')) mode = 2;
      const frame = o.type === 'blastDoor' ? Math.round(this.doorOpen * (d.frames - 1)) : Math.floor(t * d.fps + hashXY(o.x, o.y) * 7) % d.frames;
      const ySort = d.wall ? -1 : (o.y + d.h) * T - 1;
      const bed = beds.get(o.id);
      list.push({ y: ySort, draw: () => {
        drawObjectFrame(g, sheet, frame, mode, o.x, o.y, T);
        if (bed) flatSleeper(g, OPERATORS[bed.op.info.variant % OPERATORS.length], o.x * T, o.y * T - d.top, Math.floor(t * 0.9 + hashXY(o.x, o.y) * 7) % 4);
      } });
      // emitters
      if (o.type === 'coffee' && Math.random() < dt * 1.5) this.emit(o.x * T + 8, o.y * T - 4, 1, 'steam');
      if (o.type === 'generator' && Math.random() < dt * 3) this.emit(o.x * T + 6, o.y * T - 10, 1, 'smoke');
      if (o.type === 'serverRack' && mode === 2 && Math.random() < dt * 4) this.emit(o.x * T + 8 + (Math.random() - 0.5) * 10, o.y * T - 4 + Math.random() * 20, 3, 'spark');
    }
    for (const op of s.ops.values()) {
      const sheet = assets.operators[op.info.variant % assets.operators.length];
      // bunk: fade out while climbing in, fade back in when getting up
      const asleep = op.asleepFor(t);
      const pose = asleep >= 0 ? 'idle' : op.pose;
      const fade = asleep >= 0 ? Math.max(0, 1 - asleep / CLIMB_S) : Math.min(1, (t - op.wokeAt) / WAKE_S);
      const a = assets.anim[pose];
      const frame = pose === 'walk' ? Math.floor(op.walkDist / 5) % a.frames : Math.floor((t + op.phase) * a.fps) % a.frames;
      list.push({
        y: op.sy,
        draw: () => {
          if (fade > 0) {
            g.globalAlpha = op.alpha * fade;
            g.fillStyle = P.shadow;
            g.fillRect(Math.round(op.sx) - 5, Math.round(op.sy) - 1, 10, 2);
            g.fillRect(Math.round(op.sx) - 4, Math.round(op.sy) - 2, 8, 4);
            drawOperatorFrame(g, sheet, pose, op.dir, frame, op.sx, op.sy);
            g.globalAlpha = 1;
          }
          this.decorate(g, op, s, t);
        },
      });
    }
    list.sort((a, b) => a.y - b.y);
    for (const d of list) d.draw();
    // Zzz over the pillows
    g.fillStyle = '#e8e4d8';
    for (const [id, { op }] of beds) {
      const o = world.layout.objects.find((x) => x.id === id)!;
      const hx = o.x * T + 16, hy = o.y * T - 6 + 8;
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.32 + i / 3 + op.phase) % 1;
        const n = ph < 0.45 ? 3 : 4;
        const zx = Math.round(hx + 5 + ph * 8), zy = Math.round(hy - 4 - ph * 16);
        g.globalAlpha = Math.sin(ph * Math.PI) * 0.85;
        g.fillRect(zx, zy, n, 1); g.fillRect(zx, zy + n - 1, n, 1);
        for (let k = 1; k < n - 1; k++) g.fillRect(zx + n - 1 - k, zy + k, 1, 1);
      }
    }
    g.globalAlpha = 1;

    // particles
    for (const p of this.particles) {
      p.life += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      g.fillStyle = p.color;
      g.globalAlpha = 1 - p.life / p.max;
      g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    g.globalAlpha = 1;
    this.particles = this.particles.filter((p) => p.life < p.max);

    this.lighting(s, t, using, errorAt);
    if (s.editor) this.editorOverlay(s);
  }

  /** Selection brackets, alert beacon, attention marker. */
  decorate(g: G, op: Operator, s: Scene, t: number) {
    const x = Math.round(op.sx), y = Math.round(op.sy);
    const st = op.info.state;
    if (s.selected === op.id || s.hover === op.id) {
      const c = s.selected === op.id ? STATE_COLOR[st] : 'rgba(220,220,200,0.6)';
      g.fillStyle = c;
      const l = x - 9, r = x + 8, top = y - 27, b = y + 2;
      for (const [cx, cy, dx, dy] of [[l, top, 1, 1], [r, top, -1, 1], [l, b, 1, -1], [r, b, -1, -1]] as const) {
        g.fillRect(cx, cy, 3 * dx || 1, 1); g.fillRect(cx, cy, 1, 3 * dy || 1);
        if (dx < 0) g.fillRect(cx - 2, cy, 3, 1);
        if (dy < 0) g.fillRect(cx, cy - 2, 1, 3);
      }
    }
    if (st === 'ERROR' && !op.info.leaving) {
      const on = Math.floor(t * 4) % 2 === 0;
      g.fillStyle = on ? P.red : P.redD;
      g.fillRect(x - 1, y - 29, 3, 2);
      g.fillRect(x, y - 30, 1, 1);
      if (on) { g.fillStyle = 'rgba(255,90,95,0.5)'; g.fillRect(x - 2, y - 29, 1, 1); g.fillRect(x + 2, y - 29, 1, 1); }
    }
    if (op.info.attention && !op.info.leaving) {
      const bob = Math.round(Math.sin(t * 5) * 1);
      g.fillStyle = P.amber;
      g.fillRect(x - 1, y - 34 + bob, 3, 5);
      g.fillRect(x - 1, y - 28 + bob, 3, 2);
      g.fillStyle = P.dark;
      g.fillRect(x, y - 33 + bob, 1, 3);
      g.fillRect(x, y - 28 + bob, 1, 1);
    }
  }

  lighting(s: Scene, t: number, using: Map<string, number>, errorAt: PlacedObject[]) {
    const { world, assets } = s;
    const T = world.T;
    const lg = this.lg, g = this.g;
    const alarm = s.defcon <= 2;
    const amber = s.defcon === 3;
    const pulse = alarm ? 0.5 + 0.5 * Math.sin(t * 4) : 0;

    lg.globalCompositeOperation = 'source-over';
    lg.clearRect(0, 0, this.W, this.H);
    lg.fillStyle = alarm ? `rgba(26,3,4,${0.6 + pulse * 0.08})` : amber ? 'rgba(14,9,3,0.58)' : 'rgba(4,8,6,0.52)';
    lg.fillRect(0, 0, this.W, this.H);
    lg.globalCompositeOperation = 'destination-out';

    const glows: { x: number; y: number; r: number; color: string; a: number }[] = [];
    for (const L of world.layout.lights) {
      const flick = 0.92 + 0.08 * Math.sin(t * 13 + L.x * 3) * Math.sin(t * 7.3 + L.y);
      const r = L.r * T * (alarm ? 0.75 : 1);
      this.hole(L.x * T, L.y * T, r, 0.85 * flick);
      glows.push({ x: L.x * T, y: L.y * T, r, color: alarm ? '#ff6a5a' : L.color, a: 0.07 });
    }
    for (const o of world.layout.objects) {
      const d = assets.objects[o.type]?.def;
      if (!d?.glow) continue;
      let mode = using.get(o.id) ?? 0;
      if (alarm && d.modes === 3 && (o.type === 'wallScreen' || o.type === 'holoTable' || o.type === 'radarConsole' || o.type === 'briefingTable')) mode = 2;
      for (const gl of d.glow) {
        if (gl.modes && !gl.modes.includes(Math.min(mode, d.modes - 1))) continue;
        const p = gl.pulse ? 0.65 + 0.35 * Math.sin(t * gl.pulse * Math.PI) : 1;
        const x = o.x * T + gl.x, y = o.y * T - d.top + gl.y;
        this.hole(x, y, gl.r, 0.75 * p);
        glows.push({ x, y, r: gl.r, color: gl.color, a: 0.16 * p });
      }
    }
    for (const op of s.ops.values()) {
      if (op.info.state === 'ERROR' && !op.info.leaving) {
        const on = Math.floor(t * 4) % 2 === 0;
        glows.push({ x: op.sx, y: op.sy - 28, r: on ? 22 : 12, color: P.red, a: 0.3 });
        this.hole(op.sx, op.sy - 14, 18, 0.5);
      }
    }
    void errorAt;
    g.drawImage(this.light, 0, 0);

    // additive colour
    g.globalCompositeOperation = 'lighter';
    for (const gl of glows) {
      const grad = g.createRadialGradient(gl.x, gl.y, 0, gl.x, gl.y, gl.r);
      grad.addColorStop(0, hexA(gl.color, gl.a));
      grad.addColorStop(1, hexA(gl.color, 0));
      g.fillStyle = grad;
      g.fillRect(gl.x - gl.r, gl.y - gl.r, gl.r * 2, gl.r * 2);
    }
    // rotating beacons: all of them at DEFCON ≤ 2, amber slow at 3, server room only when someone is in ERROR
    const anyError = [...s.ops.values()].some((o) => o.info.state === 'ERROR' && !o.info.leaving);
    world.layout.beacons.forEach((b, i) => {
      const inServer = world.layout.zones.some((z) => z.state === 'ERROR' && b.x >= z.x && b.x <= z.x + z.w && b.y >= z.y - 1 && b.y <= z.y + z.h);
      const active = alarm || amber || (anyError && inServer);
      const bx = b.x * T, by = b.y * T;
      const color = alarm || (!amber && anyError) ? '#ff3b3b' : '#ffb347';
      g.fillStyle = active ? (Math.floor(t * 6 + i) % 2 ? color : '#5a1a1a') : '#3a2a20';
      g.fillRect(Math.round(bx) - 1, Math.round(by) - 1, 3, 2);
      if (!active) return;
      const a = t * (alarm ? 4.5 : 2.2) + i;
      const len = 7 * T;
      const grad = g.createRadialGradient(bx, by, 0, bx, by, len);
      grad.addColorStop(0, hexA(color, alarm ? 0.32 : 0.2));
      grad.addColorStop(1, hexA(color, 0));
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(bx, by);
      g.arc(bx, by, len, a - 0.35, a + 0.35);
      g.closePath();
      g.fill();
    });
    g.globalCompositeOperation = 'source-over';
  }

  hole(x: number, y: number, r: number, a: number) {
    const lg = this.lg;
    const grad = lg.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(0,0,0,${a})`);
    grad.addColorStop(0.6, `rgba(0,0,0,${a * 0.45})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    lg.fillStyle = grad;
    lg.fillRect(x - r, y - r, r * 2, r * 2);
  }

  editorOverlay(s: Scene) {
    const { world, assets } = s;
    const g = this.g, T = world.T;
    g.fillStyle = 'rgba(143,217,160,0.08)';
    for (let x = 0; x <= world.w; x++) g.fillRect(x * T, 0, 1, this.H);
    for (let y = 0; y <= world.h; y++) g.fillRect(0, y * T, this.W, 1);
    for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
      if (!world.canWalk(x, y) && world.tileKind(x, y) !== 'wall') { g.fillStyle = 'rgba(255,90,95,0.12)'; g.fillRect(x * T, y * T, T, T); }
    }
    for (const o of world.layout.objects) {
      const d = assets.objects[o.type]?.def;
      if (!d) continue;
      const sel = s.editSel?.kind === 'object' && s.editSel.id === o.id;
      g.strokeStyle = sel ? P.amberL : 'rgba(224,160,64,0.45)';
      g.lineWidth = 1;
      g.strokeRect(o.x * T + 0.5, o.y * T - d.top + 0.5, d.w * T - 1, d.h * T + d.top - 1);
    }
    for (const st of world.layout.stations) {
      const sel = s.editSel?.kind === 'station' && s.editSel.id === st.id;
      const c = STATE_COLOR[st.state];
      const x = st.x * T, y = st.y * T;
      g.fillStyle = hexA(c, sel ? 0.55 : 0.28);
      g.fillRect(x + 2, y + 2, T - 4, T - 4);
      g.fillStyle = c;
      const ax = x + 8, ay = y + 8;
      const [dx, dy] = st.facing === 'up' ? [0, -1] : st.facing === 'down' ? [0, 1] : st.facing === 'left' ? [-1, 0] : [1, 0];
      for (let i = 0; i < 5; i++) g.fillRect(ax + dx * i, ay + dy * i, 1, 1);
      if (sel) { g.strokeStyle = c; g.strokeRect(x + 0.5, y + 0.5, T - 1, T - 1); }
    }
    const sp = world.layout.spawn;
    g.strokeStyle = P.phos; g.setLineDash([2, 2]); g.strokeRect(sp.x * T + 0.5, sp.y * T + 0.5, 2 * T - 1, T - 1); g.setLineDash([]);
    for (const [x, y] of world.layout.patrol) { g.fillStyle = 'rgba(232,228,216,0.5)'; g.fillRect(x * T + 6, y * T + 6, 4, 4); }
  }
}

/** Top-down sleeper on the flat bunk sprite (origin = sprite top-left). */
function flatSleeper(g: G, p: OpPalette, x: number, y: number, f: number) {
  const b = [0, 1, 1, 0][f];
  const crown = p.head === 'beret' || p.head === 'cap' || p.head === 'helmet' ? p.hair : p.gear;
  const r = (rx: number, ry: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(x + rx, y + ry, w, h); };
  r(7 - b, 17, 18 + b * 2, 30, P.oliveL); r(7 - b, 17, 18 + b * 2, 2, P.paper);           // blanket lump, turned-down sheet
  for (let i = 0; i < 3; i++) r(9, 25 + i * 7, 14, 1, P.cloth);
  r(9, 13, 14, 4, p.uni); r(9, 13, 14, 1, p.uniL);                                       // shoulders
  r(12, 6, 8, 7, p.head === 'hood' ? '#121312' : p.skin); r(12, 6, 8, 2, crown);         // head on the pillow
  if (p.head !== 'hood') { r(13, 9, 2, 1, p.skinD); r(17, 9, 2, 1, p.skinD); }           // closed eyes
  if (p.head === 'mask') r(14, 10, 4, 2, '#2f3b3b');
}

function hexA(hex: string, a: number) {
  if (hex.startsWith('rgba')) return hex;
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
