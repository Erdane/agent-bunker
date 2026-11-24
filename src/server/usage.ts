// Token ledger: how much the agents used, aggregated so the data stays tiny.
//
//   day (YYYY-MM-DD, local date of the agent's machine as the hook reports it; the
//   server's own date — TZ — when absent) → project → role → model → Tok
//   role = "lead" (a session) or "crew" (its sub-agents / teammates)
//
// Days older than KEEP_DAYS are folded into month totals (YYYY-MM), kept forever:
// one row per project per day at most. No prompts, paths or ids — just numbers.
// Persistence: only when DATA_DIR is set (one JSON file, written atomically every 30 s
// and on shutdown). Without it the ledger lives in memory and resets with the server.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeSpend, safeKey, type Spend } from '../shared/prices.ts';

const KEEP_DAYS = 90;
const SAVE_EVERY = 30_000;

export type Role = 'lead' | 'crew';
/** project → role → per-model tallies */
export type Bucket = Record<string, Partial<Record<Role, Spend>>>;

export interface Ledger {
  version: 1;
  days: Record<string, Bucket>;
  months: Record<string, Bucket>;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dayOf = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function mergeBucket(into: Bucket, from: Bucket): void {
  for (const [project, roles] of Object.entries(from)) {
    const p = (into[project] ??= {});
    for (const [role, spend] of Object.entries(roles) as [Role, Spend][]) mergeSpend((p[role] ??= {}), spend);
  }
}

export class UsageStore {
  ledger: Ledger = { version: 1, days: {}, months: {} };
  private file?: string;
  private dirty = false;

  constructor(dataDir?: string) {
    if (!dataDir) return;
    try {
      mkdirSync(dataDir, { recursive: true });
      this.file = join(dataDir, 'usage.json');
      const l = JSON.parse(readFileSync(this.file, 'utf8')) as Ledger;
      if (l?.version === 1) this.ledger = { version: 1, days: l.days ?? {}, months: l.months ?? {} };
    } catch { /* first run, or unreadable: start empty */ }
    this.roll();
    setInterval(() => this.save(), SAVE_EVERY).unref();
    for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { this.save(); process.exit(0); });
  }

  get persistent() { return !!this.file; }

  /**
   * @param agentDay the agent machine's local date (its evening is not "tomorrow" because
   *   the server sits in another time zone); ignored unless within a day of the server's.
   */
  add(ts: number, project: string, role: Role, spend: Spend, agentDay?: string): void {
    const near = [dayOf(ts - 86_400_000), dayOf(ts), dayOf(ts + 86_400_000)];
    const key = agentDay && /^\d{4}-\d{2}-\d{2}$/.test(agentDay) && near.includes(agentDay) ? agentDay : dayOf(ts);
    const day = (this.ledger.days[key] ??= {});
    const p = (day[safeKey(project)] ??= {});
    mergeSpend((p[role] ??= {}), spend);
    this.dirty = true;
  }

  /** Fold days older than KEEP_DAYS into their month. */
  roll(now = Date.now()): void {
    const cutoff = dayOf(now - KEEP_DAYS * 86_400_000);
    for (const day of Object.keys(this.ledger.days)) {
      if (day >= cutoff) continue;
      mergeBucket((this.ledger.months[day.slice(0, 7)] ??= {}), this.ledger.days[day]);
      delete this.ledger.days[day];
      this.dirty = true;
    }
  }

  save(): void {
    if (!this.file || !this.dirty) return;
    this.roll();
    try {
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.ledger));
      renameSync(`${this.file}.tmp`, this.file);
      this.dirty = false;
    } catch (e) { console.error('[usage] save failed:', e instanceof Error ? e.message : e); }
  }
}
