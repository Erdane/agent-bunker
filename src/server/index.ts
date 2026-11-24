// BUNKER server — one Node process, one port:
//   GET  /                     built web app (dist/)
//   GET  /assets/*             sprite & layout manifests (+ your custom PNGs)
//   GET  /api/health           liveness (always open, says nothing else)
//   GET  /api/session          does this browser need to log in? { auth: none | ok | required }
//   POST /api/login            { token } → session cookie (token mode)    POST /api/logout
//   GET  /api/state            current squad snapshot          ┐ token mode: need the token
//   GET  /api/usage            token ledger                    │ (Bearer header) or the
//   WS   /ws                   live stream for the dashboard   ┘ session cookie
//   POST /api/agent-event      push events (object or array), Bearer token in token mode
//
// Config (env): PORT=3030 · HOST=127.0.0.1 · BUNKER_TOKEN · ALLOWED_HOSTS
//   WATCH_DIR (default ~/.claude/projects, "off" to disable) · IDLE_TTL_MIN=20
//   DATA_DIR (unset = nothing on disk; set = the token ledger is kept in DATA_DIR/usage.json)
//
// Two access modes:
//   • open (no BUNKER_TOKEN, loopback only): a web page in your browser can still reach
//     127.0.0.1, so requests must come FROM localhost (Host header, against DNS rebinding)
//     and, when a browser sends them, from a localhost page (Origin, against a site
//     reading /ws or posting fake agents).
//   • token: everything but /api/health and the static app shell needs the token. Browsers
//     log in once and keep an HttpOnly, SameSite=Strict cookie (an HMAC of the token, so
//     changing the token logs everyone out).

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AgentEvent, ServerMsg } from '../shared/protocol.ts';
import { Squad } from './squad.ts';
import { startWatcher } from './watcher.ts';
import { UsageStore } from './usage.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const PORT = Number(process.env.PORT ?? 3030);
const HOST = process.env.HOST ?? '127.0.0.1';
const TOKEN = process.env.BUNKER_TOKEN ?? '';
const IDLE_TTL = Number(process.env.IDLE_TTL_MIN ?? 20) * 60_000;
const WATCH_DIR = process.env.WATCH_DIR ?? join(homedir(), '.claude', 'projects');
const STATIC = [join(ROOT, 'dist'), join(ROOT, 'public')];

// Safe default: anything other than a loopback bind must have a token, or anyone on the
// network could push fake agents. (In Docker, bind 0.0.0.0 and publish 127.0.0.1:PORT.)
const LOOPBACK = ['127.0.0.1', '::1', 'localhost'];
if (!LOOPBACK.includes(HOST) && TOKEN.length < 16) {
  console.error(`Refusing to listen on ${HOST} without BUNKER_TOKEN (16+ chars). Set one, or use HOST=127.0.0.1.`);
  process.exit(1);
}
const MAX_BODY = 256 * 1024;

// Extra host names this server may be reached by in open mode (e.g. "bunker.localhost").
// In token mode the token is the gate, so a reverse proxy's host name needs no listing.
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const COOKIE = 'bunker_session';
const SESSION = TOKEN ? createHmac('sha256', TOKEN).update('bunker-session-v1').digest('hex') : '';
const SESSION_DAYS = 30;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8',
};

const clients = new Set<WebSocket>();
const broadcast = (msg: ServerMsg) => {
  const s = JSON.stringify(msg);
  for (const c of clients) if (c.readyState === 1) c.send(s);
};
const usage = new UsageStore(process.env.DATA_DIR || undefined);
const squad = new Squad({ idleTtlMs: IDLE_TTL, emit: broadcast, onUsage: (ts, project, role, spend, day) => usage.add(ts, project, role, spend, day) });
setInterval(() => squad.tick(), 1000);

const watching = WATCH_DIR !== 'off' && existsSync(WATCH_DIR);
if (watching) {
  startWatcher({
    root: WATCH_DIR,
    activeWindowMs: IDLE_TTL,
    onEvent: (ev, replay) => squad.apply(ev, replay),
  });
  // Seeded agents whose last event is old fall back to STANDBY / leave on the first ticks.
}

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** The token itself, as `Authorization: Bearer …` (agents, scripts). */
const hasToken = (req: IncomingMessage): boolean =>
  !TOKEN || same(String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''), TOKEN);

const cookieOf = (req: IncomingMessage, name: string): string => {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
};

/** May this request READ the squad (state, ledger, live stream)? */
const canRead = (req: IncomingMessage): boolean =>
  !TOKEN || hasToken(req) || same(cookieOf(req, COOKIE), SESSION);

/** Host name of a "host[:port]" or "[v6]:port" string, lower case. */
const hostname = (hostPort: string): string => {
  const h = hostPort.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(1, h.indexOf(']'));
  return h.replace(/:\d+$/, '');
};
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '::1']);
const localName = (h: string) => LOCAL_NAMES.has(h) || h.endsWith('.localhost') || ALLOWED_HOSTS.includes(h);

/** Open mode only: refuse what a remote web page could send through your browser. */
function openModeRefusal(req: IncomingMessage): string | undefined {
  if (TOKEN) return undefined;
  if (!localName(hostname(String(req.headers.host ?? '')))) return 'unknown host (open mode answers to localhost only; see ALLOWED_HOSTS)';
  const origin = req.headers.origin;
  if (origin && origin !== 'null') {
    try { if (!localName(hostname(new URL(origin).host))) return 'cross-site request refused'; }
    catch { return 'bad origin'; }
  } else if (origin === 'null') return 'cross-site request refused';
  return undefined;
}

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "frame-ancestors 'none'",
};

