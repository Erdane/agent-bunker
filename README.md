# BUNKER · Agent Ops

A real-time, pixel-art command bunker that shows your AI coding agents as a squad of
operators, along with any other job you want to keep an eye on (cron jobs, CI, scripts,
bots). Each Claude Code session walks in through the blast door and moves between
rooms as it works:

![BUNKER in the isometric view: operators typing in the Terminal Bay, scanning at the holo-map, a lead briefing its squad, one waving at a failing server rack, and the roster with the COMMS queue on the left](docs/screenshots/bunker-iso.png)

<sub>All screenshots come from the built-in simulator (`?demo`): no real sessions.</sub>

| Agent state | Room | What the operator does |
|---|---|---|
| `IDLE` · STANDBY | Mess & Supply | coffee by the machine, leaning on a wall, sitting at the mess table, patrolling |
| `SCANNING` | Command | stands at the holo-map table or a radar console (Read, Grep, Glob, WebSearch…) |
| `CODING` · EXECUTING | Terminal Bay | seated, typing; the terminal scrolls code (Edit, Write, plain shell commands) |
| `DEPLOYING` | Comms Uplink | headset on, at the uplink/radio/dish (tests, builds, docker, git push, ssh, MCP actions) |
| `BRIEFING` | Briefing Hall | a lead at the head of the briefing table handing out work (Agent, Task, SendMessage) or waiting on its sub-agents; a new sub-agent takes a seat for its orders first |
| `ERROR` · ALERT | Server Room | waving at a sparking red rack, beacon flashing over their head |

**Not only AI.** Any program can be an operator too: a nightly backup, a CI pipeline, a
scraper, a trading bot, a home-automation script. It reports itself with a small HTTP call
to the bunker, usually on the same machine (`127.0.0.1`, so nothing leaves it), or over
the network when the bunker runs on a server. It walks in when it starts, works at the
station of its state, runs to the Server Room when it fails, and leaves when it is done.
(Claude Code sessions on the same machine need none of this: the bunker reads their logs
directly.) Wrapping a cron job takes three calls:

```bash
B=http://127.0.0.1:3030/api/agent-event   # in token mode, also send: -H "authorization: Bearer $BUNKER_TOKEN"
post() { curl -s -X POST "$B" -H 'content-type: application/json' -d "$1" >/dev/null; }

post '{"agentId":"backup","name":"nightly backup","project":"ops","type":"tool","tool":"rsync","detail":"/data to nas","state":"DEPLOYING"}'
if rsync -a /data nas:/backup; then
  post '{"agentId":"backup","type":"despawn"}'                                   # done: walks out
else
  post '{"agentId":"backup","type":"error","state":"ERROR","text":"rsync failed"}' # stays, in the Server Room
fi
```

No curl? The bundled helper sends the same events from any folder:
`node /path/to/agent-bunker/scripts/send-event.mjs --id backup --name "nightly backup" --project ops --state DEPLOYING --tool rsync`
(`--type despawn` when it is done, `--url` and `--token` for a remote bunker).

