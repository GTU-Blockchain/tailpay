import { createContext, useContext } from 'react'

/** Set by TailpayRoot when tailpay is embedded; Home shows a close button that calls it. */
export const ExitContext = createContext<(() => void) | undefined>(undefined)
export const useTailpayExit = () => useContext(ExitContext)
