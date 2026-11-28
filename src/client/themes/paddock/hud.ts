// Paddock theme: page texts and controls that CSS alone cannot change (Theme.shell, called once at start-up).
//
// The look is a TV race broadcast: timing tower (roster), team radio (COMMS, bubbles), driver card (drawer),
// and the five DEFCON levels become race flags. Colours live in hud.css; this file only sets texts, titles,
// classes and data-* attributes.
//
// The words come from a language pack: English here; addPaddockWords() registers another one, picked by the
// browser's language or ?lang=. The HUD writes some labels again on every tick, so a pack may relabel them:
// one MutationObserver per zone rewrites them at once (its callback runs before the next paint, so nothing
// flickers). Only labels are rewritten: what the agents write (missions, tools, thoughts, logs) is never touched.

import { STATE_LABEL, type AgentState } from '../../../shared/protocol.ts';

export type Rewrite = string | ((m: RegExpExecArray) => string);
export interface Flag { name: string; title: string; mark: string }

export interface PaddockWords {
  states: Partial<Record<AgentState, string>>;  // the HUD names of the states
  zones?: Record<string, string>;      // zone names painted on the floor, by their name in the layout (3×5 font: no accents)
  flagLabel: string;                   // instead of "DEFCON"
  flags: Record<string, Flag>;         // the five levels, '5' calm … '1' full alarm
  flagsHelp: string;                   // tooltip of the switch
  radio: string; orders: string; ctx: string;   // CSS strings that hud.css paints with ::before
  standings: string; teamRadio: string; telemetry: string;   // headings of the roster, COMMS and the driver card
  noDriver: string;                    // the empty roster (HTML)
  boot: string;                        // start-up screen
  cam: [string, string, string];       // tooltips of zoom in, zoom out, fit
  camFit?: string;
  keys?: string;                       // keyboard hints (HTML)
  clash?: string;                      // tooltip of the shared checkout warning
  texts?: Record<string, string>;      // selector → text
  html?: Record<string, string>;       // selector → HTML
  titles?: Record<string, string>;     // element id → tooltip
  words?: Record<string, string>;      // labels the HUD rewrites: exact text → new text
  rules?: [RegExp, Rewrite][];         // …and those with a number or a name inside
  meta?: Record<string, [string, ((v: string) => string)?]>;   // driver card: label → [new label, value rewrite]
}

const EN: PaddockWords = {
  states: { IDLE: 'HOSPITALITY', SCANNING: 'ENGINEERING', CODING: 'GARAGE', DEPLOYING: 'PIT WALL', BRIEFING: 'DEBRIEF', ERROR: 'WORKSHOP' },
  flagLabel: 'FLAG',
  flags: {
    '5': { name: 'GREEN', title: 'Green flag: track clear, all calm', mark: '' },
    '4': { name: 'YELLOW', title: 'Yellow flag: caution', mark: '' },
    '3': { name: 'DOUBLE YELLOW', title: 'Double yellow: danger, slow down', mark: '' },
    '2': { name: 'SAFETY CAR', title: 'Safety car (SC): the race is neutralised', mark: 'SC' },
    '1': { name: 'RED', title: 'Red flag: session stopped, full alarm', mark: '' },
  },
  flagsHelp: 'Flags: green (calm), yellow, double yellow, safety car, red (full alarm). A driver in the workshop (an ' +
    'error) brings out the double yellow, three of them the safety car; the label then reads AUTO and a calmer flag has no effect.',
  radio: '"RADIO"', orders: '"ORDERS ▸ "', ctx: '"CTX "',
  standings: 'TIMING ', teamRadio: 'TEAM RADIO ', telemetry: 'TELEMETRY',
  noDriver: '<p><b>NO DRIVER ON TRACK</b></p><p>Start a Claude Code session: it appears here within a second.</p>' +
    '<p>Or press <kbd>S</kbd> to send out a simulated driver.</p>',
  boot: 'ON THE GRID…',
  cam: ['Zoom in (+)', 'Zoom out (−)', 'See the whole paddock (F)'],
  keys: '<kbd>N</kbd> notify <kbd>L</kbd> ledger <kbd>E</kbd> editor <kbd>S</kbd> sim <kbd>A</kbd> red flag <kbd>Esc</kbd> close',
  titles: {
    'btn-notify': 'Desktop notification + a short tone when a driver needs you or finishes (N). Only this browser.',
    'btn-alert': 'Wave the red flag, or back to green (A)',
  },
  words: { ALERT: 'RED FLAG', 'STAND DOWN': 'GREEN FLAG', SQUAD: 'TEAM', DONE: 'FINISHED', 'OFF SHIFT': 'IN THE PITS', '+ SPAWN': '+ DRIVER' },
  rules: [[/^(\d+) ON DUTY$/, '$1 ON TRACK'], [/^(\d+) DONE$/, '$1 FINISHED']],
  meta: { 'ON DUTY': ['ON TRACK'] },
};

