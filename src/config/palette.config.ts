export const PALETTE = {
  bgUi: '#3b3b3d',
  bgDeep: '#030304',
  bgHall: '#101011',
  seatAvailable: '#1abc9c',
  seatHover: '#5ff2d3',
  seatSelected: '#f5e642',
  seatPov: '#38bdf8',
  seatTaken: '#4a4d52',
  accent: '#38bdf8',
  accentWarm: '#f59e0b',
  text: '#e8eaed',
  textDim: '#8b8f96',
} as const;

export type PaletteToken = keyof typeof PALETTE;
