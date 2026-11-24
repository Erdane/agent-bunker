// Isometric construction kit. Sprites are assembled from volumes (boxes, cylinders)
// rasterised pixel by pixel into an RGBA buffer — no canvas transforms, so every edge is
// a clean 2:1 pixel staircase.
//
// Units: x, y in "flat pixels" (16 per tile, x → east, y → south), z in pixels up.
// Projection:  sx = x − y      sy = (x + y) / 2 − z      (a tile is a 32×16 diamond)
// The camera looks from the south-east, so a volume shows its TOP, its +y face
// ("left", drawn on the left of the front corner) and its +x face ("right").

import { canvas } from '../art/pixel.ts';

export type Tex = HTMLCanvasElement;
type RGBA = [number, number, number, number];

const colorCache = new Map<string, RGBA>();
export function rgba(c: string): RGBA {
  let v = colorCache.get(c);
  if (v) return v;
  if (c.startsWith('#')) {
    const h = c.slice(1);
    const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    const n = parseInt(f.slice(0, 6), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255, f.length === 8 ? parseInt(f.slice(6), 16) : 255];
  } else {
    const m = c.match(/[\d.]+/g)!.map(Number);
    v = [m[0], m[1], m[2], m.length > 3 ? Math.round(m[3] * 255) : 255];
  }
  colorCache.set(c, v);
  return v;
}

