import type { RiskLabel } from '@/src/engine/types'

/** The engine's traffic-light label in words. The words are always shown with the color. */
export const RISK_TEXT: Record<RiskLabel, string> = {
  green: 'Low risk',
  yellow: 'Medium risk',
  red: 'High risk',
}
