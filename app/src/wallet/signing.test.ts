import { describe, expect, it } from 'vitest'
import { formatWalletError, isWalletTimeout, WALLET_TIMEOUT_MESSAGE } from '@/src/wallet/signing'

describe('formatWalletError', () => {
  it('turns a Mobile Wallet Adapter timeout into a plain message', () => {
    const raw = new Error('java.util.concurrent.TimeoutException: Timed out waiting for response with id=2')
    expect(isWalletTimeout(raw)).toBe(true)
    expect(formatWalletError(raw)).toBe(WALLET_TIMEOUT_MESSAGE)
    expect(formatWalletError({ message: 'Timed out waiting for response with id=7' })).toBe(WALLET_TIMEOUT_MESSAGE)
    expect(formatWalletError({ code: 'ERROR_TIMEOUT', message: 'x' })).toBe(WALLET_TIMEOUT_MESSAGE)
  })

  it('keeps the other mappings', () => {
    expect(formatWalletError({ code: 'ERROR_ASSOCIATION_CANCELLED', message: 'cancelled' })).toMatch(
      /rejected or cancelled/,
    )
    expect(formatWalletError(new Error('User rejected the request'))).toMatch(/rejected or cancelled/)
    expect(formatWalletError(new Error('Something else broke'))).toBe('Something else broke')
    expect(formatWalletError('plain string')).toBe('plain string')
    expect(formatWalletError(undefined)).toBe('Wallet request failed. Please try again.')
  })
})
