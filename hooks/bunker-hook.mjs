#!/usr/bin/env node
// Claude Code hook → BUNKER. Only needed when the dashboard runs on ANOTHER machine
// (e.g. a home server). Locally, the server reads ~/.claude/projects directly — no hook.
//
// Config: ~/.claude/bunker.json  { "url": "https://host:3030", "token": "…", "enabled": true,
//                                  "privacy": "minimal" }
//   privacy "minimal" (default): only agent, state, tool NAME, folder/repo names, context
//   size, token counts and what kind of answer it waits for leave the machine — no
//   commands, paths, prompts, speech or session titles. "full": everything (redacted).
// Install: see README → "Remote mode". Never blocks Claude Code: 800 ms timeout, always
// exits 0, prints nothing, and backs off for 60 s after a failed send.
//
// Token usage: each call reads only the part of the transcript written since the last
// successful report (offset + recent message ids in ~/.claude/bunker-usage/), so every
// model response is counted once. A lock keeps parallel tool calls from double counting.

import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { fromHook, lastAssistantTextFromTail, lastCtxFromTail, minimal, usageFromLines } from '../src/shared/claude-map.mjs';

const CFG = process.env.BUNKER_CONFIG || join(homedir(), '.claude', 'bunker.json');
const DOWN = join(homedir(), '.claude', 'bunker.down');
const STATE_DIR = process.env.BUNKER_USAGE_DIR || join(homedir(), '.claude', 'bunker-usage');
const TAIL = 64 * 1024;
const MAX_READ = 16 * 1024 * 1024; // never read more than this in one go
const KEEP_IDS = 64;

const readStdin = () => new Promise((ok) => {
  let s = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (s += d));
  process.stdin.on('end', () => ok(s));
});

function readRange(path, from, to) {
  const fd = openSync(path, 'r');
  try {
    const len = Math.max(0, to - from);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, from);
    return buf;
  } finally { closeSync(fd); }
}

function tail(path) {
  try {
    const size = statSync(path).size;
    return readRange(path, Math.max(0, size - TAIL), size).toString('utf8');
  } catch { return ''; }
}

/**
 * Usage written to `path` since the last report. Returns the delta and a commit()
 * that saves the new offset — call it only once the report was delivered.
 * `fromStart`: count the whole file the first time (new session / sub-agent); otherwise a
 * transcript seen for the first time starts at its end (no back-filling of old history).
 */
function usageSince(path, fromStart) {
  const key = createHash('sha1').update(path).digest('hex').slice(0, 16);
  const file = join(STATE_DIR, `${key}.json`), lock = join(STATE_DIR, `${key}.lock`);
  try { mkdirSync(STATE_DIR, { recursive: true }); } catch { return undefined; }
  try { closeSync(openSync(lock, 'wx')); } catch {
    // another hook of this session is counting; steal a lock left behind by a crash
    try { if (Date.now() - statSync(lock).mtimeMs < 10_000) return undefined; } catch { return undefined; }
  }
  const release = () => { try { rmSync(lock, { force: true }); } catch { /* ignore */ } };
  try {
    let st;
    try { st = JSON.parse(readFileSync(file, 'utf8')); } catch { st = undefined; }
    const size = statSync(path).size;
    let offset = st?.offset ?? (fromStart ? 0 : size);
    if (offset > size) offset = 0; // file replaced
    if (size - offset > MAX_READ) offset = size - MAX_READ;
    const buf = readRange(path, offset, size);
    const end = buf.lastIndexOf(0x0a); // complete lines only
    if (end < 0) { release(); return { spend: {}, commit: () => saveState(file, { offset, ids: st?.ids ?? [] }) }; }
    let text = buf.subarray(0, end + 1).toString('utf8');
    if (st?.offset === undefined && offset > 0) text = text.slice(text.indexOf('\n') + 1);
    const seen = new Set(st?.ids ?? []);
    const r = usageFromLines(text.split('\n'), seen);
    const ids = [...seen].slice(-KEEP_IDS);
    release();
    return { ...r, commit: () => saveState(file, { offset: offset + end + 1, ids }) };
  } catch {
    release();
    return undefined;
  }
}

function saveState(file, st) {
  try { writeFileSync(`${file}.tmp`, JSON.stringify(st)); renameSync(`${file}.tmp`, file); } catch { /* ignore */ }
}

async function main() {
  let cfg;
  try { cfg = JSON.parse(readFileSync(CFG, 'utf8')); } catch { return; }
  if (!cfg?.url || cfg.enabled === false) return;
  try { if (Date.now() - statSync(DOWN).mtimeMs < 60_000) return; } catch { /* not down */ }

  const p = JSON.parse((await readStdin()).replace(/^﻿/, '')); // some shells prepend a BOM
  const full = cfg.privacy === 'full';
  const ev = p.hook_event_name;
  // Sub-agents: only their own transcript counts (SubagentStop gives its path).
  const own = ev === 'SubagentStop' ? p.agent_transcript_path : p.agent_id ? undefined : p.transcript_path;
  let commit;
  if (own && ['PreToolUse', 'Stop', 'SubagentStop', 'UserPromptSubmit', 'SessionEnd', 'StopFailure'].includes(ev)) {
    const t = tail(own);
    p.ctx = lastCtxFromTail(t);
    if (full && (ev === 'PreToolUse' || ev === 'Stop')) p.last_assistant_text = p.last_assistant_message || lastAssistantTextFromTail(t);
    const u = usageSince(own, ev === 'SubagentStop');
    if (u) { p.usage = u.spend; if (u.model) p.model = u.model; commit = u.commit; }
  } else if (own && ev === 'SessionStart') {
    usageSince(own, false)?.commit(); // start counting from here (a resumed session's history is not re-counted)
  }
  const raw = fromHook(p, hostname());
  const events = full ? raw : minimal(raw);
  if (!events.length) { commit?.(); return; }
  try {
    const res = await fetch(new URL('/api/agent-event', cfg.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}) },
      body: JSON.stringify(events),
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 800),
    });
    if (!res.ok) throw new Error(String(res.status));
    commit?.(); // delivered: those tokens are counted
  } catch (e) {
    if (process.env.BUNKER_DEBUG) console.error('[bunker-hook] send failed:', e);
    try { writeFileSync(DOWN, String(Date.now())); } catch { /* ignore */ }
  }
}

main().catch((e) => { if (process.env.BUNKER_DEBUG) console.error('[bunker-hook]', e); }).finally(() => process.exit(0));
