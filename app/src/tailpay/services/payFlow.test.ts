import { describe, expect, it } from 'vitest'
import type { JupiterCostResult, TokenScore } from '@/src/engine/types'
import type { PaymentExecutionResult } from '@/src/payment/types'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { COIN_DEFS } from '../data/coins'
import { DEMO_PAY_URL, type ActivityItem } from '../data/mock'
import { initialState, reducer, type AppState } from '../state/AppState'
import { activityLabels, ACTIVITY_LIMIT, mergeActivity, parseActivity, serializeActivity } from './activityLog'
import { quotesFromRanking } from './liveQuotes'
import { exceedsLiveCap, failureText, phaseForStage, routeForResult, runLivePayment, settleQuote } from './livePayment'
import { parsePayLink } from './payRequest'
import { buildQuotes } from './payments'

const SHOP = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const OTHER = 'Unkn0wnMint1111111111111111111111111111111'
const SKR = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'

function score(overrides: Partial<TokenScore>): TokenScore {
  return {
    costSource: 'jupiter',
    decimals: 6,
    locked: false,
    mint: WIF,
    paymentCost: 4.6,
    priceUsd: 2,
    reasons: ['Deep liquidity'],
    referenceConfidence: 0.9,
    riskLabel: 'green',
    symbol: 'WIF',
    ...overrides,
  }
}

function result(overrides: Partial<PaymentExecutionResult> = {}): PaymentExecutionResult {
  return {
    estimatedChangeUsdc: '0.04',
    signature: 'sig1',
    simulated: false,
    solscanUrl: 'https://solscan.io/tx/sig1',
    status: 'confirmed',
    ...overrides,
  }
}

describe('quotesFromRanking', () => {
  const costs: Record<string, JupiterCostResult> = {
    [WIF]: { changeUsd: 0.054, inputAmountUi: 2.3, inputValueUsd: 4.6, netCostUsd: 4.55, ok: true },
  }

  it('leaves out locked tokens and tokens with no cost', () => {
    const quotes = quotesFromRanking(
      [
        score({ locked: true, mint: SKR, paymentCost: null, costSource: null, symbol: 'SKR' }),
        score({ mint: OTHER, paymentCost: null, costSource: null, symbol: 'X' }),
        score({}),
      ],
      costs,
      {},
      4.5,
    )
    expect(quotes.map((q) => q.token?.mint)).toEqual([WIF])
  })

  it('uses the Jupiter quote and marks the cheapest real quote as recommended, with its reasons', () => {
    const [wif, bonk] = quotesFromRanking(
      [
        score({}),
        score({ costSource: 'estimate', mint: BONK, paymentCost: 4.8, priceUsd: 0.00002, riskLabel: 'yellow' }),
      ],
      costs,
      {},
      4.5,
    )
    expect(wif).toMatchObject({ payAmount: 2.3, payUsd: 4.6, changeUsdc: 0.05, recommended: true, estimated: false })
    expect(wif.reasons).toEqual(['Deep liquidity'])
    expect(wif.contextLine).toBe('Cheapest coin to swap')
    expect(bonk.coinId).toBe('bonk')
    expect(bonk.estimated).toBe(true)
    expect(bonk.recommended).toBeUndefined()
    expect(bonk.payAmountStr.startsWith('~')).toBe(true)
    expect(bonk.risk).toBe('Medium risk')
    expect(bonk.riskHigh).toBe(true)
  })

  it('recommends nothing when every cost is an estimate', () => {
    const quotes = quotesFromRanking([score({ costSource: 'estimate' })], {}, {}, 4.5)
    expect(quotes[0].recommended).toBeUndefined()
  })
})

describe('parsePayLink', () => {
  it('reads a USDC payment link', () => {
    const res = parsePayLink(`solana:${SHOP}?amount=0.25&spl-token=${USDC_MAINNET_MINT}&label=Cafe`, true)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.request).toMatchObject({ amount: 0.25, label: 'Cafe', recipient: SHOP, isDefaultAmount: false })
    expect(res.request.transfer?.recipient).toBe(SHOP)
  })

  it('marks a link with no amount as the default amount', () => {
    const res = parsePayLink(`solana:${SHOP}?spl-token=${USDC_MAINNET_MINT}`, true)
    expect(res.ok && res.request.isDefaultAmount).toBe(true)
    expect(res.ok && res.request.amount).toBe(0.1)
  })

  it('refuses links that are not USDC payments', () => {
    expect(parsePayLink(`solana:${SHOP}?amount=1&spl-token=${BONK}`, true)).toEqual({
      ok: false,
      message: 'Only USDC payment codes are supported',
    })
    expect(parsePayLink('https://example.com', true)).toMatchObject({ ok: false })
  })

  it('keeps the demo parser in mock mode', () => {
    expect(parsePayLink(DEMO_PAY_URL, false).ok).toBe(true)
  })
})

