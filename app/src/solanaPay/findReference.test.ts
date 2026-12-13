import { describe, expect, it } from 'vitest'
import type { ProxyClient } from '@/src/api/proxyClient'
import { findReference, validateTransfer, type ExpectedTransfer } from '@/src/solanaPay/findReference'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const ME = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const PAYER = '7xKp9mR4vQ2nL8wZ1cT6yB3hJ5fD9sA4eG2kM8pN3vX1'
const REF = 'Ref1111111111111111111111111111111111111111'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

const EXPECTED: ExpectedTransfer = { amount: '4.90', recipient: ME, reference: REF }

function balance(owner: string, amount: string, mint = USDC_MAINNET_MINT) {
  return { mint, owner, uiTokenAmount: { amount, decimals: 6 } }
}

function tx(pre: string | null, post: string, options: { err?: unknown; mint?: string } = {}) {
  return {
    blockTime: 1_765_000_000,
    meta: {
      err: options.err ?? null,
      postTokenBalances: [balance(ME, post, options.mint)],
      preTokenBalances: pre === null ? [] : [balance(ME, pre, options.mint)],
    },
    transaction: { message: { accountKeys: [{ pubkey: PAYER }, { pubkey: ME }] } },
  }
}

function client(sigs: unknown, txs: Record<string, unknown>): ProxyClient & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    rpc: async (method: string, params?: unknown[]) => {
      calls.push(method)
      if (method === 'getSignaturesForAddress') return sigs
      if (method === 'getTransaction') return txs[(params as string[])[0]] ?? null
      throw new Error('unexpected ' + method)
    },
  } as unknown as ProxyClient & { calls: string[] }
}

describe('validateTransfer', () => {
  it('accepts a payment of at least the amount, into a new USDC account too', () => {
    expect(validateTransfer(tx(null, '4900000'), EXPECTED, 'sig')).toMatchObject({
      receivedUsdc: '4.90',
      sender: PAYER,
      status: 'paid',
      blockTime: 1_765_000_000,
    })
    expect(validateTransfer(tx('1000000', '6000000'), EXPECTED, 'sig').status).toBe('paid')
  })

  it('rejects too little, a failed transaction and another token', () => {
    expect(validateTransfer(tx('0', '4000000'), EXPECTED, 'sig')).toEqual({
      receivedUsdc: '4.00',
      signature: 'sig',
      status: 'mismatch',
    })
    expect(validateTransfer(tx('0', '4900000', { err: { InstructionError: [] } }), EXPECTED, 'sig').status).toBe(
      'mismatch',
    )
    expect(validateTransfer(tx('0', '4900000', { mint: BONK }), EXPECTED, 'sig').status).toBe('mismatch')
  })

  it('rejects a zero or negative expected amount explicitly', () => {
    expect(() => validateTransfer(tx('0', '4900000'), { ...EXPECTED, amount: '0' }, 'sig')).toThrow(/greater than 0/)
    expect(() => validateTransfer(tx('0', '0'), { ...EXPECTED, amount: '0.00' }, 'sig')).toThrow(/greater than 0/)
    expect(() => validateTransfer(tx('0', '4900000'), { ...EXPECTED, amount: '-1' }, 'sig')).toThrow(
      /Invalid payment amount/,
    )
  })
})

describe('findReference', () => {
  it('waits while nothing mentions the reference, with one call', async () => {
    const c = client([], {})
    expect(await findReference(c, EXPECTED)).toEqual({ status: 'waiting' })
    expect(c.calls).toEqual(['getSignaturesForAddress'])
  })

  it('finds the paying transaction, skipping failed ones', async () => {
    const c = client(
      [
        { err: null, signature: 'good' },
        { err: { x: 1 }, signature: 'failed' },
      ],
      { good: tx('0', '4900000') },
    )
    expect(await findReference(c, EXPECTED)).toMatchObject({ signature: 'good', status: 'paid' })
  })

  it('reports a short payment when nothing pays in full', async () => {
    const c = client([{ err: null, signature: 'short' }], { short: tx('0', '1000000') })
    expect(await findReference(c, EXPECTED)).toMatchObject({ receivedUsdc: '1.00', status: 'mismatch' })
  })

  it('rejects a zero expected amount before making any RPC call', async () => {
    const c = client([], {})
    await expect(findReference(c, { ...EXPECTED, amount: '0' })).rejects.toThrow(/greater than 0/)
    expect(c.calls).toEqual([])
  })
})
