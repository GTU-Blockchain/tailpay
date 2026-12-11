import { describe, expect, it, vi } from 'vitest'
import { createProxyClient } from '@/src/api'
import type { JupBuildQuery, JupBuildResponse } from '@/src/api/contract'
import { SKR_MINT } from '@/src/engine/constants'
import { fetchSplitQuote, planSplits, planUsdcTopUp, SPLIT_BALANCE_MARGIN } from '@/src/engine/splitPlan'
import type { TokenMarketSnapshot, WalletTokenHolding } from '@/src/engine/types'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const POPCAT = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr'
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const TAKER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

/** A coin priced at $1, so its balance is its value. */
function coin(mint: string, usd: number, symbol = mint.slice(0, 4)): WalletTokenHolding {
  return { decimals: 6, mint, name: symbol, symbol, uiBalance: usd }
}
function market(liquidityUsd: number, extra: Partial<TokenMarketSnapshot> = {}): TokenMarketSnapshot {
  return {
    coingeckoListed: true,
    liquidityUsd,
    priceChange24hPct: 1,
    priceUsd: 1,
    volume24hUsd: 1_000_000,
    ...extra,
  }
}
const usdc = (n: number) => BigInt(Math.round(n * 1e6))
const DEEP = 10_000_000
const MODERATE = 900_000
const LOW = 50_000

describe('planSplits', () => {
  it('covers 5 USDC with 1.80 of BONK and 4.00 of POPCAT, which neither can pay alone', () => {
    const [plan] = planSplits(
      [coin(BONK, 1.8), coin(POPCAT, 4)],
      { [BONK]: market(DEEP), [POPCAT]: market(MODERATE) },
      usdc(5),
    )
    const [first, second] = plan
    // The harder coin to swap runs first; the cheaper one pays as much as it can.
    expect([first.holding.mint, second.holding.mint]).toEqual([POPCAT, BONK])
    expect(second.shareBaseUnits).toBe(BigInt(Math.floor((1.8 / SPLIT_BALANCE_MARGIN) * 1e6)))
    expect(first.shareBaseUnits + second.shareBaseUnits).toBe(usdc(5))
    expect([first.percent, second.percent]).toEqual([67, 33])
  })

  it('picks the cheapest pair, not the most valuable one', () => {
    const plans = planSplits(
      [coin(WIF, 4.5), coin(BONK, 3), coin(POPCAT, 3)],
      { [BONK]: market(DEEP), [POPCAT]: market(DEEP), [WIF]: market(LOW) },
      usdc(5),
    )
    expect(new Set(plans[0].map((l) => l.holding.mint))).toEqual(new Set([BONK, POPCAT]))
    expect(plans).toHaveLength(3)
  })

  it('never gives a coin a share its balance cannot cover with the re-quote margin', () => {
    for (const target of [0.5, 1, 2.5, 4.9]) {
      const holdings = [coin(BONK, 3.1), coin(POPCAT, 2.3), coin(WIF, 0.4)]
      const plans = planSplits(
        holdings,
        { [BONK]: market(MODERATE), [POPCAT]: market(DEEP), [WIF]: market(LOW) },
        usdc(target),
      )
      expect(plans.length).toBeGreaterThan(0)
      for (const plan of plans) {
        expect(plan[0].shareBaseUnits + plan[1].shareBaseUnits).toBe(usdc(target))
        expect(plan[0].percent + plan[1].percent).toBe(100)
        for (const leg of plan) {
          expect(leg.shareBaseUnits).toBeGreaterThan(0n)
          expect((Number(leg.shareBaseUnits) / 1e6) * SPLIT_BALANCE_MARGIN).toBeLessThanOrEqual(leg.holding.uiBalance)
        }
      }
    }
  })

  it('uses three coins only when no two are enough, cheapest last', () => {
    const holdings = [coin(BONK, 2.2), coin(POPCAT, 2.2), coin(WIF, 2.2)]
    const markets = { [BONK]: market(DEEP), [POPCAT]: market(MODERATE), [WIF]: market(LOW) }
    const [plan] = planSplits(holdings, markets, usdc(5))
    expect(plan.map((l) => l.holding.mint)).toEqual([WIF, POPCAT, BONK])
    expect(plan.reduce((sum, l) => sum + l.shareBaseUnits, 0n)).toBe(usdc(5))
    expect(plan.reduce((sum, l) => sum + l.percent, 0)).toBe(100)
    for (const leg of plan) {
      expect((Number(leg.shareBaseUnits) / 1e6) * SPLIT_BALANCE_MARGIN).toBeLessThanOrEqual(leg.holding.uiBalance)
    }
    // Two of them would have been enough for 4 USDC: then no plan uses three.
    expect(planSplits(holdings, markets, usdc(4)).every((p) => p.length === 2)).toBe(true)
  })

  it('finds nothing when two coins are not enough together', () => {
    expect(
      planSplits([coin(BONK, 2), coin(POPCAT, 3.1)], { [BONK]: market(DEEP), [POPCAT]: market(DEEP) }, usdc(5)),
    ).toEqual([])
  })

  it('never uses locked, illiquid or unpriced coins', () => {
    const plans = planSplits(
      [coin(BONK, 3), coin(SKR_MINT, 50), coin(WIF, 50), coin(POPCAT, 50)],
      {
        [BONK]: market(DEEP),
        [POPCAT]: market(DEEP, { priceUsd: null }),
        [SKR_MINT]: market(DEEP),
        [WIF]: market(1_000),
      },
      usdc(5),
    )
    expect(plans).toEqual([])
  })
})

