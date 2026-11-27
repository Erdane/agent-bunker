// Claude Code → AgentEvent mapping. Plain JS (no build step) so the optional hook script
// can import it with any Node version. Used by:
//   • src/server/watcher.ts  — tails ~/.claude/projects/**/*.jsonl (default, zero config)
//   • hooks/bunker-hook.mjs  — Claude Code hook that POSTs events (for a remote server)

/** @typedef {import('./protocol.ts').AgentEvent} AgentEvent */
/** @typedef {import('./protocol.ts').AgentState} AgentState */

import { readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const SCAN = new Set([
  'Read', 'Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'NotebookRead', 'ToolSearch',
  'ListMcpResourcesTool', 'ReadMcpResourceTool', 'TodoRead', 'ListAgents', 'TaskList', 'TaskGet',
]);
const CODE = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'TodoWrite', 'TaskCreate', 'TaskUpdate']);
const SHELL = new Set(['Bash', 'PowerShell', 'BashOutput']);
// Team coordination: delegating to a sub-agent, messaging a teammate, forming a team.
const BRIEF = new Set(['Agent', 'Task', 'SendMessage', 'TeamCreate']);
const DEPLOY_RE =
  /\b(test|tests|pytest|jest|vitest|playwright|build|deploy|docker|compose|kubectl|helm|terraform|ansible|ssh|scp|rsync|git\s+push|npm\s+(run|publish|ci|test)|pnpm|yarn|cargo\s+(build|test)|go\s+(build|test)|make|gh\s+(pr|release|workflow|run)|tailscale|systemctl)\b/i;

