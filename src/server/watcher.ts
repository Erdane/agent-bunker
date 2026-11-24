// File-watcher mode: tails Claude Code transcripts (~/.claude/projects/**/*.jsonl) so
// local agents show up with zero configuration. Polls file sizes instead of fs.watch:
// fs.watch is unreliable on Windows for files appended by another process and does not
// work across Docker bind mounts, while a stat every 700 ms costs nothing.

import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import type { AgentEvent } from '../shared/protocol.ts';
import { fromTranscriptLine, usageFromLines } from '../shared/claude-map.mjs';

const SEED_BYTES = 192 * 1024;
const MAX_CATCHUP = 2 * 1024 * 1024;
const RELEVANT = /"type":"(assistant|user|ai-title)"/;

interface Tracked {
  path: string;
  offset: number;
  rest: string;
  agentId: string;
  parentId?: string;
  project: string;
  /** response ids already counted (one response = several lines) */
  seen: Set<string>;
}

export interface WatcherOptions {
  root: string;
  /** Only files modified within this window are picked up. */
  activeWindowMs: number;
  onEvent: (ev: AgentEvent, replay: boolean) => void;
}

export function startWatcher(opts: WatcherOptions): () => void {
  const files = new Map<string, Tracked>();

  const identify = (path: string): Pick<Tracked, 'agentId' | 'parentId' | 'project'> => {
    const parts = path.split(sep);
    const file = basename(path, '.jsonl');
    const i = parts.lastIndexOf('subagents');
    // <project>/<session>/subagents/agent-<id>.jsonl
    if (i > 0) {
      const session = parts[i - 1];
      return { agentId: `${session}:${file}`, parentId: session, project: guessProject(parts[i - 2]) };
    }
    return { agentId: file, project: guessProject(basename(dirname(path))) };
  };

  const feed = (t: Tracked, chunk: string, replay: boolean) => {
    const text = t.rest + chunk;
    const lines = text.split('\n');
    t.rest = lines.pop() ?? '';
    // token usage: each response once; what was already in the file at start-up is only
    // marked as seen (the ledger counts from when the bunker watches, no back-filling)
    const u = usageFromLines(lines, t.seen);
    if (t.seen.size > 400) t.seen = new Set([...t.seen].slice(-200));
    if (!replay && u.calls) opts.onEvent({ agentId: t.agentId, parentId: t.parentId, project: t.project, type: 'usage', usage: u.spend, model: u.model }, false);
    for (const line of lines) {
      if (!RELEVANT.test(line)) continue; // skip big api-request blobs without parsing
      let o: unknown;
      try { o = JSON.parse(line); } catch { continue; }
      for (const ev of fromTranscriptLine(o, t) as AgentEvent[]) opts.onEvent(ev, replay);
    }
  };

  const read = (t: Tracked, from: number, to: number): string => {
    const len = to - from;
    if (len <= 0) return '';
    const buf = Buffer.alloc(len);
    const fd = openSync(t.path, 'r');
    try { readSync(fd, buf, 0, len, from); } finally { closeSync(fd); }
    return buf.toString('utf8');
  };

  const scan = () => {
    const now = Date.now();
    for (const path of listJsonl(opts.root, 3)) {
      if (files.has(path)) continue;
      let st;
      try { st = statSync(path); } catch { continue; }
      if (now - st.mtimeMs > opts.activeWindowMs) continue;
      const t: Tracked = { path, offset: st.size, rest: '', seen: new Set(), ...identify(path) };
      files.set(path, t);
      // Seed from the tail so the operator appears in the right state straight away.
      const from = Math.max(0, st.size - SEED_BYTES);
      let seed = read(t, from, st.size);
      if (from > 0) seed = seed.slice(seed.indexOf('\n') + 1);
      feed(t, seed, true);
      t.rest = '';
    }
  };

  const poll = () => {
    for (const t of files.values()) {
      let size: number;
      try { size = statSync(t.path).size; } catch { files.delete(t.path); continue; }
      if (size < t.offset) { t.offset = size; t.rest = ''; continue; } // truncated/rotated
      if (size === t.offset) continue;
      let from = t.offset;
      if (size - from > MAX_CATCHUP) { from = size - SEED_BYTES; t.rest = ''; }
      const chunk = read(t, from, size);
      t.offset = size;
      feed(t, chunk, false);
    }
  };

  scan();
  const a = setInterval(scan, 3000);
  const b = setInterval(poll, 700);
  return () => { clearInterval(a); clearInterval(b); };
}

function* listJsonl(dir: string, depth: number): Generator<string> {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0 && e.name !== 'memory') yield* listJsonl(p, depth - 1); }
    else if (e.name.endsWith('.jsonl')) yield p;
  }
}

/** "C--Users-me-code-webshop" → "webshop" (real cwd from the log lines wins when present). */
function guessProject(folder = ''): string {
  const parts = folder.split('-').filter(Boolean);
  return parts.at(-1) ?? folder;
}
