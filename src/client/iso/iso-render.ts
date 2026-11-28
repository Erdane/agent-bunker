// Isometric renderer. Same world, same operators, same layout file as the flat view —
// only the projection and the art change. Free camera (pan + integer zoom).
//
//   screen x = (gx − gy)·16      screen y = (gx + gy)·8 − z       (g = tile coords)
//
// Depth: walls and objects get a static draw order (topological sort on their
// footprints); operators are slotted into it every frame.

import type { Assets } from '../assets.ts';
import { OPERATORS, P, STATE_COLOR } from '../art/palette.ts';
import { canvas, hashXY, rng, rect, px, type G } from '../art/pixel.ts';
import { CLIMB_S, WAKE_S, type Operator } from '../operators.ts';
import type { Scene } from '../render.ts';
import type { PlacedObject, Station, World } from '../world.ts';
import type { OpPalette } from '../art/palette.ts';
import { Iso, tex } from './isokit.ts';
import { buildBunkSheet, buildIsoObjects, buildWalls, SLEEP_HEAD, WALL_LOW, WALL_MID, WALL_TALL, type IsoSheet, type WallSprite } from './iso-objects.ts';
import { theme, type Emit, type Proj } from '../themes/theme.ts';
import { buildIsoOperatorSheet, IANCHOR, ICELL_H, ICELL_W, IHEAD, IPOSES, WALK_PX_PER_FRAME, isoRow, type IView } from './iso-operator.ts';

const SKIRT = 18;
const FACE_VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
const DECOR_Z = 24; // height of wall-mounted screens on the back wall

interface Static {
  x0: number; y0: number; x1: number; y1: number;       // footprint (tiles)
  bx0: number; by0: number; bx1: number; by1: number;   // screen bbox (iso px)
  obj?: PlacedObject;
  sheet?: IsoSheet;
  wall?: WallSprite;
  px: number; py: number;                               // draw position (iso px)
}
interface Tube { gx: number; gy: number; z: number }
interface Particle { gx: number; gy: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; color: string; grav: number }

export class IsoRenderer {
  world: World;
  assets: Assets;
  view!: HTMLCanvasElement;
  g!: G;
  light!: HTMLCanvasElement;
  lg!: G;
  floor!: HTMLCanvasElement;
  floorX = 0;
  floorY = 0;
  sheets: Record<string, IsoSheet>;
  walls: Record<string, WallSprite>;
  opSheets = new Map<string, HTMLCanvasElement>();
  bunkSheets = new Map<string, IsoSheet>(); // "lowerPal|upperPal" → bunk with sleepers
  statics: Static[] = [];
  decals: Static[] = [];                    // floor markings, drawn right after the floor
  private th = theme();
  private live = new Set(this.th.liveObjects);
  private alarmed = new Set(this.th.alarmObjects);
  private emitFn: Emit = (gx, gy, z, n, kind) => this.emit(gx, gy, z, n, kind);
  private projFn: Proj = (gx, gy, z) => this.proj(gx, gy, z);
  tubes: Tube[] = [];
  particles: Particle[] = [];
  doorOpen = 0;
  cam = { x: 0, y: 0, zoom: 1 };
  pxW = 1;
  pxH = 1;
  bounds = { x0: 0, y0: 0, x1: 0, y1: 0 };

  constructor(world: World, assets: Assets, flatFloor: HTMLCanvasElement) {
    this.world = world;
    this.assets = assets;
    this.sheets = buildIsoObjects(assets.procedural.objects);
    this.walls = this.th.walls?.() ?? buildWalls();
    for (const p of OPERATORS) this.opSheets.set(p.id, this.th.isoOperator?.(p) ?? buildIsoOperatorSheet(p));
    this.bakeFloor(flatFloor);
    this.rebuild();
    const { w, h } = world;
    this.bounds = { x0: -h * 16, y0: -WALL_TALL - 20, x1: w * 16, y1: (w + h) * 8 + SKIRT };
  }

  // ─── projection ───────────────────────────────────────────────────────────────
  proj(gx: number, gy: number, z = 0): [number, number] {
    return [(gx - gy) * 16, (gx + gy) * 8 - z];
  }
  /** Device pixel on the canvas → tile coordinates on the floor plane. */
  unproject(dx: number, dy: number): { gx: number; gy: number } {
    const X = dx / this.cam.zoom + this.left, Y = dy / this.cam.zoom + this.top;
    return { gx: (X / 16 + Y / 8) / 2, gy: (Y / 8 - X / 16) / 2 };
  }
  get vw() { return Math.ceil(this.pxW / this.cam.zoom); }
  get vh() { return Math.ceil(this.pxH / this.cam.zoom); }
  get left() { return Math.round(this.cam.x - this.vw / 2); }
  get top() { return Math.round(this.cam.y - this.vh / 2); }
  /** Iso px → fraction of the frame (for DOM labels). */
  frac(X: number, Y: number): [number, number] {
    return [((X - this.left) * this.cam.zoom) / this.pxW, ((Y - this.top) * this.cam.zoom) / this.pxH];
  }
  opPos(op: Operator): [number, number] {
    return this.proj(op.sx / 16, (op.sy + 2) / 16 - 0.5);
  }

