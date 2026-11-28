// Themes: the art and the wording of the scene. The bunker is the engine's own art and the default;
// a theme replaces the parts it brings and leaves the rest alone. Chosen with ?theme=<id> or the THEME button
// (kept in this browser). The art is generated once at load, so switching theme reloads the page.
//
// This module has no runtime import from the client, so any art module can read the active theme
// (theme()) without a loop in the module graph. The registry and installTheme() live in themes/index.ts.

import type { AgentState } from '../../shared/protocol.ts';
import type { ObjDef } from '../art/objects.ts';
import type { OpPalette } from '../art/palette.ts';
import type { IsoObjDef, WallSprite } from '../iso/iso-objects.ts';
import type { Tex } from '../iso/isokit.ts';
import type { PlacedObject } from '../world.ts';

export type ParticleKind = 'spark' | 'steam' | 'smoke';
/** Adds n particles at (gx, gy) in tile units, z px above the floor. */
export type Emit = (gx: number, gy: number, z: number, n: number, kind: ParticleKind) => void;
/** Tile coordinates (and height in px) → canvas coordinates of the isometric view. */
export type Proj = (gx: number, gy: number, z?: number) => [number, number];

export interface Theme {
  id: string;                     // ?theme=<id>, body[data-theme], the local layout key
  label: string;                  // on the THEME button
  title?: string;                 // browser tab (the HUD adds the waiting counters in front)
  brand?: string;                 // top-left name…
  sub?: string;                   // …and the line under it
  layout?: string;                // map in public/assets (default room-layout.json)
  isoOnly?: boolean;              // drawn for the isometric view only: no VIEW button

  // art, all generated at load. Missing parts fall back to the bunker's.
  kits?: OpPalette[];             // operator colours, same variant ids as the bunker's (sprites.json names them)
  objects?: Record<string, ObjDef>;       // added to the catalogue (footprints, flat art); may override a type
  isoObjects?: Record<string, IsoObjDef>; // isometric builders for them
  tiles?(): HTMLCanvasElement;            // same contract as art/tiles.ts buildTileset()
  walls?(): Record<string, WallSprite>;   // same keys as iso/iso-objects.ts buildWalls()
  isoOperator?(p: OpPalette): HTMLCanvasElement; // same sheet geometry as iso/iso-operator.ts
  slabEdge?(len: number, h: number, empty: (cell: number) => boolean): Tex; // the floor slab's two visible sides
  zoneLabel?: { color: string; alpha: number };  // zone names painted on the floor
  zoneName?(name: string): string;               // what is painted for a zone of the layout

  // per frame
  background?(g: CanvasRenderingContext2D, vw: number, vh: number, t: number): void; // instead of the dark fill
  overlay?(defcon: number, pulse: number): string;  // fill of the ambient veil (lights cut through it)
  emit?(type: string, mode: number, o: PlacedObject, dt: number, emit: Emit): void; // particles per object
  ambient?(g: CanvasRenderingContext2D, t: number, dt: number, proj: Proj): void;  // after objects and operators
  liveObjects?: string[];         // types lit (mode 1) even with nobody at them
  alarmObjects?: string[];        // types that turn red (mode 2) at DEFCON 1, besides the bunker's

  /** Page texts and controls (called once at start-up, after the brand and the THEME button are set). */
  shell?(): void;
}

export const BUNKER: Theme = { id: 'bunker', label: 'BUNKER' };

let current: Theme = BUNKER;

/** The active theme. */
export const theme = (): Theme => current;

export function setTheme(t: Theme): void { current = t; }
