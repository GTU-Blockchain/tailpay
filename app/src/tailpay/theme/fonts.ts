import {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_800ExtraBold,
} from '@expo-google-fonts/archivo'
import {
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from '@expo-google-fonts/nunito'

export const fontAssets = {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_800ExtraBold,
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
}

/** Words use Nunito; numbers (balances, amounts, prices) use Archivo. */
const TEXT_FONT = 'Nunito'
const NUMBER_FONT = 'Archivo'

/** True for text made only of a number, such as "42", "$35.28", "1,450,000" or "-4.50". */
export function isNumberText(text: string): boolean {
  return /\d/.test(text) ? /^[\s$€£₺+\-−.,%\d]+$/.test(text) : /^[\s$.,]+$/.test(text) && text.trim() !== ''
}

/**
 * React Native picks a font file per family name, so each CSS weight in the
 * prototype maps to the nearest static font file. (The prototype's
 * variable-width axis, `wdth`, has no React Native equivalent.)
 */
export function fontFamilyFor(weight: number, numeric = false): string {
  const family = numeric ? NUMBER_FONT : TEXT_FONT
  if (weight >= 760) return family + '_800ExtraBold'
  if (weight >= 680) return family + '_700Bold'
  if (weight >= 580) return family + '_600SemiBold'
  if (weight >= 450) return family + '_500Medium'
  return family + '_400Regular'
}
