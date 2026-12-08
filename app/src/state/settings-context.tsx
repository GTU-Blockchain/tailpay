import React, { createContext, PropsWithChildren, useContext, useMemo, useState } from 'react'
import { getDefaultSimulateOnly } from '@/src/payment/paymentFlow'

export interface SettingsContextValue {
  /** When true, payments only call `simulateTransaction` via proxy `/rpc` and never `sendTransaction`. */
  simulateOnly: boolean
  setSimulateOnly: (value: boolean) => void
}

const SettingsContext = createContext<SettingsContextValue>({
  setSimulateOnly: () => {},
  simulateOnly: true,
})

export function SettingsProvider({ children }: PropsWithChildren) {
  const [simulateOnly, setSimulateOnly] = useState<boolean>(() => getDefaultSimulateOnly())

  const value = useMemo(
    () => ({
      setSimulateOnly,
      simulateOnly,
    }),
    [simulateOnly],
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  return useContext(SettingsContext)
}
