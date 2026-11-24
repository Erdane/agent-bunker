// The squad state engine: turns a noisy stream of agent events into calm, readable
// states. All viewers share this state, so the movement on screen is consistent.
//
// Rules
//  • An operator stays at a station at least MIN_DWELL (ERROR: ERROR_DWELL) before
//    moving on; newer requests wait as `pending` (latest wins). Without this, an agent
//    doing Read→Edit→Bash in 2 s would sprint around the bunker non-stop.
//  • A working state with no event for STALE_MS and no tool running → STANDBY
//    (the agent is usually waiting for its human).
//  • ALERT with nothing newer → STANDBY after ERROR_CLEAR_MS.
//  • STANDBY longer than idleTtl → the operator walks out (leaving), then is removed.
//  • Teams: a lead whose sub-agents are still out never drops to STANDBY — it holds the
//    briefing table (BRIEFING) until the last one reports back, then stands by.

import type { AgentEvent, AgentInfo, AgentState, AskKind, CrewRecord, LogEntry, LogKind, ServerMsg } from '../shared/protocol.ts';
import { STATES, callsignFor, hash32 } from '../shared/protocol.ts';
import { mergeSpend, type Spend } from '../shared/prices.ts';

const CREW_MAX = 30;

/** Usage from the network: known shape only, finite non-negative numbers, few models. */
function sanitize(u: unknown): Spend | undefined {
  if (!u || typeof u !== 'object') return undefined;
  const out: Spend = {};
  let n = 0;
  for (const [model, t] of Object.entries(u as Record<string, unknown>)) {
    if (++n > 8 || typeof model !== 'string' || model.length > 80 || !t || typeof t !== 'object') continue;
    const num = (k: string) => { const v = (t as Record<string, unknown>)[k]; return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e10 ? v : 0; };
    out[model] = { in: num('in'), w5: num('w5'), w1: num('w1'), read: num('read'), out: num('out'), n: num('n') };
  }
  return Object.keys(out).length ? out : undefined;
}
/** What the bubble says when the event carried no text (privacy "minimal"). */
const ASK_TEXT: Record<AskKind, string> = {
  permission: 'awaiting your authorization',
  question: 'asking you a question',
  plan: 'plan ready for your approval',
  input: 'waiting for your orders',
  other: 'needs attention',
};

const MIN_DWELL = 3500;
const ERROR_DWELL = 7000;
const STALE_MS = 90_000;
const TOOL_STUCK_MS = 10 * 60_000;
const ERROR_CLEAR_MS = 15_000;
const LEAVE_MS = 9000;
const LOG_MAX = 150;

interface Meta {
  pending?: AgentState;
  toolRunning: boolean;
  leftAt?: number;
}

export interface SquadOptions {
  idleTtlMs: number;
  emit: (msg: ServerMsg) => void;
  /** Token usage reports (aggregated into the ledger). */
  onUsage?: (ts: number, project: string, role: 'lead' | 'crew', spend: Spend, day?: string) => void;
}

export class Squad {
  agents = new Map<string, AgentInfo>();
  logs = new Map<string, LogEntry[]>();
  meta = new Map<string, Meta>();
  opts: SquadOptions;

  constructor(opts: SquadOptions) {
    this.opts = opts;
  }

  snapshot(): ServerMsg {
    return {
      t: 'hello',
      agents: [...this.agents.values()],
      logs: Object.fromEntries(this.logs),
      serverTime: Date.now(),
    };
  }

