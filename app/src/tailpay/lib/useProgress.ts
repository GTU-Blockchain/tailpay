import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

export const easeOutExpo = (t: number) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t))

/**
 * Drives a 0→1 progress value on the JS thread (for number roll-ups that change text).
 * Returns 1 immediately when disabled or when the user prefers reduced motion.
 */
export function useProgress(
  enabled: boolean,
  { delay = 0, duration = 740, key }: { delay?: number; duration?: number; key?: unknown } = {},
): number {
  const [p, setP] = useState(enabled ? 0 : 1)

  useEffect(() => {
    let raf = 0
    let cancelled = false
    const skip = enabled ? AccessibilityInfo.isReduceMotionEnabled() : Promise.resolve(true)
    skip.then((reduce) => {
      if (cancelled) return
      if (reduce) {
        setP(1)
        return
      }
      const t0 = Date.now()
      const tick = () => {
        const elapsed = Date.now() - t0
        const raw = elapsed <= delay ? 0 : Math.min(1, (elapsed - delay) / duration)
        setP(easeOutExpo(raw))
        if (raw < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
    }
  }, [enabled, delay, duration, key])

  return p
}

export const lerp = (a: number, b: number, p: number) => a + (b - a) * p
