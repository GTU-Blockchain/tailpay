import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isLockedToken, NATIVE_SOL_MINT, SKR_MINT, WSOL_MINT } from '@/src/engine/constants'
import { preselectCandidates, rankTokens } from '@/src/engine/rankTokens'
import type { TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'

const store = new Map<string, string>()
let failReads = false

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => {
      if (failReads) throw new Error('storage unavailable')
      return store.get(key) ?? null
    }),
    setItem: vi.fn(async (key: string, value: string) => {
      store.set(key, value)
    }),
  },
}))

const { loadPaysWithSkr, setPaysWithSkr, SKR_KEY } = await import('./skrStore')
const { buildLiveWallet } = await import('../services/liveWallet')

const skr: WalletTokenHolding = { decimals: 6, mint: SKR_MINT, name: 'Seeker', symbol: 'SKR', uiBalance: 500 }
const skrMarket: Record<string, TokenMarketSnapshot> = {
  [SKR_MINT]: {
    coingeckoListed: true,
    liquidityUsd: 500_000,
    priceChange24hPct: 2,
    priceUsd: 0.0085,
    volume24hUsd: 115_000,
  },
}

beforeEach(() => {
  store.clear()
  failReads = false
})
afterEach(() => setPaysWithSkr(false))

describe('pay with SKR', () => {
  it('is off until the user turns it on', async () => {
    expect(await loadPaysWithSkr()).toBe(false)
    expect(isLockedToken(SKR_MINT)).toBe(true)
  })

  it('unlocks only SKR: SOL and wSOL stay kept for fees', () => {
    setPaysWithSkr(true)
    expect(isLockedToken(SKR_MINT)).toBe(false)
    expect([NATIVE_SOL_MINT, WSOL_MINT].map(isLockedToken)).toEqual([true, true])
  })

  it('lets the engine quote and rank SKR once it is on', () => {
    const ranked = () => rankTokens({ holdings: [skr], marketByMint: skrMarket, targetAmountUsd: 1 })[0]
    expect(preselectCandidates([skr], 5, skrMarket)).toEqual([])
    expect(ranked()).toMatchObject({ locked: true, paymentCost: null })

    setPaysWithSkr(true)
    expect(preselectCandidates([skr], 5, skrMarket)).toEqual([skr])
    expect(ranked()).toMatchObject({ locked: false, costSource: 'estimate' })
  })

  it('shows SKR as spendable in the wallet once it is on', () => {
    const wallet = () =>
      buildLiveWallet(
        'owner',
        { holdings: [skr], marketByMint: skrMarket, usdcBalance: 0 },
        { change24hPct: 0, priceUsd: 168 },
      )
    expect(wallet().coins[SKR_MINT]).toMatchObject({ note: 'Off for payments, see Settings', spendable: false })
    expect(wallet().coins[SKR_MINT].liquidityText).toMatch(/off for payments.*Settings/i)
    setPaysWithSkr(true)
    expect(wallet().coins[SKR_MINT]).toMatchObject({ note: undefined, spendable: true })
    expect(wallet().coins[SKR_MINT].liquidityText).toMatch(/trading pools/)
  })

  it('remembers the choice, and treats anything else or unreadable storage as off', async () => {
    setPaysWithSkr(true)
    await Promise.resolve()
    expect(store.get(SKR_KEY)).toBe('on')
    expect(await loadPaysWithSkr()).toBe(true)

    store.set(SKR_KEY, 'yes')
    expect(await loadPaysWithSkr()).toBe(false)
    failReads = true
    expect(await loadPaysWithSkr()).toBe(false)
  })
})