  /** @param replay apply instantly with the event's own timestamp (log seeding at start-up) */
  apply(ev: AgentEvent, replay = false): void {
    if (!ev || typeof ev.agentId !== 'string' || !ev.agentId) return;
    const now = replay && ev.ts ? ev.ts : Date.now();
    let a = this.agents.get(ev.agentId);
    if (ev.type === 'usage') return this.usage(ev, a, now, replay);
    const fresh = !a;
    if (!a) {
      if (ev.type === 'despawn' || ev.type === 'toolDone') return;
      a = this.spawn(ev, now);
    }
    const m = this.meta.get(a.id)!;
    if (a.leaving && ev.type !== 'despawn') {
      a.leaving = false;
      m.leftAt = undefined;
    }
    a.lastSeen = Math.max(a.lastSeen, now);
    if (ev.project) a.project = ev.project;
    if (ev.mission) a.mission = ev.mission;
    if (ev.name) a.name = ev.name;
    if (ev.parentId) a.parentId = ev.parentId;
    if (ev.host) a.host = ev.host;
    if (ev.source) a.source = ev.source;
    if (ev.model) a.model = ev.model;
    if (ev.repo) a.repo = ev.repo;
    if (ev.tree) a.tree = ev.tree;
    if (typeof ev.ctx === 'number' && ev.ctx > 0) { a.ctx = ev.ctx; a.ctxPeak = Math.max(a.ctxPeak ?? 0, ev.ctx); }

    const quiet = replay; // no log broadcast while seeding; snapshot carries it
    switch (ev.type) {
      case 'tool':
        a.tool = ev.tool;
        a.detail = ev.detail;
        a.toolAt = now;
        this.clearWait(a);
        a.doneAt = undefined;
        m.toolRunning = true;
        this.log(a.id, 'tool', `${ev.tool ?? 'tool'}${ev.detail ? ' · ' + ev.detail : ''}`, now, quiet);
        break;
      case 'toolDone':
        m.toolRunning = false;
        // a question / plan approval is answered when its tool returns
        if (a.ask === 'question' || a.ask === 'plan') this.clearWait(a);
        break;
      case 'thought':
        if (ev.text && ev.text !== a.thought) {
          a.thought = ev.text;
          a.thoughtAt = now;
          this.log(a.id, 'thought', ev.text, now, quiet);
        }
        break;
      case 'prompt':
        this.clearWait(a);
        a.doneAt = undefined;
        if (ev.text) {
          a.thought = `ORDERS: ${ev.text}`;
          a.thoughtAt = now;
          this.log(a.id, 'prompt', ev.text, now, quiet);
        }
        break;
      case 'attention': {
        const ask = ev.ask ?? 'other';
        if (!a.attention || a.ask !== ask) a.attentionAt = now; // the wait starts now
        a.ask = ask;
        a.attention = ev.text ?? ASK_TEXT[ask];
        this.log(a.id, 'attention', a.attention, now, quiet);
        break;
      }
      case 'task':
        a.tasks = (a.tasks ?? 0) + 1;
        this.log(a.id, 'info', `task done${ev.text ? ': ' + ev.text : ''}`, now, quiet);
        break;
      case 'error':
        a.errors++;
        m.toolRunning = false;
        this.log(a.id, 'error', ev.text ?? 'error', now, quiet);
        break;
      case 'despawn':
        if (ev.text) this.log(a.id, 'info', ev.text, now, quiet);
        this.leave(a, now);
        break;
      case 'spawn':
      case 'log':
      case 'state':
        // the turn is over: any permission prompt it raised is settled, and the agent
        // hands back to its human (DONE in the comms queue until new orders)
        if (ev.type === 'state' && ev.state === 'IDLE') {
          this.clearWait(a);
          if (!a.parentId) a.doneAt = now;
        }
        if (ev.text) this.log(a.id, ev.type === 'state' ? 'state' : 'info', ev.text, now, quiet);
        break;
    }
    if (ev.type === 'state' || ev.type === 'spawn') m.toolRunning = false;
    if (ev.state && STATES.includes(ev.state) && ev.type !== 'despawn') this.request(a, this.teamState(a, ev.state), now, replay || fresh);
    if (!replay) this.opts.emit({ t: 'agent', agent: a });
    // a sub-agent reporting back may free its lead from the briefing table
    if (ev.type === 'despawn' && a.parentId) this.releaseLead(a.parentId, now);
  }

  /**
   * Token usage report: goes to the ledger even when the agent already left (a report
   * can arrive with its last event); never spawns an operator by itself.
   */
  private usage(ev: AgentEvent, a: AgentInfo | undefined, now: number, replay: boolean): void {
    const spend = sanitize(ev.usage);
    if (!spend) return;
    const project = ev.repo ?? ev.project ?? a?.repo ?? a?.project ?? 'unknown';
    if (!replay) this.opts.onUsage?.(now, project, (ev.parentId ?? a?.parentId) ? 'crew' : 'lead', spend, ev.day);
    if (!a) return;
    a.spend = mergeSpend(a.spend ?? {}, spend);
    if (ev.model) a.model = ev.model;
    if (typeof ev.ctx === 'number' && ev.ctx > 0) { a.ctx = ev.ctx; a.ctxPeak = Math.max(a.ctxPeak ?? 0, ev.ctx); }
    if (!replay) this.opts.emit({ t: 'agent', agent: a });
  }

  private clearWait(a: AgentInfo): void {
    a.attention = undefined;
    a.ask = undefined;
    a.attentionAt = undefined;
  }

  /**
   * Sub-agents of `id` still out working. A sub-agent on STANDBY does not count: in
   * file-watcher mode there is no SubagentStop, so a finished one only goes stale.
   */
  private crew(id: string): number {
    let n = 0;
    for (const c of this.agents.values()) if (c.parentId === id && !c.leaving && c.state !== 'IDLE') n++;
    return n;
  }

  /** A lead with sub-agents out does not stand by: it keeps briefing. */
  private teamState(a: AgentInfo, s: AgentState): AgentState {
    return s === 'IDLE' && !a.parentId && this.crew(a.id) > 0 ? 'BRIEFING' : s;
  }

  private releaseLead(id: string, now: number): void {
    const lead = this.agents.get(id);
    const m = this.meta.get(id);
    if (!lead || !m || lead.leaving || this.crew(id) > 0) return;
    if (lead.state === 'BRIEFING' && !m.toolRunning) this.request(lead, 'IDLE', now, false);
    else if (m.pending === 'BRIEFING') m.pending = 'IDLE';
    this.opts.emit({ t: 'agent', agent: lead });
  }

