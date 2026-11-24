// Client store: live agents from the server + local simulator agents, with logs.

import type { AgentInfo, LogEntry, ServerMsg } from '../shared/protocol.ts';
import { askAccess, loginFromLink, sessionState } from './gate.ts';

export type Conn = 'connecting' | 'live' | 'offline' | 'locked';

type Listener = () => void;

export class Store {
  agents = new Map<string, AgentInfo>();
  logs = new Map<string, LogEntry[]>();
  conn: Conn = 'connecting';
  watch?: string;
  /** ids present in the first snapshot — placed at their station instantly, not walked in */
  instant = new Set<string>();
  helloAt = 0;
  private ls = new Set<Listener>();
  private logLs = new Set<(id: string, e: LogEntry) => void>();

  on(fn: Listener) { this.ls.add(fn); return () => this.ls.delete(fn); }
  onLog(fn: (id: string, e: LogEntry) => void) { this.logLs.add(fn); return () => this.logLs.delete(fn); }
  emit() { for (const fn of this.ls) fn(); }

  receive(msg: ServerMsg) {
    switch (msg.t) {
      case 'hello': {
        for (const [id, a] of this.agents) if (!a.sim) { this.agents.delete(id); this.logs.delete(id); }
        // server clock may differ from ours: shift its timestamps into local time
        const skew = Date.now() - msg.serverTime;
        for (const a of msg.agents) {
          shift(a, skew);
          this.agents.set(a.id, a);
          if (!this.helloAt) this.instant.add(a.id);
        }
        for (const [id, list] of Object.entries(msg.logs)) this.logs.set(id, list.map((e) => ({ ...e, ts: e.ts + skew })));
        this.watch = msg.watch;
        this.skew = skew;
        this.helloAt = Date.now();
        break;
      }
      case 'agent': {
        shift(msg.agent, this.skew);
        this.agents.set(msg.agent.id, msg.agent);
        if (!this.logs.has(msg.agent.id)) this.logs.set(msg.agent.id, []);
        break;
      }
      case 'log': {
        const e = { ...msg.entry, ts: msg.entry.ts + this.skew };
        this.pushLog(msg.id, e);
        return this.emit();
      }
      case 'remove':
        this.agents.delete(msg.id);
        this.logs.delete(msg.id);
        break;
    }
    this.emit();
  }
  skew = 0;

  pushLog(id: string, e: LogEntry) {
    const list = this.logs.get(id) ?? [];
    list.push(e);
    if (list.length > 200) list.splice(0, list.length - 200);
    this.logs.set(id, list);
    for (const fn of this.logLs) fn(id, e);
  }
}

function shift(a: AgentInfo, skew: number) {
  if (!skew) return;
  a.stateSince += skew; a.lastSeen += skew; a.spawnedAt += skew;
  if (a.toolAt) a.toolAt += skew;
  if (a.thoughtAt) a.thoughtAt += skew;
}

export async function connect(store: Store) {
  let delay = 500;
  // Token mode: log in first (a #key= link, else the access-code prompt).
  const unlock = async () => {
    if ((await sessionState()) !== 'required') return;
    store.conn = 'locked';
    store.emit();
    await askAccess();
  };
  const open = () => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    let opened = false;
    store.conn = 'connecting';
    store.emit();
    ws.onopen = () => { opened = true; delay = 500; store.conn = 'live'; store.emit(); };
    ws.onmessage = (e) => { try { store.receive(JSON.parse(e.data)); } catch (err) { console.warn('[ws] bad message', err); } };
    ws.onclose = async () => {
      store.conn = 'offline';
      store.emit();
      if (!opened) await unlock(); // refused: maybe the session expired or the token changed
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 8000);
    };
  };
  await loginFromLink();
  await unlock();
  open();
}
