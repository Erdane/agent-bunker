// Map & pose editor (key E). Drag stations and objects, tweak their properties, preview
// any sprite animation, and export the layout JSON or the generated PNG sheets so you
// can paint over them. Layout edits autosave to this browser (localStorage).

import { theme } from './themes/theme.ts';
import { STATES, type AgentState } from '../shared/protocol.ts';
import { CELL_H, CELL_W, DIRS, POSES, POSE_LIST, type Dir, type Pose } from './art/operator.ts';
import { canvas } from './art/pixel.ts';
import { drawObjectFrame, drawOperatorFrame, type Assets } from './assets.ts';
import type { Operator } from './operators.ts';
import type { Scene } from './render.ts';
import type { Facing, Layout, Station, World } from './world.ts';

/** Local layout edits: one set per theme (each theme has its own map). */
export const layoutKey = () => (theme().id === 'bunker' ? 'bunker.layout.v1' : `bunker.layout.v1.${theme().id}`);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const FACINGS: Facing[] = ['up', 'down', 'left', 'right'];

export class Editor {
  scene: Scene;
  world: World;
  assets: Assets;
  ops: Map<string, Operator>;
  toWorld: (e: MouseEvent) => { x: number; y: number };
  drag?: { kind: 'station' | 'object'; id: string; gx: number; gy: number };
  preview = { variant: 0, pose: 'type' as Pose, dir: 'up' as Dir | 'right', object: 'holoTable', mode: 1 };
  /** Called after any change to the floor plan (other renderers rebuild their caches). */
  onLayout: () => void = () => {};
  pv: HTMLCanvasElement;
  pg: CanvasRenderingContext2D;

  constructor(scene: Scene, ops: Map<string, Operator>, toWorld: (e: MouseEvent) => { x: number; y: number }) {
    this.scene = scene;
    this.world = scene.world;
    this.assets = scene.assets;
    this.ops = ops;
    this.toWorld = toWorld;
    this.pv = $<HTMLCanvasElement>('pose-preview');
    this.pg = this.pv.getContext('2d')!;
    this.build();
  }

  get on() { return this.scene.editor; }

  private build() {
    const sel = (id: string, opts: string[], val: string) => {
      const s = $<HTMLSelectElement>(id);
      s.innerHTML = opts.map((o) => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('');
      return s;
    };
    const p = this.preview;
    sel('pv-variant', this.assets.operators.map((o) => o.id), this.assets.operators[0].id).onchange = (e) => { p.variant = (e.target as HTMLSelectElement).selectedIndex; };
    sel('pv-pose', POSE_LIST, p.pose).onchange = (e) => { p.pose = (e.target as HTMLSelectElement).value as Pose; };
    sel('pv-dir', [...DIRS, 'right'], p.dir).onchange = (e) => { p.dir = (e.target as HTMLSelectElement).value as Dir; };
    sel('pv-object', Object.keys(this.assets.objects), p.object).onchange = (e) => { p.object = (e.target as HTMLSelectElement).value; };
    sel('pv-mode', ['normal', 'active', 'alert'], 'active').onchange = (e) => { p.mode = (e.target as HTMLSelectElement).selectedIndex; };
    sel('add-object-type', Object.keys(this.assets.objects), 'crates');

    $('ed-tabs').onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (!b) return;
      for (const t of $('ed-tabs').querySelectorAll('button')) t.classList.toggle('on', t === b);
      for (const s of document.querySelectorAll<HTMLElement>('[data-pane]')) s.hidden = s.dataset.pane !== b.dataset.tab;
    };
    $('ed-add-station').onclick = () => {
      const st: Station = { id: `st-${Date.now().toString(36)}`, state: 'IDLE', x: 20, y: 14, facing: 'down', pose: 'idle' };
      this.world.layout.stations.push(st);
      this.select({ kind: 'station', id: st.id });
      this.changed();
    };
    $('ed-add-object').onclick = () => {
      const type = $<HTMLSelectElement>('add-object-type').value;
      const o = { id: `${type}-${Date.now().toString(36)}`, type, x: 20, y: 14 };
      this.world.layout.objects.push(o);
      this.select({ kind: 'object', id: o.id });
      this.changed();
    };
    $('ed-export').onclick = () => download('room-layout.json', new Blob([JSON.stringify(this.world.layout, null, 2) + '\n'], { type: 'application/json' }));
    $('ed-reset').onclick = () => {
      if (!confirm('Discard local layout edits and reload /assets/room-layout.json?')) return;
      try { localStorage.removeItem(layoutKey()); } catch { /* storage blocked */ }
      location.reload();
    };
    $('ed-png-op').onclick = () => toPng(this.assets.operators[this.preview.variant].img, `operator-${this.assets.operators[this.preview.variant].id}.png`);
    $('ed-png-tiles').onclick = () => toPng(this.assets.tileset, 'tileset.png');
    $('ed-png-obj').onclick = () => toPng(this.assets.objects[this.preview.object].img, `object-${this.preview.object}.png`);
    $('ed-close').onclick = () => $('btn-edit').click();
  }