Give each job a stable `agentId`. Jobs that share a `project` form a squad, and
`parentId` nests a worker under its coordinator. Every field is listed under
[How live agents get in](#how-live-agents-get-in).

**Teams.** Operators on the same repository at the same time form a squad (git
worktrees of one repo count as one squad): a shared stripe colour on their name tags,
a SQUAD header in the roster with sub-agents nested under their lead, and a dashed
comms link from each sub-agent to its lead (the dashes flow while the sub-agent works).
A lead whose sub-agents are still out holds the briefing table instead of going on
STANDBY. When a sub-agent is done it walks over to its lead to report, then leaves.
**⚠ SHARED CHECKOUT** appears on a squad when two separate sessions work in the same
folder at once: they can overwrite each other's edits, so give each its own worktree.

![A lead at the briefing table with dashed comms links to its three sub-agents; its drawer shows the team report: time saved by running them side by side, their context sizes and cost](docs/screenshots/bunker-team.png)

**COMMS queue** (top of the roster): who is stopped until you answer (AUTHORIZE,
QUESTION, PLAN REVIEW) with how long they have waited, then who is DONE and waiting
for new orders. The tab title counts them too. **NOTIFY** (or `N`) adds a desktop
notification and a short tone when an agent starts waiting on you or finishes. It is
per browser and off by default.

**Context and team report.** Each operator shows `CTX`, the size of what it carries in
its latest model call, in tokens. The drawer of a lead lists its sub-agents (out, or back
with their time and peak context) and what running them side by side bought: wall time
saved compared to one after another, how small the sub-agents' fresh contexts are
next to the lead's, and what the crew cost next to the lead. `CTX` turns amber from 150k
tokens and red from 400k: the drawer then says what each step costs and how to lighten
it (`/compact`, a handoff file then `/clear`, delegating big reads to a sub-agent).

**LEDGER** (or `L`): token usage per day and per project, sessions vs sub-agents, and
where it goes (fresh input, cache writes, cache reads, output), as an *API-equivalent*
cost at list prices (`src/shared/prices.ts`, dated; edit it). On a Pro/Max plan that is
not your bill, it weighs runs against each other. Fast-mode responses (×2), Haiku 5.5's
long-prompt rates and US-only inference (×1.1) are priced as such. It reads a few percent
under Claude Code's own cost figure: some of Claude Code's calls (background summaries,
safety checks) never reach the session logs it reads. Each model response is counted once,
from when the bunker starts watching a session (no back-filling). The ledger keeps daily
totals for 90 days, then monthly totals: numbers only. It is written to disk only when
`DATA_DIR` is set (`DATA_DIR/usage.json`); otherwise it lives in memory.

![The LEDGER panel: API-equivalent cost and tokens for the last 7 days, a 30-day bar chart split into sessions and sub-agents, where the tokens go, and a breakdown by project](docs/screenshots/bunker-ledger.png)

**Agent teams** (Claude Code's experimental teammates): in-process teammates show up as
the lead's crew, `TeammateIdle` stands them by, and `TaskCompleted` counts tasks per agent.
`StopFailure` (a turn that died on an API error such as a rate limit) raises an ALERT and
puts the agent in the COMMS queue.

Speech bubbles show the agent's latest message, its current tool call, or ⚠ when it is
waiting for you (a permission prompt). Click an operator, or a roster card, to open the
drawer with the live log stream.

Zero runtime dependencies besides `ws`. All art is generated in the browser: the app ships no image files.

```
npm install
npm start            # builds, then serves http://127.0.0.1:3030
# or, while hacking on it:
npm run dev          # server + Vite hot reload → http://localhost:5173
```

Open `http://127.0.0.1:3030/?demo` to see a simulated squad in every state,
`?demo=auto` to let it run by itself, or `?demo=team` to watch a lead's team report fill in.

---

## Two views of the same bunker

**VIEW** in the top bar (or `V`) switches between:

* **ISO** (default): isometric cut-away. Tall back walls with tube lights and pipes,
  half-height partitions, objects as real volumes, light pools on the floor.
  Free camera: **drag** to pan, **wheel / pinch / + −** to zoom in whole steps (1×–8×),
  **F**, **0** or a double-click on empty floor to fit the whole bunker, arrows to pan.
  `?zoom=3&at=31,15` opens zoomed on a tile.
* **FLAT**: the original top-down view, fixed camera.

![The same bunker in the FLAT top-down view: Terminal Bay, Command, Comms Uplink, Mess & Supply and Server Room laid out as a floor plan](docs/screenshots/bunker-flat.png)

Both views draw the same world: one `room-layout.json`, one state engine, one HUD,
one editor. Moving a desk in one view moves it in the other. `?view=flat` or
`?view=iso` forces a view; otherwise the last choice is remembered.

## Themes

**THEME** in the top bar cycles through the themes. The page reloads, since all the art is
generated at load. `?theme=paddock` picks one directly; otherwise the last choice is remembered.

* **BUNKER** (default): the command bunker above.
* **PADDOCK**: a Grand Prix paddock in daylight, home of an invented team, the Scuderia
  Argos (navy, peacock blue, teal and gold livery, a peacock-eye logo; no real team, driver,
  sponsor or logo). Operators rest at the HOSPITALITY and meet at the DEBRIEF in front of the
  motorhome, work in three garages (GARAGE, ENGINEERING, WORKSHOP for errors) and go to the
  PIT WALL to deploy, while cars of invented teams go by on the track. The roster becomes a
  timing tower, COMMS the team radio, the drawer a driver card and DEFCON five race flags.
  Isometric view only.

![The PADDOCK theme: the motorhome facade and the paddock, three garages with the team's car, the pit lane and the track with two cars going by; the roster is a timing tower and DEFCON shows race flags](docs/screenshots/bunker-paddock.png)

A theme is a `Theme` object ([`src/client/themes/theme.ts`](src/client/themes/theme.ts)):
its own map, operator kits, objects, tiles, walls, operator sheets, background, particles and
HUD wording. Whatever it leaves out falls back to the bunker's. Add it to `THEMES` in
`src/client/themes/index.ts`. The paddock's HUD words come in language packs
(`addPaddockWords()`, English built in, picked by the browser's language or `?lang=`).

How the isometric art is made (`src/client/iso/`): `isokit.ts` rasterises boxes and
cylinders pixel by pixel (2:1 projection, no canvas transforms) and maps flat textures
onto their faces. `iso-objects.ts` assembles each object and wall from those volumes,
`iso-operator.ts` draws the 3/4 operator sheets, and `iso-render.ts` sorts everything
by depth and lights it. `?sheet=objects`, `?sheet=ops` and `?sheet=walls` show the
generated sheets.

Current limits of the isometric view: its art is procedural only (the PNG swap in
`sprites.json` applies to the flat view), the Sprites tab of the editor previews flat
sprites, and light does not stop at walls.

---

## How live agents get in

**Local (default, zero config).** The server tails Claude Code's transcripts in
`~/.claude/projects/**/*.jsonl`. Any session active in the last 20 minutes appears, and
new ones appear within a second. No hooks or settings to change. Sub-agents
(`subagents/agent-*.jsonl`) appear as their own operators and leave with their parent.

**Any other agent: `POST /api/agent-event`.** Send one event or an array:

```bash
curl -X POST http://127.0.0.1:3030/api/agent-event -H 'content-type: application/json' -d '{
  "agentId": "my-bot-1", "project": "scraper",
  "type": "tool", "tool": "Bash", "detail": "pytest -q", "state": "DEPLOYING"
}'
# or: npm run send -- --id my-bot-1 --state CODING --tool Edit --detail app.py
```

| field | meaning |
|---|---|
| `agentId` | **required**, stable per agent/session |
| `type` | `spawn` · `state` · `tool` · `toolDone` · `thought` · `prompt` · `attention` · `error` · `log` · `despawn` · `usage` · `task` |
| `state` | `IDLE` · `SCANNING` · `CODING` · `DEPLOYING` · `BRIEFING` · `ERROR` |
| `tool`, `detail` | current tool call (shown in the bubble and log) |
| `text` | thought / prompt / error / log line |
| `name`, `project`, `mission`, `parentId`, `source`, `host` | labels; `parentId` links a sub-agent |
| `repo`, `tree` | repository and checkout folder names (squads, shared-checkout warning) |
| `ctx` | context size in tokens |
| `ask` | with `attention`: `permission` · `question` · `plan` · `input` · `other` |
| `usage`, `model` | type `usage`: tokens since the last report, per model: `{ "<model>": { in, w5, w1, read, out, n } }` |

The server smooths the stream so the squad doesn't jitter. An operator stays at least
3.5 s at a station, and newer requests queue (latest wins). ERROR jumps the queue and
holds 7 s. A working agent that has been quiet for 90 s with no tool running drops to
STANDBY (a lead with working sub-agents goes to BRIEFING instead). STANDBY for 20 min
(`IDLE_TTL_MIN`) means off shift, and the operator walks out.

Other tools (a terminal multiplexer, an orchestrator, a CI runner…) can join the same
squad view through this endpoint: give each worker an `agentId`, the shared `project`,
and the coordinator's id as `parentId`.

**Remote mode: the bunker on a server (a home server, or one shared by a team).** Agents
on each machine push through Claude Code hooks instead of the file watcher:

1. On the server: `BUNKER_TOKEN=<random, 32+ chars> HOST=0.0.0.0 WATCH_DIR=off npm start`,
   or the Docker image (see `Dockerfile`). Put HTTPS in front of it (a reverse proxy, or
   `tailscale serve --https=3030 http://127.0.0.1:3030` on a private Tailscale network):
   the token travels with every request.
2. On each agent machine, create `~/.claude/bunker.json` containing
   `{ "url": "https://your-server:3030", "token": "<same token>", "privacy": "minimal" }`.
3. Add `node "/path/to/agent-bunker/hooks/bunker-hook.mjs"` as a command hook in
   `~/.claude/settings.json` on `SessionStart, SessionEnd, UserPromptSubmit, PreToolUse,
   PostToolUse, PostToolUseFailure, Notification, PermissionRequest, Stop,
   SubagentStart, SubagentStop`.
4. Open the dashboard: it asks for an **access code** (the same token) once per browser,
   then keeps a 30-day session cookie. To hand someone a ready link:
   `https://your-server:3030/#key=<token>` (the part after `#` never reaches the server or
   its logs, and the page removes it from the address bar). Treat that link like the token
   itself: share it privately, and change `BUNKER_TOKEN` if it leaks (that logs everyone out).

What leaves the agent machine is set by `privacy` in `bunker.json`:

| `privacy` | sent to the server |
|---|---|
| `minimal` (default) | agent, state, tool **name**, folder/repo names, context size, token counts, what kind of answer it waits for. No commands, file paths, prompts, messages or session titles. |
| `full` | also the tool details (command, file), prompts and the agent's messages, cut short and with obvious secrets redacted. |

Keep `minimal` for a shared server: everyone with the access code sees what the hook sends.

The hook never slows Claude down. It has an 800 ms timeout and always exits 0. After
a failed send it backs off for 60 s. It redacts bearer tokens, `password=`/`token=`
values and API-key-shaped strings before sending. Test it without touching your
settings: `node scripts/test-hook.mjs [url]`. Debug a hook with `BUNKER_DEBUG=1`.

---

## Controls

| | |
|---|---|
| click operator / roster card | open the drawer: mission, project, session, current tool, live log stream |
| **DEFCON 5…1** | manual alert level. The effective level is the lower of yours and the automatic one (any ALERT agent → 3, three or more → 2). At ≤ 2: red ambient light, spinning beacons, screens go red. |
| **ALERT** / `A` | toggles DEFCON 1 / 5 |
| **SIM** / `S` | simulator: spawn fake operators, force any state, AUTO-OPS random traffic. Simulated operators exist only in your browser. |
| **EDIT** / `E` | map & pose editor (below) |
| **THEME** | next theme (bunker, paddock); the page reloads |

![DEFCON 1: red ambient light over the whole bunker, screens and holo-map turned red, beacons spinning](docs/screenshots/bunker-alert.png)

## Map & pose editor (`E`)

* **Layout tab.** Click a coloured square (a station) or an object, then drag it to move it.
  Change a station's state, facing, pose and pixel offset. Add or delete stations and
  objects. Edits autosave in this browser. **EXPORT** downloads `room-layout.json`;
  replace `public/assets/room-layout.json` with it to make the edits permanent for everyone.
  **RESET** drops your local edits.
* **Sprites tab.** Preview every operator variant × pose × direction, and every object in
  normal, active and alert mode. **OPERATOR / OBJECT / TILESET PNG** downloads the generated
  sheet. That is the easiest starting point for custom art: paint over it and keep the grid.

---

## Swapping in your own art

Everything is declared in [`public/assets/sprites.json`](public/assets/sprites.json).
`"procedural"` means generated at load. Replace any `src` with a PNG path relative to
`/assets/`; put the files in `public/assets/custom/`. The server serves `public/`
directly, so you only need to reload the page, with no rebuild. A PNG that fails to load
falls back to the procedural art, with a console warning.

### Operator sheet

```json
"variants": [
  { "id": "olive", "src": "procedural:olive" },
  { "id": "medic", "src": "custom/operator-medic.png" }
]
```

* Cell **16 × 24 px**, anchor `[8, 23]` (feet). Change `frameWidth`/`frameHeight`/`anchor`
  for bigger characters. The engine handles any cell size.
* **Rows**, top to bottom, are the 9 poses × 3 directions listed in `operators.rows`:
  `idle, walk, sit, type, scan, transmit, diagnose, coffee, lean`, each in the order
  `down, up, side`. That makes 27 rows. `side` faces **left**; the engine mirrors it for right.
* **Columns** are animation frames, left to right: up to 4, with the frame count per pose
  in `operators.animations` (`fps` too).
* Each agent gets a stable variant from a hash of its id, so with 8 variants a
  squad is easy to tell apart.

### Tileset

One row of 16 × 16 tiles, in this order: `floor0 floor1 floor2 floor3 grate0 grate1
hazard plate doorFloor wallCap wallFace0 wallFace1 wallFace2 wallFace3 void`. For any
other arrangement, map names to `[col, row]` in `tiles.map`.

### Objects

Each object sheet has **frames** left to right and **modes** top to bottom: 0 normal ·
1 active (someone working at it) · 2 alert. One frame is `w·16` wide and
`h·16 + top` tall, where `top` is the 2.5D height drawn above the footprint. Override any
metadata next to `src`:

```json
"serverRack": { "src": "custom/rack.png", "frames": 6, "fps": 6, "modes": 3, "w": 1, "h": 2, "top": 14 }
```

A brand-new object type (no procedural version) just needs `src` plus `w`, `h`, `top`,
`frames`, `fps`, `modes` and `solid`. Then place it in `room-layout.json`.

### Room layout

[`public/assets/room-layout.json`](public/assets/room-layout.json):

* `tiles`: one string per row, characters per `legend` (`#` wall · `.` floor · `,` grate ·
  `~` plate · `=` hazard · `D` door).
* `objects`: `{ id, type, x, y }` (top-left tile of the footprint).
* `stations`: `{ id, state, x, y, facing, pose, dx?, dy? }`. This is where an
  operator stands for that state. When every station of a state is taken, extra operators
  fill free tiles in that state's `zone`.
* `zones` (room names stencilled on the floor), `spawn` (blast door), `patrol`
  (idle wander points), `lights` and `beacons`.

---

## Layout of the code

```
src/server/index.ts     HTTP + WebSocket server, static files, POST endpoint
src/server/squad.ts     state engine: dwell, decay, departures, logs
src/server/watcher.ts   tails ~/.claude/projects/**/*.jsonl
src/shared/protocol.ts  event + message types, callsigns
src/shared/claude-map.mjs  Claude Code hook/transcript → events, tool → state, redaction
src/client/art/*        procedural pixel art: operators, objects, tiles, palette, 3×5 font
src/client/assets.ts    manifest loader (procedural or PNG), sheet blitting
src/client/world.ts     floor plan, walkability, A*, station booking
src/client/operators.ts operator movement & behaviour
src/client/render.ts    y-sorted scene, particles, lighting, beacons, editor overlay
src/client/hud.ts       roster, drawer, DEFCON, bubbles, simulator panel
src/client/editor.ts    map & pose editor
src/client/themes/*     Theme interface and registry; themes/paddock: the paddock theme
hooks/bunker-hook.mjs   optional Claude Code hook (remote mode)
```

Config (environment): `PORT=3030` · `HOST=127.0.0.1` · `WATCH_DIR` (default
`~/.claude/projects`, `off` to disable) · `IDLE_TTL_MIN=20` · `DATA_DIR` (keep the ledger
on disk) · `BUNKER_TOKEN` (token mode, below) · `ALLOWED_HOSTS` (extra host names for open
mode, comma-separated). Requires Node ≥ 22.18, which runs the TypeScript server directly.

## Security and privacy

The dashboard only shows what agents already log locally, as short summaries (file names,
the first 140 characters of commands, the first 280 characters of messages), with obvious
secrets redacted. In local mode nothing leaves your machine, and nothing is written to
disk unless you set `DATA_DIR` (then only the ledger's daily numbers).

The server runs in one of two modes:

* **Open mode** (no `BUNKER_TOKEN`, the default). It listens on `127.0.0.1` only and
  refuses to start on another address without a token. "Only on localhost" is not enough
  by itself: any web page open in your browser can try to reach `127.0.0.1`. So the server
  also refuses requests whose `Host` is not a localhost name (blocks DNS rebinding) and
  browser requests coming from a page on another site (blocks a site reading the live
  stream through `/ws`, or posting fake agents). Behind a local alias such as
  `bunker.localhost` it just works; for another name, list it in `ALLOWED_HOSTS`.
* **Token mode** (`BUNKER_TOKEN` set, 16+ characters; required off localhost). Everything
  except `/api/health` and the app's static files needs the token: agents send it as
  `Authorization: Bearer <token>`, browsers log in once with it and get an `HttpOnly`,
  `SameSite=Strict` session cookie. Changing the token logs every browser out. Use HTTPS
  between browsers and the server.

`/api/health` always answers `{ "ok": true }` and nothing else, for uptime checks.

Found a security problem? Please report it privately, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The bundled fonts keep their own license (SIL Open Font License, see
[`public/fonts/LICENSE.md`](public/fonts/LICENSE.md)).
