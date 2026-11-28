// Paddock theme: shared colours. Every file of this theme takes its colours from here (never from art/palette.ts).
// The team is invented: Scuderia Argos. Its livery comes from the myth: Argos' hundred eyes ended up on the
// peacock's tail, hence peacock blue, teal and gold, and a peacock eye for a logo. Daylight paddock.

export const PD = {
  // livery
  navy: '#0b2545', navyD: '#071a33', navyL: '#13315c',
  peacock: '#0e6e8c', peacockD: '#0a5269', peacockL: '#1a8fb0',
  teal: '#13a89e', tealD: '#0d7d75', tealL: '#3fd0c4',
  gold: '#e9b949', goldD: '#b8892a', goldL: '#ffd97a',
  white: '#f4f6f8', whiteD: '#d9dee4',
  carbon: '#1c1f26', carbonD: '#121419', carbonL: '#2b2f38',
  // places
  paver: '#cbc4b6', paverD: '#b7af9f', paverL: '#ddd7cb',          // paddock stone
  epoxy: '#8f9aa8', epoxyD: '#7d8896', epoxyL: '#a6b0bc',          // garage resin floor
  asphalt: '#3c4047', asphaltD: '#33373d', asphaltL: '#4a4f57',    // pit lane and track
  line: '#eef0f2', kerbRed: '#d7263d', kerbWhite: '#f2f2f2',
  grass: '#4f8a3d', grassD: '#3f7331', grassL: '#62a04c',
  glass: '#9cc9e0', glassD: '#6fa6c4', glassL: '#c9e6f4',
  steel: '#9aa3ad', steelD: '#6b737d', steelL: '#c2c8cf',
  concrete: '#b8bcc2', concreteD: '#a0a5ac',
  wood: '#a77b52', woodD: '#86603d',
  plant: '#3f7d3a', plantL: '#5aa152',
  // sky and light
  sky: '#bfe0f5', skyD: '#8cc4ea', skyL: '#e6f4fc', sun: '#ffe9b0',
  // timing and flags (broadcast graphics)
  red: '#e10600', yellow: '#ffd400', green: '#00c853', purple: '#a020f0', ink: '#15151e',
} as const;