/** Multiply a colour's brightness (f > 1 lightens). */
export function shade(c: string, f: number): string {
  const [r, g, b] = rgba(c);
  const k = (v: number) => Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f)));
  return `#${[k(r), k(g), k(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const texCache = new WeakMap<Tex, ImageData>();
function texData(t: Tex): ImageData {
  let d = texCache.get(t);
  if (!d) { d = t.getContext('2d')!.getImageData(0, 0, t.width, t.height); texCache.set(t, d); }
  return d;
}

export interface Faces { top?: Tex | string; left?: Tex | string; right?: Tex | string; bevel?: boolean }

export const TOP_K = 1.14, LEFT_K = 1, RIGHT_K = 0.74;

export class Iso {
  W: number;
  H: number;
  ox: number;
  oy: number;
  img: ImageData;

  /** Buffer for a footprint of w×d flat pixels and height h, with `pad` spare pixels. */
  constructor(w: number, d: number, h: number, pad = 2, extraTop = 0) {
    this.W = w + d + pad * 2;
    this.H = Math.ceil((w + d) / 2) + h + extraTop + pad * 2;
    this.ox = d + pad;
    this.oy = h + extraTop + pad;
    this.img = new ImageData(this.W, this.H);
  }

  /** Local pixel of a world point. */
  pt(x: number, y: number, z = 0): [number, number] {
    return [Math.floor(this.ox + x - y), Math.floor(this.oy + (x + y) / 2 - z)];
  }

  set(X: number, Y: number, c: RGBA, k = 1) {
    if (X < 0 || Y < 0 || X >= this.W || Y >= this.H || c[3] === 0) return;
    const d = this.img.data, o = (Y * this.W + X) * 4;
    const r = Math.min(255, c[0] * k), g = Math.min(255, c[1] * k), b = Math.min(255, c[2] * k);
    if (c[3] === 255) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255; return; }
    const a = c[3] / 255, ia = 1 - a, da = d[o + 3] / 255;
    d[o] = r * a + d[o] * ia; d[o + 1] = g * a + d[o + 1] * ia; d[o + 2] = b * a + d[o + 2] * ia;
    d[o + 3] = Math.min(255, (a + da * ia) * 255);
  }

  private sample(p: Tex | string, u: number, v: number): RGBA {
    if (typeof p === 'string') return rgba(p);
    const t = texData(p);
    const uu = Math.max(0, Math.min(t.width - 1, u)), vv = Math.max(0, Math.min(t.height - 1, v));
    const o = (vv * t.width + uu) * 4;
    return [t.data[o], t.data[o + 1], t.data[o + 2], t.data[o + 3]];
  }

  /** Horizontal face at height z covering x0..x0+w, y0..y0+d. Texture: u → x, v → y. */
  top(x0: number, y0: number, z: number, w: number, d: number, paint: Tex | string, k = 1) {
    const minX = Math.floor(this.ox + x0 - (y0 + d)), maxX = Math.ceil(this.ox + x0 + w - y0);
    const minY = Math.floor(this.oy + (x0 + y0) / 2 - z), maxY = Math.ceil(this.oy + (x0 + w + y0 + d) / 2 - z);
    for (let Y = minY; Y <= maxY; Y++) for (let X = minX; X <= maxX; X++) {
      const sx = X + 0.5 - this.ox, sy = Y + 0.5 - this.oy + z;
      const x = sx / 2 + sy, y = sy - sx / 2;
      if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + d) continue;
      this.set(X, Y, this.sample(paint, Math.floor(x - x0), Math.floor(y - y0)), k);
    }
  }

  /** Vertical +y face on the plane y = y1, spanning x0..x0+w and z..z+h. Texture reads left→right, top→bottom. */
  left(x0: number, y1: number, z: number, w: number, h: number, paint: Tex | string, k = 1, bevel = false) {
    for (let u = 0; u < w; u++) {
      const X = Math.floor(this.ox + x0 + u - y1);
      const Yt = Math.floor(this.oy + (x0 + u + y1) / 2 - z - h + 0.5);
      for (let v = 0; v < h; v++) {
        const kk = bevel && typeof paint === 'string' ? (v === 0 ? k * 1.18 : v === h - 1 ? k * 0.8 : k) : k;
        this.set(X, Yt + v, this.sample(paint, u, v), kk);
      }
    }
  }

  /** Vertical +x face on the plane x = x1, spanning y0..y0+d and z..z+h. Texture u runs screen-left→right (south→north). */
  right(x1: number, y0: number, z: number, d: number, h: number, paint: Tex | string, k = 1, bevel = false) {
    for (let u = 0; u < d; u++) {
      const y = y0 + d - 1 - u;
      const X = Math.floor(this.ox + x1 - y - 1);
      const Yt = Math.floor(this.oy + (x1 + y) / 2 - z - h + 0.5);
      for (let v = 0; v < h; v++) {
        const kk = bevel && typeof paint === 'string' ? (v === 0 ? k * 1.18 : v === h - 1 ? k * 0.8 : k) : k;
        this.set(X, Yt + v, this.sample(paint, u, v), kk);
      }
    }
  }

  /**
   * Solid box. `color` shades the three faces automatically (top light, left mid, right
   * dark); `faces` overrides a face with a colour or a flat texture.
   */
  box(x: number, y: number, z: number, w: number, d: number, h: number, color: string, faces: Faces = {}) {
    const bevel = faces.bevel ?? h > 3;
    if (h > 0) {
      this.left(x, y + d, z, w, h, faces.left ?? color, typeof faces.left === 'object' ? 1 : LEFT_K, bevel);
      this.right(x + w, y, z, d, h, faces.right ?? color, typeof faces.right === 'object' ? 0.82 : RIGHT_K, bevel);
    }
    this.top(x, y, z + h, w, d, faces.top ?? color, typeof faces.top === 'object' ? 1 : TOP_K);
  }

  /** Upright cylinder centred on (cx, cy), radius r (flat px), from z to z+h. */
  cyl(cx: number, cy: number, z: number, r: number, h: number, color: string, topColor?: string) {
    const c = rgba(color), tc = rgba(topColor ?? shade(color, TOP_K));
    const rx = r * Math.SQRT2, ry = rx / 2;
    const [px, py] = [this.ox + cx - cy, this.oy + (cx + cy) / 2 - z];
    for (let X = Math.floor(px - rx); X <= Math.ceil(px + rx); X++) {
      const t = (X + 0.5 - px) / rx;
      if (Math.abs(t) > 1) continue;
      const e = Math.sqrt(1 - t * t) * ry;
      const k = 1.1 - (t + 1) * 0.28; // lit from the left
      for (let Y = Math.floor(py - h); Y <= Math.floor(py + e); Y++) {
        if (Y < py - h - e) continue;
        const onTop = Y < py - h + e;
        this.set(X, Y, onTop ? tc : c, onTop ? 1 : k);
      }
    }
  }

  /** Flat sprite standing upright ("billboard") with its bottom-centre at a world point. */
  billboard(x: number, y: number, z: number, tex: Tex, k = 1) {
    const t = texData(tex);
    const [bx, by] = this.pt(x, y, z);
    for (let v = 0; v < t.height; v++) for (let u = 0; u < t.width; u++) {
      const o = (v * t.width + u) * 4;
      this.set(bx - (t.width >> 1) + u, by - t.height + v, [t.data[o], t.data[o + 1], t.data[o + 2], t.data[o + 3]], k);
    }
  }

  px(x: number, y: number, z: number, color: string) {
    const [X, Y] = this.pt(x, y, z);
    this.set(X, Y, rgba(color));
  }

  /** Dark 1px contour around the silhouette (readability on dark floors). */
  outline(color = 'rgba(8,10,8,0.85)') {
    const d = this.img.data, W = this.W, H = this.H;
    const c = rgba(color);
    const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 140;
    const add: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) add.push(x, y);
    }
    for (let i = 0; i < add.length; i += 2) this.set(add[i], add[i + 1], c);
  }

  toCanvas(): HTMLCanvasElement {
    const [c, g] = canvas(this.W, this.H);
    g.putImageData(this.img, 0, 0);
    return c;
  }
}

/** Flat texture helper: tex(w, h, (g) => …draw with the pixel toolkit…). */
export function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): Tex {
  const [c, g] = canvas(w, h);
  draw(g);
  return c;
}