const PACKS: Record<string, PaddockWords> = { en: EN };

/** Registers the words of another language ('fr', 'de'…). */
export function addPaddockWords(lang: string, words: PaddockWords): void { PACKS[lang] = words; }

let W: PaddockWords = EN;

function pickWords(): PaddockWords {
  let lang = '';
  try { lang = new URLSearchParams(location.search).get('lang') ?? ''; } catch { /* no location */ }
  lang = (lang || navigator.language || 'en').slice(0, 2).toLowerCase();
  return PACKS[lang] ?? EN;
}

/** Zone name painted on the floor (Theme.zoneName). */
export function paddockZoneName(name: string): string {
  return W.zones?.[name] ?? name;
}

/** The pack's wording for one label, or undefined when there is nothing to change. Keeps the spaces around it. */
function tr(s: string): string | undefined {
  const k = s.trim();
  if (!k) return undefined;
  let out: string | undefined = W.words?.[k];
  if (out === undefined) {
    for (const [re, to] of W.rules ?? []) {
      const m = re.exec(k);
      if (!m) continue;
      out = typeof to === 'string' ? k.replace(re, to) : to(m);
      break;
    }
  }
  if (out === undefined || out === k) return undefined;
  const done = out;
  return s.replace(k, () => done);
}

/** Rewrites the text nodes directly inside an element. */
function trOwn(el: Element | null) {
  if (!el) return;
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType !== 3) continue;
    const to = tr(n.nodeValue ?? '');
    if (to !== undefined) n.nodeValue = to;
  }
}

/** Rewrites every text node under root, except inside the elements that match skip. */
function trTree(root: Element, skip: string) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && (n as Element).matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeType === 3) texts.push(n as Text);
  for (const t of texts) {
    const to = tr(t.nodeValue ?? '');
    if (to !== undefined) t.nodeValue = to;
  }
}

/** Runs fn now, and again each time the content of el changes. */
function watch(el: Node | null, fn: () => void) {
  if (!el) return;
  fn();
  new MutationObserver(fn).observe(el, { childList: true, characterData: true, subtree: true });
}

const byId = (id: string) => document.getElementById(id);

function setText(sel: string, text: string) {
  const el = document.querySelector(sel);
  if (el) el.textContent = text;
}

/** Replaces the first text node of an element (a heading followed by a counter, for instance). */
function setLead(sel: string, text: string) {
  const el = document.querySelector(sel);
  const n = el?.firstChild;
  if (n && n.nodeType === 3) n.nodeValue = text;
}

// ─── flags ─────────────────────────────────────────────────────────────────────
function decorateLevels() {
  const box = byId('defcon-levels');
  if (!box) return;
  for (const b of Array.from(box.querySelectorAll<HTMLElement>('button[data-l]'))) {
    if (b.classList.contains('pd-flag')) continue;
    const f = W.flags[b.dataset.l ?? ''];
    if (!f) continue;
    b.classList.add('pd-flag', `pd-flag-${b.dataset.l}`);
    b.title = f.title;
    b.setAttribute('aria-label', f.title);
    b.innerHTML = `<span class="pd-sw">${f.mark}</span>`;
  }
  showFlag();
}

/** The flag that is out now (body[data-defcon], the effective level: auto may raise the manual one). */
function showFlag() {
  const lv = document.body.dataset.defcon ?? '5';
  const f = W.flags[lv] ?? W.flags['5'];
  const name = document.querySelector<HTMLElement>('.pd-flag-name');
  if (name && name.textContent !== f.name) name.textContent = f.name;
  const label = document.querySelector<HTMLElement>('.dlabel');
  if (label) label.title = f.title;
  for (const b of Array.from(document.querySelectorAll<HTMLElement>('#defcon-levels button[data-l]'))) {
    b.classList.toggle('pd-eff', b.dataset.l === lv);
  }
}

// ─── zones rewritten by the HUD ─────────────────────────────────────────────────
function roster() {
  const list = byId('roster-list');
  if (!list) return;
  for (const li of Array.from(list.querySelectorAll('li.squad > span, li.squad > i, li.clash'))) trOwn(li);
  if (W.clash) for (const li of Array.from(list.querySelectorAll<HTMLElement>('li.clash'))) if (li.title !== W.clash) li.title = W.clash;
}

