// Tactical HUD (DOM over the canvas): top bar, squad roster, operator drawer with the
// live log stream, DEFCON switch, speech bubbles and the simulator panel.

import type { AgentInfo, AgentState, LogEntry } from '../shared/protocol.ts';
import { STATES, STATE_LABEL } from '../shared/protocol.ts';
import { STATE_COLOR } from './art/palette.ts';
import { chatter, forgetVoices } from './chatter.ts';
import type { Operator } from './operators.ts';
import type { Simulator } from './sim.ts';
import type { Store } from './store.ts';
import { ASK_LABEL, busyOf, crewStats, ctxClass, fmtDur, fmtTokens, teams, waitOf, type Team } from './teams.ts';
import { priceOf, spendCost, totalTok, emptyTok, addTok } from '../shared/prices.ts';
import { fmtUsd } from './ledger.ts';

const NOTIFY_KEY = 'bunker.notify';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** "$0.42 API-eq · 1.2M tokens · 37 calls" for one agent's tallies. */
function spendLine(s?: Record<string, import('../shared/prices.ts').Tok>): string {
  if (!s || !Object.keys(s).length) return '—';
  const t = Object.values(s).reduce((acc, x) => addTok(acc, x), emptyTok());
  return `${fmtUsd(spendCost(s))} API-eq · ${fmtTokens(totalTok(t))} tokens · ${t.n} call${t.n === 1 ? '' : 's'}`;
}

export function ago(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}
const hhmmss = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const ORDER: Record<AgentState, number> = { ERROR: 0, DEPLOYING: 1, CODING: 2, SCANNING: 3, BRIEFING: 4, IDLE: 5 };

export interface HudCallbacks {
  select: (id?: string) => void;
  defcon: (level: number) => void;
  toggleSim: () => void;
  toggleEditor: () => void;
}

export class Hud {
  store: Store;
  sim: Simulator;
  cb: HudCallbacks;
  selected?: string;
  manualDefcon = 5;
  bubbles = new Map<string, HTMLElement>();
  overlay = $('overlay');
  private lastRoster = '';

