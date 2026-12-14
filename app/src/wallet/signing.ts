import { MAINNET_CLUSTER } from '@/src/wallet/cluster'
import { WalletAccount } from '@/src/wallet/useWallet'

/** CAIP-2 chain ID required for real mainnet atomic USDC payments. */
export const REQUIRED_WALLET_CHAIN = MAINNET_CLUSTER.id

export interface WalletReadinessSnapshot {
  account?: WalletAccount | null
  chain: string
}

/**
 * Ensures a wallet account is connected and bound to `solana:mainnet`.
 * Throws a clear user-facing error otherwise.
 */
export function assertMainnetWalletReady(wallet: WalletReadinessSnapshot): WalletAccount {
  if (!wallet.account) {
    throw new Error('Connect a Solana wallet before confirming payment.')
  }
  if (wallet.chain !== REQUIRED_WALLET_CHAIN) {
    throw new Error(`Wallet must be connected to ${REQUIRED_WALLET_CHAIN} (current: ${wallet.chain || 'unknown'}).`)
  }
  return wallet.account
}

/**
 * Distinguishes user cancellation / rejection in MWA or Seeker Connect from unexpected wallet errors.
 */
export function isWalletUserRejection(error: unknown): boolean {
  const code =
    error !== null && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : ''
  const message =
    error instanceof Error
      ? error.message
      : error !== null && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message)
        : typeof error === 'string'
          ? error
          : ''
  const lower = message.toLowerCase()

  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'ERROR_NOT_SIGNED' ||
    code === '4001' ||
    code === '-3' ||
    message.includes('CancellationException') ||
    lower.includes('cancelled by user') ||
    lower.includes('canceled by user') ||
    lower.includes('user rejected') ||
    lower.includes('user declined') ||
    lower.includes('user denied') ||
    lower.includes('rejected the request') ||
    lower.includes('declined to sign')
  )
}

export const WALLET_TIMEOUT_MESSAGE = "The wallet didn't respond, so nothing was signed. Please try again."

/**
 * True when the wallet never answered a Mobile Wallet Adapter request (e.g. the raw
 * `java.util.concurrent.TimeoutException: Timed out waiting for response with id=2`).
 */
export function isWalletTimeout(error: unknown): boolean {
  const code =
    error !== null && typeof error === 'object' && 'code' in error ? String((error as { code?: unknown }).code) : ''
  const message =
    error instanceof Error
      ? error.message
      : error !== null && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message)
        : typeof error === 'string'
          ? error
          : ''
  const lower = message.toLowerCase()
  return (
    code === 'ERROR_TIMEOUT' || message.includes('TimeoutException') || lower.includes('timed out waiting for response')
  )
}

/**
 * Normalizes wallet errors (including non-Error throws) into a clear, retry-friendly message.
 */
export function formatWalletError(error: unknown): string {
  if (isWalletUserRejection(error)) {
    return 'Wallet signature was rejected or cancelled. You can retry when ready.'
  }
  if (isWalletTimeout(error)) {
    return WALLET_TIMEOUT_MESSAGE
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message
  }
  if (error !== null && typeof error === 'object' && 'message' in error) {
    const msg = String((error as { message?: unknown }).message).trim()
    if (msg.length > 0) {
      return msg
    }
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error
  }
  return 'Wallet request failed. Please try again.'
}
