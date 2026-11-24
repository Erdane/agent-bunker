// Wire protocol shared by the Node server, the browser client and the event senders.
// Erasable TypeScript only (Node runs this file directly with type stripping).

import type { Spend } from './prices.ts';
export type { Spend };

// BRIEFING = a lead coordinating its team: handing out work (Agent / Task / SendMessage)
// or waiting while its sub-agents are out. A fresh sub-agent also starts here (orders).
export const STATES = ['IDLE', 'SCANNING', 'CODING', 'DEPLOYING', 'BRIEFING', 'ERROR'] as const;
export type AgentState = (typeof STATES)[number];

/**
 * What `POST /api/agent-event` accepts (one object or an array of them).
 * Only `agentId` is required; everything else is optional and merged into the agent.
 */
export interface AgentEvent {
  agentId: string;
  /** spawn · state · tool · toolDone · thought · prompt · attention · error · log · despawn */
  type?: EventType;
  state?: AgentState;
  /** Display name (otherwise a callsign is generated from agentId). */
  name?: string;
  project?: string;
  /** Session title (Claude Code ai-title). */
  mission?: string;
  /** Sub-agents point at their parent; they leave when the parent leaves. */
  parentId?: string;
  source?: string;
  host?: string;
  tool?: string;
  detail?: string;
  text?: string;
  ts?: number;
  /** Repository name (the main repo for a git worktree) — squads group by it. */
  repo?: string;
  /** Working folder name: two sessions in the same one can overwrite each other. */
  tree?: string;
  /** Context size in tokens (prompt + cache) of the agent's latest model call. */
  ctx?: number;
  /** `attention` only: what the agent waits for (no text needed, survives privacy "minimal"). */
  ask?: AskKind;
  /** Tokens used since the last report, per model (event type `usage`; numbers only). */
  usage?: Spend;
  /** Model of the agent's latest call. */
  model?: string;
  /** `usage` only: local date (YYYY-MM-DD) on the agent's machine, so days follow its clock. */
  day?: string;
}

export type AskKind = 'permission' | 'question' | 'plan' | 'input' | 'other';

/** A finished sub-agent, kept on its lead for the team report (memory only). */
export interface CrewRecord {
  id: string;
  callsign: string;
  name?: string;
  start: number;
  end: number;
  /** ms spent working (not STANDBY) */
  busy: number;
  errors: number;
  ctx?: number;
  spend?: Spend;
}

export type EventType =
  | 'spawn' | 'state' | 'tool' | 'toolDone' | 'thought' | 'prompt'
  | 'attention' | 'error' | 'log' | 'despawn' | 'usage' | 'task';

export type LogKind = 'tool' | 'thought' | 'state' | 'error' | 'prompt' | 'info' | 'attention';

export interface LogEntry {
  ts: number;
  kind: LogKind;
  text: string;
}

export interface AgentInfo {
  id: string;
  callsign: string;
  name?: string;
  project: string;
  mission?: string;
  parentId?: string;
  source: string;
  host?: string;
  state: AgentState;
  stateSince: number;
  lastSeen: number;
  spawnedAt: number;
  tool?: string;
  detail?: string;
  toolAt?: number;
  thought?: string;
  thoughtAt?: number;
  /** Set while the agent waits on a human (permission prompt, question). */
  attention?: string;
  ask?: AskKind;
  /** When the current wait on a human started. */
  attentionAt?: number;
  /** When the agent last finished a turn and handed back to its human (cleared by new orders). */
  doneAt?: number;
  repo?: string;
  tree?: string;
  ctx?: number;
  /** Largest context seen this session. */
  ctxPeak?: number;
  /** ms spent working (any state but STANDBY) in finished stretches since spawn… */
  busy: number;
  /** …plus the current stretch, running since this time (unset on STANDBY). */
  busySince?: number;
  /** Finished sub-agents of this lead (latest last, bounded). */
  crew?: CrewRecord[];
  /** Tokens this session used while the bunker watched it, per model. */
  spend?: Spend;
  model?: string;
  /** Team tasks this agent completed (agent teams). */
  tasks?: number;
  errors: number;
  /** Stable index used to pick a sprite variant. */
  variant: number;
  /** Walking out of the bunker; removed shortly after. */
  leaving?: boolean;
  sim?: boolean;
}

export type ServerMsg =
  | { t: 'hello'; agents: AgentInfo[]; logs: Record<string, LogEntry[]>; serverTime: number; watch?: string }
  | { t: 'agent'; agent: AgentInfo }
  | { t: 'log'; id: string; entry: LogEntry }
  | { t: 'remove'; id: string };

const CALLSIGNS = [
  'VIPER', 'GHOST', 'RAVEN', 'ECHO', 'NOMAD', 'SABLE', 'FALCON', 'WRAITH', 'ONYX', 'HAVOC',
  'DRIFT', 'KESTREL', 'BISHOP', 'COBALT', 'EMBER', 'JACKAL', 'LYNX', 'MANTIS', 'ORBIT', 'PIKE',
];

export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function callsignFor(id: string): string {
  const h = hash32(id);
  return `${CALLSIGNS[h % CALLSIGNS.length]}-${((h >>> 8) % 9) + 1}`;
}

export const STATE_LABEL: Record<AgentState, string> = {
  IDLE: 'STANDBY',
  SCANNING: 'SCANNING',
  CODING: 'EXECUTING',
  DEPLOYING: 'DEPLOYING',
  BRIEFING: 'BRIEFING',
  ERROR: 'ALERT',
};
