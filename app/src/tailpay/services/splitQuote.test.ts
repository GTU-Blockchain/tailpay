import { describe, expect, it, vi } from 'vitest'
import { createProxyClient, type ProxyClient } from '@/src/api'
import type { JupBuildResponse } from '@/src/api/contract'
import type { PaymentExecutionResult } from '@/src/payment/types'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { COIN_DEFS } from '../data/coins'
import { DEMO_PAY_URL } from '../data/mock'
import { formatBalance } from '../lib/format'
import { parseSolanaPayUrl } from '../lib/solanaPay'
import { initialState, reducer } from '../state/AppState'
import { failedResultCards, failureText, practiceResultCards, settleQuote, splitSpentText } from './livePayment'
import { fetchLiveQuotes } from './liveQuotes'
import { parsePayLink } from './payRequest'
import { buildQuotes, spentText, type Quote } from './payments'

const OWNER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const SHOP = 'Shop111111111111111111111111111111111111111'
const BONK = COIN_DEFS.bonk.mint
const POPCAT = COIN_DEFS.popcat.mint

const demoBalances = Object.fromEntries(Object.values(COIN_DEFS).map((c) => [c.id, c.balance]))
const demoRequest = (amount: number) => ({ ...parseSolanaPayUrl(DEMO_PAY_URL)!, amount })

describe('demo wallet', () => {
  it('splits only when no single coin covers the payment', () => {
    expect(buildQuotes(demoRequest(4.5), demoBalances, COIN_DEFS).some((q) => q.split)).toBe(false)

    const quotes = buildQuotes(demoRequest(45), demoBalances, COIN_DEFS)
    expect(quotes).toHaveLength(1)
    const [quote] = quotes
    expect(quote.split?.map((l) => l.percent).reduce((a, b) => a + b)).toBe(100)
    expect(quote.split?.reduce((sum, l) => sum + BigInt(l.shareBaseUnits), 0n)).toBe(45_000_000n)
    expect(quote.split?.every((l) => l.payAmount <= demoBalances[l.coinId])).toBe(true)
    expect(quote.split?.some((l) => l.coinId === 'sol')).toBe(false)
  })

  it('finds nothing for a payment two coins cannot cover', () => {
    expect(buildQuotes(demoRequest(500), demoBalances, COIN_DEFS)).toEqual([])
  })
})

function splitQuote(): Quote {
  return buildQuotes(demoRequest(45), demoBalances, COIN_DEFS)[0]
}

