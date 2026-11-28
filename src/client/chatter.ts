// Speech bubbles between real events: what the operators say when nothing else is on show.
// The lines are canned and fit what the agent is doing (its state, its tool, its kind of sub-agent), funny or
// wise. Nothing the agent wrote ever goes into them, so they add life without showing anything private.
// Each operator speaks at random moments (every 6–24 s, sometimes a quick second line) for 5 s, not all at once,
// and now and then right after it changes activity: long tasks get their share of lines too.
// The flavour lines follow body[data-theme] (the bunker's when there is none). setChatterLines() swaps the whole
// set (another language, for instance). ?chatter=0 mutes them.

import type { AgentInfo } from '../shared/protocol.ts';

export type Cat = 'edit' | 'shell' | 'deploy' | 'read' | 'web' | 'brief' | 'error' | 'idle';

export interface ChatterLines {
  common: Record<Cat, string[]>;
  flavour: Record<string, Partial<Record<Cat, string[]>>>;  // by theme id; picked 60% of the time when there is one
  arrival: Record<string, string[]>;                         // first words of a sub-agent, by its type
  arrivalAny: string[];
}

const EN: ChatterLines = {
  common: {
    edit: [
      'One line at a time.', 'I refactor, therefore I am.', 'This semicolon is looking at me funny.',
      'The best code is the code you delete.', 'Naming a variable: the real challenge.', 'Small diff, big peace.',
      'Leaving the file cleaner than I found it.', 'Indentation: perfect.',
    ],
    shell: [
      'Enter. Fingers crossed.', 'The command line forgives nothing.', 'sudo? No thanks, I’ll stay polite.',
      'One more ls for the road.', 'The terminal, my zen garden.', 'One pipe, two pipes, three pipes…',
    ],
    deploy: [
      'Tests never lie.', 'Green, green, green… please.', 'A clean build, a quiet Sunday.',
      'If it compiles, that’s a start.', 'A red test is a free lesson.', 'Ship small, ship often.',
    ],
    read: [
      'Read before you write.', 'Grep, my faithful friend.', 'Code tells a story. I’m listening.',
      'Ah, so that’s where it was.', 'Understanding is half the fix.', 'Who wrote this? Oh… it was me.',
    ],
    web: [
      'Let’s see what the Internet says.', 'One source, two sources, three sources.', 'The web is vast. Stay focused.',
      'Official docs first.',
    ],
    brief: [
      'You, the tests. You, the docs. I coordinate.', 'Divide and deliver.', 'One team, one goal.',
      'Sending reinforcements.', 'Everyone takes a piece, then we put it together.',
    ],
    error: [
      'It’s not a bug, it’s a surprise.', 'Breathe. Read the error again.', 'Failure is a draft of success.',
      'Oops. Happens to the best of us.', 'No panic: read the stack trace.',
    ],
    idle: [
      'A coffee and I’m back.', 'Awaiting your orders.', 'Breaks are part of the job.', 'Nothing to report.',
      'Meditating on technical debt.', 'Ready when you are.',
    ],
  },
  flavour: {
    bunker: {
      edit: ['File secured.', 'Fix applied, over.'],
      shell: ['Command executed, all clear.', 'Copy that, executing.'],
      deploy: ['Transmission under way.', 'Uplink established.', 'Package delivered, over.'],
      read: ['Reconnoitring the sector.', 'Scanning the perimeter.'],
      web: ['Listening to the airwaves.'],
      brief: ['Squad, to your stations.', 'Orders sent.'],
      error: ['Alert in the server room!', 'Breach detected, on it.'],
      idle: ['Sector 7, all clear.', 'Regulation coffee break.', 'Standing by for orders.'],
    },
    paddock: {
      edit: [
        'Tightening the wheel nut on this file.', 'Front wing: one more click.', 'There’s a tenth to find here.',
        'Tyre pressures: nominal.', 'Camber adjusted.', 'Torque wrench, spot on.',
      ],
      shell: ['Engine on.', 'Warming up the tyres.', 'Quali mode on.', 'Listen to that V6 sing.'],
      deploy: [
        'Box, box! … No, stay out.', 'Plan A, we change nothing.', 'Out lap, push now.',
        'Chequered flag in sight.', 'Pit window open.', 'Hards, one stop.',
      ],
      read: [
        'Telemetry never lies.', 'Purple sector two, nice.', 'Comparing laps.',
        'There’s a tenth hiding in there.', 'Data, always data.',
      ],
      web: ['Listening to the other teams’ radio.', 'Weather: 30% chance of rain. Keeping an eye on it.'],
      brief: ['Strategy: one stop, hard tyres.', 'You three, to the pit box. Go!', 'Debrief in five minutes.', 'Everyone to your positions.'],
      error: [
        'Engine trouble… stay calm.', 'Smoke! The extinguisher, quick.', 'We’ve got spare parts.',
        'Small breakage, big lesson.',
      ],
      idle: ['An espresso, then on track.', 'Lovely day for racing.', 'The parasol, my best friend.', 'Resting at the motorhome.'],
    },
  },
  arrival: {
    Explore: ['Scouting ahead.', 'I’ll be back with a map.'],
    'general-purpose': ['At your orders, chief.', 'Mission received.'],
    'web-fetch': ['Off to fetch that.', 'Back in a moment.'],
    Plan: ['Drawing up the plan.', 'A plan first, then action.'],
  },
  arrivalAny: ['Here I am!', 'Present.', 'Let’s go.'],
};