describe('livePayment', () => {
  it('maps flow stages to Sending phases', () => {
    expect(phaseForStage('quoting')).toBe('preparing')
    expect(phaseForStage('checking')).toBe('preparing')
    expect(phaseForStage('signing')).toBe('wallet')
    expect(phaseForStage('simulating')).toBe('confirming')
    expect(phaseForStage('confirming')).toBe('confirming')
  })

  it('routes each result to its screen', () => {
    expect(routeForResult(result({ simulated: true }))).toBe('PracticeResult')
    expect(routeForResult(result())).toBe('Paid')
    expect(routeForResult(result({ status: 'failed' }))).toBe('Failed')
    expect(routeForResult(result({ status: 'unknown' }))).toBe('Unknown')
  })

  it('says the user keeps the USDC when only the swap of a two-step payment landed', () => {
    const step = { signature: null, solscanUrl: null, status: 'failed' as const }
    const twoTx = { isFallback: true as const, swapStep: step, transferStep: step, userKeepsUsdc: true }
    expect(failureText(result({ status: 'failed', twoTxFallback: twoTx }), null)).toMatch(/USDC stays/)
    expect(failureText(result({ status: 'failed', errorMessage: 'Slippage' }), null)).toBe('Slippage')
    expect(failureText(null, 'Wallet closed')).toBe('Wallet closed')
  })

  it('records what the payment really spent', () => {
    const quote = quotesFromRanking(
      [score({})],
      { [WIF]: { changeUsd: 0.05, inputAmountUi: 2, inputValueUsd: 4.6, netCostUsd: 4.55, ok: true } },
      {},
      4.5,
    )[0]
    const settled = settleQuote(quote, result({ actualChangeUsdc: '0.02', actualInputSpentUi: '1.9' }), {
      decimals: 2,
    })
    expect(settled).toMatchObject({ payAmount: 1.9, payAmountStr: '1.90', changeUsdc: 0.02 })
    expect(settled.payUsd).toBeCloseTo(4.37)
  })

  it('fails without a transfer request instead of paying', async () => {
    const request = demoRequest()
    const quote = buildQuotes(request, { bonk: 1_000_000 }, COIN_DEFS)[0]
    const out = await runLivePayment({
      quote,
      request,
      wallet: { chain: 'solana:mainnet', signTransactions: async () => [] },
    })
    expect(out.kind).toBe('failed')
  })

  it('checks the live cap on the request amount', () => {
    const at = (amount: string) => {
      const res = parsePayLink(`solana:${SHOP}?amount=${amount}&spl-token=${USDC_MAINNET_MINT}`, true)
      if (!res.ok) throw new Error(res.message)
      return res.request
    }
    expect(exceedsLiveCap(at('0.10'))).toBe(false)
    expect(exceedsLiveCap(at('1000000'))).toBe(true)
  })
})

function demoRequest() {
  const res = parsePayLink(DEMO_PAY_URL, false)
  if (!res.ok) throw new Error(res.message)
  return res.request
}

function item(id: string, at: number | undefined, overrides: Partial<ActivityItem> = {}): ActivityItem {
  return {
    address: 'Shop',
    amountDisplay: '-1.00 USDC',
    amountUsdc: 1,
    at,
    changeBack: 'None',
    coinId: 'bonk',
    coinSpent: '1 BONK',
    day: 'Today',
    id,
    subline: 'Paid with BONK',
    swapCost: '$0.01',
    timeFull: '',
    timeShort: '',
    title: 'Shop',
    type: 'paid',
    ...overrides,
  }
}