  // ─── camera ───────────────────────────────────────────────────────────────────
  resize(pxW: number, pxH: number) {
    const first = this.pxW === 1;
    this.pxW = pxW; this.pxH = pxH;
    if (first) {
      this.fit();
      // start one step closer when a good half of the bunker still fits: nicer pixels, pan for the rest
      const b = this.bounds;
      if (this.cam.zoom === 1 && Math.min(pxW / (b.x1 - b.x0), pxH / (b.y1 - b.y0)) >= 1.12) this.cam.zoom = 2;
    }
    this.alloc();
  }
  private alloc() {
    if (this.view && this.view.width === this.vw && this.view.height === this.vh) return;
    [this.view, this.g] = canvas(this.vw, this.vh);
    [this.light, this.lg] = canvas(this.vw, this.vh);
  }
  fit() {
    const b = this.bounds;
    const z = Math.min(this.pxW / (b.x1 - b.x0 + 24), this.pxH / (b.y1 - b.y0 + 24));
    this.cam.zoom = Math.max(1, Math.floor(z));
    this.cam.x = (b.x0 + b.x1) / 2;
    this.cam.y = (b.y0 + b.y1) / 2;
    this.alloc();
  }
  pan(dxDev: number, dyDev: number) {
    const b = this.bounds;
    this.cam.x = Math.max(b.x0, Math.min(b.x1, this.cam.x - dxDev / this.cam.zoom));
    this.cam.y = Math.max(b.y0, Math.min(b.y1, this.cam.y - dyDev / this.cam.zoom));
  }
  /** Zoom by whole steps, keeping the point under the cursor fixed. */
  zoomAt(step: number, dx = this.pxW / 2, dy = this.pxH / 2) {
    const z = Math.max(1, Math.min(8, this.cam.zoom + step));
    if (z === this.cam.zoom) return;
    const wx = dx / this.cam.zoom + this.cam.x - this.pxW / this.cam.zoom / 2;
    const wy = dy / this.cam.zoom + this.cam.y - this.pxH / this.cam.zoom / 2;
    this.cam.zoom = z;
    this.cam.x = wx - dx / z + this.pxW / z / 2;
    this.cam.y = wy - dy / z + this.pxH / z / 2;
    this.pan(0, 0);
    this.alloc();
  }

  // ─── static geometry ──────────────────────────────────────────────────────────
  private bakeFloor(flat: HTMLCanvasElement) {
    const w = this.world.w * 16, h = this.world.h * 16;
    const strata = (len: number) => tex(len, SKIRT, (g) => {
      for (let y = 0; y < SKIRT; y++) rect(g, 0, y, len, 1, `rgb(${34 - y},${36 - y},${31 - y})`);
      rect(g, 0, 0, len, 1, '#4a4d44'); rect(g, 0, 1, len, 1, '#33362f');
      const r = rng(len);
      for (let i = 0; i < len * 1.5; i++) px(g, Math.floor(r() * len), 3 + Math.floor(r() * (SKIRT - 4)), r() < 0.5 ? '#16170f' : '#2c2e27');
      for (let x = 0; x < len; x += 16) rect(g, x, 2, 1, SKIRT - 2, '#191a14');
    });
    const world = this.world, edge = this.th.slabEdge;
    const faces = edge
      ? { left: edge(w, SKIRT, (c) => world.tileKind(c, world.h - 1) === 'void'), right: edge(h, SKIRT, (c) => world.tileKind(world.w - 1, c) === 'void') }
      : { left: strata(w), right: strata(h) };
    const iso = new Iso(w, h, SKIRT, 0);
    iso.box(0, 0, 0, w, h, SKIRT, P.floor, { bevel: false, top: flat, ...faces });
    this.floor = iso.toCanvas();
    this.floorX = -iso.ox;
    this.floorY = -(iso.oy - SKIRT);
  }

  wallHeight(x: number, y: number): number {
    const { w, h } = this.world;
    if (x === 0 || y === 0) return WALL_TALL;
    if (x === w - 1 || y === h - 1) return WALL_LOW;
    return WALL_MID;
  }

