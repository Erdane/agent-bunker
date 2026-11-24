// Teams: operators working on the same repository at the same time. A repo with 2+
// operators on duty is a squad: it gets a stripe colour (tags, roster, comms links).
// Sub-agents always belong to their lead's squad. Git worktrees of one repo are one
// squad (that is the point of worktrees: parallel work on one codebase).

import type { AgentInfo, CrewRecord } from '../shared/protocol.ts';
import { hash32 } from '../shared/protocol.ts';
import { TEAM_COLORS } from './art/palette.ts';

export interface Team {
  key: string;
  label: string;
  color: string;
  members: AgentInfo[];
  /** Checkouts where 2+ separate sessions are working at once (they can overwrite each other). */
  clash: string[];
}

/** Root of a sub-agent chain (the session that spawned it). */
export function rootOf(a: AgentInfo, agents: Map<string, AgentInfo>): AgentInfo {
  let cur = a;
  for (let i = 0; i < 8 && cur.parentId; i++) {
    const p = agents.get(cur.parentId);
    if (!p) break;
    cur = p;
  }
  return cur;
}

const keyOf = (a: AgentInfo, agents: Map<string, AgentInfo>) => {
  const root = rootOf(a, agents);
  if (root.repo) return `g:${root.repo}`;
  return root.project && root.project !== 'unknown' ? `p:${root.project}` : `r:${root.id}`;
};

/** Squads (2+ members) by key, plus each member id → its squad. */
export function teams(agents: Map<string, AgentInfo>): { byId: Map<string, Team>; list: Team[] } {
  const groups = new Map<string, AgentInfo[]>();
  for (const a of agents.values()) {
    if (a.leaving) continue;
    const k = keyOf(a, agents);
    const g = groups.get(k) ?? [];
    g.push(a);
    groups.set(k, g);
  }
  const byId = new Map<string, Team>();
  const list: Team[] = [];
  for (const [key, members] of groups) {
    if (members.length < 2) continue;
    const root = rootOf(members[0], agents);
    // separate sessions (not sub-agents: those share their lead's folder by design)
    // working at the same time in the same git checkout
    const perTree = new Map<string, number>();
    for (const m of members) if (!m.parentId && m.repo && m.tree && m.state !== 'IDLE') perTree.set(m.tree, (perTree.get(m.tree) ?? 0) + 1);
    const clash = [...perTree].filter(([, n]) => n > 1).map(([t]) => t);
    const team: Team = { key, label: root.repo ?? root.project, color: TEAM_COLORS[hash32(key) % TEAM_COLORS.length], members, clash };
    list.push(team);
    for (const m of members) byId.set(m.id, team);
  }
  return { byId, list };
}

// ─── comms queue ───────────────────────────────────────────────────────────────
/** blocked = stopped until you answer · done = finished its turn, waiting for new orders */
export function waitOf(a: AgentInfo): 'blocked' | 'done' | undefined {
  if (a.leaving) return undefined;
  if (a.attention && a.ask !== 'input') return 'blocked';
  if (!a.parentId && (a.doneAt || a.ask === 'input') && a.state === 'IDLE') return 'done';
  return undefined;
}

export const ASK_LABEL: Record<string, string> = {
  permission: 'AUTHORIZE', question: 'QUESTION', plan: 'PLAN REVIEW', input: 'ORDERS', other: 'ATTENTION',
};

// ─── context weight ────────────────────────────────────────────────────────────
// Every step of an agent re-sends its whole context. Past these sizes it gets slow and
// costly per step, and long contexts dilute focus, even with a 1M window.
// 150k is also where the API's own compaction triggers by default.
export const CTX_HEAVY = 150_000, CTX_VERY = 400_000;
export const ctxClass = (n?: number) => (!n ? '' : n >= CTX_VERY ? 'very' : n >= CTX_HEAVY ? 'heavy' : '');

// ─── numbers ───────────────────────────────────────────────────────────────────
export const fmtTokens = (n?: number) => (!n ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}

/** Working time so far (closed stretches + the open one). */
export const busyOf = (a: AgentInfo, now = Date.now()) => a.busy + (a.busySince !== undefined && a.state !== 'IDLE' ? now - a.busySince : 0);

export interface CrewStats {
  dispatched: number;
  /** Most sub-agents out at the same moment. */
  peak: number;
  /** Sum of every sub-agent's time out = how long the work takes one after another. */
  serial: number;
  /** Wall-clock time with at least one sub-agent out. */
  wall: number;
  avgCtx?: number;
}

/** What the lead's sub-agents did: live ones (still out) and the ones that reported back. */
export function crewStats(live: AgentInfo[], done: CrewRecord[], now = Date.now()): CrewStats {
  const spans: [number, number][] = [...done.map((c) => [c.start, c.end] as [number, number]), ...live.map((a) => [a.spawnedAt, now] as [number, number])];
  const serial = spans.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
  // union of the spans + the largest overlap
  const pts = spans.flatMap(([a, b]) => [[a, 1], [b, -1]] as [number, number][]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let open = 0, peak = 0, wall = 0, from = 0;
  for (const [t, d] of pts) {
    if (open > 0) wall += t - from;
    open += d; from = t;
    peak = Math.max(peak, open);
  }
  const ctxs = [...done.map((c) => c.ctx), ...live.map((a) => a.ctxPeak)].filter((n): n is number => !!n);
  return { dispatched: spans.length, peak, serial, wall, avgCtx: ctxs.length ? Math.round(ctxs.reduce((s, n) => s + n, 0) / ctxs.length) : undefined };
}