describe('activityLog', () => {
  const now = new Date(2026, 11, 11, 15, 30).getTime()

  it('labels items by day and time', () => {
    expect(activityLabels(now - 20_000, now)).toEqual({
      day: 'Today',
      timeShort: 'Just now',
      timeFull: 'Today, just now',
    })
    expect(activityLabels(new Date(2026, 11, 11, 9, 5).getTime(), now).timeFull).toBe('Today, 09:05')
    expect(activityLabels(new Date(2026, 11, 10, 23, 59).getTime(), now).day).toBe('Yesterday')
    expect(activityLabels(new Date(2026, 11, 2, 8, 0).getTime(), now).day).toBe('2 Dec')
    expect(activityLabels(new Date(2025, 0, 3, 8, 0).getTime(), now).day).toBe('3 Jan 2025')
  })

  it('stores only real items, capped, and reads them back with fresh labels', () => {
    const items = [item('demo', undefined), ...Array.from({ length: 60 }, (_, i) => item('p' + i, now - i * 1000))]
    const raw = serializeActivity(items)
    const back = parseActivity(raw, now + 86_400_000)
    expect(back).toHaveLength(ACTIVITY_LIMIT)
    expect(back[0].id).toBe('p0')
    expect(back[0].day).toBe('Yesterday')
  })

  it('drops anything it cannot read', () => {
    expect(parseActivity(null, now)).toEqual([])
    expect(parseActivity('{not json', now)).toEqual([])
    expect(parseActivity('{"a":1}', now)).toEqual([])
    expect(parseActivity(JSON.stringify([{ id: 'x' }, item('ok', now)]), now).map((i) => i.id)).toEqual(['ok'])
  })

  it('keeps items made before the stored list loaded', () => {
    const merged = mergeActivity([item('new', now)], [item('old', now - 5000), item('new', now)])
    expect(merged.map((i) => i.id)).toEqual(['new', 'old'])
  })
})

describe('app state: payments', () => {
  const request = demoRequest()
  const base: AppState = {
    ...initialState,
    request,
    quotes: buildQuotes(request, initialState.balances, initialState.coins),
  }

  it('keeps the two-step offer for its coin until another coin or request is chosen', () => {
    let s = reducer({ ...base, selectedCoin: 'bonk' }, { type: 'twoTxRequired', coinId: 'bonk', reason: 'too big' })
    expect(s.payment.twoTx?.coinId).toBe('bonk')
    s = reducer(s, { type: 'selectCoin', coinId: 'bonk' })
    expect(s.payment.twoTx?.coinId).toBe('bonk')
    s = reducer(s, { type: 'paymentStarted' })
    expect(s.payment.twoTx?.coinId).toBe('bonk')
    expect(reducer(s, { type: 'selectCoin', coinId: 'jup' }).payment.twoTx).toBeNull()
    expect(reducer(s, { type: 'setRequest', request }).payment.twoTx).toBeNull()
  })

  it('keeps the signature from submit through the result', () => {
    let s = reducer(base, { type: 'paymentSubmitted', signature: 'abc', solscanUrl: 'https://solscan.io/tx/abc' })
    s = reducer(s, {
      type: 'paymentFinished',
      result: result({ signature: null, solscanUrl: null, status: 'unknown' }),
    })
    expect(s.payment.signature).toBe('abc')
    expect(s.payment.solscanUrl).toBe('https://solscan.io/tx/abc')
  })

  it('records the signature and time of a payment', () => {
    const s = reducer(base, { type: 'completePayment', quote: base.quotes[1], signature: 'sig9' })
    expect(s.activity[0]).toMatchObject({ signature: 'sig9', type: 'paid' })
    expect(typeof s.activity[0].at).toBe('number')
  })

  it('never produces NaN when a paid coin or USDC is missing from balances', () => {
    const quote = base.quotes.find((q) => q.coinId === 'bonk')!
    const balances = { ...base.balances }
    const usds = { ...base.usds }
    delete balances[quote.coinId]
    delete usds[quote.coinId]
    delete balances.usdc
    delete usds.usdc

    const after = reducer({ ...base, balances, usds }, { type: 'completePayment', quote })
    expect(Number.isNaN(after.balances[quote.coinId])).toBe(false)
    expect(Number.isNaN(after.usds[quote.coinId])).toBe(false)
    expect(after.lastReceipt).toMatchObject({ fromBalance: 0, fromUsd: 0, toBalance: 0, toUsd: 0 })
    expect(after.pendingHomeRoll).toMatchObject({
      fromBalance: 0,
      fromUsd: 0,
      fromUsdc: 0,
      toBalance: 0,
      toUsd: 0,
    })
    expect(Number.isFinite(after.pendingHomeRoll!.toUsdc!)).toBe(true)
  })

  it('restores activity only for the connected wallet', () => {
    const live = { ...base, walletAddress: SHOP, activity: [] }
    const stored = [item('p1', Date.now())]
    expect(reducer(live, { type: 'restoreActivity', address: 'someone-else', activity: stored }).activity).toEqual([])
    const s = reducer(live, { type: 'restoreActivity', address: SHOP, activity: stored })
    expect(s.activity.map((i) => i.id)).toEqual(['p1'])
    expect(s.lastPaymentText).toMatch(/^Shop, /)
  })
})