/** @returns {AgentState} */
export function classifyTool(tool, input) {
  if (!tool) return 'CODING';
  if (SCAN.has(tool)) return 'SCANNING';
  if (CODE.has(tool)) return 'CODING';
  if (SHELL.has(tool)) return DEPLOY_RE.test(String(input?.command ?? '')) ? 'DEPLOYING' : 'CODING';
  if (BRIEF.has(tool)) return 'BRIEFING';
  if (tool.startsWith('mcp__')) return /(read|get|list|search|query|fetch|find)/i.test(tool) ? 'SCANNING' : 'DEPLOYING';
  if (/artifact|push|send|deploy|publish|notify|schedule/i.test(tool)) return 'DEPLOYING';
  return 'CODING';
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const clip = (s, n) => {
  const t = oneLine(s);
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
const shortPath = (p) => String(p).replace(/\\/g, '/').split('/').filter(Boolean).slice(-2).join('/');

/** Strip obvious secrets before anything leaves the agent process or reaches the screen. */
export function redact(s) {
  return String(s)
    .replace(/(authorization:\s*bearer\s+)\S+/gi, '$1***')
    .replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1***')
    .replace(/((?:api[_-]?key|token|secret|password|passwd|pwd)["']?\s*[:=]\s*["']?)[^\s"'&]+/gi, '$1***')
    .replace(/\b(sk-[A-Za-z0-9_-]{8})[A-Za-z0-9_-]+/g, '$1***')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{4})[A-Za-z0-9]+/g, '$1***');
}

/** Short human summary of a tool call ("src/app.ts", "npm test", "/TODO/ in src"). */
export function summarize(tool, input) {
  const i = input && typeof input === 'object' ? input : {};
  let s = '';
  if (i.file_path || i.notebook_path) s = shortPath(i.file_path ?? i.notebook_path);
  else if (tool === 'Grep' && i.pattern) s = `/${i.pattern}/${i.path ? ' in ' + shortPath(i.path) : ''}`;
  else if ((tool === 'Task' || tool === 'Agent') && (i.description || i.subagent_type))
    s = `${i.subagent_type ?? 'agent'}: ${i.description ?? ''}`;
  else s = i.command ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt ?? i.path ?? '';
  return redact(clip(s, 140));
}

const projectName = (cwd) => (cwd ? String(cwd).replace(/\\/g, '/').split('/').filter(Boolean).pop() : undefined);

// ─── git: repo + worktree of a working directory ───────────────────────────────
const gitCache = new Map();
/**
 * `{ repo, tree }` for a cwd: `tree` = folder of the checkout the agent works in,
 * `repo` = the main repository's folder (same for all worktrees of one repo).
 * Reads only `.git` markers (a dir, or a worktree's "gitdir: …" file). Names only.
 */
export function gitOf(cwd) {
  if (!cwd) return {};
  const key = String(cwd);
  const hit = gitCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.v;
  let v = { tree: projectName(cwd) };
  try {
    let dir = key;
    for (let i = 0; i < 8; i++) {
      const g = join(dir, '.git');
      let st;
      try { st = statSync(g); } catch { st = undefined; }
      if (st?.isDirectory()) { v = { repo: basename(dir), tree: basename(dir) }; break; }
      if (st?.isFile()) {
        // worktree: "gitdir: <main>/.git/worktrees/<name>"
        const m = /gitdir:\s*(.+)/.exec(readFileSync(g, 'utf8'));
        const main = m ? m[1].trim().replace(/\\/g, '/').split('/.git/')[0] : '';
        v = { repo: main ? basename(main) : basename(dir), tree: basename(dir) };
        break;
      }
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } catch { /* unreadable: names from the cwd only */ }
  gitCache.set(key, { at: Date.now(), v });
  return v;
}

/** Context size of a model call: everything that went in (fresh + cached). */
export function ctxOf(usage) {
  if (!usage || typeof usage !== 'object') return undefined;
  const n = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  return n > 0 ? n : undefined;
}

// ─── token usage ───────────────────────────────────────────────────────────────
/** Today on this machine (YYYY-MM-DD): ledger days follow the clock of the agent's machine. */
export function localDay(ts = Date.now()) {
  const d = new Date(ts), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// A response priced differently from its model's base rate is tallied under a tagged key,
// so the ledger can price it later (see priceOf in prices.ts):
//   @fast  fast mode (usage.speed)        @us  US-only inference (usage.inference_geo)
//   @long  a prompt over the model's long-prompt threshold (input + cache reads + writes)
const LONG_PROMPT = [['claude-haiku-5-5', 100_000]];

/** "claude-opus-5-5" → "claude-opus-5-5@fast" etc., from one response's usage block. */
export function priceKey(model, u) {
  const tags = [];
  const prompt = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  const long = LONG_PROMPT.find(([m]) => model.startsWith(m));
  if (long && prompt > long[1]) tags.push('long');
  if (u.speed === 'fast') tags.push('fast');
  if (u.inference_geo === 'us') tags.push('us');
  return tags.length ? `${model}@${tags.join('@')}` : model;
}

/**
 * Token usage of one transcript line, if it is a model response.
 * One response is written as several lines (one per content block) sharing
 * `message.id`: callers must count each id once (see usageFromLines).
 */
export function usageOfLine(o) {
  if (o?.type !== 'assistant') return undefined;
  const u = o.message?.usage;
  const id = o.message?.id ?? o.uuid;
  if (!u || !id) return undefined;
  const cc = u.cache_creation;
  const w1 = cc?.ephemeral_1h_input_tokens ?? 0;
  const w5 = cc ? cc.ephemeral_5m_input_tokens ?? 0 : u.cache_creation_input_tokens ?? 0;
  const model = String(o.message?.model ?? 'unknown');
  return {
    id,
    model,
    key: priceKey(model, u),
    tok: { in: u.input_tokens ?? 0, w5, w1, read: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0, n: 1 },
  };
}

/**
 * Sum the usage of complete transcript lines, each response once.
 * `seen` = ids already counted (updated in place, keep it across calls).
 * @returns {{ spend: Record<string, any>, model?: string, calls: number }}
 */
export function usageFromLines(lines, seen) {
  const last = new Map(); // id → latest usage line for it (output grows while streaming)
  for (const l of lines) {
    if (!l.includes('"usage"') || !l.includes('"assistant"')) continue;
    let o;
    try { o = JSON.parse(l); } catch { continue; }
    const u = usageOfLine(o);
    if (u && !seen.has(u.id)) last.set(u.id, u);
  }
  const spend = {};
  let model;
  for (const u of last.values()) {
    seen.add(u.id);
    const t = (spend[u.key] ??= { in: 0, w5: 0, w1: 0, read: 0, out: 0, n: 0 });
    for (const k of Object.keys(t)) t[k] += u.tok[k];
    model = u.model;
  }
  return { spend, model, calls: last.size };
}

/** Context size of the last model call in a transcript tail. */
export function lastCtxFromTail(tail) {
  const lines = tail.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!l.includes('"usage"') || !l.includes('"assistant"')) continue;
    try {
      const o = JSON.parse(l);
      if (o.type === 'assistant') { const c = ctxOf(o.message?.usage); if (c) return c; }
    } catch { /* partial line */ }
  }
  return undefined;
}

/** What a waiting agent waits for, from a Notification payload. */
function askOf(p) {
  const t = String(p.notification_type ?? '');
  if (/permission/.test(t)) return 'permission';
  if (/idle/.test(t)) return 'input';
  if (/elicitation/.test(t)) return 'question';
  const m = String(p.message ?? '');
  if (/permission/i.test(m)) return 'permission';
  if (/waiting for your input/i.test(m)) return 'input';
  return 'other';
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content))
    return content.map((c) => (typeof c === 'string' ? c : c?.type === 'text' ? c.text : '')).join(' ');
  return '';
}

