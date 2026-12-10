/** Color tokens for the light and dark themes (warm walnut + burnt orange palette). */
export interface ThemeColors {
  /** Screen background. */
  background: string
  /** Card / sheet surface. */
  surface: string
  /** Inset surface inside a card (inputs, nested rows). */
  surfaceInset: string
  /** Highlight for a selected row. */
  surfaceSelected: string
  border: string
  divider: string

  textPrimary: string
  textSecondary: string
  textMuted: string
  textInverse: string

  accent: string
  accentPressed: string
  accentSoft: string
  accentOnSoft: string

  /** Hero card (balance) background and its text. */
  hero: string
  heroText: string
  heroTextMuted: string

  success: string
  successSoft: string
  successBorder: string
  warning: string
  warningSoft: string
  warningBorder: string
  danger: string
  dangerSoft: string
  dangerBorder: string

  /** Dimmed layer behind bottom sheets. */
  backdrop: string
}

export const lightColors: ThemeColors = {
  accent: '#B44A14',
  accentOnSoft: '#B44A14',
  accentPressed: '#9A3D0E',
  accentSoft: '#F7EBE3',
  backdrop: 'rgba(0, 0, 0, 0.5)',
  background: '#FAF8F5',
  border: '#EAE3DA',
  danger: '#B91C1C',
  dangerBorder: '#F8CACA',
  dangerSoft: '#FDECEC',
  divider: '#F2ECE4',
  hero: '#45302A',
  heroText: '#FFFFFF',
  heroTextMuted: 'rgba(255, 255, 255, 0.7)',
  success: '#2D6A4F',
  successBorder: '#CBE0D4',
  successSoft: '#EBF3EE',
  surface: '#FFFFFF',
  surfaceInset: '#FAF8F5',
  surfaceSelected: '#F7F1E8',
  textInverse: '#FFFFFF',
  textMuted: '#857269',
  textPrimary: '#3E2723',
  textSecondary: '#6F5D55',
  warning: '#A16207',
  warningBorder: '#F6DFB0',
  warningSoft: '#FEF6E6',
}

export const darkColors: ThemeColors = {
  accent: '#D46224',
  accentOnSoft: '#E8804A',
  accentPressed: '#B8511A',
  accentSoft: '#2E2019',
  backdrop: 'rgba(0, 0, 0, 0.6)',
  background: '#17110E',
  border: '#352822',
  danger: '#F28B82',
  dangerBorder: '#612925',
  dangerSoft: '#361917',
  divider: '#2D221D',
  hero: '#3A251D',
  heroText: '#FFFFFF',
  heroTextMuted: 'rgba(255, 255, 255, 0.7)',
  success: '#52B788',
  successBorder: '#294D3B',
  successSoft: '#193326',
  surface: '#221915',
  surfaceInset: '#17110E',
  surfaceSelected: '#2C201B',
  textInverse: '#FFFFFF',
  textMuted: '#9A877E',
  textPrimary: '#F5EFEA',
  textSecondary: '#B3A39B',
  warning: '#F4B740',
  warningBorder: '#574122',
  warningSoft: '#362814',
}

/** Android's built-in serif face, used for headings and key amounts. */
export const SERIF_FONT = 'serif'
export const MONO_FONT = 'monospace'