function comms() {
  trOwn(byId('comms-n'));
  for (const k of Array.from(document.querySelectorAll('#comms-list .k'))) trOwn(k);
}

function drawer() {
  const d = byId('drawer');
  if (!d) return;
  // labels of the card, and their values when they carry a unit
  // (each write is guarded: a write that changes nothing would still wake this observer up, forever)
  for (const dt of Array.from(d.querySelectorAll('#drawer-meta dt'))) {
    const key = (dt.textContent ?? '').trim();
    const meta = W.meta?.[key];
    if (!meta || meta[0] === key) continue;
    dt.textContent = meta[0];
    const dd = dt.nextElementSibling;
    const v = dd?.textContent ?? '';
    if (dd && meta[1]) { const to = meta[1](v); if (to !== v) dd.textContent = to; }
  }
  trTree(d, '#drawer-title, #drawer-thought, #drawer-log, #drawer-meta, .nm');
  // the big race number of the card: the digits at the end of the call sign (NOMAD-4 → 4)
  const head = d.querySelector('header');
  const call = byId('drawer-title')?.firstChild?.nodeValue ?? '';
  const num = /(\d+)\s*$/.exec(call);
  if (head) {
    const want = num ? num[1] : '';
    if ((head.getAttribute('data-num') ?? '') !== want) head.setAttribute('data-num', want);
  }
}

export function applyPaddockHud(): void {
  W = pickWords();
  Object.assign(STATE_LABEL, W.states);
  const body = document.body;
  // texts that hud.css draws with ::before (CSS only paints them)
  body.style.setProperty('--pd-radio', W.radio);
  body.style.setProperty('--pd-orders', W.orders);
  body.style.setProperty('--pd-ctx', W.ctx);

  // fixed texts and tooltips of the pack
  for (const sel in W.texts ?? {}) setText(sel, W.texts![sel]);
  for (const sel in W.html ?? {}) { const el = document.querySelector(sel); if (el) el.innerHTML = W.html![sel]; }
  for (const id in W.titles ?? {}) { const el = byId(id); if (el) el.title = W.titles![id]; }

  // DEFCON switch → race flags; its label → "FLAG · AUTO" over the name of the flag that is out
  const defcon = document.querySelector<HTMLElement>('.defcon');
  if (defcon) defcon.title = W.flagsHelp;
  const dlabel = document.querySelector('.dlabel');
  if (dlabel && !dlabel.querySelector('.pd-flag-name')) {
    const first = dlabel.firstChild;
    if (first && first.nodeType === 3) {
      const span = document.createElement('span');
      span.className = 'pd-dl';
      span.textContent = W.flagLabel;
      dlabel.replaceChild(span, first);
    }
    const name = document.createElement('em');
    name.className = 'pd-flag-name';
    dlabel.appendChild(name);
  }
  watch(byId('defcon-levels'), decorateLevels);
  new MutationObserver(showFlag).observe(body, { attributes: true, attributeFilter: ['data-defcon'] });
  showFlag();
  for (const id of ['conn', 'defcon-note', 'btn-alert', 'btn-notify', 'btn-theme']) { const el = byId(id); watch(el, () => trOwn(el)); }

  // timing tower and team radio
  setLead('.roster > h2', W.standings);
  setLead('#comms h2', W.teamRadio);
  const empty = byId('roster-empty');
  if (empty) empty.innerHTML = W.noDriver;
  watch(byId('roster-list'), roster);
  watch(byId('comms'), comms);

  // driver card
  setText('.thought-wrap label', W.teamRadio.trim());
  setText('.log-label', W.telemetry);
  watch(byId('drawer'), drawer);

  // ledger and simulator (only when the pack relabels them)
  const ledger = byId('ledger-panel');
  if (ledger && W.words) watch(ledger, () => trTree(ledger, 'svg, h4'));
  const sim = byId('sim-panel');
  if (sim && W.words) watch(sim, () => trTree(sim, 'h4, label'));

  // camera, start-up screen, keyboard hints
  const cam = byId('cam');
  if (cam) {
    Array.from(cam.querySelectorAll<HTMLElement>('button')).forEach((b, i) => { if (W.cam[i]) b.title = W.cam[i]; });
    const fit = cam.querySelector<HTMLElement>('[data-z="0"]');
    if (fit && W.camFit) fit.textContent = W.camFit;
  }
  setText('#boot', W.boot);
  const keys = document.querySelector('.hint-keys');
  if (keys && W.keys) keys.innerHTML = W.keys;
}
