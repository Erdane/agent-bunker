// World model: floor plan, walkable grid, A* paths and station booking.

import type { AgentState } from '../shared/protocol.ts';
import type { Assets } from './assets.ts';
import type { Pose } from './art/operator.ts';

export type Facing = 'up' | 'down' | 'left' | 'right';

export interface Station {
  id: string;
  state: AgentState;
  x: number;
  y: number;
  facing: Facing;
  pose: Pose;
  dx?: number;
  dy?: number;
  /** pose 'sleep' only: which bed of the bunk the operator climbs into (default lower). */
  bunk?: 'lower' | 'upper';
  /** Head-of-table spot: leads take these first, sub-agents take the other seats first. */
  lead?: boolean;
}

export interface PlacedObject { id: string; type: string; x: number; y: number }
export interface Zone { name: string; state?: AgentState; x: number; y: number; w: number; h: number }
export interface Light { x: number; y: number; r: number; color: string }

export interface Layout {
  tileSize: number;
  width: number;
  height: number;
  legend: Record<string, string>;
  tiles: string[];
  spawn: { x: number; y: number };
  zones: Zone[];
  objects: PlacedObject[];
  stations: Station[];
  patrol: [number, number][];
  lights: Light[];
  beacons: { x: number; y: number }[];
}

export class World {
  layout: Layout;
  assets: Assets;
  w: number;
  h: number;
  T: number;
  kind: string[][] = [];
  walk: boolean[] = [];
  booked = new Map<string, string>(); // station id → agent id
  overflow = new Map<string, string>(); // "x,y" → agent id

  constructor(layout: Layout, assets: Assets) {
    this.layout = layout;
    this.assets = assets;
    this.w = layout.width;
    this.h = layout.height;
    this.T = layout.tileSize ?? 16;
    this.rebuild();
  }

  rebuild(): void {
    const L = this.layout;
    this.kind = [];
    for (let y = 0; y < this.h; y++) {
      const row: string[] = [];
      for (let x = 0; x < this.w; x++) row.push(L.legend[L.tiles[y]?.[x] ?? ' '] ?? 'void');
      this.kind.push(row);
    }
    this.walk = new Array(this.w * this.h).fill(false);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const k = this.kind[y][x];
      this.walk[y * this.w + x] = k !== 'wall' && k !== 'void';
    }
    for (const o of L.objects) {
      const def = this.assets.objects[o.type]?.def;
      if (!def || !def.solid) continue;
      for (let y = o.y; y < o.y + def.h; y++) for (let x = o.x; x < o.x + def.w; x++) this.setWalk(x, y, false);
    }
    // stations, spawn and patrol points are always reachable spots
    for (const s of L.stations) this.setWalk(s.x, s.y, this.kind[s.y]?.[s.x] !== 'wall');
  }

  setWalk(x: number, y: number, v: boolean) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.walk[y * this.w + x] = v;
  }
  canWalk(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.walk[y * this.w + x];
  }
  tileKind(x: number, y: number) { return this.kind[y]?.[x] ?? 'void'; }

  /** 4-way A* on tiles. Returns tile path excluding the start, or null. */
  path(sx: number, sy: number, tx: number, ty: number): [number, number][] | null {
    if (sx === tx && sy === ty) return [];
    if (!this.canWalk(tx, ty)) return null;
    const W = this.w, N = W * this.h;
    const g = new Float32Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open: number[] = [];
    const f = new Float32Array(N).fill(Infinity);
    const start = sy * W + sx, goal = ty * W + tx;
    g[start] = 0; f[start] = Math.abs(tx - sx) + Math.abs(ty - sy);
    open.push(start);
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
      const cur = open[bi];
      open.splice(bi, 1);
      if (cur === goal) break;
      closed[cur] = 1;
      const cx = cur % W, cy = (cur / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.canWalk(nx, ny) && !(nx === sx && ny === sy)) continue;
        const ni = ny * W + nx;
        if (closed[ni]) continue;
        const ng = g[cur] + 1;
        if (ng < g[ni]) {
          g[ni] = ng; from[ni] = cur;
          f[ni] = ng + Math.abs(tx - nx) + Math.abs(ty - ny);
          if (!open.includes(ni)) open.push(ni);
        }
      }
    }
    if (from[goal] === -1) return null;
    const out: [number, number][] = [];
    for (let c = goal; c !== start; c = from[c]) out.push([c % W, (c / W) | 0]);
    return out.reverse();
  }

  release(agentId: string): void {
    for (const [k, v] of this.booked) if (v === agentId) this.booked.delete(k);
    for (const [k, v] of this.overflow) if (v === agentId) this.overflow.delete(k);
  }

  /**
   * Book a spot for `state`. Prefers a free station (closest to `near` for a natural
   * look), falls back to a free walkable tile inside the state's zone.
   */
  book(agentId: string, state: AgentState, near: { x: number; y: number }, exclude?: string, lead?: boolean): { station?: Station; x: number; y: number } {
    this.release(agentId);
    let free = this.layout.stations.filter((s) => s.state === state && !this.booked.has(s.id) && s.id !== exclude);
    if (lead !== undefined) {
      const fit = free.filter((s) => !!s.lead === lead);
      if (fit.length) free = fit;
    }
    if (free.length) {
      // a bit of randomness so a squad spreads out instead of piling on station #1
      free.sort((a, b) => (dist(a, near) + Math.random() * 6) - (dist(b, near) + Math.random() * 6));
      const s = free[0];
      this.booked.set(s.id, agentId);
      return { station: s, x: s.x, y: s.y };
    }
    const zone = this.layout.zones.find((z) => z.state === state) ?? this.layout.zones[0];
    const cands: [number, number][] = [];
    for (let y = zone.y; y < zone.y + zone.h; y++) for (let x = zone.x; x < zone.x + zone.w; x++) {
      const key = `${x},${y}`;
      if (this.canWalk(x, y) && !this.overflow.has(key) && !this.layout.stations.some((s) => s.x === x && s.y === y)) cands.push([x, y]);
    }
    const [x, y] = cands.length ? cands[Math.floor(Math.random() * cands.length)] : [this.layout.spawn.x, this.layout.spawn.y - 1];
    this.overflow.set(`${x},${y}`, agentId);
    return { x, y };
  }

  /** Station whose object an operator is using (to light it up). */
  objectFor(st: Station): PlacedObject | undefined {
    const fx = st.facing === 'left' ? -1 : st.facing === 'right' ? 1 : 0;
    const fy = st.facing === 'up' ? -1 : st.facing === 'down' ? 1 : 0;
    const tx = st.x + fx, ty = st.y + fy;
    const tx2 = st.x + fx + (st.dx && st.dx > 0 ? 1 : 0);
    return this.layout.objects.find((o) => {
      const d = this.assets.objects[o.type]?.def;
      if (!d || d.wall) return false;
      const inside = (x: number, y: number) => x >= o.x && x < o.x + d.w && y >= o.y && y < o.y + d.h;
      return inside(tx, ty) || inside(tx2, ty);
    });
  }
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