const json = (res: ServerResponse, code: number, body: unknown, extra: Record<string, string | string[]> = {}) => {
  res.writeHead(code, { ...SECURITY_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store', ...extra });
  res.end(JSON.stringify(body));
};

const isHttps = (req: IncomingMessage) =>
  String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' || 'encrypted' in req.socket;
const sessionCookie = (req: IncomingMessage, value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { fail(new Error('too large')); req.destroy(); }
      else parts.push(c);
    });
    req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    req.on('error', fail);
  });
}

function serveStatic(req: IncomingMessage, res: ServerResponse, path: string): void {
  const rel = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, '');
  if (rel.includes('..')) return json(res, 400, { error: 'bad path' });
  for (const base of STATIC) {
    const file = join(base, rel || 'index.html');
    if (!file.startsWith(base)) continue;
    try {
      const st = statSync(file);
      if (!st.isFile()) continue;
      const immutable = rel.startsWith('_app/');
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'content-length': st.size,
        'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      createReadStream(file).pipe(res);
      return;
    } catch { /* try next base */ }
  }
  // SPA fallback
  const index = join(STATIC[0], 'index.html');
  if (!extname(rel) && existsSync(index)) {
    res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': MIME['.html'], 'cache-control': 'no-cache' });
    createReadStream(index).pipe(res);
    return;
  }
  json(res, 404, { error: 'not found' });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const p = url.pathname;
  try {
    if (p === '/api/health') return json(res, 200, { ok: true });
    const refused = openModeRefusal(req);
    if (refused) return json(res, 403, { error: refused });

    if (p === '/api/session') return json(res, 200, { auth: !TOKEN ? 'none' : canRead(req) ? 'ok' : 'required' });
    if (p === '/api/login') {
      if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
      if (!TOKEN) return json(res, 200, { auth: 'none' });
      let token = '';
      try { token = String((JSON.parse(await readBody(req)) as { token?: unknown }).token ?? ''); } catch { /* empty */ }
      if (!same(token, TOKEN)) { await sleep(800); return json(res, 401, { error: 'wrong access code' }); }
      return json(res, 200, { auth: 'ok' }, { 'set-cookie': sessionCookie(req, SESSION, SESSION_DAYS * 86_400) });
    }
    if (p === '/api/logout') {
      if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
      return json(res, 200, { auth: TOKEN ? 'required' : 'none' }, { 'set-cookie': sessionCookie(req, '', 0) });
    }

    if (p === '/api/state' || p === '/api/usage') {
      if (!canRead(req)) return json(res, 401, { error: 'login required' });
      if (p === '/api/state') return json(res, 200, squad.snapshot());
      return json(res, 200, { ...usage.ledger, persistent: usage.persistent, serverTime: Date.now() });
    }
    if (p === '/api/agent-event') {
      if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
      if (!hasToken(req)) return json(res, 401, { error: 'bad token' });
      // JSON only: a page cannot send that cross-site without a CORS preflight, which this
      // server never grants.
      if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return json(res, 415, { error: 'content-type must be application/json' });
      const body = JSON.parse(await readBody(req)) as AgentEvent | AgentEvent[];
      const list = Array.isArray(body) ? body : [body];
      let accepted = 0;
      for (const ev of list.slice(0, 100)) {
        if (ev && typeof ev.agentId === 'string' && ev.agentId.length <= 200) { squad.apply(ev); accepted++; }
      }
      return json(res, 202, { accepted });
    }
    if (p.startsWith('/api/')) return json(res, 404, { error: 'unknown endpoint' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'GET only' });
    serveStatic(req, res, p);
  } catch (e) {
    json(res, 400, { error: e instanceof Error ? e.message : 'bad request' });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  const reject = (status: string) => { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
  if (new URL(req.url ?? '/', 'http://x').pathname !== '/ws') return socket.destroy();
  // A browser opens a WebSocket to any address, from any site, without a CORS check:
  // without these two gates, any page you visit could read the live stream.
  if (openModeRefusal(req)) return reject('403 Forbidden');
  if (!canRead(req)) return reject('401 Unauthorized');
  wss.handleUpgrade(req, socket, head, (ws) => {
    clients.add(ws);
    const hello = squad.snapshot();
    if (hello.t === 'hello') hello.watch = watching ? WATCH_DIR : undefined;
    ws.send(JSON.stringify(hello));
    (ws as WebSocket & { alive?: boolean }).alive = true;
    ws.on('pong', () => { (ws as WebSocket & { alive?: boolean }).alive = true; });
    ws.on('close', () => clients.delete(ws));
  });
});
// Keepalive through proxies (tailscale serve, reverse proxies) + drop dead sockets.
setInterval(() => {
  for (const ws of clients as Set<WebSocket & { alive?: boolean }>) {
    if (!ws.alive) { ws.terminate(); clients.delete(ws); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 25_000);

server.listen(PORT, HOST, () => {
  console.log(`BUNKER online → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(watching ? `  watching ${WATCH_DIR}` : '  file watcher off (POST /api/agent-event only)');
  console.log(TOKEN
    ? '  token mode: viewers log in with the access code, agents send Bearer <token>'
    : '  open mode (no BUNKER_TOKEN): localhost only, pages from other sites are refused');
});
