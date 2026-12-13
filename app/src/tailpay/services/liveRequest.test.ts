import { describe, expect, it } from 'vitest'
import type { ProxyClient } from '@/src/api/proxyClient'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { initialState, reducer } from '../state/AppState'
import { buildRequestUrl, fetchLiveRate, requestAmountMountState } from './liveRequest'
import { parsePayLink } from './payRequest'

const ME = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

function client(rates: Record<string, number>): ProxyClient {
  return {
    getFiatRates: async () => ({ base: 'usd-coin', cached: false, lastUpdatedAt: null, rates }),
  } as unknown as ProxyClient
}

describe('fetchLiveRate', () => {
  it('reads the CoinGecko rate for the currency', async () => {
    expect(await fetchLiveRate(client({ eur: 0.9213, try: 42.5, usd: 1 }), 'TRY')).toEqual({
      perUsdc: 42.5,
      rateText: '1 USDC = 42.50 TRY',
    })
  })

  it('never guesses a missing or broken rate', async () => {
    await expect(fetchLiveRate(client({ usd: 1 }), 'EUR')).rejects.toThrow()
    await expect(fetchLiveRate(client({ eur: 0 }), 'EUR')).rejects.toThrow()
  })
})

describe('buildRequestUrl', () => {
  it('asks for the shown USDC amount into the wallet, with a fresh reference', () => {
    const a = buildRequestUrl(ME, 4.9, '200.00 TRY')
    const b = buildRequestUrl(ME, 4.9, '200.00 TRY')
    expect(a).toMatchObject({ amount: '4.90', recipient: ME, splToken: USDC_MAINNET_MINT })
    expect(a.references).toHaveLength(1)
    expect(a.references[0]).not.toBe(b.references[0])
    // The app's own pay flow accepts the code.
    const read = parsePayLink(a.url, true)
    expect(read.ok && read.request.amount).toBe(4.9)
  })
})

describe('receivePayment', () => {
  it('records an incoming payment once, with its signature', () => {
    const action = { type: 'receivePayment' as const, usdc: 4.9, from: 'Payer…1111', signature: 'in1', at: Date.now() }
    const once = reducer(initialState, action)
    expect(once.activity[0]).toMatchObject({ signature: 'in1', type: 'received', timeShort: 'Just now' })
    expect(reducer(once, action)).toBe(once)
  })
})

describe('requestAmountMountState', () => {
  it('resets a fresh request to 0, but keeps the typed amount on RateUnavailable retry', () => {
    expect(requestAmountMountState(undefined)).toEqual({ pristine: true, resetInput: true })
    expect(requestAmountMountState(false)).toEqual({ pristine: true, resetInput: true })
    expect(requestAmountMountState(true)).toEqual({ pristine: false, resetInput: false })
  })
})