  constructor(store: Store, sim: Simulator, cb: HudCallbacks) {
    this.store = store;
    this.sim = sim;
    this.cb = cb;
    this.buildDefcon();
    $('btn-sim').onclick = () => cb.toggleSim();
    $('btn-edit').onclick = () => cb.toggleEditor();
    $('drawer-close').onclick = () => cb.select(undefined);
    $('roster-list').addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (li) cb.select(li.dataset.id === this.selected ? undefined : li.dataset.id);
    });
    $('comms-list').addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (li) cb.select(li.dataset.id);
    });
    try { this.notify = localStorage.getItem(NOTIFY_KEY) === '1' && 'Notification' in window && Notification.permission === 'granted'; } catch { /* storage blocked */ }
    $('btn-notify').onclick = () => this.toggleNotify();
    this.renderNotifyBtn();
    this.buildSim();
    store.onLog((id, e) => { if (id === this.selected) this.appendLog(e); });
    setInterval(() => this.tick(), 1000);
    this.tick();
  }

  // ─── top bar ──────────────────────────────────────────────────────────────────
  private buildDefcon() {
    const box = $('defcon-levels');
    box.innerHTML = [5, 4, 3, 2, 1].map((n) => `<button data-l="${n}" title="DEFCON ${n}">${n}</button>`).join('');
    box.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-l]');
      if (b) this.cb.defcon(Number(b.dataset.l));
    };
    $('btn-alert').onclick = () => this.cb.defcon(this.manualDefcon <= 2 ? 5 : 1);
  }

  autoDefcon(): number {
    const errs = [...this.store.agents.values()].filter((a) => a.state === 'ERROR' && !a.leaving).length;
    return errs >= 3 ? 2 : errs > 0 ? 3 : 5;
  }
  effectiveDefcon() { return Math.min(this.manualDefcon, this.autoDefcon()); }

  renderDefcon() {
    const eff = this.effectiveDefcon();
    const auto = eff < this.manualDefcon;
    $('defcon-value').textContent = String(eff);
    $('defcon-note').textContent = auto ? 'AUTO' : 'MANUAL';
    document.body.dataset.defcon = String(eff);
    for (const b of $('defcon-levels').querySelectorAll<HTMLElement>('button')) b.classList.toggle('on', Number(b.dataset.l) === this.manualDefcon);
    $('btn-alert').classList.toggle('on', this.manualDefcon <= 2);
    $('btn-alert').textContent = this.manualDefcon <= 2 ? 'STAND DOWN' : 'ALERT';
  }

  tick() {
    const now = Date.now();
    $('clock').textContent = `${new Date(now).toLocaleTimeString([], { hour12: false })}`;
    const c = this.store.conn;
    const conn = $('conn');
    conn.dataset.state = c;
    conn.textContent = c === 'live' ? 'LINK LIVE' : c === 'connecting' ? 'LINKING…' : c === 'locked' ? 'LOCKED' : 'LINK LOST';
    conn.title = this.store.watch ? `Watching ${this.store.watch}` : 'Events via POST /api/agent-event';
    this.renderRoster(true);
    if (this.selected) this.renderDrawerMeta();
    this.renderDefcon();
  }

  // ─── roster ───────────────────────────────────────────────────────────────────
  renderRoster(force = false) {
    const all = this.store.agents;
    const list = [...all.values()].filter((a) => !a.leaving || a.id === this.selected);
    const counts = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<AgentState, number>;
    for (const a of list) counts[a.state]++;
    $('counts').innerHTML = STATES.map((s) =>
      `<span class="count" style="--c:${STATE_COLOR[s]}" title="${STATE_LABEL[s]}"><i></i><span>${STATE_LABEL[s]}</span> <b>${counts[s]}</b></span>`).join('');
    $('roster-n').textContent = String(list.length);
    const now = Date.now();
    const { byId } = teams(all);
    const byState = (a: AgentInfo, b: AgentInfo) => ORDER[a.state] - ORDER[b.state] || a.spawnedAt - b.spawnedAt;

    // groups: one per squad (2+ on the same project) or per lone operator; most urgent first
    const groups = new Map<string, AgentInfo[]>();
    for (const a of list) {
      const k = byId.get(a.id)?.key ?? `solo:${a.id}`;
      groups.set(k, [...(groups.get(k) ?? []), a]);
    }
    const ordered = [...groups.entries()].map(([k, members]) => ({ k, members: members.sort(byState) }))
      .sort((x, y) => byState(x.members[0], y.members[0]));

    const item = (a: AgentInfo, depth: number) => {
      const sub = a.attention ? `<span class="att">⚠ ${esc(clip(a.attention, 60))}</span>` :
        a.tool ? `<span class="tool">${esc(a.tool)}</span> ${esc(clip(a.detail ?? '', 48))}` : esc(a.mission ?? '');
      const where = a.tree && a.tree !== a.project ? a.tree : a.project;
      const cc = ctxClass(a.ctx);
      const ctx = a.ctx ? `<span class="ctx ${cc}" title="context: what the agent carries into each step${cc ? ' — heavy: see the drawer for ways to lighten it' : ''}">${fmtTokens(a.ctx)}</span>` : '';
      return `<li data-id="${esc(a.id)}" class="${a.id === this.selected ? 'sel' : ''} ${a.state === 'ERROR' ? 'err' : ''} ${depth ? 'sub' : ''}" style="--c:${STATE_COLOR[a.state]}">
        <div class="row1"><i class="chip"></i><b>${esc(a.callsign)}</b>${a.name ? `<span class="nm">› ${esc(a.name)}</span>` : ''}${a.sim ? '<span class="tag">SIM</span>' : ''}<span class="st">${STATE_LABEL[a.state]}</span></div>
        <div class="row2"><span class="proj">${esc(where)}</span>${a.mission && a.tool ? `<span class="mis">${esc(clip(a.mission, 34))}</span>` : ''}${ctx}<span class="age">${ago(a.stateSince, now)}</span></div>
        <div class="row3">${sub}</div></li>`;
    };
    let html = '';
    for (const { k, members } of ordered) {
      const team = byId.get(members[0].id);
      const inGroup = new Set(members.map((m) => m.id));
      // leads first, each followed by its own sub-agents (nested)
      const emit = (a: AgentInfo, depth: number): string =>
        item(a, depth) + members.filter((c) => c.parentId === a.id).map((c) => emit(c, depth + 1)).join('');
      const tops = members.filter((a) => !a.parentId || !inGroup.has(a.parentId));
      const body = tops.map((a) => emit(a, 0)).join('');
      const clash = team?.clash.length
        ? `<li class="clash" style="--team:${team.color}" title="Two separate sessions are working in the same folder at once: they can overwrite each other's edits. Give each one its own git worktree.">⚠ SHARED CHECKOUT · ${esc(team.clash.join(', '))}</li>`
        : '';
      html += team
        ? `<li class="squad" style="--team:${team.color}" data-team="${esc(k)}"><span>SQUAD</span><b>${esc(team.label)}</b><i>${members.length} ON DUTY</i></li>${clash}${body}`
        : body;
    }
    this.renderComms(list, now);
    if (force || html !== this.lastRoster) {
      $('roster-list').innerHTML = html;
      this.lastRoster = html;
    }
    $('roster-empty').hidden = list.length > 0;
  }

  // ─── comms queue: who needs you, who is done ─────────────────────────────────────
  notify = false;
  private waitSeen = new Map<string, string>();
  private primed = false;
  private audio?: AudioContext;

  private renderComms(list: AgentInfo[], now: number) {
    const blocked = list.filter((a) => waitOf(a) === 'blocked').sort((a, b) => (a.attentionAt ?? 0) - (b.attentionAt ?? 0));
    const done = list.filter((a) => waitOf(a) === 'done').sort((a, b) => (a.doneAt ?? a.attentionAt ?? 0) - (b.doneAt ?? b.attentionAt ?? 0));
    const row = (a: AgentInfo, kind: 'blocked' | 'done') => {
      const since = kind === 'blocked' ? a.attentionAt ?? a.stateSince : a.doneAt ?? a.attentionAt ?? a.stateSince;
      const label = kind === 'blocked' ? ASK_LABEL[a.ask ?? 'other'] : 'DONE';
      return `<li data-id="${esc(a.id)}" class="w-${kind} ${a.id === this.selected ? 'sel' : ''}" title="${esc(a.attention ?? 'finished its turn: waiting for your next orders')}">
        <span class="k">${label}</span><b>${esc(a.callsign)}</b><span class="p">${esc(a.tree ?? a.project)}</span><span class="w">${ago(since, now)}</span></li>`;
    };
    const html = blocked.map((a) => row(a, 'blocked')).join('') + done.slice(0, 6).map((a) => row(a, 'done')).join('');
    const box = $('comms');
    box.hidden = !html;
    if ($('comms-list').innerHTML !== html) $('comms-list').innerHTML = html;
    $('comms-n').textContent = blocked.length ? `${blocked.length} WAITING ON YOU` : `${done.length} DONE`;
    box.classList.toggle('hot', blocked.length > 0);
    document.title = `${blocked.length ? `(${blocked.length}) ` : ''}${done.length ? `✓${done.length} ` : ''}BUNKER · Agent Ops`;

    // ping on transitions only (not for what was already waiting when the page opened)
    const next = new Map<string, string>();
    for (const a of blocked) next.set(a.id, `b:${a.ask}`);
    for (const a of done) next.set(a.id, 'd');
    if (this.primed) {
      for (const [id, k] of next) {
        if (this.waitSeen.get(id) === k) continue;
        const a = this.store.agents.get(id);
        if (a && !a.sim) this.ping(a, k.startsWith('b') ? 'blocked' : 'done');
      }
    }
    this.waitSeen = next;
    if (this.store.conn === 'live') this.primed = true;
  }

  private ping(a: AgentInfo, kind: 'blocked' | 'done') {
    if (!this.notify) return;
    const what = kind === 'blocked' ? (a.attention ?? 'needs you') : 'finished: waiting for your next orders';
    try {
      const n = new Notification(`${a.callsign} · ${a.tree ?? a.project}`, { body: what, tag: `bunker-${a.id}`, silent: true });
      n.onclick = () => { window.focus(); this.cb.select(a.id); n.close(); };
    } catch { /* notifications unavailable */ }
    this.tone(kind === 'blocked' ? [880, 660] : [520, 780]);
  }

  private tone(freqs: number[]) {
    try {
      this.audio ??= new AudioContext();
      const ac = this.audio;
      freqs.forEach((f, i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'square'; o.frequency.value = f;
        const t = ac.currentTime + i * 0.13;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
        o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.12);
      });
    } catch { /* audio unavailable */ }
  }

  async toggleNotify() {
    if (!this.notify) {
      if (!('Notification' in window)) { alert('This browser has no desktop notifications.'); return; }
      const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (p !== 'granted') { alert('Notifications are blocked for this site in the browser settings.'); return; }
      this.notify = true;
      this.tone([520, 780]);
    } else this.notify = false;
    try { localStorage.setItem(NOTIFY_KEY, this.notify ? '1' : '0'); } catch { /* storage blocked */ }
    this.renderNotifyBtn();
  }

  private renderNotifyBtn() {
    const b = $('btn-notify');
    b.textContent = this.notify ? 'NOTIFY: ON' : 'NOTIFY: OFF';
    b.classList.toggle('on', this.notify);
  }

  // ─── drawer ───────────────────────────────────────────────────────────────────
  openDrawer(id?: string) {
    this.selected = id;
    const d = $('drawer');
    d.hidden = !id;
    document.body.classList.toggle('drawer-open', !!id);
    if (!id) return this.renderRoster(true);
    this.renderDrawerMeta();
    const logs = this.store.logs.get(id) ?? [];
    $('drawer-log').innerHTML = '';
    for (const e of logs.slice(-150)) this.appendLog(e, false);
    const box = $('drawer-log');
    box.scrollTop = box.scrollHeight;
    this.renderRoster(true);
  }

  renderDrawerMeta() {
    const a = this.selected ? this.store.agents.get(this.selected) : undefined;
    if (!a) return;
    const now = Date.now();
    $('drawer').style.setProperty('--c', STATE_COLOR[a.state]);
    $('drawer-title').innerHTML = `${esc(a.callsign)}${a.name ? ` <small>› ${esc(a.name)}</small>` : ''}`;
    $('drawer-state').textContent = a.leaving ? 'OFF SHIFT' : STATE_LABEL[a.state];
    const checkout = a.tree ? `${a.tree}${a.repo && a.repo !== a.tree ? ` (worktree of ${a.repo})` : ''}` : a.project;
    $('drawer-meta').innerHTML = [
      ['MISSION', a.mission ?? '—'], ['CHECKOUT', checkout], ['SOURCE', `${a.source}${a.host ? ' @ ' + a.host : ''}`],
      ['SESSION', a.id.length > 18 ? a.id.slice(0, 8) + '…' + a.id.slice(-6) : a.id],
      ['ON DUTY', ago(a.spawnedAt, now)], ['WORKING', `${fmtDur(busyOf(a, now))} of it`], ['IN STATE', ago(a.stateSince, now)],
      ['CONTEXT', a.ctx ? `${fmtTokens(a.ctx)} tokens${a.ctxPeak && a.ctxPeak > a.ctx ? ` (peak ${fmtTokens(a.ctxPeak)})` : ''}` : '—'],
      ['SPEND', spendLine(a.spend)], ...(a.tasks ? [['TASKS', `${a.tasks} completed`]] : []),
      ['ERRORS', String(a.errors)], ['NOW', a.tool ? `${a.tool} · ${a.detail ?? ''}` : '—'],
    ].map(([k, v]) => `<dt>${k}</dt><dd title="${esc(v)}">${esc(v)}</dd>`).join('');
    this.renderCtxHint(a);
    this.renderTeamReport(a, now);
    $('drawer-thought').textContent = a.attention ? `⚠ ${a.attention}` : a.thought ?? '…';
    $('drawer-thought').classList.toggle('att', !!a.attention);
    const simCtl = $('drawer-sim');
    simCtl.hidden = !a.sim;
    if (a.sim && !simCtl.dataset.built) {
      simCtl.dataset.built = '1';
      simCtl.innerHTML = STATES.map((s) => `<button data-s="${s}" style="--c:${STATE_COLOR[s]}">${STATE_LABEL[s]}</button>`).join('') +
        '<button data-x="think">THINK</button><button data-x="att">ASK</button><button data-x="bye">DISMISS</button>';
      simCtl.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('button');
        const id = this.selected;
        if (!b || !id) return;
        if (b.dataset.s) this.sim.set(id, b.dataset.s as AgentState);
        else if (b.dataset.x === 'think') this.sim.think(id);
        else if (b.dataset.x === 'att') this.sim.attention(id);
        else if (b.dataset.x === 'bye') { this.sim.dismiss(id); }
      };
    }
  }

  /** A heavy context costs at every step: say how much, and how to lighten it. */
  private renderCtxHint(a: AgentInfo) {
    const box = $('drawer-ctx');
    const cc = ctxClass(a.ctx);
    if (!cc || !a.ctx) { box.hidden = true; return; }
    const p = priceOf(a.model ?? 'claude-opus');
    const perStep = p ? (a.ctx * p.read) / 1e6 : 0;
    const sub = !!a.parentId;
    box.hidden = false;
    box.className = `ctx-hint ${cc}`;
    box.innerHTML = `<b>${cc === 'very' ? 'Very heavy' : 'Heavy'} context: ${fmtTokens(a.ctx)}.</b> Every step re-sends all of it${perStep ? ` (≈ ${fmtUsd(perStep)} per step at cache price, API-equivalent)` : ''}, and focus thins out as it grows.<br>` +
      (sub ? 'This sub-agent is carrying a lot: smaller, sharper tasks keep sub-agents light.'
        : 'To lighten it without losing the thread: <code>/compact</code> (summarise in place and continue) · write a handoff file, then <code>/clear</code> · hand big reading jobs to a sub-agent (only its summary comes back) · keep lasting facts in CLAUDE.md / memory.');
  }

  /**
   * What the lead's sub-agents did: who is out, who reported back, and what running them
   * side by side bought (wall time saved, fresh contexts). Shown for the lead and its crew.
   */
  private renderTeamReport(sel: AgentInfo, now: number) {
    const box = $('drawer-team');
    const lead = sel.parentId ? this.store.agents.get(sel.parentId) ?? sel : sel;
    const live = [...this.store.agents.values()].filter((c) => c.parentId === lead.id && !c.leaving);
    const back = (lead.crew ?? []).filter((r) => !live.some((c) => c.id === r.id));
    if (!live.length && !back.length) { box.hidden = true; box.innerHTML = ''; return; }
    const st = crewStats(live, back, now);
    const nm = (callsign: string, name?: string) => `<b>${esc(callsign)}</b>${name ? ` <span class="nm">› ${esc(name)}</span>` : ''}`;
    const rows = [
      ...live.map((c) => `<li class="${c.id === sel.id ? 'me' : ''}" style="--c:${STATE_COLOR[c.state]}"><i class="chip"></i>${nm(c.callsign, c.name)}<span class="st">${STATE_LABEL[c.state]}</span><span class="n">${fmtTokens(c.ctxPeak ?? c.ctx)}</span><span class="n">out ${fmtDur(now - c.spawnedAt)}</span></li>`),
      ...back.slice().reverse().slice(0, 8).map((r) => `<li class="back"><i class="chip"></i>${nm(r.callsign, r.name)}<span class="st">${r.errors ? `${r.errors} ERR` : 'BACK'}</span><span class="n">${fmtTokens(r.ctx)}</span><span class="n">${fmtDur(r.end - r.start)}</span></li>`),
    ].join('');
    const lines: string[] = [`${st.dispatched} dispatched · up to ${st.peak} at once`];
    if (st.peak > 1 && st.serial - st.wall > 5000)
      lines.push(`one after another ≈ ${fmtDur(st.serial)} · side by side ${fmtDur(st.wall)} → <b>saved ≈ ${fmtDur(st.serial - st.wall)}</b>`);
    if (st.avgCtx && (lead.ctxPeak ?? lead.ctx))
      lines.push(`fresh contexts: crew ≈ ${fmtTokens(st.avgCtx)} each vs lead ${fmtTokens(lead.ctx ?? lead.ctxPeak)}`);
    const crewCost = [...live.map((c) => spendCost(c.spend)), ...back.map((r) => spendCost(r.spend))].reduce((s, n) => s + n, 0);
    if (crewCost > 0) lines.push(`cost: crew ${fmtUsd(crewCost)} · lead ${fmtUsd(spendCost(lead.spend))} (API-equivalent)`);
    box.hidden = false;
    box.innerHTML = `<label>TEAM REPORT${lead.id !== sel.id ? ` · lead ${esc(lead.callsign)}` : ''}</label><ul>${rows}</ul><p>${lines.join('<br>')}</p>`;
  }

  appendLog(e: LogEntry, scroll = true) {
    const box = $('drawer-log');
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const li = document.createElement('li');
    li.className = `k-${e.kind}`;
    li.innerHTML = `<time>${hhmmss(e.ts)}</time><span>${esc(e.text)}</span>`;
    box.appendChild(li);
    while (box.children.length > 200) box.firstChild?.remove();
    if (scroll && atBottom) box.scrollTop = box.scrollHeight;
  }

  // ─── simulator panel ─────────────────────────────────────────────────────────
  private buildSim() {
    const p = $('sim-panel');
    p.querySelector('[data-a=spawn]')!.addEventListener('click', () => this.cb.select(this.sim.spawn()));
    p.querySelector('[data-a=auto]')!.addEventListener('click', (e) => {
      const on = this.sim.toggleAuto();
      (e.currentTarget as HTMLElement).classList.toggle('on', on);
      (e.currentTarget as HTMLElement).textContent = on ? 'AUTO-OPS: ON' : 'AUTO-OPS: OFF';
    });
    p.querySelector('[data-a=purge]')!.addEventListener('click', () => this.sim.purge());
    const states = p.querySelector<HTMLElement>('.sim-states')!;
    states.innerHTML = STATES.map((s) => `<button data-s="${s}" style="--c:${STATE_COLOR[s]}">${STATE_LABEL[s]}</button>`).join('');
    states.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-s]');
      if (!b) return;
      let id = this.selected && this.store.agents.get(this.selected)?.sim ? this.selected : undefined;
      if (!id) { id = this.sim.spawn(); this.cb.select(id); }
      this.sim.set(id, b.dataset.s as AgentState);
    };
  }

  // ─── speech bubbles (positioned every frame) ───────────────────────────────────
  updateBubbles(ops: Map<string, Operator>, pos: (op: Operator) => [number, number], hover?: string) {
    const now = Date.now();
    const { byId } = teams(this.store.agents);
    this.updateLinks(ops, pos, byId, hover);
    for (const [id, el] of this.bubbles) if (!ops.has(id)) { el.remove(); this.bubbles.delete(id); forgetVoices(ops); }
    for (const op of ops.values()) {
      let el = this.bubbles.get(op.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'op-label';
        el.innerHTML = '<div class="bubble"></div><div class="tag"></div>';
        this.overlay.appendChild(el);
        this.bubbles.set(op.id, el);
      }
      const a = op.info;
      const [fx, fy] = pos(op);
      el.hidden = fx < -0.02 || fx > 1.02 || fy < 0 || fy > 1.1;
      if (el.hidden) continue;
      el.style.left = `${fx * 100}%`;
      el.style.setProperty("--ax", fx < 0.16 ? "-14%" : fx > 0.84 ? "-86%" : "-50%");
      el.style.top = `${fy * 100}%`;
      el.style.opacity = String(op.alpha);
      el.style.setProperty('--c', STATE_COLOR[a.state]);
      const tag = el.lastElementChild as HTMLElement;
      const tagText = a.callsign;
      if (tag.textContent !== tagText) tag.textContent = tagText;
      const team = byId.get(op.id);
      el.classList.toggle('team', !!team);
      if (team) el.style.setProperty('--team', team.color);
      el.classList.toggle('sel', op.id === this.selected || op.id === hover);
      const bubble = el.firstElementChild as HTMLElement;
      let text = '', kind = '';
      if (a.leaving) { text = ''; }
      else if (a.attention) { text = `⚠ ${clip(a.attention, 80)}`; kind = 'att'; }
      else if (a.state === 'ERROR' && now - a.stateSince < 9000) { text = `✖ ${clip(a.detail ?? 'fault detected', 70)}`; kind = 'err'; }
      else if (a.thought && a.thoughtAt && now - a.thoughtAt < 9000) { text = clip(a.thought, 110); kind = 'thought'; }
      else if (a.tool && a.toolAt && now - a.toolAt < 5000) { text = `▸ ${a.tool}${a.detail ? ' · ' + clip(a.detail, 50) : ''}`; kind = 'tool'; }
      else { text = chatter(a, now); kind = text ? 'chat' : ''; }   // canned lines (chatter.ts)
      if (bubble.textContent !== text) bubble.textContent = text;
      bubble.className = `bubble ${kind}`;
      bubble.hidden = !text;
    }
  }

  // ─── comms links: each sub-agent ↔ its lead, in the squad colour ───────────────
  private links?: SVGSVGElement;
  private linkEls = new Map<string, SVGLineElement>();

  private updateLinks(ops: Map<string, Operator>, pos: (op: Operator) => [number, number], byId: Map<string, Team>, hover?: string) {
    const NS = 'http://www.w3.org/2000/svg';
    if (!this.links) {
      this.links = document.createElementNS(NS, 'svg');
      this.links.classList.add('links');
      this.links.setAttribute('viewBox', '0 0 100 100');
      this.links.setAttribute('preserveAspectRatio', 'none');
      this.overlay.prepend(this.links);
    }
    const seen = new Set<string>();
    for (const op of ops.values()) {
      const a = op.info;
      const lead = a.parentId ? ops.get(a.parentId) : undefined;
      if (!lead || a.leaving || lead.info.leaving) continue;
      const [x1, y1] = pos(op), [x2, y2] = pos(lead);
      if (Math.max(x1, x2) < -0.02 || Math.min(x1, x2) > 1.02 || Math.max(y1, y2) < 0 || Math.min(y1, y2) > 1.1) continue;
      seen.add(op.id);
      let ln = this.linkEls.get(op.id);
      if (!ln) {
        ln = document.createElementNS(NS, 'line');
        ln.setAttribute('vector-effect', 'non-scaling-stroke');
        this.links.appendChild(ln);
        this.linkEls.set(op.id, ln);
      }
      // anchor a little below the name tags, at the shoulders
      ln.setAttribute('x1', (x1 * 100).toFixed(2)); ln.setAttribute('y1', (y1 * 100 + 1.2).toFixed(2));
      ln.setAttribute('x2', (x2 * 100).toFixed(2)); ln.setAttribute('y2', (y2 * 100 + 1.2).toFixed(2));
      ln.style.setProperty('--team', byId.get(op.id)?.color ?? STATE_COLOR.BRIEFING);
      ln.style.opacity = String(Math.min(op.alpha, lead.alpha));
      const focus = [op.id, lead.id].some((id) => id === this.selected || id === hover);
      ln.classList.toggle('focus', focus);
      ln.classList.toggle('live', a.state !== 'IDLE');
    }
    for (const [id, ln] of this.linkEls) if (!seen.has(id)) { ln.remove(); this.linkEls.delete(id); }
  }
}