  /** Recompute wall sprites, draw order and tube lights (after any layout edit). */
  rebuild() {
    const world = this.world;
    const list: Static[] = [];
    this.decals = [];
    this.tubes = [];
    const open = (x: number, y: number) => { const k = world.tileKind(x, y); return k !== 'wall' && k !== 'void'; };
    const decorTiles = new Set<string>();
    for (const o of world.layout.objects) {
      const s = this.sheets[o.type];
      if (s?.wall) for (let i = 0; i < s.def.w; i++) decorTiles.add(`${o.x + i},${o.y}`);
    }
    for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
      if (world.tileKind(x, y) !== 'wall') continue;
      const h = this.wallHeight(x, y);
      let key = `${h}:plain`;
      if (h === WALL_TALL) {
        const n = hashXY(x, y, 9);
        const south = open(x, y + 1), east = open(x + 1, y);
        if (decorTiles.has(`${x},${y}`)) key = `${h}:plain`;
        else if (south && x % 4 === 2) { key = `${h}:lightL`; this.tubes.push({ gx: x + 0.5, gy: y + 1, z: WALL_TALL - 15 }); }
        else if (east && !south && y % 4 === 2) { key = `${h}:lightR`; this.tubes.push({ gx: x + 1, gy: y + 0.5, z: WALL_TALL - 15 }); }
        else key = `${h}:${n < 0.4 ? 'plain' : n < 0.62 ? 'bolts' : n < 0.74 ? 'vent' : n < 0.88 ? 'pipe' : 'stripe'}`;
      } else if (hashXY(x, y, 4) < 0.3) key = `${h}:bolts`;
      const spr = this.walls[key];
      const [X, Y] = this.proj(x, y);
      list.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, wall: spr, px: X - spr.ax, py: Y - spr.ay, bx0: X - 16, bx1: X + 16, by0: Y - h, by1: Y + 16 });
    }
    for (const o of world.layout.objects) {
      const s = this.sheets[o.type];
      if (!s) continue;
      if (s.wall) {
        const [X, Y] = this.proj(o.x, o.y + 1, DECOR_Z);
        list.push({ x0: o.x, y0: o.y + 1, x1: o.x + s.def.w, y1: o.y + 1, obj: o, sheet: s, px: X - s.ax, py: Y - s.ay, bx0: X, bx1: X + s.def.w * 16, by0: Y - s.ch, by1: Y + s.def.w * 8 });
      } else if (!s.def.solid && s.def.top === 0) {
        // a floor marking (not solid, no height: a painted box, a start line) goes under everyone
        const [X, Y] = this.proj(o.x, o.y);
        this.decals.push({ x0: o.x, y0: o.y, x1: o.x + s.def.w, y1: o.y + s.def.h, obj: o, sheet: s, px: X - s.ax, py: Y - s.ay, bx0: X - s.ax, bx1: X - s.ax + s.cw, by0: Y - s.ay, by1: Y - s.ay + s.ch });
      } else {
        const [X, Y] = this.proj(o.x, o.y);
        list.push({ x0: o.x, y0: o.y, x1: o.x + s.def.w, y1: o.y + s.def.h, obj: o, sheet: s, px: X - s.ax, py: Y - s.ay, bx0: X - s.ax, bx1: X - s.ax + s.cw, by0: Y - s.ay, by1: Y - s.ay + s.ch });
      }
    }
    this.statics = topoSort(list);
  }

  // ─── frame ────────────────────────────────────────────────────────────────────
  emit(gx: number, gy: number, z: number, n: number, kind: 'spark' | 'steam' | 'smoke') {
    for (let i = 0; i < n; i++) {
      if (kind === 'spark') this.particles.push({ gx, gy, z, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.3) * 3, vz: 20 + Math.random() * 50, life: 0, max: 0.4 + Math.random() * 0.35, color: Math.random() < 0.5 ? P.amberL : P.white, grav: 190 });
      else this.particles.push({ gx: gx + (Math.random() - 0.5) * 0.1, gy, z, vx: 0.05, vy: -0.05, vz: kind === 'steam' ? 9 : 7, life: 0, max: kind === 'steam' ? 1.5 : 2.4, color: kind === 'steam' ? 'rgba(225,225,215,0.5)' : 'rgba(125,125,115,0.5)', grav: 0 });
    }
  }

  frame(s: Scene, t: number, dt: number) {
    const { world } = s;
    const g = this.g;
    const alarm = s.defcon === 1;
    const L = this.left, T = this.top;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.th.background) this.th.background(g, this.vw, this.vh, t);
    else { g.fillStyle = '#040605'; g.fillRect(0, 0, this.vw, this.vh); }
    g.translate(-L, -T);
    g.drawImage(this.floor, this.floorX, this.floorY);
    for (const d of this.decals) {
      const sh = d.sheet!, frame = Math.floor(t * sh.fps) % sh.frames;
      g.drawImage(sh.img, frame * sh.cw, 0, sh.cw, sh.ch, d.px, d.py, sh.cw, sh.ch);
    }

    // objects in use
    const using = new Map<string, number>();
    for (const op of s.ops.values()) {
      if (!op.arrived || !op.station || op.info.leaving) continue;
      const o = world.objectFor(op.station);
      if (!o) continue;
      const mode = op.info.state === 'ERROR' ? 2 : op.info.state === 'IDLE' ? 0 : 1;
      using.set(o.id, Math.max(using.get(o.id) ?? 0, mode));
    }
    const modeOf = (o: PlacedObject, sh: IsoSheet) => {
      let m = using.get(o.id) ?? 0;
      if (this.live.has(o.type)) m = Math.max(m, 1);
      if (alarm && sh.modes === 3 && (o.type === 'wallScreen' || o.type === 'holoTable' || o.type === 'radarConsole' || o.type === 'briefingTable' || this.alarmed.has(o.type))) m = 2;
      return Math.min(m, sh.modes - 1);
    };

    // who is asleep in which bunk (after the climb-in)
    const beds = new Map<string, { lower?: OpPalette; upper?: OpPalette }>();
    const sleepers: { op: Operator; o: PlacedObject; upper: boolean }[] = [];
    for (const op of s.ops.values()) {
      if (op.asleepFor(t) < CLIMB_S) continue;
      const o = world.objectFor(op.sleepIn!);
      if (o?.type !== 'bunk') continue;
      const upper = op.sleepIn!.bunk === 'upper';
      const e = beds.get(o.id) ?? {};
      e[upper ? 'upper' : 'lower'] = OPERATORS[op.info.variant % OPERATORS.length];
      beds.set(o.id, e);
      sleepers.push({ op, o, upper });
    }

    const sp = world.layout.spawn;
    const near = [...s.ops.values()].some((o) => Math.abs(o.x - (sp.x * 16 + 16)) < 40 && Math.abs(o.y - (sp.y * 16 + 16)) < 40);
    this.doorOpen = Math.max(0, Math.min(1, this.doorOpen + (near ? dt * 2 : -dt * 1.2)));

    // slot operators into the static order
    const slots = new Map<number, Operator[]>();
    for (const op of s.ops.values()) {
      const gx = op.sx / 16, gy = (op.sy + 2) / 16 - 0.5;
      const [X, Y] = this.proj(gx, gy);
      let lo = -1;
      for (let i = 0; i < this.statics.length; i++) {
        const it = this.statics[i];
        if (X + 16 < it.bx0 || X - 16 > it.bx1 || Y < it.by0 || Y - IHEAD - 2 > it.by1) continue;
        if (gx >= it.x1 - 0.01 || gy >= it.y1 - 0.01) lo = i;
      }
      const list = slots.get(lo + 1) ?? [];
      list.push(op);
      slots.set(lo + 1, list);
    }
    const drawOps = (i: number) => {
      const list = slots.get(i);
      if (!list) return;
      list.sort((a, b) => a.sx + a.sy - (b.sx + b.sy));
      for (const op of list) this.drawOp(g, op, s, t);
    };

    for (let i = 0; i < this.statics.length; i++) {
      drawOps(i);
      const it = this.statics[i];
      if (it.bx1 < L || it.bx0 > L + this.vw || it.by1 < T || it.by0 > T + this.vh) continue;
      if (it.wall) { g.drawImage(it.wall.img, it.px, it.py); continue; }
      const o = it.obj!;
      const bed = beds.get(o.id);
      const sh = bed ? this.bunkSheet(bed.lower, bed.upper) : it.sheet!;
      const mode = modeOf(o, sh);
      const frame = o.type === 'blastDoor' ? Math.round(this.doorOpen * (sh.frames - 1)) : Math.floor(t * sh.fps + hashXY(o.x, o.y) * 7) % sh.frames;
      g.drawImage(sh.img, frame * sh.cw, mode * sh.ch, sh.cw, sh.ch, it.px, it.py, sh.cw, sh.ch);
      if (o.type === 'coffee' && Math.random() < dt * 1.5) this.emit(o.x + 0.45, o.y + 0.35, 26, 1, 'steam');
      if (o.type === 'generator' && Math.random() < dt * 3) this.emit(o.x + 0.5, o.y + 0.7, 32, 1, 'smoke');
      if (o.type === 'serverRack' && mode === 2 && Math.random() < dt * 5) this.emit(o.x + 0.5, o.y + 1.95, 10 + Math.random() * 28, 3, 'spark');
      this.th.emit?.(o.type, mode, o, dt, this.emitFn);
    }
    drawOps(this.statics.length);

    for (const p of this.particles) {
      p.life += dt; p.vz -= p.grav * dt; p.gx += p.vx * dt; p.gy += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt);
      const [X, Y] = this.proj(p.gx, p.gy, p.z);
      g.globalAlpha = 1 - p.life / p.max;
      g.fillStyle = p.color;
      g.fillRect(Math.round(X), Math.round(Y), 1, 1);
    }
    g.globalAlpha = 1;
    this.particles = this.particles.filter((p) => p.life < p.max);
    this.th.ambient?.(g, t, dt, this.projFn);

    this.lighting(s, t, modeOf);
    this.zzz(g, sleepers, t);
    if (s.editor) this.editorOverlay(s);
  }

  private bunkSheet(lower?: OpPalette, upper?: OpPalette): IsoSheet {
    const key = `${lower?.id ?? '-'}|${upper?.id ?? '-'}`;
    let sh = this.bunkSheets.get(key);
    if (!sh) { sh = buildBunkSheet(lower, upper); this.bunkSheets.set(key, sh); }
    return sh;
  }

  /** Little Z's drifting up from each sleeper's pillow (drawn over the lighting). */
  private zzz(g: G, sleepers: { op: Operator; o: PlacedObject; upper: boolean }[], t: number) {
    const Z4 = ['####', '..#.', '.#..', '####'], Z5 = ['#####', '...#.', '..#..', '.#...', '#####'];
    g.fillStyle = '#e8e4d8';
    for (const { op, o, upper } of sleepers) {
      const h = SLEEP_HEAD[upper ? 'upper' : 'lower'];
      const [X, Y] = this.proj(o.x + h.x / 16, o.y + h.y / 16, h.z);
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.32 + i / 3 + op.phase) % 1;
        const glyph = ph < 0.45 ? Z4 : Z5;
        const zx = Math.round(X + 4 + ph * 9 + Math.sin(ph * 6) * 1.5), zy = Math.round(Y - 6 - ph * 22);
        g.globalAlpha = Math.sin(ph * Math.PI) * 0.85;
        glyph.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === '#') g.fillRect(zx + x, zy + y, 1, 1); });
      }
    }
    g.globalAlpha = 1;
  }

  private drawOp(g: G, op: Operator, s: Scene, t: number) {
    // climbing into a bunk / hopping out: slide toward the bed, rise, fade
    let pose = op.pose, shift = 0, lift = 0, fade = 1, bed: Station | undefined;
    const asleep = op.asleepFor(t);
    if (asleep >= 0) {
      bed = op.sleepIn;
      const k = Math.min(1, asleep / CLIMB_S);
      pose = 'idle'; shift = k * 10; lift = k * (bed?.bunk === 'upper' ? 24 : 7);
      fade = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
    } else if (t - op.wokeAt < WAKE_S && op.wokeFrom) {
      bed = op.wokeFrom;
      const k = (t - op.wokeAt) / WAKE_S;
      shift = (1 - k) * 8; lift = (1 - k) * (bed.bunk === 'upper' ? 22 : 6); fade = Math.min(1, k * 1.6);
    }
    const [fx, fy] = bed ? FACE_VEC[bed.facing] : [0, 0];
    const [X0, Y0] = this.proj((op.sx + fx * shift) / 16, (op.sy + 2 + fy * shift) / 16 - 0.5, lift);
    const [SX, SY] = this.opPos(op);
    const X = Math.round(X0), Y = Math.round(Y0);
    const pal = OPERATORS[op.info.variant % OPERATORS.length];
    const sheet = this.opSheets.get(pal.id)!;
    const a = IPOSES[pose];
    const frame = pose === 'walk' ? Math.floor(op.walkDist / WALK_PX_PER_FRAME) % a.frames : Math.floor((t + op.phase) * a.fps) % a.frames;
    // settle: drop into the chair, small dip when stopping at a station
    const since = t - op.arrivedAt;
    const seated = pose === 'sit' || pose === 'type';
    const settle = op.arrived && since < 0.24 && !bed ? Math.round((seated ? -5 : -1) * (1 - since / 0.24)) : 0;
    // grid facing → view: +x front, +y front mirrored, −x back, −y back mirrored
    const view: IView = op.dir === 'right' || op.dir === 'down' ? 'front' : 'back';
    const flip = op.dir === 'down' || op.dir === 'up';
    const row = isoRow(pose, view);
    if (fade > 0) {
      g.globalAlpha = op.alpha * 0.4 * fade;
      g.fillStyle = '#000';
      g.fillRect(Math.round(SX) - 8, Math.round(SY) - 2, 16, 3); g.fillRect(Math.round(SX) - 5, Math.round(SY) - 3, 10, 5);
      g.globalAlpha = op.alpha * fade;
      if (flip) {
        g.save();
        g.translate(X + IANCHOR[0], Y - IANCHOR[1] + settle);
        g.scale(-1, 1);
        g.drawImage(sheet, frame * ICELL_W, row * ICELL_H, ICELL_W, ICELL_H, 0, 0, ICELL_W, ICELL_H);
        g.restore();
      } else g.drawImage(sheet, frame * ICELL_W, row * ICELL_H, ICELL_W, ICELL_H, X - IANCHOR[0], Y - IANCHOR[1] + settle, ICELL_W, ICELL_H);
    }
    g.globalAlpha = 1;

    const st = op.info.state;
    if (s.selected === op.id || s.hover === op.id) {
      // selection ring on the floor
      g.strokeStyle = s.selected === op.id ? STATE_COLOR[st] : 'rgba(220,220,200,0.55)';
      g.lineWidth = 1;
      g.beginPath(); g.ellipse(Math.round(SX) + 0.5, Math.round(SY) - 0.5, 14, 7, 0, 0, Math.PI * 2); g.stroke();
    }
    if (op.info.leaving) return;
    if (st === 'ERROR') {
      const on = Math.floor(t * 4) % 2 === 0;
      g.fillStyle = on ? P.red : P.redD;
      g.fillRect(X - 1, Y - IHEAD - 5, 3, 3); g.fillRect(X, Y - IHEAD - 6, 1, 1);
    }
    if (op.info.attention) {
      const bob = Math.round(Math.sin(t * 5));
      g.fillStyle = P.amber; g.fillRect(X - 2, Y - IHEAD - 12 + bob, 4, 6); g.fillRect(X - 2, Y - IHEAD - 5 + bob, 4, 2);
      g.fillStyle = P.dark; g.fillRect(X - 1, Y - IHEAD - 11 + bob, 2, 4); g.fillRect(X - 1, Y - IHEAD - 5 + bob, 2, 1);
    }
  }

  // ─── lighting ─────────────────────────────────────────────────────────────────
  private lighting(s: Scene, t: number, modeOf: (o: PlacedObject, sh: IsoSheet) => number) {
    const { world } = s;
    const g = this.g, lg = this.lg;
    const L = this.left, T = this.top;
    const alarm = s.defcon <= 2, amber = s.defcon === 3;
    const pulse = alarm ? 0.5 + 0.5 * Math.sin(t * 4) : 0;
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.globalCompositeOperation = 'source-over';
    lg.clearRect(0, 0, this.vw, this.vh);
    // 5 calm · 4 dimmed, lamps blink · 3 amber sweep · 2 red sweep · 1 darker, faster, screens red
    const d = s.defcon;
    lg.fillStyle = this.th.overlay?.(d, pulse) ?? (d === 1 ? `rgba(26,2,3,${0.6 + pulse * 0.1})` : d === 2 ? `rgba(20,3,3,${0.5 + pulse * 0.05})` : amber ? 'rgba(12,8,2,0.5)' : d === 4 ? 'rgba(6,7,4,0.5)' : 'rgba(3,6,5,0.42)');
    lg.fillRect(0, 0, this.vw, this.vh);
    lg.globalCompositeOperation = 'destination-out';
    lg.translate(-L, -T);

    type Glow = { x: number; y: number; r: number; color: string; a: number; floor?: boolean };
    const glows: Glow[] = [];
    // ceiling lamps → pools on the floor
    for (const l of world.layout.lights) {
      const [X, Y] = this.proj(l.x, l.y);
      const flick = 0.93 + 0.07 * Math.sin(t * 13 + l.x * 3) * Math.sin(t * 7.3 + l.y);
      const r = l.r * 17 * (alarm ? 0.8 : 1);
      this.hole(X, Y, r, 0.8 * flick, true);
      glows.push({ x: X, y: Y, r, color: alarm ? '#ff6a5a' : l.color, a: 0.05, floor: true });
    }
    // wall tubes: bright spot on the wall + pool spilling on the floor in front
    for (const tb of this.tubes) {
      const flick = hashXY(Math.floor(t * 9), Math.round(tb.gx * 7 + tb.gy * 13)) < 0.012 ? 0.5 : 1;
      const [X, Y] = this.proj(tb.gx, tb.gy, tb.z);
      const [FX, FY] = this.proj(tb.gx + 0.9, tb.gy + 0.9);
      this.hole(X, Y, 30, 0.9 * flick, false);
      this.hole(FX, FY, 70, 0.62 * flick, true);
      glows.push({ x: X, y: Y, r: 26, color: alarm ? '#ff8a6a' : '#ffeebb', a: 0.2 * flick });
      glows.push({ x: FX, y: FY, r: 60, color: alarm ? '#ff6a5a' : '#ffe6a8', a: 0.07 * flick, floor: true });
    }
    for (const it of this.statics) {
      const sh = it.sheet, o = it.obj;
      if (!sh || !o || !sh.glow.length) continue;
      const mode = modeOf(o, sh);
      for (const gl of sh.glow) {
        if (gl.modes && !gl.modes.includes(mode)) continue;
        const p = gl.pulse ? 0.65 + 0.35 * Math.sin(t * gl.pulse * Math.PI) : 1;
        const [X, Y] = sh.wall ? this.proj(o.x + gl.x / 16, o.y + 1, DECOR_Z + gl.z) : this.proj(o.x + gl.x / 16, o.y + gl.y / 16, gl.z);
        this.hole(X, Y, gl.r, 0.8 * p, false);
        glows.push({ x: X, y: Y, r: gl.r, color: gl.color, a: 0.2 * p });
      }
    }
    for (const op of s.ops.values()) {
      if (op.info.state !== 'ERROR' || op.info.leaving) continue;
      const [X, Y] = this.opPos(op);
      const on = Math.floor(t * 4) % 2 === 0;
      this.hole(X, Y - 22, 28, 0.5, false);
      glows.push({ x: X, y: Y - IHEAD - 4, r: on ? 26 : 14, color: P.red, a: 0.32 });
    }
    lg.setTransform(1, 0, 0, 1, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.light, 0, 0);

    g.globalCompositeOperation = 'lighter';
    for (const gl of glows) {
      g.setTransform(1, 0, 0, gl.floor ? 0.5 : 1, -L, -T + (gl.floor ? gl.y * 0.5 : 0));
      const y = gl.floor ? gl.y : gl.y;
      const grad = g.createRadialGradient(gl.x, y, 0, gl.x, y, gl.r);
      grad.addColorStop(0, hexA(gl.color, gl.a));
      grad.addColorStop(1, hexA(gl.color, 0));
      g.fillStyle = grad;
      g.fillRect(gl.x - gl.r, y - gl.r, gl.r * 2, gl.r * 2);
    }
    // beacons: lamp on a short mast + sweep across the floor (squashed to the iso plane)
    const anyError = [...s.ops.values()].some((o) => o.info.state === 'ERROR' && !o.info.leaving);
    world.layout.beacons.forEach((b, i) => {
      const inServer = world.layout.zones.some((z) => z.state === 'ERROR' && b.x >= z.x && b.x <= z.x + z.w && b.y >= z.y - 1 && b.y <= z.y + z.h);
      const sweep = alarm || amber || (anyError && inServer);
      const active = sweep || s.defcon === 4;
      const color = alarm || (!amber && anyError) ? '#ff3b3b' : '#ffb347';
      const [X, Y] = this.proj(b.x, b.y, 0);
      g.setTransform(1, 0, 0, 1, -L, -T);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#2a2c27'; g.fillRect(Math.round(X), Math.round(Y) - 12, 1, 12);
      g.fillStyle = active ? (Math.floor(t * 6 + i) % 2 ? color : '#5a1a1a') : '#3a2a20';
      g.fillRect(Math.round(X) - 1, Math.round(Y) - 15, 3, 3);
      g.globalCompositeOperation = 'lighter';
      if (!sweep) return;
      const a = t * (s.defcon === 1 ? 5.5 : alarm ? 3 : 2.2) + i;
      const len = 120;
      g.setTransform(1, 0, 0, 0.5, -L, -T + Y * 0.5);
      const grad = g.createRadialGradient(X, Y, 0, X, Y, len);
      grad.addColorStop(0, hexA(color, alarm ? 0.34 : 0.22));
      grad.addColorStop(1, hexA(color, 0));
      g.fillStyle = grad;
      g.beginPath(); g.moveTo(X, Y); g.arc(X, Y, len, a - 0.4, a + 0.4); g.closePath(); g.fill();
    });
    g.globalCompositeOperation = 'source-over';
    g.setTransform(1, 0, 0, 1, -L, -T);
  }

  /** Punch light into the darkness layer; `floor` squashes it onto the ground plane. */
  private hole(x: number, y: number, r: number, a: number, floor: boolean) {
    const lg = this.lg;
    lg.save();
    if (floor) { lg.translate(0, y * 0.5); lg.scale(1, 0.5); }
    const grad = lg.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(0,0,0,${a})`);
    grad.addColorStop(0.55, `rgba(0,0,0,${a * 0.5})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    lg.fillStyle = grad;
    lg.fillRect(x - r, y - r, r * 2, r * 2);
    lg.restore();
  }

  // ─── editor overlay ───────────────────────────────────────────────────────────
  private diamond(g: G, x0: number, y0: number, x1: number, y1: number) {
    const a = this.proj(x0, y0), b = this.proj(x1, y0), c = this.proj(x1, y1), d = this.proj(x0, y1);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.lineTo(d[0], d[1]); g.closePath();
  }
  private editorOverlay(s: Scene) {
    const { world } = s;
    const g = this.g;
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(143,217,160,0.10)';
    g.beginPath();
    for (let x = 0; x <= world.w; x++) { const a = this.proj(x, 0), b = this.proj(x, world.h); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
    for (let y = 0; y <= world.h; y++) { const a = this.proj(0, y), b = this.proj(world.w, y); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
    g.stroke();
    for (const o of world.layout.objects) {
      const d = this.sheets[o.type]?.def;
      if (!d) continue;
      const sel = s.editSel?.kind === 'object' && s.editSel.id === o.id;
      this.diamond(g, o.x, o.y, o.x + d.w, o.y + (d.wall ? 1 : d.h));
      g.strokeStyle = sel ? P.amberL : 'rgba(224,160,64,0.5)';
      if (sel) { g.fillStyle = 'rgba(224,160,64,0.2)'; g.fill(); }
      g.stroke();
    }
    for (const st of world.layout.stations) {
      const sel = s.editSel?.kind === 'station' && s.editSel.id === st.id;
      const c = STATE_COLOR[st.state];
      this.diamond(g, st.x + 0.12, st.y + 0.12, st.x + 0.88, st.y + 0.88);
      g.fillStyle = hexA(c, sel ? 0.6 : 0.3); g.fill();
      g.strokeStyle = c; if (sel) g.stroke();
      const [dx, dy] = st.facing === 'up' ? [0, -1] : st.facing === 'down' ? [0, 1] : st.facing === 'left' ? [-1, 0] : [1, 0];
      const a = this.proj(st.x + 0.5, st.y + 0.5), b = this.proj(st.x + 0.5 + dx * 0.45, st.y + 0.5 + dy * 0.45);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokeStyle = c; g.stroke();
    }
    const sp = world.layout.spawn;
    this.diamond(g, sp.x, sp.y, sp.x + 2, sp.y + 1);
    g.setLineDash([2, 2]); g.strokeStyle = P.phos; g.stroke(); g.setLineDash([]);
    for (const [x, y] of world.layout.patrol) { const [X, Y] = this.proj(x + 0.5, y + 0.5); g.fillStyle = 'rgba(232,228,216,0.6)'; g.fillRect(X - 1, Y - 1, 3, 2); }
  }
}

/** Painter's order for footprints: a is drawn before b when b is in front of a. */
function topoSort(list: Static[]): Static[] {
  const n = list.length;
  const inFront = (a: Static, b: Static) => a.x0 >= b.x1 || a.y0 >= b.y1; // a in front of b
  const overlap = (a: Static, b: Static) => a.bx0 < b.bx1 && b.bx0 < a.bx1 && a.by0 < b.by1 && b.by0 < a.by1;
  const after: number[][] = list.map(() => []);
  const indeg = new Array(n).fill(0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = list[i], b = list[j];
    if (!overlap(a, b)) continue;
    const ab = inFront(b, a), ba = inFront(a, b);
    if (ab && !ba) { after[i].push(j); indeg[j]++; }
    else if (ba && !ab) { after[j].push(i); indeg[i]++; }
  }
  const depth = (s: Static) => s.x1 + s.y1;
  const ready = list.map((_, i) => i).filter((i) => indeg[i] === 0);
  const done = new Uint8Array(n);
  const out: Static[] = [];
  while (out.length < n) {
    if (!ready.length) { // cycle (overlapping footprints while editing): release the farthest remaining item
      let best = -1;
      for (let i = 0; i < n; i++) if (!done[i] && (best < 0 || depth(list[i]) < depth(list[best]))) best = i;
      ready.push(best);
    }
    let bi = 0;
    for (let k = 1; k < ready.length; k++) if (depth(list[ready[k]]) < depth(list[ready[bi]])) bi = k;
    const i = ready.splice(bi, 1)[0];
    if (done[i]) continue;
    done[i] = 1;
    out.push(list[i]);
    for (const j of after[i]) if (--indeg[j] === 0 && !done[j]) ready.push(j);
  }
  return out;
}

function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
