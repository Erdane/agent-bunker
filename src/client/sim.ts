// Manual state simulator: local-only fake operators to test layouts, sprites and
// alarms without a real agent. Nothing here is sent to the server.

import type { AgentInfo, AgentState, LogKind } from '../shared/protocol.ts';
import { callsignFor, hash32 } from '../shared/protocol.ts';
import type { Store } from './store.ts';

const TOOLS: Record<AgentState, [string, string][]> = {
  IDLE: [['', 'standing by']],
  SCANNING: [['Read', 'src/server/index.ts'], ['Grep', '/TODO/ in src'], ['Glob', '**/*.test.ts'], ['WebSearch', 'websocket backpressure node']],
  CODING: [['Edit', 'src/client/render.ts'], ['Write', 'docs/PLAN.md'], ['Bash', 'git diff --stat'], ['Edit', 'package.json']],
  DEPLOYING: [['Bash', 'npm test'], ['Bash', 'docker compose up -d --build'], ['Bash', 'git push origin main'], ['Bash', 'ssh staging uptime']],
  BRIEFING: [['Agent', 'Explore: map the auth flow'], ['Agent', 'general-purpose: write the migration'], ['SendMessage', 'reviewer: diff is ready']],
  ERROR: [['Bash', 'npm test → 3 failing'], ['Bash', 'exit 1: ECONNREFUSED 127.0.0.1:5432']],
};
const THOUGHTS = [
  'Mapping the codebase before touching anything.',
  'The race is in the reconnect path — patching the backoff.',
  'Tests are green locally, pushing to the uplink.',
  'Two call sites rely on the old signature; updating both.',
  'That failure looks environmental. Checking the database container.',
  'Splitting the renderer so the editor can reuse the overlay.',
  'Reading the hook payload docs to confirm field names.',
];
const PROJECTS = ['webshop', 'data-pipeline', 'docs-site', 'agent-bunker'];

export class Simulator {
  store: Store;
  auto = false;
  private timer?: number;
  private n = 0;

  constructor(store: Store) { this.store = store; }

  spawn(state: AgentState = 'IDLE', instant = false, opts: { parentId?: string; project?: string; name?: string } = {}): string {
    const id = `sim-${Date.now().toString(36)}-${this.n++}`;
    const now = Date.now();
    const a: AgentInfo = {
      id, callsign: callsignFor(id), project: opts.project ?? PROJECTS[hash32(id) % PROJECTS.length], source: 'simulator',
      state, stateSince: now, lastSeen: now, spawnedAt: now, errors: 0, busy: 0, busySince: state === 'IDLE' ? undefined : now,
      variant: hash32(id + '#v'), sim: true,
      mission: opts.parentId ? undefined : 'Simulated operator', parentId: opts.parentId, name: opts.name,
    };
    // context: sub-agents start fresh and stay small; long sessions carry a lot
    const h = hash32(id + '#ctx') % 1000;
    a.ctx = a.ctxPeak = opts.parentId ? 9_000 + h * 30 : 40_000 + h * 160;
    a.model = opts.parentId ? 'claude-sonnet-5-5' : 'claude-opus-5-5';
    this.burn(a, opts.parentId ? 3 : 12);
    this.store.agents.set(id, a);
    if (instant) this.store.instant.add(id);
    this.store.logs.set(id, []);
    this.log(id, 'info', 'reporting for duty (simulated)');
    this.store.emit();
    return id;
  }

  set(id: string, state: AgentState) {
    const a = this.store.agents.get(id);
    if (!a?.sim) return;
    const pick = TOOLS[state][Math.floor(Math.random() * TOOLS[state].length)];
    const now = Date.now();
    if (a.state !== 'IDLE' && state === 'IDLE' && a.busySince !== undefined) { a.busy += now - a.busySince; a.busySince = undefined; }
    else if (a.state === 'IDLE' && state !== 'IDLE') a.busySince = now;
    a.state = state;
    a.stateSince = now;
    a.lastSeen = now;
    a.attention = undefined;
    a.ask = undefined;
    a.attentionAt = undefined;
    a.doneAt = state === 'IDLE' && !a.parentId ? now : undefined;
    if (state !== 'IDLE' && a.ctx) { a.ctx = Math.round(a.ctx * (1.02 + Math.random() * 0.06)); a.ctxPeak = Math.max(a.ctxPeak ?? 0, a.ctx); this.burn(a, 2); }
    if (pick[0]) { a.tool = pick[0]; a.detail = pick[1]; a.toolAt = Date.now(); this.log(id, 'tool', `${pick[0]} · ${pick[1]}`); }
    if (state === 'ERROR') { a.errors++; this.log(id, 'error', pick[1]); }
    this.log(id, 'state', `→ ${state}`);
    this.store.emit();
  }

