import {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_800ExtraBold,
} from '@expo-google-fonts/archivo'

export const fontAssets = {
  Archivo_400Regular,
  Archivo_500Medium,
  Archivo_600SemiBold,
  Archivo_700Bold,
  Archivo_800ExtraBold,
}

/**
 * React Native picks a font file per family name, so each CSS weight in the
 * prototype maps to the nearest static Archivo file. (The prototype's
 * variable-width axis, `wdth`, has no React Native equivalent.)
 */
export function fontFamilyFor(weight: number): string {
  if (weight >= 760) return 'Archivo_800ExtraBold'
  if (weight >= 680) return 'Archivo_700Bold'
  if (weight >= 580) return 'Archivo_600SemiBold'
  if (weight >= 450) return 'Archivo_500Medium'
  return 'Archivo_400Regular'
}
