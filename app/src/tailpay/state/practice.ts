import { useSettings } from '@/src/state/settings-context'

/**
 * tailpay's "Practice mode" is the app's simulate-only setting: when on, payments are signed
 * and simulated but never sent. It is on by default (CLAUDE.md: SIMULATE_ONLY=true).
 */
export function usePracticeMode(): [on: boolean, setOn: (on: boolean) => void] {
  const { setSimulateOnly, simulateOnly } = useSettings()
  return [simulateOnly, setSimulateOnly]
}
