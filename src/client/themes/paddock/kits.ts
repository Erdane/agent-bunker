// Paddock theme: the team kits (colours only).
// Same 8 variant ids as the bunker (sprites.json names them).
//
// One team, Scuderia Argos: every kit is cut from the livery (navy, peacock, teal, white, gold) and carries
// the same marks, painted by operators.ts: the diagonal "peacock sweep" across the chest, gold piping,
// the peacock-eye badge (gold oval, teal ring, navy heart) on the chest and, big, on the back.
//
// How operators.ts reads an OpPalette:
//   head    the role. 'helmet' = pit-stop mechanic: one-piece race suit, gloves, full-face helmet.
//           'cap' = engineer: short-sleeved polo, team trousers, cap, headset with a boom mic.
//           'beret' | 'hood' | 'mask' = crew, bare-headed with a headset (team shirt):
//           hair short | tied in a ponytail | curly.
//   uni*    the main garment (race suit, polo, shirt): base, shadow, light.
//   gear*   the team colour block: helmet shell or cap, collar, the sweep across the chest.
//   accent  gold piping, helmet stripe, cap badge, glove cuffs.
//   boot    shoes (the sole is painted in a contrasting colour).
import type { OpPalette } from '../../art/palette.ts';
import { PD } from './palette.ts';

// Skin tones, light to deep: [base, shadow].
const SKIN = {
  fair: ['#f3cfb3', '#d4a687'],
  light: ['#e2b28e', '#bd8a68'],
  olive: ['#c69466', '#a07049'],
  tan: ['#a46c45', '#7f4f31'],
  brown: ['#7b4a2d', '#5d351f'],
  deep: ['#57341f', '#3e2415'],
} as const;
type Skin = keyof typeof SKIN;

const HAIR = {
  black: '#1f1a19', dark: '#3a2a20', brown: '#6a4529', auburn: '#8e4424', blond: '#d9b264', grey: '#a6a7ab',
} as const;

interface Cloth { c: string; d: string; l: string }
const NAVY: Cloth = { c: PD.navyL, d: PD.navy, l: '#1f4677' };
const PEACOCK: Cloth = { c: PD.peacock, d: PD.peacockD, l: PD.peacockL };
const TEAL: Cloth = { c: PD.teal, d: PD.tealD, l: PD.tealL };
const WHITE: Cloth = { c: PD.white, d: PD.whiteD, l: '#ffffff' };
const GOLD: Cloth = { c: PD.gold, d: PD.goldD, l: PD.goldL };

const kit = (
  id: string, head: OpPalette['head'], uni: Cloth, gear: Cloth, accent: string, boot: string, skin: Skin, hair: keyof typeof HAIR,
): OpPalette => ({
  id, head,
  uni: uni.c, uniD: uni.d, uniL: uni.l,
  gear: gear.c, gearD: gear.d, gearL: gear.l,
  accent, boot, skin: SKIN[skin][0], skinD: SKIN[skin][1], hair: HAIR[hair],
});

export const PADDOCK_KITS: OpPalette[] = [
  // mechanic: navy race suit, white helmet and sweep, gold piping
  kit('olive', 'helmet', NAVY, WHITE, PD.gold, PD.carbon, 'light', 'dark'),
  // engineer: white polo, navy cap and sweep
  kit('desert', 'cap', WHITE, NAVY, PD.gold, PD.navy, 'brown', 'black'),
  // mechanic: peacock race suit, gold helmet and sweep, navy piping
  kit('urban', 'helmet', PEACOCK, GOLD, PD.navy, PD.white, 'deep', 'black'),
  // crew (short hair): navy shirt, teal sweep
  kit('navy', 'beret', NAVY, TEAL, PD.gold, PD.white, 'fair', 'auburn'),
  // engineer: teal polo, navy cap and sweep
  kit('blackops', 'cap', TEAL, NAVY, PD.gold, PD.carbon, 'tan', 'black'),
  // mechanic: white race suit, peacock helmet and sweep
  kit('arctic', 'helmet', WHITE, PEACOCK, PD.gold, PD.navy, 'olive', 'brown'),
  // crew (ponytail): peacock shirt, white sweep
  kit('woodland', 'hood', PEACOCK, WHITE, PD.gold, PD.navy, 'light', 'dark'),
  // engineer: navy polo, gold cap and sweep, teal piping
  kit('hazmat', 'cap', NAVY, GOLD, PD.teal, PD.white, 'brown', 'dark'),
];
