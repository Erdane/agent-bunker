// Paddock theme: a Grand Prix paddock in daylight, home of an invented team, the Scuderia Argos. Argos' hundred
// eyes ended up on the peacock's tail, hence a navy, peacock blue, teal and gold livery and a peacock eye for a
// logo. No real team, driver, sponsor or logo. Map: public/assets/room-layout-paddock.json (32 × 25): the
// motorhome facade, the paddock (HOSPITALITY, DEBRIEF), three garages (GARAGE, ENGINEERING, WORKSHOP), the pit
// lane (PIT WALL), the pit wall itself and the track, where cars of invented teams go by.

import './hud.css';
import type { Theme } from '../theme.ts';
import { applyPaddockHud, paddockZoneName } from './hud.ts';
import { PADDOCK_KITS } from './kits.ts';
import { PADDOCK_ISO, PADDOCK_OBJECTS, paddockEmit } from './objects.ts';
import { buildPaddockOperatorSheet } from './operators.ts';
import { PD } from './palette.ts';
import { paddockAmbient, paddockBackground, paddockOverlay, paddockSlab } from './scene.ts';
import { buildPaddockTileset } from './tiles.ts';
import { buildPaddockWalls } from './walls.ts';

export const PADDOCK: Theme = {
  id: 'paddock',
  label: 'PADDOCK',
  title: 'Scuderia Argos · Paddock',
  brand: 'SCUDERIA ARGOS',
  sub: 'GRAND PRIX · PADDOCK',
  layout: 'room-layout-paddock.json',
  isoOnly: true,
  kits: PADDOCK_KITS,
  objects: PADDOCK_OBJECTS,
  isoObjects: PADDOCK_ISO,
  tiles: buildPaddockTileset,
  walls: buildPaddockWalls,
  isoOperator: buildPaddockOperatorSheet,
  slabEdge: paddockSlab,
  zoneLabel: { color: PD.navy, alpha: 0.55 },     // readable on the light stone and the garage resin
  zoneName: paddockZoneName,
  background: paddockBackground,
  overlay: paddockOverlay,
  emit: paddockEmit,
  ambient: paddockAmbient,
  liveObjects: ['pdWallScreen', 'pdBigScreen'],   // the timing screens are always on
  alarmObjects: ['pdWallScreen', 'pdBigScreen', 'pdBriefTable', 'pdDataDesk'],
  shell: applyPaddockHud,
};