let L: ChatterLines = EN;

/** Replaces every line (all categories, flavours and arrivals). */
export function setChatterLines(lines: ChatterLines): void { L = lines; }

const SHOW_MS = 5000;
const muted = (() => { try { return new URLSearchParams(location.search).get('chatter') === '0'; } catch { return false; } })();

interface Voice { next: number; until: number; line: string; state: string; tool?: string; last?: string }
const voices = new Map<string, Voice>();

const pick = (list: string[], avoid?: string) => {
  if (list.length < 2) return list[0];
  let s = list[Math.floor(Math.random() * list.length)];
  if (s === avoid) s = list[(list.indexOf(s) + 1) % list.length];
  return s;
};

function category(a: AgentInfo): Cat {
  if (a.state === 'ERROR') return 'error';
  if (a.state === 'IDLE') return 'idle';
  if (a.state === 'BRIEFING') return 'brief';
  if (a.state === 'DEPLOYING') return 'deploy';
  const t = a.tool ?? '';
  if (/^Web/.test(t)) return 'web';
  if (a.state === 'SCANNING') return 'read';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t)) return 'edit';
  return 'shell';
}

function lineFor(a: AgentInfo, now: number, last?: string): string {
  if (a.parentId && now - a.spawnedAt < 12000) return pick(L.arrival[a.name ?? ''] ?? L.arrivalAny, last);
  const cat = category(a);
  const flavour = L.flavour[document.body.dataset.theme ?? 'bunker']?.[cat] ?? [];
  const pool = flavour.length && Math.random() < 0.6 ? flavour : L.common[cat];
  return pick(pool, last);
}

/** The canned line this operator says right now, or '' (silent). Called every frame by the HUD. */
export function chatter(a: AgentInfo, now: number): string {
  if (muted || a.leaving) return '';
  let v = voices.get(a.id);
  if (!v) {
    v = { next: now + 1000 + Math.random() * 9000, until: 0, line: '', state: a.state, tool: a.tool };
    voices.set(a.id, v);
  }
  if (a.state !== v.state || a.tool !== v.tool) {          // new activity: comment on it soon
    v.state = a.state; v.tool = a.tool;
    if (now >= v.until && Math.random() < 0.35) v.next = Math.min(v.next, now + 1000 + Math.random() * 2500);
  }
  if (now < v.until) return v.line;
  if (now >= v.next) {
    v.line = lineFor(a, now, v.last);
    v.last = v.line;
    v.until = now + SHOW_MS;
    v.next = v.until + (Math.random() < 0.15 ? 1500 + Math.random() * 2500 : 6000 + Math.random() * 18000);
    return v.line;
  }
  return '';
}

/** Forgets the operators that left (present: the ones still on stage). */
export function forgetVoices(present: { has(id: string): boolean }): void {
  for (const id of voices.keys()) if (!present.has(id)) voices.delete(id);
}