describe('after a split payment', () => {
  it('takes both coins out of the wallet and names both in the activity', () => {
    const quote = splitQuote()
    const before = reducer(initialState, { type: 'setRequest', request: demoRequest(45) })
    const after = reducer(before, { type: 'completePayment', quote, twoStep: false })
    for (const leg of quote.split!) {
      expect(after.balances[leg.coinId]).toBeLessThan(before.balances[leg.coinId])
    }
    expect(after.activity[0].coinSpent).toBe(spentText(quote))
    for (const leg of quote.split!) expect(after.activity[0].coinSpent).toContain(leg.name)
    expect(after.lastReceipt?.paidAmountStr).toBe(spentText(quote))
    expect(after.lastReceipt?.split).toEqual(
      quote.split!.map((leg) => ({
        coinId: leg.coinId,
        fromBalance: before.balances[leg.coinId],
        fromUsd: before.usds[leg.coinId],
        toBalance: after.balances[leg.coinId],
        toUsd: after.usds[leg.coinId],
      })),
    )
  })

  it('lists every coin card on PracticeResult and Failed screens for splits', () => {
    const single = buildQuotes(demoRequest(4.5), demoBalances, COIN_DEFS)[0]
    expect(practiceResultCards(single)).toEqual([{ coinId: single.coinId, subline: 'Balance unchanged' }])
    expect(failedResultCards(single, null)).toEqual([{ coinId: single.coinId, subline: 'Balance unchanged' }])

    const quote = splitQuote()
    const [first, second] = quote.split!
    expect(practiceResultCards(quote)).toEqual([
      { coinId: first.coinId, subline: 'Balance unchanged' },
      { coinId: second.coinId, subline: 'Balance unchanged' },
    ])
    // Failed before anything landed: neither coin was swapped.
    expect(failedResultCards(quote, null)).toEqual([
      { coinId: first.coinId, subline: 'Balance unchanged' },
      { coinId: second.coinId, subline: 'Balance unchanged' },
    ])
    // Stopped halfway: only legs in result.split.legs were swapped to USDC.
    const partial = {
      split: { legs: [{ mint: first.token.mint, spentIsEstimated: false, spentUi: '10' }] },
      twoTxFallback: { userKeepsUsdc: true },
    } as unknown as PaymentExecutionResult
    expect(failedResultCards(quote, partial)).toEqual([
      { coinId: first.coinId, subline: 'Swapped to USDC' },
      { coinId: second.coinId, subline: 'Balance unchanged' },
    ])
  })

  it('shows what each coin really spent', () => {
    const quote = splitQuote()
    const [first, second] = quote.split!
    const settled = settleQuote(
      quote,
      {
        estimatedChangeUsdc: '0.50',
        split: { legs: [{ mint: first.token.mint, spentIsEstimated: false, spentUi: '10' }] },
      } as PaymentExecutionResult,
      COIN_DEFS.jup,
    )
    expect(settled.split?.[0].payAmount).toBe(10)
    expect(settled.split?.[1].payAmount).toBe(second.payAmount)
    expect(settled.changeUsdc).toBe(0.5)
  })

  it('names only the coins the payment reached, with the amounts it worked out', () => {
    const quote = splitQuote()
    const [first] = quote.split!
    const result = {
      split: { legs: [{ mint: first.token.mint, spentIsEstimated: true, spentUi: '10' }] },
    } as unknown as PaymentExecutionResult
    expect(splitSpentText(quote, result, (leg) => COIN_DEFS[leg.coinId])).toBe(
      `${formatBalance(COIN_DEFS[first.coinId], 10)} ${first.name}`,
    )
    // Without a result yet, the quote's amounts.
    expect(splitSpentText(quote, null, (leg) => COIN_DEFS[leg.coinId])).toBe(quote.payAmountStr)
  })

  it('explains a split that stopped after the first swap', () => {
    const text = failureText(
      { split: { legs: [] }, twoTxFallback: { userKeepsUsdc: true } } as unknown as PaymentExecutionResult,
      null,
    )
    expect(text).toMatch(/recipient wasn’t paid.*weren’t swapped were not spent/)
  })
})

