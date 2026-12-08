import React, { createContext, PropsWithChildren, useContext, useMemo, useState } from 'react'
import { TokenScore } from '@/src/engine/types'
import { PaymentExecutionResult } from '@/src/payment/types'
import { BuiltSolanaPayUrl, SolanaPayTransferRequest } from '@/src/solanaPay/types'

export interface RequestMoneySnapshot {
  fiatCurrency: 'USD' | 'EUR' | 'TRY'
  fiatAmount: string
  usdcAmount: string
  built: BuiltSolanaPayUrl
}

export interface PayFlowContextValue {
  /** Parsed Solana Pay transfer request from the QR / pasted URL. */
  parsedRequest: SolanaPayTransferRequest | null
  setParsedRequest: (request: SolanaPayTransferRequest | null) => void
  /**
   * User-selected token from the ranked token list.
   *
   * TODO(Nazan): COMPLETE THIS FIRST. Uğur's payment work is blocked on it.
   * Add the selected token's real `decimals` and `priceUsd` here and set them in `app/app/pay/tokens.tsx`.
   * `confirm.tsx` still reads both from mock data, so real payments cannot work until this is done.
   */
  selectedToken: TokenScore | null
  setSelectedToken: (token: TokenScore | null) => void
  /** Last payment execution result (simulation or live). */
  executionResult: PaymentExecutionResult | null
  setExecutionResult: (result: PaymentExecutionResult | null) => void
  /** Active "Request money" QR snapshot for transitioning to Request Paid screen. */
  requestSnapshot: RequestMoneySnapshot | null
  setRequestSnapshot: (snapshot: RequestMoneySnapshot | null) => void
  /** Clears pay-flow state after returning home. */
  resetPayFlow: () => void
}

const PayFlowContext = createContext<PayFlowContextValue>({
  executionResult: null,
  parsedRequest: null,
  requestSnapshot: null,
  resetPayFlow: () => {},
  selectedToken: null,
  setExecutionResult: () => {},
  setParsedRequest: () => {},
  setRequestSnapshot: () => {},
  setSelectedToken: () => {},
})

export function PayFlowProvider({ children }: PropsWithChildren) {
  const [parsedRequest, setParsedRequest] = useState<SolanaPayTransferRequest | null>(null)
  const [selectedToken, setSelectedToken] = useState<TokenScore | null>(null)
  const [executionResult, setExecutionResult] = useState<PaymentExecutionResult | null>(null)
  const [requestSnapshot, setRequestSnapshot] = useState<RequestMoneySnapshot | null>(null)

  const value = useMemo<PayFlowContextValue>(
    () => ({
      executionResult,
      parsedRequest,
      requestSnapshot,
      resetPayFlow: () => {
        setParsedRequest(null)
        setSelectedToken(null)
        setExecutionResult(null)
      },
      selectedToken,
      setExecutionResult,
      setParsedRequest,
      setRequestSnapshot,
      setSelectedToken,
    }),
    [executionResult, parsedRequest, requestSnapshot, selectedToken],
  )

  return <PayFlowContext.Provider value={value}>{children}</PayFlowContext.Provider>
}

export function usePayFlow(): PayFlowContextValue {
  return useContext(PayFlowContext)
}