  /** Simulated model calls: each re-reads the context from the cache and writes a little. */
  private burn(a: AgentInfo, calls: number) {
    const m = a.model ?? 'claude-opus-5-5';
    const t = ((a.spend ??= {})[m] ??= { in: 0, w5: 0, w1: 0, read: 0, out: 0, n: 0 });
    const ctx = a.ctx ?? 20_000;
    t.n += calls; t.in += calls * 40; t.read += calls * ctx; t.w1 += calls * 2_500; t.out += calls * 900;
  }

  think(id: string, text = THOUGHTS[Math.floor(Math.random() * THOUGHTS.length)]) {
    const a = this.store.agents.get(id);
    if (!a?.sim) return;
    a.thought = text;
    a.thoughtAt = Date.now();
    this.log(id, 'thought', text);
    this.store.emit();
  }

  attention(id: string) {
    const a = this.store.agents.get(id);
    if (!a?.sim) return;
    a.attention = 'awaiting authorization: Bash rm -rf build/';
    a.ask = 'permission';
    a.attentionAt = Date.now();
    a.doneAt = undefined;
    this.log(id, 'attention', a.attention);
    this.store.emit();
  }

  dismiss(id: string) {
    const a = this.store.agents.get(id);
    if (!a?.sim || a.leaving) return;
    const now = Date.now();
    if (a.busySince !== undefined && a.state !== 'IDLE') { a.busy += now - a.busySince; a.busySince = undefined; }
    a.leaving = true;
    // a sub-agent reports back: same crew record the server keeps
    const lead = a.parentId ? this.store.agents.get(a.parentId) : undefined;
    if (lead && !lead.leaving)
      lead.crew = [...(lead.crew ?? []), { id: a.id, callsign: a.callsign, name: a.name, start: a.spawnedAt, end: now, busy: a.busy, errors: a.errors, ctx: a.ctxPeak, spend: a.spend }].slice(-30);
    this.store.emit();
    setTimeout(() => { this.store.agents.delete(id); this.store.logs.delete(id); this.store.emit(); }, 9000);
  }

  purge() { for (const a of [...this.store.agents.values()]) if (a.sim) this.dismiss(a.id); }

  /**
   * A lead hands out work: it goes BRIEFING, `n` sub-agents walk in to the table, get
   * their orders, go to work, then report back one by one; the lead stands by after.
   */
  squad(leadId?: string, n = 3, instant = false): string {
    const lead = leadId ?? this.spawn('BRIEFING', instant, { project: 'my-app' });
    const L = this.store.agents.get(lead);
    if (!L?.sim) return lead;
    this.set(lead, 'BRIEFING');
    const kinds: [string, AgentState][] = [['Explore', 'SCANNING'], ['general-purpose', 'CODING'], ['reviewer', 'SCANNING'], ['test-runner', 'DEPLOYING']];
    for (let i = 0; i < n; i++) {
      const [name, work] = kinds[i % kinds.length];
      const id = this.spawn('BRIEFING', instant, { parentId: lead, project: L.project, name });
      window.setTimeout(() => this.set(id, work), instant ? 12_000 + i * 1500 : 6500 + i * 900);
      window.setTimeout(() => {
        this.dismiss(id);
        const crew = [...this.store.agents.values()].some((c) => c.parentId === lead && !c.leaving);
        if (!crew && this.store.agents.get(lead) && !this.store.agents.get(lead)!.leaving) this.set(lead, 'IDLE');
      }, (instant ? 40_000 : 20_000) + i * 7000 + Math.random() * 5000);
    }
    return lead;
  }

  toggleAuto(): boolean {
    this.auto = !this.auto;
    if (this.auto) {
      if (![...this.store.agents.values()].some((a) => a.sim)) for (let i = 0; i < 4; i++) this.spawn();
      const tick = () => {
        const sims = [...this.store.agents.values()].filter((a) => a.sim && !a.leaving);
        const a = sims[Math.floor(Math.random() * sims.length)];
        if (a) {
          const r = Math.random();
          if (r < 0.55) {
            const weights: [AgentState, number][] = [['SCANNING', 3], ['CODING', 4], ['DEPLOYING', 2], ['IDLE', 2], ['ERROR', 0.6]];
            let x = Math.random() * weights.reduce((s, w) => s + w[1], 0);
            const s = weights.find(([, w]) => (x -= w) < 0)?.[0] ?? 'IDLE';
            this.set(a.id, s);
          } else if (r < 0.9) this.think(a.id);
          else if (r < 0.95) this.attention(a.id);
          else if (sims.length < 6 && !a.parentId && ![...this.store.agents.values()].some((c) => c.parentId === a.id)) this.squad(a.id, 2);
          else if (sims.length < 7) this.spawn('SCANNING');
        }
        this.timer = window.setTimeout(tick, 1800 + Math.random() * 3000);
      };
      tick();
    } else window.clearTimeout(this.timer);
    return this.auto;
  }

  private log(id: string, kind: LogKind, text: string) {
    this.store.pushLog(id, { ts: Date.now(), kind, text });
  }
}
