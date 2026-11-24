// Feeds a realistic Claude Code hook sequence through hooks/bunker-hook.mjs, exactly as
// Claude Code would (JSON on stdin), using a temporary config. Watch the bunker while
// it runs: an operator walks in, works, spawns a sub-agent, hits an error, then leaves.
//   node scripts/test-hook.mjs [url]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:3030';
const dir = mkdtempSync(join(tmpdir(), 'bunker-hook-'));
const cfg = join(dir, 'bunker.json');
writeFileSync(cfg, JSON.stringify({ url, token: process.env.BUNKER_TOKEN }));
const session = `hooktest-${Date.now().toString(36)}`;
const cwd = join(process.cwd());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const steps = [
  [{ hook_event_name: 'SessionStart', source: 'startup' }, 2500],
  [{ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the flaky reconnect test' }, 4000],
  [{ hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'reconnect', path: 'src' } }, 5000],
  [{ hook_event_name: 'PostToolUse', tool_name: 'Grep' }, 200],
  // the lead delegates: it goes to the briefing table, the scout reports there first
  [{ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'Explore', description: 'map the socket code' } }, 800],
  [{ hook_event_name: 'SubagentStart', agent_id: 'scout1', agent_type: 'Explore' }, 5000],
  [{ hook_event_name: 'PreToolUse', agent_id: 'scout1', tool_name: 'Read', tool_input: { file_path: 'src/net/socket.ts' } }, 6000],
  [{ hook_event_name: 'SubagentStop', agent_id: 'scout1', agent_type: 'Explore' }, 300],
  [{ hook_event_name: 'PostToolUse', tool_name: 'Agent' }, 300],
  [{ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'src/net/socket.ts' } }, 5000],
  [{ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm test -- --token=SECRET123' } }, 3000],
  [{ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', error: 'exit 1: 2 failing (password=hunter2)' }, 8000],
  [{ hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'git push origin main' } }, 4000],
  [{ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push origin main' } }, 5000],
  [{ hook_event_name: 'Stop' }, 6000],
  [{ hook_event_name: 'SessionEnd', reason: 'exit' }, 0],
];

console.log(`agent ${session} → ${url}`);
for (const [payload, wait] of steps) {
  const input = JSON.stringify({ session_id: session, cwd, transcript_path: '', ...payload });
  const r = spawnSync(process.execPath, ['hooks/bunker-hook.mjs'], { input, env: { ...process.env, BUNKER_CONFIG: cfg, BUNKER_DEBUG: '1' }, encoding: 'utf8' });
  console.log(`  ${payload.hook_event_name.padEnd(18)} ${payload.tool_name ?? ''} exit=${r.status}${r.stderr ? ' ' + r.stderr.trim() : ''}`);
  await sleep(wait);
}
rmSync(dir, { recursive: true, force: true });