// ─── hooks ─────────────────────────────────────────────────────────────────────

/**
 * Map one Claude Code hook payload (stdin JSON) to events.
 * @returns {AgentEvent[]}
 */
export function fromHook(p, host) {
  const session = p?.session_id;
  if (!session) return [];
  const sub = p.agent_id ? String(p.agent_id) : '';
  const base = {
    agentId: sub ? `${session}:${sub}` : session,
    parentId: sub ? session : undefined,
    project: projectName(p.cwd),
    ...gitOf(p.cwd),
    source: 'claude-hook',
    host,
    ts: Date.now(),
    ...(typeof p.ctx === 'number' ? { ctx: p.ctx } : {}),
    ...(p.model ? { model: String(p.model) } : {}),
  };
  // tokens counted by the hook since its last report (numbers only)
  const usage = p.usage && Object.keys(p.usage).length ? [{ ...base, type: 'usage', usage: p.usage, day: localDay() }] : [];
  // Usage goes after the event that (re)creates the operator, so it lands on it, except
  // when the agent is leaving: then first, so its final tally reaches the crew record.
  const leaving = p.hook_event_name === 'SubagentStop' || p.hook_event_name === 'SessionEnd';
  return leaving ? [...usage, ...hookEvents(p, base)] : [...hookEvents(p, base), ...usage];
}

function hookEvents(p, base) {
  const thought = p.last_assistant_text ? [{ ...base, type: 'thought', text: redact(clip(p.last_assistant_text, 280)) }] : [];
  const tool = p.tool_name;
  switch (p.hook_event_name) {
    case 'SessionStart':
      return [{ ...base, type: 'spawn', state: 'IDLE', text: `session ${p.source ?? 'start'}` }];
    case 'SessionEnd':
      return [{ ...base, type: 'despawn', text: p.reason ? `session end (${p.reason})` : 'session end' }];
    case 'UserPromptSubmit':
      return [{ ...base, type: 'prompt', state: 'SCANNING', text: redact(clip(p.prompt, 200)) }];
    case 'PreToolUse': {
      const out = [...thought, { ...base, type: 'tool', tool, detail: summarize(tool, p.tool_input), state: classifyTool(tool, p.tool_input) }];
      // tools that stop and wait for the human
      if (tool === 'AskUserQuestion') out.push({ ...base, type: 'attention', ask: 'question', text: 'asking you a question' });
      else if (tool === 'ExitPlanMode') out.push({ ...base, type: 'attention', ask: 'plan', text: 'plan ready for your approval' });
      return out;
    }
    case 'PostToolUse':
      return [{ ...base, type: 'toolDone', tool }];
    case 'PostToolUseFailure':
      return [{ ...base, type: 'error', state: 'ERROR', tool, text: redact(clip(p.error ?? `${tool} failed`, 200)) }];
    case 'Notification':
      return [{ ...base, type: 'attention', ask: askOf(p), text: clip(p.message ?? 'needs attention', 160) }];
    case 'PermissionRequest':
      return [{ ...base, type: 'attention', ask: 'permission', text: `awaiting authorization: ${tool ?? ''} ${summarize(tool, p.tool_input)}`.trim() }];
    case 'Stop':
      return [...thought, { ...base, type: 'state', state: 'IDLE', text: 'standing by' }];
    case 'SubagentStart':
      // a new sub-agent first reports to the briefing table (it just got its orders)
      return [{ ...base, type: 'spawn', state: 'BRIEFING', name: p.agent_type, text: `deployed ${p.agent_type ?? 'sub-agent'}` }];
    case 'SubagentStop':
      return [{ ...base, type: 'despawn', text: 'mission complete' }];
    case 'StopFailure': {
      // the turn died on an API error (rate limit, overload…): the agent stopped and waits
      const code = String(p.error ?? 'api_error');
      return [
        { ...base, type: 'error', state: 'ERROR', tool: `API ${code}`, text: redact(clip(p.last_assistant_message ?? code, 200)) },
        { ...base, type: 'attention', ask: 'other', text: `stopped on an API error: ${code}` },
      ];
    }
    case 'TeammateIdle':
      // agent teams: an in-process teammate finished its turn (fires with its agent_id)
      return p.agent_id ? [{ ...base, type: 'state', state: 'IDLE', name: p.teammate_name, text: 'teammate idle' }] : [];
    case 'TaskCompleted':
      return [{ ...base, type: 'task', ...(p.teammate_name && p.agent_id ? { name: p.teammate_name } : {}), text: redact(clip(p.task_subject ?? 'task completed', 120)) }];
    default:
      return [];
  }
}

