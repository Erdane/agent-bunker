// Asset pipeline. Reads /assets/sprites.json; every sheet is either "procedural"
// (generated in the browser at load) or a PNG path. Missing/broken PNGs fall back to
// procedural art with a console warning, so a bad file never blanks the bunker.

import { buildOperatorSheet, CELL_H, CELL_W, DIRS, POSES, POSE_LIST, rowOf, type Dir, type Pose } from './art/operator.ts';
import { OBJECTS, buildObjectSheet, type Glow, type ObjDef } from './art/objects.ts';
import { OPERATORS } from './art/palette.ts';
import { TILE_NAMES, buildTileset } from './art/tiles.ts';
import { theme } from './themes/theme.ts';

export interface SpriteManifest {
  tileSize: number;
  tiles: { src: string; map?: Record<string, [number, number]> };
  operators: {
    frameWidth: number;
    frameHeight: number;
    anchor: [number, number];
    animations?: Partial<Record<Pose, { frames?: number; fps?: number }>>;
    variants: { id: string; src: string }[];
  };
  objects: Record<string, Partial<Pick<ObjDef, 'w' | 'h' | 'top' | 'frames' | 'fps' | 'modes' | 'solid' | 'glow' | 'label'>> & { src: string }>;
}

export interface OperatorSheet {
  id: string;
  img: CanvasImageSource;
  fw: number;
  fh: number;
  anchor: [number, number];
  custom: boolean;
}

export interface ObjectSheet {
  type: string;
  def: ObjDef;
  img: CanvasImageSource;
}

export interface Assets {
  manifest: SpriteManifest;
  tile: number;
  tileset: CanvasImageSource;
  tileIndex: Record<string, [number, number]>;
  operators: OperatorSheet[];
  objects: Record<string, ObjectSheet>;
  anim: Record<Pose, { frames: number; fps: number }>;
  procedural: { tileset: HTMLCanvasElement; operators: HTMLCanvasElement[]; objects: Record<string, HTMLCanvasElement> };
}

const PROC = 'procedural';
const isProc = (src?: string) => !src || src === PROC || src.startsWith('procedural:');

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => { console.warn(`[assets] could not load ${src} — using procedural art`); ok(null); };
    img.src = src.startsWith('/') || src.startsWith('http') ? src : `/assets/${src}`;
  });
}

export async function loadAssets(manifest: SpriteManifest): Promise<Assets> {
  const tile = manifest.tileSize ?? 16;

  // tiles
  const procTiles = theme().tiles?.() ?? buildTileset();
  let tileset: CanvasImageSource = procTiles;
  const tileIndex: Record<string, [number, number]> = Object.fromEntries(TILE_NAMES.map((n, i) => [n, [i, 0]]));
  if (!isProc(manifest.tiles?.src)) {
    const img = await loadImage(manifest.tiles.src);
    if (img) { tileset = img; Object.assign(tileIndex, manifest.tiles.map ?? {}); }
  }

  // operators — procedural palettes are referenced as "procedural:<palette id>"
  const procOps = OPERATORS.map(buildOperatorSheet);
  const op = manifest.operators;
  const variants = op?.variants?.length ? op.variants : OPERATORS.map((p) => ({ id: p.id, src: `procedural:${p.id}` }));
  const operators: OperatorSheet[] = [];
  for (const v of variants) {
    if (isProc(v.src)) {
      const pid = v.src.split(':')[1] ?? v.id;
      const i = Math.max(0, OPERATORS.findIndex((p) => p.id === pid));
      operators.push({ id: v.id, img: procOps[i], fw: CELL_W, fh: CELL_H, anchor: [8, 23], custom: false });
    } else {
      const img = await loadImage(v.src);
      if (img) operators.push({ id: v.id, img, fw: op.frameWidth ?? CELL_W, fh: op.frameHeight ?? CELL_H, anchor: op.anchor ?? [8, 23], custom: true });
    }
  }
  if (!operators.length) operators.push({ id: 'olive', img: procOps[0], fw: CELL_W, fh: CELL_H, anchor: [8, 23], custom: false });

  const anim = Object.fromEntries(POSE_LIST.map((p) => [p, { ...POSES[p], ...(op?.animations?.[p] ?? {}) }])) as Assets['anim'];

  // objects
  const procObjects: Record<string, HTMLCanvasElement> = {};
  const objects: Record<string, ObjectSheet> = {};
  for (const [type, base] of Object.entries(OBJECTS)) {
    procObjects[type] = buildObjectSheet(base);
    const m = manifest.objects?.[type];
    const def: ObjDef = { ...base, ...(m ?? {}), draw: base.draw } as ObjDef;
    let img: CanvasImageSource = procObjects[type];
    if (m && !isProc(m.src)) {
      const loaded = await loadImage(m.src);
      if (loaded) img = loaded; else Object.assign(def, base);
    }
    objects[type] = { type, def, img };
  }
  // objects declared only in the manifest (custom PNG, no procedural version)
  for (const [type, m] of Object.entries(manifest.objects ?? {})) {
    if (objects[type] || isProc(m.src)) continue;
    const img = await loadImage(m.src);
    if (!img) continue;
    const def: ObjDef = { w: 1, h: 1, top: 0, frames: 1, fps: 1, modes: 1, solid: true, draw: () => {}, ...m } as ObjDef;
    objects[type] = { type, def, img };
  }

  return { manifest, tile, tileset, tileIndex, operators, objects, anim, procedural: { tileset: procTiles, operators: procOps, objects: procObjects } };
}

export function drawOperatorFrame(
  g: CanvasRenderingContext2D, s: OperatorSheet, pose: Pose, dir: Dir | 'right', frame: number, x: number, y: number,
) {
  const d: Dir = dir === 'right' ? 'side' : dir;
  const row = rowOf(pose, d);
  const sx = frame * s.fw, sy = row * s.fh;
  const dx = Math.round(x - s.anchor[0]), dy = Math.round(y - s.anchor[1]);
  if (dir === 'right') {
    g.save();
    g.translate(dx + s.fw, dy);
    g.scale(-1, 1);
    g.drawImage(s.img, sx, sy, s.fw, s.fh, 0, 0, s.fw, s.fh);
    g.restore();
  } else g.drawImage(s.img, sx, sy, s.fw, s.fh, dx, dy, s.fw, s.fh);
}

export function drawObjectFrame(g: CanvasRenderingContext2D, o: ObjectSheet, frame: number, mode: number, tx: number, ty: number, tile: number) {
  const d = o.def;
  const fw = d.w * tile, fh = d.h * tile + d.top;
  const m = Math.min(mode, d.modes - 1);
  g.drawImage(o.img, (frame % d.frames) * fw, m * fh, fw, fh, tx * tile, ty * tile - d.top, fw, fh);
}

export type { Glow };
export { DIRS };