  // ─── mouse ────────────────────────────────────────────────────────────────────
  down(e: MouseEvent): boolean {
    if (!this.on) return false;
    const { x, y } = this.toWorld(e);
    const T = this.world.T;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    const st = this.world.layout.stations.find((s) => s.x === tx && s.y === ty);
    if (st) {
      this.select({ kind: 'station', id: st.id });
      this.drag = { kind: 'station', id: st.id, gx: 0, gy: 0 };
      return true;
    }
    const objs = [...this.world.layout.objects].reverse();
    const o = objs.find((o) => {
      const d = this.assets.objects[o.type]?.def;
      return d && x >= o.x * T && x < (o.x + d.w) * T && y >= o.y * T - d.top && y < (o.y + d.h) * T;
    });
    if (o) {
      this.select({ kind: 'object', id: o.id });
      this.drag = { kind: 'object', id: o.id, gx: tx - o.x, gy: ty - o.y };
      return true;
    }
    this.select(undefined);
    return false; // empty floor: let the caller pan the camera
  }

  move(e: MouseEvent) {
    if (!this.drag) return;
    const { x, y } = this.toWorld(e);
    const T = this.world.T;
    const tx = Math.floor(x / T) - this.drag.gx, ty = Math.floor(y / T) - this.drag.gy;
    const item = this.find(this.drag.kind, this.drag.id);
    if (!item || (item.x === tx && item.y === ty)) return;
    item.x = Math.max(0, Math.min(this.world.w - 1, tx));
    item.y = Math.max(0, Math.min(this.world.h - 1, ty));
    this.world.rebuild();
    this.onLayout();
    this.fillProps();
  }

  up() {
    if (!this.drag) return;
    this.drag = undefined;
    this.changed();
  }

  private find(kind: 'station' | 'object', id: string): { x: number; y: number } | undefined {
    return kind === 'station' ? this.world.layout.stations.find((s) => s.id === id) : this.world.layout.objects.find((o) => o.id === id);
  }

  select(sel?: Scene['editSel']) {
    this.scene.editSel = sel;
    this.fillProps();
  }

  // ─── properties form ──────────────────────────────────────────────────────────
  private fillProps() {
    const box = $('ed-props');
    const s = this.scene.editSel;
    if (!s) { box.innerHTML = '<p class="hint">Click a station (coloured square) or an object to select it. Drag to move.</p>'; return; }
    const opt = (list: readonly string[], v: string) => list.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
    if (s.kind === 'station') {
      const st = this.world.layout.stations.find((x) => x.id === s.id);
      if (!st) return this.select(undefined);
      box.innerHTML = `
        <div class="kv"><label>STATION</label><code>${st.id}</code><span>${st.x},${st.y}</span></div>
        <div class="kv"><label>STATE</label><select data-f="state">${opt(STATES, st.state)}</select></div>
        <div class="kv"><label>FACING</label><select data-f="facing">${opt(FACINGS, st.facing)}</select></div>
        <div class="kv"><label>POSE</label><select data-f="pose">${opt(POSE_LIST, st.pose)}</select></div>
        ${st.pose === 'sleep' ? `<div class="kv"><label>BED</label><select data-f="bunk">${opt(['lower', 'upper'], st.bunk ?? 'lower')}</select></div>` : ''}
        <div class="kv"><label>OFFSET</label><input data-f="dx" type="number" step="1" value="${st.dx ?? 0}"><input data-f="dy" type="number" step="1" value="${st.dy ?? 0}"></div>
        <button data-del class="danger">DELETE STATION</button>`;
      box.oninput = (e) => {
        const el = e.target as HTMLInputElement;
        const f = el.dataset.f;
        if (!f) return;
        if (f === 'dx' || f === 'dy') (st as unknown as Record<string, number>)[f] = Number(el.value) || 0;
        else if (f === 'state') st.state = el.value as AgentState;
        else if (f === 'facing') st.facing = el.value as Facing;
        else if (f === 'pose') { st.pose = el.value as Pose; queueMicrotask(() => this.fillProps()); } // show/hide the BED row
        else if (f === 'bunk') st.bunk = el.value as 'lower' | 'upper';
        for (const op of this.ops.values()) if (op.station?.id === st.id) op.arrive(this.world);
        this.changed();
      };
    } else {
      const o = this.world.layout.objects.find((x) => x.id === s.id);
      if (!o) return this.select(undefined);
      const d = this.assets.objects[o.type]?.def;
      box.innerHTML = `
        <div class="kv"><label>OBJECT</label><code>${o.id}</code><span>${o.x},${o.y}</span></div>
        <div class="kv"><label>TYPE</label><select data-f="type">${opt(Object.keys(this.assets.objects), o.type)}</select></div>
        <div class="kv"><label>SIZE</label><span>${d?.w}×${d?.h} tiles · ${d?.solid ? 'solid' : 'walk-through'}${d?.wall ? ' · wall-mounted' : ''}</span></div>
        <button data-del class="danger">DELETE OBJECT</button>`;
      box.oninput = (e) => {
        const el = e.target as HTMLSelectElement;
        if (el.dataset.f === 'type') { o.type = el.value; this.world.rebuild(); this.changed(); this.fillProps(); }
      };
    }
    box.querySelector<HTMLElement>('[data-del]')!.onclick = () => {
      const L = this.world.layout;
      if (s.kind === 'station') L.stations = L.stations.filter((x) => x.id !== s.id);
      else L.objects = L.objects.filter((x) => x.id !== s.id);
      this.world.release('');
      this.world.rebuild();
      this.select(undefined);
      this.changed();
    };
  }

