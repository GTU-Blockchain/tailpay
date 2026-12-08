import { describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyClient } from '@/src/api'
import {
  buildAtomicPayTx,
  getDefaultSimulateOnly,
  MAX_TX_SIZE_BYTES,
  quoteForToken,
  refreshQuoteBeforeSign,
  sendAndConfirm,
  shrinkIfTooLarge,
} from '@/src/payment'

const TAKER = 'GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1'
const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

describe('payment module', () => {
  it('defaults SIMULATE_ONLY to true when env var is unset', () => {
    const prev = process.env.EXPO_PUBLIC_SIMULATE_ONLY
    delete process.env.EXPO_PUBLIC_SIMULATE_ONLY
    try {
      expect(getDefaultSimulateOnly()).toBe(true)
    } finally {
      if (prev !== undefined) {
        process.env.EXPO_PUBLIC_SIMULATE_ONLY = prev
      }
    }
  })

  it('sendAndConfirm ONLY calls simulateTransaction (never sendTransaction) when simulateOnly is true', async () => {
    const mockClient = createProxyClient({ useMocks: true })
    const rpcSpy = vi.spyOn(mockClient, 'rpc')

    const result = await sendAndConfirm({
      client: mockClient as ProxyClient,
      estimatedChangeBaseUnits: '2000',
      signedTransactionBase64: 'STUB_SIGNED_TX',
      simulateOnly: true,
    })

    expect(result.simulated).toBe(true)
    expect(result.signature).toBeNull()
    expect(result.estimatedChangeUsdc).toBe('0.0020')
    expect(rpcSpy).toHaveBeenCalledTimes(1)
    expect(rpcSpy).toHaveBeenCalledWith('simulateTransaction', [
      'STUB_SIGNED_TX',
      { commitment: 'confirmed', encoding: 'base64' },
    ])
    expect(rpcSpy).not.toHaveBeenCalledWith('sendTransaction', expect.anything())
  })

  it('sendAndConfirm refuses to broadcast live mainnet tx in skeleton when simulateOnly is false', async () => {
    const mockClient = createProxyClient({ useMocks: true })
    const rpcSpy = vi.spyOn(mockClient, 'rpc')

    await expect(
      sendAndConfirm({
        client: mockClient,
        signedTransactionBase64: 'STUB_SIGNED_TX',
        simulateOnly: false,
      }),
    ).rejects.toThrow(/Live sendTransaction is not implemented/)
    expect(rpcSpy).not.toHaveBeenCalled()
  })

  it('runs quote -> build -> shrink -> refresh stub pipeline cleanly', async () => {
    const client = createProxyClient({ useMocks: true })
    const quoteParams = {
      client,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.45,
      outputMint: MOCK_MINTS.USDC,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    }

    const quote = await quoteForToken(quoteParams)
    expect(quote.maxAccounts).toBe(64)

    const tx = await buildAtomicPayTx({
      payer: TAKER,
      quote,
      request: { amount: '0.10', recipient: RECIPIENT, references: [] },
      transferAmountBaseUnits: 100_000n,
    })
    expect(tx.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)

    const shrunk = await shrinkIfTooLarge({
      quoteParams,
      request: { amount: '0.10', recipient: RECIPIENT, references: [] },
      transferAmountBaseUnits: 100_000n,
      tx: { ...tx, byteLength: 1400 },
    })
    expect(shrunk.maxAccounts).toBe(40)
    expect(shrunk.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)

    const fresh = await refreshQuoteBeforeSign({
      currentQuote: { ...quote, quotedAtMs: Date.now() - 30_000 },
      maxAgeMs: 15_000,
      quoteParams,
    })
    expect(fresh.quotedAtMs).toBeGreaterThan(quote.quotedAtMs - 1)
  })
})