describe('live quotes', () => {
  function wallet(bonkUi: number, popcatUi: number, usdcUi = 0): ProxyClient {
    const account = (mint: string, ui: number) => ({
      account: { data: { parsed: { info: { mint, tokenAmount: { amount: String(ui * 1e6), decimals: 6 } } } } },
      pubkey: mint,
    })
    return {
      ...createProxyClient({ useMocks: true }),
      buildSwap: vi.fn(async (q) => {
        const out = (BigInt(q.amount) * 995n) / 1000n
        return {
          inAmount: q.amount,
          inputMint: q.inputMint,
          otherAmountThreshold: ((out * 99n) / 100n).toString(),
          outAmount: out.toString(),
          outputMint: q.outputMint,
        } as JupBuildResponse
      }),
      getPools: vi.fn(async () => ({ cached: false, network: 'solana', tokens: {} })),
      getPrices: vi.fn(async () => ({
        cached: false,
        network: 'solana',
        prices: Object.fromEntries(
          [BONK, POPCAT].map((address) => [
            address,
            {
              address,
              h24PriceChangePercentage: null,
              h24VolumeUsd: null,
              priceUsd: '1.00',
              totalReserveInUsd: '9000000',
            },
          ]),
        ),
      })),
      rpc: vi.fn(async (method: string) =>
        method === 'getBalance'
          ? { value: 0 }
          : {
              value: [
                account(BONK, bonkUi),
                account(POPCAT, popcatUi),
                ...(usdcUi ? [account(USDC_MAINNET_MINT, usdcUi)] : []),
              ],
            },
      ),
    } as unknown as ProxyClient
  }
  const parsed = parsePayLink(`solana:${SHOP}?amount=0.50&spl-token=${USDC_MAINNET_MINT}`, true)
  if (!parsed.ok) throw new Error(parsed.message)

  it('offers one coin when it is enough, and two when it is not', async () => {
    vi.useFakeTimers()
    try {
      const run = async (client: ProxyClient) => {
        const quotes = fetchLiveQuotes(client, OWNER, parsed.request, COIN_DEFS)
        await vi.runAllTimersAsync()
        return quotes
      }
      const single = await run(wallet(1, 0.3))
      expect(single[0].split).toBeUndefined()
      expect(single[0].coinId).toBe('bonk')

      const split = await run(wallet(0.3, 0.4))
      expect(split).toHaveLength(1)
      expect(split[0].split?.map((l) => l.token.dataSource)).toEqual(['live', 'live'])
      expect(split[0].split?.reduce((sum, l) => sum + BigInt(l.shareBaseUnits), 0n)).toBe(500_000n)

      expect(await run(wallet(0.2, 0.2))).toEqual([])

      // Enough USDC: paying with it is offered, but a coin that can pay is still the suggestion.
      const withUsdc = await run(wallet(1, 0.3, 0.6))
      expect(withUsdc.map((q) => [q.coinId, Boolean(q.recommended)])).toEqual([
        ['bonk', true],
        ['usdc', false],
      ])
      // ...and USDC is the suggestion when no coin can pay.
      expect((await run(wallet(0.1, 0.1, 0.6))).map((q) => [q.coinId, q.recommended])).toEqual([['usdc', true]])

      // Some USDC: it pays what it can and one coin the rest, before any coin split.
      const [topUp, ...others] = await run(wallet(0.3, 0.4, 0.3))
      expect(others).toEqual([])
      expect(topUp.topUp).toBe(true)
      // Both coins cost the same here, so the one with the larger balance is picked.
      expect(topUp.split?.map((l) => l.coinId)).toEqual(['usdc', 'popcat'])
      expect(topUp.split?.reduce((sum, l) => sum + BigInt(l.shareBaseUnits), 0n)).toBe(500_000n)
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses exact USDC base units so $19.99 USDC covers a $19.99 payment without float truncation', async () => {
    const exact1999 = parsePayLink(`solana:${SHOP}?amount=19.99&spl-token=${USDC_MAINNET_MINT}`, true)
    if (!exact1999.ok) throw new Error(exact1999.message)
    // Note: in IEEE-754 float, Math.floor(19.99 * 1e6) === 19_989_999 (off by 1 base unit).
    const client = {
      ...createProxyClient({ useMocks: true }),
      getPools: vi.fn(async () => ({ cached: false, network: 'solana', tokens: {} })),
      getPrices: vi.fn(async () => ({ cached: false, network: 'solana', prices: {} })),
      rpc: vi.fn(async (method: string) =>
        method === 'getBalance'
          ? { value: 0 }
          : {
              value: [
                {
                  account: {
                    data: {
                      parsed: { info: { mint: USDC_MAINNET_MINT, tokenAmount: { amount: '19990000', decimals: 6 } } },
                    },
                  },
                  pubkey: USDC_MAINNET_MINT,
                },
              ],
            },
      ),
    } as unknown as ProxyClient

    const quotes = await fetchLiveQuotes(client, OWNER, exact1999.request, COIN_DEFS)
    expect(quotes.map((q) => [q.coinId, q.recommended])).toEqual([['usdc', true]])
  })
})