  private spawn(ev: AgentEvent, now: number): AgentInfo {
    const a: AgentInfo = {
      id: ev.agentId,
      callsign: callsignFor(ev.agentId),
      project: ev.project ?? 'unknown',
      source: ev.source ?? 'api',
      state: 'IDLE',
      stateSince: now,
      lastSeen: now,
      spawnedAt: now,
      errors: 0,
      busy: 0,
      variant: hash32(ev.agentId + '#v'),
    };
    this.agents.set(a.id, a);
    this.logs.set(a.id, []);
    this.meta.set(a.id, { toolRunning: false });
    return a;
  }

  private request(a: AgentInfo, s: AgentState, now: number, instant: boolean): void {
    const m = this.meta.get(a.id)!;
    if (s === a.state) {
      m.pending = undefined;
      if (s === 'ERROR') a.stateSince = now; // repeated errors keep the alarm up
      return;
    }
    const dwell = a.state === 'ERROR' ? ERROR_DWELL : MIN_DWELL;
    // ERROR jumps the queue: alarms must show immediately.
    if (instant || s === 'ERROR' || now - a.stateSince >= dwell) this.setState(a, s, now, instant);
    else m.pending = s;
  }

  private setState(a: AgentInfo, s: AgentState, now: number, quiet: boolean): void {
    this.track(a, s, now);
    a.state = s;
    a.stateSince = now;
    this.meta.get(a.id)!.pending = undefined;
    this.log(a.id, 'state', `→ ${s}`, now, quiet);
  }

  /** Working-time bookkeeping across a state change. */
  private track(a: AgentInfo, next: AgentState, now: number): void {
    const working = a.state !== 'IDLE', will = next !== 'IDLE';
    if (working && !will && a.busySince !== undefined) { a.busy += Math.max(0, now - a.busySince); a.busySince = undefined; }
    else if (!working && will) a.busySince = now;
    else if (working && a.busySince === undefined) a.busySince = now;
  }

  private leave(a: AgentInfo, now: number): void {
    if (a.leaving) return;
    this.track(a, 'IDLE', now);
    a.leaving = true;
    a.state = 'IDLE';
    this.meta.get(a.id)!.leftAt = now;
    for (const c of this.agents.values()) if (c.parentId === a.id) this.leave(c, now);
    // a sub-agent reports back: its lead keeps a record for the team report
    const lead = a.parentId ? this.agents.get(a.parentId) : undefined;
    if (lead && !lead.leaving) {
      const rec: CrewRecord = { id: a.id, callsign: a.callsign, name: a.name, start: a.spawnedAt, end: now, busy: a.busy, errors: a.errors, ctx: a.ctxPeak, spend: a.spend };
      lead.crew = [...(lead.crew ?? []).filter((c) => c.id !== a.id), rec].slice(-CREW_MAX);
      this.opts.emit({ t: 'agent', agent: lead });
    }
    this.opts.emit({ t: 'agent', agent: a });
  }

  private log(id: string, kind: LogKind, text: string, ts: number, quiet: boolean): void {
    const list = this.logs.get(id);
    if (!list) return;
    const entry = { ts, kind, text };
    list.push(entry);
    if (list.length > LOG_MAX) list.splice(0, list.length - LOG_MAX);
    if (!quiet) this.opts.emit({ t: 'log', id, entry });
  }

  /** Called every second: dwell timers, staleness, departures. */
  tick(now = Date.now()): void {
    for (const a of [...this.agents.values()]) {
      const m = this.meta.get(a.id)!;
      if (a.leaving) {
        if (now - (m.leftAt ?? now) > LEAVE_MS) {
          this.agents.delete(a.id);
          this.logs.delete(a.id);
          this.meta.delete(a.id);
          this.opts.emit({ t: 'remove', id: a.id });
        }
        continue;
      }
      const before = a.state;
      const dwell = a.state === 'ERROR' ? ERROR_DWELL : MIN_DWELL;
      const quietFor = now - a.lastSeen;
      if (m.pending && now - a.stateSince >= dwell) this.setState(a, m.pending, now, false);
      else if (a.state === 'ERROR' && !m.pending && now - a.stateSince > ERROR_CLEAR_MS) this.setState(a, this.teamState(a, 'IDLE'), now, false);
      else if (a.state !== 'IDLE' && a.state !== 'ERROR' && !m.pending &&
        ((!m.toolRunning && quietFor > STALE_MS) || quietFor > TOOL_STUCK_MS)) {
        const s = this.teamState(a, 'IDLE');
        if (s !== a.state) this.setState(a, s, now, false);
      }
      else if (a.state === 'IDLE' && quietFor > this.opts.idleTtlMs) {
        this.log(a.id, 'info', 'off shift', now, false);
        this.leave(a, now);
        continue;
      }
      if (a.state !== before) this.opts.emit({ t: 'agent', agent: a });
    }
  }
}