  changed() {
    this.onLayout();
    try { localStorage.setItem(layoutKey(), JSON.stringify(this.world.layout)); } catch { /* storage blocked */ }
    $('ed-saved').textContent = `saved locally ${new Date().toLocaleTimeString([], { hour12: false })}`;
    // operators whose station moved walk to the new spot
    for (const op of this.ops.values()) {
      if (op.station && !this.world.layout.stations.includes(op.station)) { op.station = undefined; op.acting = undefined; }
      else if (op.station && (op.goal?.x !== op.station.x || op.goal?.y !== op.station.y)) op.goTo(this.world, op.station.x, op.station.y);
    }
  }

  /** Animated previews (called every frame while the editor is open). */
  drawPreview(t: number) {
    if (!this.on) return;
    const g = this.pg, p = this.preview;
    const S = 6;
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0d140f';
    g.fillRect(0, 0, this.pv.width, this.pv.height);
    const sheet = this.assets.operators[p.variant];
    const a = this.assets.anim[p.pose];
    const f = Math.floor(t * Math.max(a.fps, 2)) % a.frames;
    const [c, cg] = canvas(CELL_W, CELL_H);
    drawOperatorFrame(cg, sheet, p.pose, p.dir, f, 8, 23);
    g.drawImage(c, 8, 4, CELL_W * S, CELL_H * S);
    g.fillStyle = '#6f8f76';
    g.font = '11px "IBM Plex Mono", monospace';
    g.fillText(`${p.pose}_${p.dir} · f${f + 1}/${a.frames}`, 8, this.pv.height - 6);
    const obj = this.assets.objects[p.object];
    if (obj) {
      const d = obj.def;
      const fw = d.w * 16, fh = d.h * 16 + d.top;
      const k = Math.max(1, Math.min(3, Math.floor(Math.min(150 / fw, 150 / fh))));
      const [oc, og] = canvas(fw, fh);
      drawObjectFrame(og, obj, Math.floor(t * Math.max(d.fps, 1)) % d.frames, p.mode, 0, d.top / 16, 16);
      g.drawImage(oc, 120, 8, fw * k, fh * k);
    }
    void POSES;
  }
}

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function toPng(img: CanvasImageSource, name: string) {
  const src = img as HTMLCanvasElement | HTMLImageElement;
  const [c, g] = canvas(src.width, src.height);
  g.drawImage(src, 0, 0);
  c.toBlob((b) => b && download(name, b), 'image/png');
}

export function loadLocalLayout(): Layout | undefined {
  try {
    const s = localStorage.getItem(layoutKey());
    if (!s) return;
    const l = JSON.parse(s) as Layout;
    return Array.isArray(l.tiles) && Array.isArray(l.stations) ? l : undefined;
  } catch { return undefined; }
}