describe('fetchSplitQuote', () => {
  const holdings = [coin(BONK, 3, 'BONK'), coin(POPCAT, 3, 'POPCAT'), coin(WIF, 4, 'WIF')]
  const marketByMint = { [BONK]: market(DEEP), [POPCAT]: market(MODERATE), [WIF]: market(LOW) }

  function client(noRoute: string[] = []) {
    const buildSwap = vi.fn(async (q: JupBuildQuery) => {
      if (noRoute.includes(q.inputMint)) throw new Error('No route')
      const out = (BigInt(q.amount) * 995n) / 1000n
      return {
        inAmount: q.amount,
        inputMint: q.inputMint,
        otherAmountThreshold: ((out * 99n) / 100n).toString(),
        outAmount: out.toString(),
        outputMint: q.outputMint,
      } as JupBuildResponse
    })
    return { buildSwap, proxy: { ...createProxyClient({ useMocks: true }), buildSwap } }
  }
  const run = (proxy: ReturnType<typeof client>['proxy'], extra = {}) =>
    fetchSplitQuote({
      client: proxy,
      delayFn: async () => {},
      holdings,
      marketByMint,
      requiredOutputBaseUnits: usdc(5),
      taker: TAKER,
      ...extra,
    })

  it('quotes both coins for their share and labels the split by its riskier coin', async () => {
    const { buildSwap, proxy } = client()
    const onPlan = vi.fn()
    const split = await run(proxy, { onPlan })
    expect(onPlan).toHaveBeenCalledTimes(1)
    expect(split?.legs.map((l) => l.holding.symbol)).toEqual(['POPCAT', 'BONK'])
    expect(split?.legs.map((l) => l.riskLabel)).toEqual(['yellow', 'green'])
    expect(split?.riskLabel).toBe('yellow')
    expect(split?.netCostUsd).toBeGreaterThan(5)
    expect(split?.netCostUsd).toBeLessThan(5.1)
    expect(split?.reasons[0]).toMatch(/No single coin/)
    for (const leg of split!.legs) {
      expect(leg.inputAmountUi).toBeLessThanOrEqual(leg.holding.uiBalance)
    }
    expect(buildSwap.mock.calls.every(([q]) => q.outputMint === USDC_MAINNET_MINT)).toBe(true)
  })

  it('drops a plan whose quote would sell more of a coin than the wallet holds', async () => {
    // A coin with no decimals: a re-quote adds a whole coin, which a balance of 3 can't cover.
    const wholeCoin = { decimals: 0, mint: WIF, name: 'WIF', symbol: 'WIF', uiBalance: 3 }
    const firstTryShort = (shortFor: string) => {
      const seen = new Set<string>()
      return vi.fn(async (q: JupBuildQuery) => {
        const out = BigInt(q.amount) * (q.inputMint === WIF ? 1_000_000n : 1n)
        const short = q.inputMint === shortFor && !seen.has(q.inputMint)
        seen.add(q.inputMint)
        return {
          inAmount: q.amount,
          inputMint: q.inputMint,
          otherAmountThreshold: (short ? 1n : (out * 99n) / 100n).toString(),
          outAmount: out.toString(),
          outputMint: q.outputMint,
        } as JupBuildResponse
      })
    }
    const quote = (buildSwap: ReturnType<typeof firstTryShort>) =>
      fetchSplitQuote({
        client: { ...createProxyClient({ useMocks: true }), buildSwap },
        delayFn: async () => {},
        holdings: [wholeCoin, coin(BONK, 3, 'BONK')],
        marketByMint: { [BONK]: market(DEEP), [WIF]: market(DEEP) },
        requiredOutputBaseUnits: usdc(5),
        taker: TAKER,
      })
    expect(await quote(firstTryShort('none'))).not.toBeNull()
    expect(await quote(firstTryShort(WIF))).toBeNull()
  })

  it('tries the next pair when a coin has no route, and gives up after two pairs', async () => {
    const ok = client([POPCAT])
    expect((await run(ok.proxy))?.legs.map((l) => l.holding.symbol)).toEqual(['WIF', 'BONK'])
    expect(await run(client([POPCAT, WIF]).proxy)).toBeNull()
  })
})

describe('planUsdcTopUp', () => {
  const markets = { [BONK]: market(DEEP), [POPCAT]: market(MODERATE) }

  it('lets the USDC pay what it can and the cheapest coin that can cover it pay the rest', () => {
    const plan = planUsdcTopUp([coin(BONK, 3), coin(POPCAT, 3)], markets, usdc(5), usdc(2.5))!
    expect(plan.map((l) => l.holding.mint)).toEqual([USDC_MAINNET_MINT, BONK])
    expect(plan.map((l) => l.shareBaseUnits)).toEqual([usdc(2.5), usdc(2.5)])
    expect(plan.map((l) => l.percent)).toEqual([50, 50])
  })

  it('leaves the coin a small share when the USDC almost covers it', () => {
    const plan = planUsdcTopUp([coin(BONK, 3)], markets, usdc(5), usdc(4.99))!
    expect(plan[1].shareBaseUnits).toBe(usdc(0.25))
    expect(plan[0].shareBaseUnits + plan[1].shareBaseUnits).toBe(usdc(5))
  })

  it('finds nothing without USDC, with enough USDC, or when no coin covers the rest', () => {
    const holdings = [coin(BONK, 3)]
    expect(planUsdcTopUp(holdings, markets, usdc(5), 0n)).toBeNull()
    expect(planUsdcTopUp(holdings, markets, usdc(5), usdc(5))).toBeNull()
    expect(planUsdcTopUp(holdings, markets, usdc(5), usdc(1))).toBeNull()
  })
})
