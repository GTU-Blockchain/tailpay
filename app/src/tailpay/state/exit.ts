import { createContext, useContext } from 'react'

/** Set by TailpayRoot when tailpay is embedded; Home shows a close button that calls it. */
export const ExitContext = createContext<(() => void) | undefined>(undefined)
export const useTailpayExit = () => useContext(ExitContext)

/** Set when the host app keeps its older screens; Settings links to them. */
export const LegacyContext = createContext<(() => void) | undefined>(undefined)
export const useOpenLegacy = () => useContext(LegacyContext)
