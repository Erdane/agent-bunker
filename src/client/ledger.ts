// LEDGER panel: what the agents used, from the server's daily token ledger.
// "API-equivalent" = what the same tokens would cost at API list prices (see
// shared/prices.ts). On a subscription that is not the bill: it weighs runs.

import { PRICES_AS_OF, costOf, emptyTok, addTok, totalTok, type Spend, type Tok } from '../shared/prices.ts';
import { fmtTokens } from './teams.ts';

type Role = 'lead' | 'crew';
type Bucket = Record<string, Partial<Record<Role, Spend>>>;
interface LedgerMsg { days: Record<string, Bucket>; months: Record<string, Bucket>; persistent: boolean; serverTime: number }

// validated with the dataviz palette checker on the panel surface (#0e1510), dark mode
const C_LEAD = '#3987e5', C_CREW = '#d95926';
const RANGES = { today: 'TODAY', d7: '7 DAYS', d30: '30 DAYS', all: 'ALL' } as const;
type Range = keyof typeof RANGES;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fmtUsd = (n: number) => (n >= 100 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(2)}` : n > 0 ? `$${n.toFixed(3)}` : '$0');
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

interface Sum { cost: number; lead: number; crew: number; tok: Tok; kinds: { in: number; write: number; read: number; out: number } }
const emptySum = (): Sum => ({ cost: 0, lead: 0, crew: 0, tok: emptyTok(), kinds: { in: 0, write: 0, read: 0, out: 0 } });

function addBucket(s: Sum, b: Bucket | undefined, perProject?: Map<string, Sum>) {
  for (const [project, roles] of Object.entries(b ?? {})) {
    const ps = perProject ? (perProject.get(project) ?? perProject.set(project, emptySum()).get(project)!) : undefined;
    for (const role of ['lead', 'crew'] as Role[]) {
      for (const [model, t] of Object.entries(roles[role] ?? {})) {
        const c = costOf(model, t);
        for (const x of ps ? [s, ps] : [s]) {
          x.cost += c.total; x[role] += c.total; addTok(x.tok, t);
          x.kinds.in += c.in; x.kinds.write += c.write; x.kinds.read += c.read; x.kinds.out += c.out;
        }
      }
    }
  }
}

export class LedgerPanel {
  private data?: LedgerMsg;
  private range: Range = 'd7';
  private timer?: number;
  private err = '';

  constructor() {
    $('btn-ledger').onclick = () => this.toggle();
    $('ledger-close').onclick = () => this.toggle(false);
    $('ledger-range').innerHTML = Object.entries(RANGES).map(([k, v]) => `<button data-r="${k}">${v}</button>`).join('');
    $('ledger-range').onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]');
      if (b) { this.range = b.dataset.r as Range; this.render(); }
    };
  }

  toggle(open = $('ledger-panel').hidden) {
    $('ledger-panel').hidden = !open;
    $('btn-ledger').classList.toggle('on', open);
    window.clearInterval(this.timer);
    if (open) { void this.load(); this.timer = window.setInterval(() => void this.load(), 30_000); }
  }

  private async load() {
    try {
      const r = await fetch('/api/usage', { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      this.data = (await r.json()) as LedgerMsg;
      this.err = '';
    } catch (e) { this.err = `ledger unavailable (${e instanceof Error ? e.message : e})`; }
    this.render();
  }

  private render() {
    for (const b of $('ledger-range').querySelectorAll<HTMLElement>('button')) b.classList.toggle('on', b.dataset.r === this.range);
    const body = $('ledger-body');
    const d = this.data;
    if (!d) { body.innerHTML = `<p class="hint">${esc(this.err || 'loading…')}</p>`; return; }

    const today = new Date();
    const days: string[] = [];
    for (let i = 29; i >= 0; i--) days.push(dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)));
    const inRange = (k: string) => this.range === 'all' || (this.range === 'today' ? k === days[29] : k >= days[this.range === 'd7' ? 23 : 0]);

    const total = emptySum();
    const projects = new Map<string, Sum>();
    for (const [k, b] of Object.entries(d.days)) if (inRange(k)) addBucket(total, b, projects);
    if (this.range === 'all') for (const b of Object.values(d.months)) addBucket(total, b, projects);

    const tile = (label: string, value: string, sub = '') => `<div class="tile"><label>${label}</label><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const crewShare = total.cost ? Math.round((total.crew / total.cost) * 100) : 0;
    const tiles = tile('API-EQUIVALENT', fmtUsd(total.cost), RANGES[this.range].toLowerCase()) +
      tile('TOKENS', fmtTokens(totalTok(total.tok)), `${total.tok.n} model calls`) +
      tile('SUB-AGENTS', `${crewShare}%`, `of the cost (${fmtUsd(total.crew)})`);

    // ─── 30-day stacked bars (sessions / sub-agents), hover for the day ─────────
    const per = days.map((k) => { const s = emptySum(); addBucket(s, d.days[k]); return { k, s }; });
    const max = Math.max(...per.map((p) => p.s.cost), 0.0001);
    const W = 300, H = 90, bw = W / 30, gap = 2;
    const bars = per.map(({ k, s }, i) => {
      const x = i * bw + 1, w = bw - gap;
      const hl = (s.lead / max) * (H - 4), hc = (s.crew / max) * (H - 4);
      const tip = `${k} · ${fmtUsd(s.cost)} (sessions ${fmtUsd(s.lead)} · sub-agents ${fmtUsd(s.crew)}) · ${fmtTokens(totalTok(s.tok))} tokens`;
      const lead = hl > 0.5 ? `<rect x="${x.toFixed(1)}" y="${(H - hl).toFixed(1)}" width="${w.toFixed(1)}" height="${hl.toFixed(1)}" fill="${C_LEAD}" rx="1"/>` : '';
      const crew = hc > 0.5 ? `<rect x="${x.toFixed(1)}" y="${(H - hl - hc - (hl > 0.5 ? gap : 0)).toFixed(1)}" width="${w.toFixed(1)}" height="${hc.toFixed(1)}" fill="${C_CREW}" rx="1"/>` : '';
      return `<g class="day${inRange(k) ? ' in' : ''}"><title>${esc(tip)}</title><rect class="hit" x="${(i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}"/>${lead}${crew}</g>`;
    }).join('');
    const chart = `<div class="lchart"><div class="legend"><span><i style="background:${C_LEAD}"></i>Sessions ${fmtUsd(total.lead)}</span><span><i style="background:${C_CREW}"></i>Sub-agents ${fmtUsd(total.crew)}</span><span class="peak">peak day ${fmtUsd(max > 0.0001 ? max : 0)}</span></div>
      <svg viewBox="0 0 ${W} ${H + 1}" preserveAspectRatio="none" role="img" aria-label="API-equivalent cost per day, last 30 days">${bars}<line x1="0" y1="${H + 0.5}" x2="${W}" y2="${H + 0.5}" class="base"/></svg>
      <div class="axis"><span>${days[0].slice(5)}</span><span>today</span></div>
      <details><summary>as a table</summary><table><tr><th>day</th><th>sessions</th><th>sub-agents</th><th>tokens</th></tr>${per.filter((p) => p.s.tok.n).reverse().map(({ k, s }) => `<tr><td>${k}</td><td>${fmtUsd(s.lead)}</td><td>${fmtUsd(s.crew)}</td><td>${fmtTokens(totalTok(s.tok))}</td></tr>`).join('') || '<tr><td colspan="4">no usage yet</td></tr>'}</table></details></div>`;

    // ─── where the money goes: token kinds ─────────────────────────────────────
    const t = total.tok, k = total.kinds;
    const share = (x: number) => (total.cost ? `${Math.round((x / total.cost) * 100)}%` : '—');
    const kinds = `<table class="ltable"><tr><th>KIND</th><th>TOKENS</th><th>API-EQ</th><th>SHARE</th></tr>
      <tr><td title="new input sent to the model">fresh input</td><td>${fmtTokens(t.in)}</td><td>${fmtUsd(k.in)}</td><td>${share(k.in)}</td></tr>
      <tr><td title="context stored in the prompt cache (paid ×1.25 or ×2 once)">cache writes</td><td>${fmtTokens(t.w5 + t.w1)}</td><td>${fmtUsd(k.write)}</td><td>${share(k.write)}</td></tr>
      <tr><td title="context re-read from the cache at each step (cheap, but every step pays it)">cache reads</td><td>${fmtTokens(t.read)}</td><td>${fmtUsd(k.read)}</td><td>${share(k.read)}</td></tr>
      <tr><td title="what the model wrote, thinking included">output</td><td>${fmtTokens(t.out)}</td><td>${fmtUsd(k.out)}</td><td>${share(k.out)}</td></tr></table>`;

    const prows = [...projects.entries()].sort((a, b) => b[1].cost - a[1].cost).slice(0, 8)
      .map(([p, s]) => `<tr><td>${esc(p)}</td><td>${fmtUsd(s.cost)}</td><td>${fmtTokens(totalTok(s.tok))}</td><td>${s.cost ? Math.round((s.crew / s.cost) * 100) : 0}%</td></tr>`).join('');
    const projTable = `<table class="ltable"><tr><th>PROJECT</th><th>API-EQ</th><th>TOKENS</th><th>SUB-AGENTS</th></tr>${prows || '<tr><td colspan="4">no usage in this range</td></tr>'}</table>`;

    body.innerHTML = `<div class="tiles">${tiles}</div>${chart}<h5>WHERE IT GOES</h5>${kinds}<h5>BY PROJECT</h5>${projTable}
      <p class="hint">API-equivalent = list prices as of ${PRICES_AS_OF}; on a Pro/Max plan you pay a flat fee, so read it as usage weight, not a bill.
      Counted from when the bunker started watching each session. Claude Code makes a few calls
      that never reach its session logs (background summaries, safety checks), so expect this
      to read a few percent under Claude Code's own cost figure. ${d.persistent ? 'Kept as daily totals for 90 days, then monthly.' : 'Memory only: resets when the server restarts (set DATA_DIR to keep it).'}</p>`;
  }
}
