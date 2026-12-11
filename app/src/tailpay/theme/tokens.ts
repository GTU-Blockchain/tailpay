import type { RiskLabel } from '@/src/engine/types'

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
  /** Risk label text on the screen background (4.5:1 or better). */
  risk: Record<RiskLabel, string>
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
  risk: { green: '#1B6B34', yellow: '#855000', red: '#A3261D' },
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
  risk: { green: '#6FCF8E', yellow: '#E5A446', red: '#FF8A80' },
  cardShadowOpacity: 0.42,
}

/** Risk badge colors, the same in both themes because the badge sits on colored coin cards. */
export const riskBadgeColors: Record<RiskLabel, { bg: string; fg: string }> = {
  green: { bg: '#1B6B34', fg: '#FFFFFF' },
  yellow: { bg: '#F2B82E', fg: '#151210' },
  red: { bg: '#B3261E', fg: '#FFFFFF' },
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

/** Card colors for coins without a hand-tuned palette, picked by a hash of the mint. */
export const CARD_COLORS = [
  '#F26B1D', // orange
  '#F2B82E', // yellow
  '#4E9A4B', // grass
  '#17523C', // green
  '#1E8A8A', // turquoise
  '#1D5CC9', // blue
  '#25346B', // navy
  '#6B4BA3', // purple
  '#EE8780', // pink
  '#B93236', // red
]

const DARK_INK = '#151210'

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const channel = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** A card palette for any background color: black or white text, whichever reads better. */
export function paletteForColor(bg: string): CardPalette {
  const dark = contrast(bg, DARK_INK) >= contrast(bg, '#FFFFFF')
  return dark
    ? { bg, fg: DARK_INK, sub: 'rgba(21,18,16,0.72)', bevel: 'rgba(255,255,255,0.34)' }
    : { bg, fg: '#FFFFFF', sub: 'rgba(255,255,255,0.80)', bevel: 'rgba(255,255,255,0.20)' }
}

/** Stable card color for a mint address. */
export function cardColorForMint(mint: string): string {
  let hash = 0
  for (let i = 0; i < mint.length; i++) hash = (hash * 31 + mint.charCodeAt(i)) >>> 0
  return CARD_COLORS[hash % CARD_COLORS.length]
}

export function paletteFor(coin: { id: string; mint?: string; fallbackColor?: string }): CardPalette {
  const tuned = cardPalettes[coin.id]
  if (tuned) return tuned
  if (coin.fallbackColor) return paletteForColor(coin.fallbackColor)
  return coin.mint ? paletteForColor(cardColorForMint(coin.mint)) : fallbackPalette
}
