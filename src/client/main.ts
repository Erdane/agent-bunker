import './style.css';
import { installTheme, pickTheme } from './themes/index.ts';
import { loadAssets, type SpriteManifest } from './assets.ts';
import { OPERATORS } from './art/palette.ts';
import { Editor, loadLocalLayout } from './editor.ts';
import { Hud } from './hud.ts';
import { LedgerPanel } from './ledger.ts';
import { IsoRenderer } from './iso/iso-render.ts';
import { IHEAD } from './iso/iso-operator.ts';
import { Operator } from './operators.ts';
import { Renderer, type Scene } from './render.ts';
import { Simulator } from './sim.ts';
import { Store, connect } from './store.ts';
import { World, type Layout } from './world.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const VIEW_KEY = 'bunker.view';
type ViewMode = 'iso' | 'flat';

async function boot() {
  const params = new URLSearchParams(location.search);
  const th = installTheme(pickTheme());
  const [manifest, fileLayout] = await Promise.all([
    fetch('/assets/sprites.json').then((r) => r.json() as Promise<SpriteManifest>),
    fetch(`/assets/${th.layout ?? 'room-layout.json'}`).then((r) => r.json() as Promise<Layout>),
  ]);
  const layout = loadLocalLayout() ?? fileLayout;
  const assets = await loadAssets(manifest);
  const world = new World(layout, assets);
  const renderer = new Renderer(world);
  renderer.bakeFloor(world, assets);
  const iso = new IsoRenderer(world, assets, renderer.floor);

  // ?sheet=ops|objects|walls → contact sheet of the generated isometric art (art review)
  if (params.has('sheet')) return contactSheet(iso, params.get('sheet')!);

  let mode: ViewMode = 'iso';
  try { mode = (params.get('view') ?? localStorage.getItem(VIEW_KEY) ?? 'iso') === 'flat' ? 'flat' : 'iso'; } catch { /* storage blocked */ }
  if (th.isoOnly) { mode = 'iso'; $('btn-view').hidden = true; }

  const ops = new Map<string, Operator>();
  const scene: Scene = { world, assets, ops, defcon: 5, editor: false };
  const store = new Store();
  const sim = new Simulator(store);

  const screen = $<HTMLCanvasElement>('screen');
  const sg = screen.getContext('2d')!;
  const frame = $('frame');

  const select = (id?: string) => {
    scene.selected = id;
    hud.openDrawer(id);
  };
  const hud = new Hud(store, sim, {
    select,
    defcon: (l) => { hud.manualDefcon = l; hud.renderDefcon(); },
    toggleSim: () => { const p = $('sim-panel'); p.hidden = !p.hidden; $('btn-sim').classList.toggle('on', !p.hidden); },
    toggleEditor: () => {
      scene.editor = !scene.editor;
      $('editor-panel').hidden = !scene.editor;
      $('btn-edit').classList.toggle('on', scene.editor);
      document.body.classList.toggle('editing', scene.editor);
    },
  });

  // ─── screen ⇄ world ───────────────────────────────────────────────────────────
  /** Canvas device pixel under a pointer event. */
  const dev = (e: { clientX: number; clientY: number }) => {
    const r = screen.getBoundingClientRect();
    return { dx: ((e.clientX - r.left) / r.width) * screen.width, dy: ((e.clientY - r.top) / r.height) * screen.height };
  };
  /** Pointer → flat world pixels (the editor and the world model always think flat). */
  const toWorld = (e: MouseEvent) => {
    const { dx, dy } = dev(e);
    if (mode === 'flat') return { x: (dx / screen.width) * renderer.W, y: (dy / screen.height) * renderer.H };
    const { gx, gy } = iso.unproject(dx, dy);
    return { x: gx * 16, y: gy * 16 };
  };
  const ledger = new LedgerPanel();
  if (params.has('ledger')) ledger.toggle(true); // ?ledger → open the token ledger
  const editor = new Editor(scene, ops, toWorld);
  editor.onLayout = () => iso.rebuild();

  const pick = (e: MouseEvent) => {
    let best: Operator | undefined, bd = -1e9;
    if (mode === 'flat') {
      const { x, y } = toWorld(e);
      for (const op of ops.values()) {
        if (x < op.sx - 8 || x > op.sx + 8 || y < op.sy - 26 || y > op.sy + 2) continue;
        if (op.sy > bd) { bd = op.sy; best = op; }
      }
    } else {
      const { dx, dy } = dev(e);
      const X = dx / iso.cam.zoom + iso.left, Y = dy / iso.cam.zoom + iso.top;
      for (const op of ops.values()) {
        const [ox, oy] = iso.opPos(op);
        if (X < ox - 13 || X > ox + 13 || Y < oy - IHEAD - 2 || Y > oy + 4) continue;
        if (oy > bd) { bd = oy; best = op; }
      }
    }
    return best;
  };

  // ─── pointer: click to select, drag to pan (iso), pinch / wheel to zoom ────────
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { x: number; y: number; moved: boolean; pan: boolean } | undefined;
  let pinch = 0;
  screen.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); drag = undefined; return; }
    if (scene.editor && editor.down(e)) return;
    drag = { x: e.clientX, y: e.clientY, moved: false, pan: mode === 'iso' };
    screen.setPointerCapture(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && mode === 'iso') {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = dev({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      if (d > pinch * 1.35) { iso.zoomAt(1, mid.dx, mid.dy); pinch = d; } else if (d < pinch * 0.72) { iso.zoomAt(-1, mid.dx, mid.dy); pinch = d; }
      return;
    }
    editor.move(e);
    if (drag) {
      const k = screen.width / screen.getBoundingClientRect().width;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
      if (drag.moved && drag.pan) {
        iso.pan((e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
        drag.x = e.clientX; drag.y = e.clientY;
        screen.style.cursor = 'grabbing';
      }
    } else if (!scene.editor && e.target === screen) {
      scene.hover = pick(e)?.id;
      screen.style.cursor = scene.hover ? 'pointer' : mode === 'iso' ? 'grab' : 'default';
    }
  });
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    editor.up();
    if (drag && !drag.moved && !scene.editor) {
      const op = pick(e);
      select(op && op.id !== scene.selected ? op.id : undefined);
    }
    drag = undefined;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  let wheelAcc = 0;
  screen.addEventListener('wheel', (e) => {
    if (mode !== 'iso') return;
    e.preventDefault();
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) < 50) return;
    const { dx, dy } = dev(e);
    iso.zoomAt(wheelAcc < 0 ? 1 : -1, dx, dy);
    wheelAcc = 0;
  }, { passive: false });
  screen.addEventListener('dblclick', (e) => { if (mode === 'iso' && !scene.editor && !pick(e)) iso.fit(); });
  $('cam').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-z]');
    if (!b) return;
    if (b.dataset.z === '0') iso.fit(); else iso.zoomAt(Number(b.dataset.z));
  };

  const setMode = (m: ViewMode) => {
    mode = m;
    try { localStorage.setItem(VIEW_KEY, m); } catch { /* storage blocked */ }
    document.body.dataset.view = m;
    $('btn-view').textContent = m === 'iso' ? 'VIEW: ISO' : 'VIEW: FLAT';
    resize();
  };
  $('btn-view').onclick = () => setMode(mode === 'iso' ? 'flat' : 'iso');

  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).closest('input,select,textarea') || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === 'e') $('btn-edit').click();
    else if (k === 's') $('btn-sim').click();
    else if (k === 'a') $('btn-alert').click();
    else if (k === 'v' && !th.isoOnly) $('btn-view').click();
    else if (k === 'n') $('btn-notify').click();
    else if (k === 'l') $('btn-ledger').click();
    else if (k === 'escape') select(undefined);
    else if (mode === 'iso') {
      const step = 80 * iso.cam.zoom;
      if (k === '+' || k === '=') iso.zoomAt(1);
      else if (k === '-') iso.zoomAt(-1);
      else if (k === '0' || k === 'f') iso.fit();
      else if (k === 'arrowleft') iso.pan(step, 0);
      else if (k === 'arrowright') iso.pan(-step, 0);
      else if (k === 'arrowup') iso.pan(0, step);
      else if (k === 'arrowdown') iso.pan(0, -step);
      else return;
      e.preventDefault();
    }
  });

  // ─── store → operator entities ────────────────────────────────────────────────
  const sync = () => {
    for (const [id, a] of store.agents) {
      const op = ops.get(id);
      if (op) op.info = a;
      else ops.set(id, new Operator(a, world, store.instant.delete(id)));
    }
    for (const [id, op] of ops) {
      const a = store.agents.get(id);
      if (!a && !op.info.leaving) op.info = { ...op.info, leaving: true }; // removed → walk out
    }
    hud.renderRoster();
    if (scene.selected && !store.agents.has(scene.selected)) select(undefined);
    else if (scene.selected) hud.renderDrawerMeta();
  };
  store.on(sync);
  // ?select=<agent id> → open that operator's drawer once it is on the map
  const want = params.get('select');
  if (want) { const off = store.on(() => { if (store.agents.has(want)) { off(); select(want); } }); }
  void connect(store);

  // ?demo → a simulated squad in every state (placed instantly), ?demo=auto → plus AUTO-OPS,
  // ?demo=team → the lead's drawer open (team report fills in as sub-agents report back)
  const demo = params.get('demo');
  if (demo !== null) {
    for (const s of ['CODING', 'CODING', 'SCANNING', 'SCANNING', 'DEPLOYING', 'ERROR', 'IDLE', 'IDLE'] as const) {
      const id = sim.spawn(s, true);
      sim.set(id, s);
    }
    const sims = [...store.agents.values()].filter((a) => a.sim);
    if (sims[0]) sim.think(sims[0].id, 'Patching the reconnect backoff, then re-running the suite.');
    if (sims[1]) sim.attention(sims[1].id); // one operator waiting on you (COMMS queue)
    // a lead briefing its squad at the table (sub-agents leave for work after a few seconds)
    const lead = sim.squad(undefined, 3, true);
    sim.think(lead, 'Splitting the work: scout maps the auth flow, builder writes the migration, reviewer checks.');
    if (demo === 'team') select(lead); // ?demo=team → open the lead's drawer (team report)
    if (demo === 'auto') sim.toggleAuto();
  }

  // ─── sizing ───────────────────────────────────────────────────────────────────
  // flat: whole-pixel scale of the fixed map. iso: the canvas fills the viewport and the
  // camera decides what is visible.
  function resize() {
    const vp = $('viewport').getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    let cssW: number, cssH: number;
    if (mode === 'flat') {
      const fit = Math.min((vp.width - 16) / renderer.W, (vp.height - 16) / renderer.H);
      const k = fit * dpr >= 1 ? Math.max(1, Math.floor(fit * dpr)) / dpr : fit;
      cssW = Math.floor(renderer.W * k); cssH = Math.floor(renderer.H * k);
    } else {
      cssW = Math.max(120, Math.floor(vp.width - 16)); cssH = Math.max(120, Math.floor(vp.height - 16));
    }
    frame.style.width = `${cssW}px`;
    frame.style.height = `${cssH}px`;
    screen.width = Math.round(cssW * dpr);
    screen.height = Math.round(cssH * dpr);
    if (mode === 'iso') iso.resize(screen.width, screen.height);
    document.body.classList.toggle('tiny-map', mode === 'flat' ? cssW < 900 : cssW < 620 && iso.cam.zoom === 1);
    sg.imageSmoothingEnabled = false;
  }
  new ResizeObserver(resize).observe($('viewport'));
  setMode(mode);
  // ?zoom=3&at=31,15 → start zoomed on a tile (handy for sharing a spot)
  if (params.has('zoom')) iso.zoomAt(Number(params.get('zoom')) - iso.cam.zoom);
  if (params.has('at')) { const [gx, gy] = params.get('at')!.split(',').map(Number); const [X, Y] = iso.proj(gx, gy); iso.cam.x = X; iso.cam.y = Y; }

  // console access for debugging: __bunker.iso.cam, __bunker.ops …
  (window as unknown as Record<string, unknown>).__bunker = { iso, ops, scene, world, store, sim };

  let last = performance.now();
  const loop = (nowMs: number) => {
    const dt = Math.min(0.1, (nowMs - last) / 1000);
    last = nowMs;
    const t = nowMs / 1000;
    for (const [id, op] of ops) {
      op.update(dt, t, world, ops);
      if (op.gone) { ops.delete(id); world.release(id); }
    }
    scene.defcon = hud.effectiveDefcon();
    sg.imageSmoothingEnabled = false;
    if (mode === 'flat') {
      renderer.frame(scene, t, dt);
      sg.drawImage(renderer.base, 0, 0, screen.width, screen.height);
      hud.updateBubbles(ops, (op) => [op.sx / renderer.W, (op.sy - 27) / renderer.H], scene.hover);
    } else {
      iso.frame(scene, t, dt);
      const z = iso.cam.zoom;
      sg.drawImage(iso.view, 0, 0, iso.view.width * z, iso.view.height * z);
      hud.updateBubbles(ops, (op) => { const [X, Y] = iso.opPos(op); return iso.frac(X, Y - IHEAD - 8); }, scene.hover);
      $('zoom-label').textContent = `${z}×`;
    }
    editor.drawPreview(t);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  $('boot').remove();
}

/** Lays the generated isometric sheets out enlarged for a visual check. */
function contactSheet(iso: IsoRenderer, what: string) {
  const sheets: HTMLCanvasElement[] = what === 'ops'
    ? OPERATORS.map((p) => iso.opSheets.get(p.id)!)
    : what === 'walls' ? Object.values(iso.walls).map((w) => w.img) : Object.values(iso.sheets).map((s) => s.img);
  const k = what === 'ops' ? 2 : 3;
  document.body.innerHTML = '';
  document.body.style.cssText = 'overflow:auto;background:#3a3d37;display:flex;flex-wrap:wrap;gap:12px;padding:12px;align-items:flex-start';
  for (const s of sheets) {
    const c = document.createElement('canvas');
    c.width = s.width * k; c.height = s.height * k;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(s, 0, 0, c.width, c.height);
    document.body.appendChild(c);
  }
}

boot().catch((e) => {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.textContent = `BOOT FAILURE — ${e instanceof Error ? e.message : e}`;
});