// ─── transcripts (JSONL) ───────────────────────────────────────────────────────

/**
 * Map one transcript line to events.
 * @param {any} o           parsed JSONL line
 * @param {{agentId: string, parentId?: string, project?: string}} ctx
 * @returns {AgentEvent[]}
 */
export function fromTranscriptLine(o, ctx) {
  if (!o || typeof o !== 'object') return [];
  const ts = o.timestamp ? Date.parse(o.timestamp) || Date.now() : Date.now();
  const base = {
    agentId: ctx.agentId,
    parentId: ctx.parentId,
    project: projectName(o.cwd) ?? ctx.project,
    ...(o.cwd ? gitOf(o.cwd) : {}),
    source: 'claude-log',
    ts,
  };
  const out = [];
  const content = o.message?.content;

  if (o.type === 'ai-title' && o.aiTitle) return [{ ...base, type: 'log', mission: clip(o.aiTitle, 60) }];

  if (o.type === 'assistant' && Array.isArray(content)) {
    let usedTool = false;
    const c0 = ctxOf(o.message?.usage);
    if (c0) base.ctx = c0;
    for (const c of content) {
      if (c?.type === 'text' && c.text?.trim()) out.push({ ...base, type: 'thought', text: redact(clip(c.text, 280)) });
      else if (c?.type === 'tool_use') {
        usedTool = true;
        out.push({ ...base, type: 'tool', tool: c.name, detail: summarize(c.name, c.input), state: classifyTool(c.name, c.input) });
        if (c.name === 'AskUserQuestion') out.push({ ...base, type: 'attention', ask: 'question', text: 'asking you a question' });
        else if (c.name === 'ExitPlanMode') out.push({ ...base, type: 'attention', ask: 'plan', text: 'plan ready for your approval' });
      }
    }
    if (!usedTool && o.message?.stop_reason === 'end_turn') out.push({ ...base, type: 'state', state: 'IDLE', text: 'standing by' });
  } else if (o.type === 'user' && !o.isMeta) {
    if (Array.isArray(content) && content.some((c) => c?.type === 'tool_result')) {
      for (const c of content) {
        if (c?.type !== 'tool_result') continue;
        if (c.is_error) out.push({ ...base, type: 'error', state: 'ERROR', text: redact(clip(textOf(c.content) || 'tool failed', 200)) });
        else out.push({ ...base, type: 'toolDone' });
      }
    } else {
      const t = textOf(content);
      // Skip harness noise (command wrappers, interrupts, reminders).
      if (t.trim() && !/^\s*<(command-|local-command|system-reminder)/.test(t) && !o.isSidechain)
        out.push({ ...base, type: 'prompt', state: 'SCANNING', text: redact(clip(t.replace(/<[^>]+>/g, ' '), 200)) });
    }
  }
  return out;
}

/**
 * Privacy filter for events that leave this machine: keep who / state / tool name only.
 * Drops speech (thoughts), prompt text, tool details (commands, paths) and session titles.
 */
export function minimal(events) {
  const out = [];
  for (const e of events) {
    if (e.type === 'thought' || (e.type === 'log' && !e.state)) continue;
    const { text, detail, mission, ...rest } = e;
    void text; void detail; void mission;
    out.push(rest);
  }
  return out;
}

/** Last assistant text in a transcript file (the hook uses it for speech bubbles). */
export function lastAssistantTextFromTail(tail) {
  const lines = tail.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!l.includes('"assistant"')) continue;
    try {
      const o = JSON.parse(l);
      if (o.type !== 'assistant' || !Array.isArray(o.message?.content)) continue;
      const t = o.message.content.filter((c) => c?.type === 'text').map((c) => c.text).join(' ').trim();
      if (t) return t;
    } catch { /* partial line */ }
  }
  return '';
}
