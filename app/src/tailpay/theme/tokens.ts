export type ThemeName = 'light' | 'dark'

export interface Theme {
  name: ThemeName
  bg: string
  surface: string
  surfacePanel: string
  ink: string
  muted: string
  cents: string
  btnBg: string
  btnFg: string
  btnSecBg: string
  btnSecFg: string
  hairline: string
  hairlineStrong: string
  coinRing: string
  solIconOpacity: number
  slotCavity: string
  slotRimTop: string
  slotRimBottom: string
  slotOuterRing: string
  slotLipShadow: string
  /** Single restrained accent, used only for "Status unknown". */
  warn: string
  cardShadowOpacity: number
}

export const lightTheme: Theme = {
  name: 'light',
  bg: '#ECEEF0',
  surface: '#E2E5E9',
  surfacePanel: '#F6F7F8',
  ink: '#111316',
  muted: '#50565E',
  cents: '#5A606A',
  btnBg: '#111316',
  btnFg: '#FFFFFF',
  btnSecBg: '#DCE0E5',
  btnSecFg: '#111316',
  hairline: 'rgba(17, 19, 22, 0.09)',
  hairlineStrong: 'rgba(17, 19, 22, 0.24)',
  coinRing: 'rgba(17, 19, 22, 0.08)',
  solIconOpacity: 0.72,
  slotCavity: '#090B0D',
  slotRimTop: 'rgba(17, 19, 22, 0.14)',
  slotRimBottom: 'rgba(255, 255, 255, 0.78)',
  slotOuterRing: 'rgba(17, 19, 22, 0.06)',
  slotLipShadow: 'rgba(0, 0, 0, 0.52)',
  warn: '#9A5B00',
  cardShadowOpacity: 0.16,
}

export const darkTheme: Theme = {
  name: 'dark',
  bg: '#14171C',
  surface: '#1E222A',
  surfacePanel: '#1C2027',
  ink: '#F2F4F7',
  muted: '#9EA6B2',
  cents: '#8C95A3',
  btnBg: '#F2F4F7',
  btnFg: '#111316',
  btnSecBg: '#262B34',
  btnSecFg: '#F2F4F7',
  hairline: 'rgba(242, 244, 247, 0.10)',
  hairlineStrong: 'rgba(242, 244, 247, 0.30)',
  coinRing: 'rgba(255, 255, 255, 0.12)',
  solIconOpacity: 0.72,
  slotCavity: '#020304',
  slotRimTop: 'rgba(255, 255, 255, 0.15)',
  slotRimBottom: 'rgba(255, 255, 255, 0.36)',
  slotOuterRing: 'rgba(255, 255, 255, 0.09)',
  slotLipShadow: 'rgba(0, 0, 0, 0.88)',
  warn: '#E5A446',
  cardShadowOpacity: 0.42,
}

/** Fixed scanner palette (always dark, independent of theme). */
export const scanColors = {
  bg: '#0D1015',
  scene: '#11151B',
  closeBg: '#20252E',
  pasteBg: '#252A32',
  vignette: 'rgba(7, 9, 12, 0.58)',
}

/** Matte bank-card colors per coin. */
export interface CardPalette {
  bg: string
  fg: string
  sub: string
  bevel: string
}

export const cardPalettes: Record<string, CardPalette> = {
  bonk: { bg: '#F06A1A', fg: '#151210', sub: '#2B180B', bevel: 'rgba(255,255,255,0.34)' },
  jup: { bg: '#114D3A', fg: '#F7FAF8', sub: '#C8E2D7', bevel: 'rgba(255,255,255,0.18)' },
  usdc: { bg: '#1A5DC8', fg: '#FFFFFF', sub: '#DCE9FE', bevel: 'rgba(255,255,255,0.24)' },
  popcat: { bg: '#EE8880', fg: '#171111', sub: '#3C1B19', bevel: 'rgba(255,255,255,0.34)' },
  samo: { bg: '#544C69', fg: '#FFFFFF', sub: '#E2DDF0', bevel: 'rgba(255,255,255,0.20)' },
  sol: { bg: '#2B2E36', fg: '#FFFFFF', sub: '#D0D5DD', bevel: 'rgba(255,255,255,0.16)' },
  drift: { bg: '#25346B', fg: '#FFFFFF', sub: '#D6E0FA', bevel: 'rgba(255,255,255,0.18)' },
}

export const fallbackPalette: CardPalette = cardPalettes.sol

export function paletteFor(coinId: string): CardPalette {
  return cardPalettes[coinId] ?? fallbackPalette
}
