import Feather from '@expo/vector-icons/Feather'
import React, { ComponentProps } from 'react'
import { useTheme } from '@/src/theme'
import { TextTone, toneColor } from '@/src/ui/AppText'

export type IconName = ComponentProps<typeof Feather>['name']

export interface IconProps {
  name: IconName
  size?: number
  tone?: TextTone
  /** Explicit color; overrides `tone`. */
  color?: string
}

/** Feather line icons (the set Lucide grew out of), colored from the theme. */
export function Icon({ color, name, size = 18, tone = 'primary' }: IconProps) {
  const { colors } = useTheme()
  return <Feather color={color ?? toneColor(colors, tone)} name={name} size={size} />
}
