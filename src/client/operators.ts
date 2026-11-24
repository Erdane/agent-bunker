// Client-side operator entities: where an agent is on the map and what it is doing.
// The server decides the state; this file turns it into walking, posture and timing.

import type { AgentInfo, AgentState } from '../shared/protocol.ts';
import type { Dir, Pose } from './art/operator.ts';
import type { Station, World } from './world.ts';

const SPEED = 46; // px / s
const IDLE_STAY: [number, number] = [9, 24]; // s at an idle station before wandering
const PATROL_STAY: [number, number] = [3, 7];
const SLEEP_STAY: [number, number] = [35, 80]; // a nap lasts longer than a coffee
/** Seconds to climb into a bunk / to get out of it (renderers animate these). */
export const CLIMB_S = 0.7;
export const WAKE_S = 0.45;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Operator {
  id: string;
  info: AgentInfo;
  x = 0;
  y = 0;
  ox = 0; // visual offset at a station (dx/dy), eased
  oy = 0;
  path: [number, number][] = [];
  station?: Station;
  goal?: { x: number; y: number };
  acting?: AgentState;
  dir: Dir | 'right' = 'down';
  pose: Pose = 'idle';
  phase = Math.random() * 10;
  alpha = 0;
  gone = false;
  idleUntil = 0;
  patrolling = false;
  arrived = false;
  arrivedAt = 0;   // seconds, for settle-in animations
  vel = 0;         // current walking speed (eased)
  walkDist = 0;    // flat pixels walked: drives the walk cycle so feet do not slide
  sleepIn?: Station;            // bunk station the operator is asleep at
  wokeAt = -1e9;                // seconds, for the get-out-of-bed animation
  wokeFrom?: Station;

  constructor(info: AgentInfo, world: World, instant: boolean) {
    this.id = info.id;
    this.info = info;
    const T = world.T;
    const sp = world.layout.spawn;
    this.x = sp.x * T + T; // centred on the 2-tile door
    this.y = sp.y * T + T - 2;
    if (instant) {
      const spot = world.book(this.id, info.state, { x: sp.x, y: sp.y }, undefined, info.state === 'BRIEFING' ? !info.parentId : undefined);
      this.station = spot.station;
      this.goal = { x: spot.x, y: spot.y };
      this.place(spot.x, spot.y, T);
      this.acting = info.state;
      this.arrive(world);
      this.alpha = 1;
    }
  }

  get tx() { return Math.floor(this.x / 16); }
  get ty() { return Math.floor((this.y - 1) / 16); }

  place(tx: number, ty: number, T: number) {
    this.x = tx * T + T / 2;
    this.y = ty * T + T - 2;
  }

  update(dt: number, now: number, world: World, ops?: Map<string, Operator>) {
    const T = world.T;
    const info = this.info;
    // fade
    if (info.leaving && this.debrief(world, now, ops)) {
      // walking to its lead / reporting (see debrief)
    } else if (info.leaving) {
      if (this.goal?.x !== world.layout.spawn.x || this.goal?.y !== world.layout.spawn.y) {
        world.release(this.id);
        this.station = undefined;
        this.goTo(world, world.layout.spawn.x, world.layout.spawn.y);
      }
      if (!this.path.length && this.arrived) this.alpha = Math.max(0, this.alpha - dt * 1.5);
      if (this.alpha <= 0) this.gone = true;
    } else {
      this.alpha = Math.min(1, this.alpha + dt * 2);
      if (this.acting !== info.state) this.retarget(world, info.state);
      else if (info.state === 'IDLE' && this.arrived && now > this.idleUntil) this.wander(world, now);
    }

    // walk
    if (this.path.length) {
      this.arrived = false;
      const [nx, ny] = this.path[0];
      const gx = nx * T + T / 2, gy = ny * T + T - 2;
      const dx = gx - this.x, dy = gy - this.y;
      const d = Math.hypot(dx, dy);
      // ease in from a standstill, slow down for the last half tile
      const remaining = d + (this.path.length - 1) * T;
      this.vel += ((remaining < 9 ? SPEED * 0.5 : SPEED) - this.vel) * Math.min(1, dt * 9);
      const step = Math.max(this.vel, 6) * dt;
      this.walkDist += step;
      this.ox += (0 - this.ox) * Math.min(1, dt * 8);
      this.oy += (0 - this.oy) * Math.min(1, dt * 8);
      if (Math.abs(dx) > Math.abs(dy)) this.dir = dx < 0 ? 'side' : 'right';
      else this.dir = dy < 0 ? 'up' : 'down';
      this.pose = 'walk';
      if (d <= step) {
        this.x = gx; this.y = gy;
        this.path.shift();
        if (!this.path.length) this.arrive(world, now);
      } else {
        this.x += (dx / d) * step;
        this.y += (dy / d) * step;
      }
    } else if (this.arrived && this.station) {
      this.ox += ((this.station.dx ?? 0) - this.ox) * Math.min(1, dt * 6);
      this.oy += ((this.station.dy ?? 0) - this.oy) * Math.min(1, dt * 6);
    }
  }

  /**
   * A sub-agent that finished first walks over to its lead and reports for a moment
   * (its result really goes back to the lead), then heads for the door.
   * Returns true while that is going on.
   */
  private debriefPhase?: 'walk' | 'report' | 'over';
  private debriefAt = 0;
  private debrief(world: World, now: number, ops?: Map<string, Operator>): boolean {
    if (this.debriefPhase === 'over') return false;
    const lead = this.info.parentId ? ops?.get(this.info.parentId) : undefined;
    if (!lead || lead.info.leaving || lead.alpha < 1 || this.alpha < 1) { this.debriefPhase = 'over'; return false; }
    if (!this.debriefPhase) {
      // a free walkable tile next to the lead, the closest to us
      const cands: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]
        .map(([dx, dy]) => [lead.tx + dx, lead.ty + dy] as [number, number])
        .filter(([x, y]) => world.canWalk(x, y) && ![...(ops?.values() ?? [])].some((o) => o !== this && o.tx === x && o.ty === y))
        .sort((a, b) => Math.abs(a[0] - this.tx) + Math.abs(a[1] - this.ty) - (Math.abs(b[0] - this.tx) + Math.abs(b[1] - this.ty)));
      if (!cands.length) { this.debriefPhase = 'over'; return false; }
      world.release(this.id);
      this.station = undefined;
      this.goTo(world, cands[0][0], cands[0][1]);
      this.debriefPhase = 'walk';
      return true;
    }
    if (this.debriefPhase === 'walk' && this.arrived && !this.path.length) {
      this.debriefPhase = 'report';
      this.debriefAt = now;
      const dx = lead.tx - this.tx, dy = lead.ty - this.ty;
      this.dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'side' : 'right') : dy < 0 ? 'up' : 'down';
      this.pose = 'scan'; // hands it over
    }
    if (this.debriefPhase === 'report' && now - this.debriefAt > 1.6) { this.debriefPhase = 'over'; return false; }
    return true;
  }

  retarget(world: World, state: AgentState) {
    this.acting = state;
    this.patrolling = false;
    const lead = state === 'BRIEFING' ? !this.info.parentId : undefined;
    const spot = world.book(this.id, state, { x: this.tx, y: this.ty }, undefined, lead);
    this.station = spot.station;
    this.goTo(world, spot.x, spot.y);
  }

  wander(world: World, now: number) {
    if (!this.patrolling && world.layout.patrol.length) {
      const [px, py] = world.layout.patrol[Math.floor(Math.random() * world.layout.patrol.length)];
      world.release(this.id);
      this.station = undefined;
      this.patrolling = true;
      this.goTo(world, px, py);
      this.idleUntil = now + 1e9; // set on arrival
    } else {
      const prev = this.station?.id;
      this.patrolling = false;
      const spot = world.book(this.id, 'IDLE', { x: this.tx, y: this.ty }, prev);
      this.station = spot.station;
      this.goTo(world, spot.x, spot.y);
    }
  }

  goTo(world: World, tx: number, ty: number) {
    if (this.sleepIn) { // woken up (new work, a wander, or leaving): hop out of the bunk
      this.wokeFrom = this.sleepIn;
      this.wokeAt = performance.now() / 1000;
      this.sleepIn = undefined;
    }
    this.goal = { x: tx, y: ty };
    this.arrived = false;
    const p = world.path(this.tx, this.ty, tx, ty);
    this.path = p ?? [];
    if (!p) { // unreachable (editor moved things): snap there
      this.place(tx, ty, world.T);
      this.arrive(world);
    } else if (!p.length) this.arrive(world);
  }

  arrive(world: World, now = performance.now() / 1000) {
    this.arrived = true;
    this.arrivedAt = now;
    this.vel = 0;
    const st = this.station;
    if (st) {
      this.dir = st.facing === 'left' ? 'side' : st.facing === 'right' ? 'right' : st.facing;
      this.pose = poseFor(this.info.state, st);
    } else {
      this.pose = this.info.state === 'IDLE' ? 'idle' : poseFor(this.info.state);
      this.dir = this.info.state === 'IDLE' ? 'down' : 'up';
    }
    this.sleepIn = st && st.pose === 'sleep' && this.info.state === 'IDLE' ? st : undefined;
    if (this.info.state === 'IDLE') this.idleUntil = now + rand(...(this.patrolling ? PATROL_STAY : this.sleepIn ? SLEEP_STAY : IDLE_STAY));
    void world;
  }

  /** Seconds since lying down in a bunk (climb-in included), or −1 when awake. */
  asleepFor(t: number): number {
    return this.sleepIn && this.arrived && !this.path.length && !this.info.leaving ? t - this.arrivedAt : -1;
  }

  /** Feet position including station offset. */
  get sx() { return this.x + this.ox; }
  get sy() { return this.y + this.oy; }
}

export function poseFor(state: AgentState, st?: Station): Pose {
  switch (state) {
    case 'CODING': return st?.pose === 'type' || !st ? (st ? 'type' : 'scan') : st.pose;
    case 'SCANNING': return 'scan';
    case 'DEPLOYING': return 'transmit';
    case 'ERROR': return 'diagnose';
    case 'BRIEFING': return st?.pose ?? 'scan';
    default: return st?.pose ?? 'idle';
  }
}
