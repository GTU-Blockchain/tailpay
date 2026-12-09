import { SelectedToken, TokenDataSource, TokenScore } from '@/src/engine/types'

export interface SelectedTokenMetadata {
  decimals: number
  priceUsd: number
}

export function toSelectedToken(token: TokenScore, dataSource: TokenDataSource): SelectedToken {
  return { ...token, dataSource }
}

/**
 * Returns the selected token's real `decimals` and `priceUsd` for the payment flow
 * (`ExecuteConfirmPaymentParams.tokenMetadata`).
 *
 * Returns `undefined` for mock-sourced tokens so the payment flow falls back to its own
 * `EXPO_PUBLIC_USE_MOCKS` guard instead of signing a real transaction priced from mock data.
 * Also returns `undefined` when the price is missing; the payment flow then fails loudly
 * rather than guessing.
 */
export function getLiveTokenMetadata(token: SelectedToken | null | undefined): SelectedTokenMetadata | undefined {
  if (!token || token.dataSource !== 'live' || token.priceUsd === null) {
    return undefined
  }
  return { decimals: token.decimals, priceUsd: token.priceUsd }
}
