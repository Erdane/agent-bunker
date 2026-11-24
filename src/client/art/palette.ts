// Bunker palette. Desaturated concrete and olive, phosphor green screens, amber work
// lights, emergency red. Screens use a NIGHT VISION green (#8fd9a0).

export const P = {
  void: '#0b0d0b',
  // concrete
  floor: '#3a3d37', floorD: '#33362f', floorL: '#43463f', crack: '#2a2c27', stain: '#3d3930',
  grate: '#2b302c', grateD: '#1f2320', grateL: '#3a413c',
  hazA: '#c58b2a', hazB: '#25261f',
  // walls
  wallTop: '#24261f', wallTopL: '#2f322a', wallFace: '#4b4f45', wallFaceD: '#3e4239', wallFaceL: '#5a5f53',
  wallBase: '#22241e', bolt: '#6d7265', stripe: '#8a5a22',
  // metal & furniture
  steel: '#5d625a', steelD: '#43473f', steelL: '#7a8075', steelDD: '#2c2f2a',
  dark: '#1b1e1a', darker: '#121411',
  wood: '#6b5235', woodD: '#4f3c27', woodL: '#86684a',
  olive: '#4f5a35', oliveD: '#3a4227', oliveL: '#66733f',
  cloth: '#56603e', clothD: '#424a2f',
  // light & screens
  phos: '#8fd9a0', phosD: '#3f7a52', phosDD: '#1d3a28', phosL: '#c2eccb',
  cyan: '#6fe3d6', cyanD: '#2f8f87', cyanDD: '#123a38',
  amber: '#e0a040', amberD: '#9a6a2e', amberL: '#f4c878',
  red: '#ff5a5f', redD: '#a3282c', redDD: '#4a1214',
  white: '#e8e4d8', paper: '#cfc8b4',
  shadow: 'rgba(0,0,0,0.35)',
} as const;

export const STATE_COLOR = {
  IDLE: '#9aa69b',
  SCANNING: '#6fc8e8',
  CODING: '#8fd9a0',
  DEPLOYING: '#e8a948',
  BRIEFING: '#b89cf0',
  ERROR: '#ff5a5f',
} as const;

/** Team stripes: one per project with 2+ operators on duty (tags, comms links, roster). */
export const TEAM_COLORS = ['#e8c547', '#ef7fb2', '#5fd0c0', '#f0965a', '#9fd36a', '#8aa8ff'] as const;

/** Operator palettes. Add your own or replace with PNG sheets via sprites.json. */
export interface OpPalette {
  id: string;
  uni: string; uniD: string; uniL: string;
  gear: string; gearD: string; gearL: string;
  skin: string; skinD: string;
  hair: string;
  boot: string;
  accent: string;
  head: 'helmet' | 'beret' | 'cap' | 'mask' | 'hood';
}

const SKIN = [['#e0b48f', '#b98a68'], ['#c48e66', '#9a6a4a'], ['#8d5a3b', '#6b4229'], ['#5e3a26', '#46291a']];

export const OPERATORS: OpPalette[] = [
  { id: 'olive', uni: '#59633d', uniD: '#434b2d', uniL: '#6d784b', gear: '#3d4430', gearD: '#2c3123', gearL: '#525a3f', skin: SKIN[0][0], skinD: SKIN[0][1], hair: '#4a3626', boot: '#24221c', accent: '#8fd9a0', head: 'helmet' },
  { id: 'desert', uni: '#9c8a62', uniD: '#7d6d4a', uniL: '#b4a37a', gear: '#6f6145', gearD: '#564a33', gearL: '#887857', skin: SKIN[1][0], skinD: SKIN[1][1], hair: '#2b211a', boot: '#3b2f22', accent: '#e8a948', head: 'cap' },
  { id: 'urban', uni: '#5f6466', uniD: '#4a4e50', uniL: '#767b7d', gear: '#383c3e', gearD: '#2a2d2f', gearL: '#4b5052', skin: SKIN[2][0], skinD: SKIN[2][1], hair: '#1d1a17', boot: '#1c1d1e', accent: '#6fc8e8', head: 'helmet' },
  { id: 'navy', uni: '#3c4a63', uniD: '#2d384d', uniL: '#51617e', gear: '#2b3446', gearD: '#202736', gearL: '#3c475d', skin: SKIN[0][0], skinD: SKIN[0][1], hair: '#c9a46a', boot: '#1b1d22', accent: '#e8e4d8', head: 'beret' },
  { id: 'blackops', uni: '#2c2e2c', uniD: '#1f201f', uniL: '#3d403d', gear: '#1b1c1b', gearD: '#121312', gearL: '#2c2e2c', skin: SKIN[3][0], skinD: SKIN[3][1], hair: '#121110', boot: '#121212', accent: '#ff5a5f', head: 'hood' },
  { id: 'arctic', uni: '#a7aca8', uniD: '#868b87', uniL: '#c3c7c3', gear: '#6d726e', gearD: '#555955', gearL: '#868b87', skin: SKIN[1][0], skinD: SKIN[1][1], hair: '#3b2a1e', boot: '#3a3b3a', accent: '#6fc8e8', head: 'helmet' },
  { id: 'woodland', uni: '#5b4a33', uniD: '#463826', uniL: '#715d42', gear: '#3f4a2c', gearD: '#2f3821', gearL: '#53603b', skin: SKIN[2][0], skinD: SKIN[2][1], hair: '#1d1712', boot: '#221c15', accent: '#c58b2a', head: 'beret' },
  { id: 'hazmat', uni: '#b88a2c', uniD: '#946e21', uniL: '#d1a447', gear: '#4a4a40', gearD: '#36362f', gearL: '#5e5e52', skin: SKIN[0][0], skinD: SKIN[0][1], hair: '#2b211a', boot: '#2a2a26', accent: '#ff5a5f', head: 'mask' },
];
