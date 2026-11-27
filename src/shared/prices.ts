// API list prices, $ per million tokens — only used for the "API-equivalent" estimate.
// On a Pro / Max plan you pay a flat fee: this shows what the same work would cost on
// the API, a way to weigh runs against each other, not your bill.
// Edit freely; unknown models fall back to the closest family below.

export const PRICES_AS_OF = '2026-11-27';

/** `long`: the rates once a request's prompt passes the model's long-prompt threshold. */
export interface Price { in: number; out: number; read: number; long?: Price }

/** Cache writes are billed on top of input: ×1.25 for 5-minute entries, ×2 for 1-hour ones. */
export const WRITE_5M = 1.25, WRITE_1H = 2;
/** Fast mode: ×2 on every token kind (caching multipliers apply on top). US-only inference: ×1.1. */
export const FAST = 2, US_ONLY = 1.1;

// longest matching prefix wins
const TABLE: [string, Price][] = [
  ['claude-fable-5-2', { in: 8, out: 40, read: 0.2 }],
  ['claude-mythos-5-2', { in: 8, out: 40, read: 0.2 }],
  ['claude-fable-5', { in: 10, out: 50, read: 1 }],
  ['claude-mythos-5', { in: 10, out: 50, read: 1 }],
  ['claude-opus-5-5', { in: 4, out: 20, read: 0.2 }],
  ['claude-opus-5', { in: 5, out: 25, read: 0.5 }],
  ['claude-opus-4', { in: 5, out: 25, read: 0.5 }],
  ['claude-sonnet-5-5', { in: 2, out: 10, read: 0.1 }],
  ['claude-sonnet-5', { in: 2, out: 10, read: 0.2 }],
  ['claude-sonnet-4', { in: 3, out: 15, read: 0.3 }],
  // prompts over 100K tokens (input + cache reads + writes) are billed at the higher rates
  ['claude-haiku-5-5', { in: 0.1, out: 0.5, read: 0.01, long: { in: 0.5, out: 2.5, read: 0.05 } }],
  ['claude-haiku-4', { in: 1, out: 5, read: 0.1 }],
  ['claude-opus', { in: 5, out: 25, read: 0.5 }],
  ['claude-sonnet', { in: 3, out: 15, read: 0.3 }],
  ['claude-haiku', { in: 1, out: 5, read: 0.1 }],
];

/**
 * Price of a model, or of a tagged key from claude-map's priceKey:
 * "claude-haiku-5-5@long", "claude-opus-5-5@fast", "…@us".
 */
export function priceOf(key = ''): Price | undefined {
  const [model, ...tags] = key.split('@');
  let best: [string, Price] | undefined;
  for (const row of TABLE) if (model.startsWith(row[0]) && (!best || row[0].length > best[0].length)) best = row;
  if (!best) return undefined;
  const base = tags.includes('long') && best[1].long ? best[1].long : best[1];
  const k = (tags.includes('fast') ? FAST : 1) * (tags.includes('us') ? US_ONLY : 1);
  return k === 1 ? base : { in: base.in * k, out: base.out * k, read: base.read * k };
}

/** Token tally of one or more model calls. */
export interface Tok {
  /** fresh (uncached) input */
  in: number;
  /** cache writes, 5-minute / 1-hour */
  w5: number;
  w1: number;
  /** cache reads */
  read: number;
  out: number;
  /** model calls */
  n: number;
}

export const emptyTok = (): Tok => ({ in: 0, w5: 0, w1: 0, read: 0, out: 0, n: 0 });

export function addTok(a: Tok, b: Partial<Tok>): Tok {
  a.in += b.in ?? 0; a.w5 += b.w5 ?? 0; a.w1 += b.w1 ?? 0; a.read += b.read ?? 0; a.out += b.out ?? 0; a.n += b.n ?? 0;
  return a;
}

export const totalTok = (t: Tok) => t.in + t.w5 + t.w1 + t.read + t.out;

/** API-equivalent cost in $, split by token kind. */
export function costOf(model: string, t: Tok): { in: number; write: number; read: number; out: number; total: number; priced: boolean } {
  const p = priceOf(model);
  if (!p) return { in: 0, write: 0, read: 0, out: 0, total: 0, priced: false };
  const M = 1e6;
  const c = { in: (t.in * p.in) / M, write: (t.w5 * p.in * WRITE_5M + t.w1 * p.in * WRITE_1H) / M, read: (t.read * p.read) / M, out: (t.out * p.out) / M };
  return { ...c, total: c.in + c.write + c.read + c.out, priced: true };
}

/** Per-model tallies, e.g. one agent's or one day's usage. */
export type Spend = Record<string, Tok>;

export function spendCost(s: Spend | undefined): number {
  let n = 0;
  for (const [m, t] of Object.entries(s ?? {})) n += costOf(m, t).total;
  return n;
}

/** Names that must never become object keys (they would reach Object.prototype). */
export const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const safeKey = (k: unknown, fallback = 'unknown'): string => {
  const s = typeof k === 'string' ? k.slice(0, 120) : '';
  return s && !UNSAFE_KEYS.has(s) ? s : fallback;
};

export function mergeSpend(into: Spend, from: Spend | undefined): Spend {
  for (const [m, t] of Object.entries(from ?? {})) {
    if (UNSAFE_KEYS.has(m) || !t || typeof t !== 'object') continue;
    addTok((into[m] ??= emptyTok()), t);
  }
  return into;
}
