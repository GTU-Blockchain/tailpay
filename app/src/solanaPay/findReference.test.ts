import { address } from '@solana/kit'
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ProxyClient } from '@/src/api/proxyClient'
import {
  findReference,
  MAX_SIGNATURE_PAGES,
  SIGNATURES_PAGE_LIMIT,
  validateTransfer,
  type ExpectedTransfer,
} from '@/src/solanaPay/findReference'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const ME = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const PAYER = '4yfXpcyBXeqm6aA1FHoNxnXLfrDRGgdSWkikH4TxeXEs'
const REF = 'AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn'
const ROGUE_NON_ATA = '9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

const EXPECTED: ExpectedTransfer = { amount: '4.90', recipient: ME, reference: REF }

let ME_USDC_ATA: string

beforeAll(async () => {
  const [ata] = await findAssociatedTokenPda({
    mint: address(USDC_MAINNET_MINT),
    owner: address(ME),
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  })
  ME_USDC_ATA = ata
})

function balance(accountIndex: number, owner: string, amount: string, mint = USDC_MAINNET_MINT) {
  return { accountIndex, mint, owner, uiTokenAmount: { amount, decimals: 6 } }
}

function tx(
  pre: string | null,
  post: string,
  options: {
    err?: unknown
    mint?: string
    includeRef?: boolean
    refInLoadedReadonly?: boolean
    ataInLoadedWritable?: boolean
    tokenAccount?: string
    extraPostBalances?: ReturnType<typeof balance>[]
    extraStaticKeys?: string[]
  } = {},
) {
  const tokenAccount = options.tokenAccount ?? ME_USDC_ATA
  const includeRef = options.includeRef ?? true
  const staticKeys = [
    { pubkey: PAYER },
    { pubkey: ME },
    ...(options.ataInLoadedWritable ? [] : [{ pubkey: tokenAccount }]),
    ...(includeRef && !options.refInLoadedReadonly ? [{ pubkey: REF }] : []),
    ...(options.extraStaticKeys ?? []).map((pubkey) => ({ pubkey })),
  ]
  const loadedWritable = options.ataInLoadedWritable ? [tokenAccount] : []
  const loadedReadonly = includeRef && options.refInLoadedReadonly ? [REF] : []
  const ataIndex = options.ataInLoadedWritable ? staticKeys.length : 2

  return {
    blockTime: 1_765_000_000,
    meta: {
      err: options.err ?? null,
      ...(loadedWritable.length > 0 || loadedReadonly.length > 0
        ? { loadedAddresses: { readonly: loadedReadonly, writable: loadedWritable } }
        : {}),
      postTokenBalances: [balance(ataIndex, ME, post, options.mint), ...(options.extraPostBalances ?? [])],
      preTokenBalances: pre === null ? [] : [balance(ataIndex, ME, pre, options.mint)],
    },
    transaction: { message: { accountKeys: staticKeys } },
  }
}

function client(
  allSigs: { signature: string; err: unknown; blockTime?: number | null }[],
  txs: Record<string, unknown>,
): ProxyClient & { calls: string[]; sigQueries: unknown[] } {
  const calls: string[] = []
  const sigQueries: unknown[] = []
  return {
    calls,
    rpc: async (method: string, params?: unknown[]) => {
      calls.push(method)
      if (method === 'getSignaturesForAddress') {
        const opts = (params?.[1] ?? {}) as { before?: string; limit?: number }
        sigQueries.push(opts)
        const limit = opts.limit ?? 10
        let start = 0
        if (opts.before) {
          const idx = allSigs.findIndex((s) => s.signature === opts.before)
          start = idx >= 0 ? idx + 1 : allSigs.length
        }
        return allSigs.slice(start, start + limit)
      }
      if (method === 'getTransaction') return txs[(params as string[])[0]] ?? null
      throw new Error('unexpected ' + method)
    },
    sigQueries,
  } as unknown as ProxyClient & { calls: string[]; sigQueries: unknown[] }
}

describe('validateTransfer', () => {
  it('accepts a payment >= requested amount into the recipient derived USDC ATA (new or existing)', async () => {
    expect(await validateTransfer(tx(null, '4900000'), EXPECTED, 'sig')).toMatchObject({
      blockTime: 1_765_000_000,
      receivedBaseUnits: 4_900_000n,
      receivedUsdc: '4.90',
      sender: PAYER,
      status: 'paid',
    })
    // Overpayment (>= amount semantics preserved)
    expect(await validateTransfer(tx('1000000', '6500000'), EXPECTED, 'sig')).toMatchObject({
      receivedBaseUnits: 5_500_000n,
      receivedUsdc: '5.50',
      status: 'paid',
    })
  })

  it('accepts a v0 transaction where reference and recipient ATA are in meta.loadedAddresses', async () => {
    const v0Tx = tx(null, '4900000', { ataInLoadedWritable: true, refInLoadedReadonly: true })
    expect(await validateTransfer(v0Tx, EXPECTED, 'v0sig')).toMatchObject({
      receivedUsdc: '4.90',
      signature: 'v0sig',
      status: 'paid',
    })
  })

  it('rejects credits into a non-ATA token account owned by the recipient (attack case)', async () => {
    // Attacker sends 4.90 USDC into a non-ATA token account owned by ME (not ME's derived USDC ATA).
    const rogueTx = tx(null, '4900000', { tokenAccount: ROGUE_NON_ATA })
    expect(await validateTransfer(rogueTx, EXPECTED, 'rogue')).toEqual({
      receivedUsdc: '0.00',
      signature: 'rogue',
      status: 'mismatch',
    })

    // Mixed: 2.00 USDC into real ATA + 3.00 USDC into non-ATA account -> only 2.00 counts!
    const mixedTx = tx('0', '2000000', {
      extraPostBalances: [balance(4, ME, '3000000')],
      extraStaticKeys: [ROGUE_NON_ATA],
    })
    expect(await validateTransfer(mixedTx, EXPECTED, 'mixed')).toEqual({
      receivedUsdc: '2.00',
      signature: 'mixed',
      status: 'mismatch',
    })
  })

  it('rejects a transaction whose account keys do not contain the reference key (attack case)', async () => {
    const missingRefTx = tx(null, '4900000', { includeRef: false })
    expect(await validateTransfer(missingRefTx, EXPECTED, 'noref')).toEqual({
      receivedUsdc: '0.00',
      signature: 'noref',
      status: 'mismatch',
    })
  })

  it('rejects too little, a failed transaction and another token', async () => {
    expect(await validateTransfer(tx('0', '4000000'), EXPECTED, 'sig')).toEqual({
      receivedUsdc: '4.00',
      signature: 'sig',
      status: 'mismatch',
    })
    expect(
      (await validateTransfer(tx('0', '4900000', { err: { InstructionError: [] } }), EXPECTED, 'sig')).status,
    ).toBe('mismatch')
    expect((await validateTransfer(tx('0', '4900000', { mint: BONK }), EXPECTED, 'sig')).status).toBe('mismatch')
  })

  it('rejects a zero or negative expected amount explicitly', async () => {
    await expect(validateTransfer(tx('0', '4900000'), { ...EXPECTED, amount: '0' }, 'sig')).rejects.toThrow(
      /greater than 0/,
    )
    await expect(validateTransfer(tx('0', '0'), { ...EXPECTED, amount: '0.00' }, 'sig')).rejects.toThrow(
      /greater than 0/,
    )
    await expect(validateTransfer(tx('0', '4900000'), { ...EXPECTED, amount: '-1' }, 'sig')).rejects.toThrow(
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

  it('paginates backwards with `before` across multiple pages so spam cannot hide a real payment', async () => {
    // 25 newer spam transactions (mix of failed and 0-USDC junk) on top of the legitimate payment on page 3!
    const spamSigs = Array.from({ length: 25 }, (_, i) => ({
      err: i % 2 === 0 ? { Custom: 1 } : null,
      signature: `spam-${i}`,
    }))
    const allSigs = [...spamSigs, { err: null, signature: 'legit-pay' }]
    const txMap: Record<string, unknown> = { 'legit-pay': tx('0', '4900000') }
    for (const s of spamSigs) {
      if (!s.err) txMap[s.signature] = tx('0', '0')
    }

    const c = client(allSigs, txMap)
    const res = await findReference(c, EXPECTED)
    expect(res).toMatchObject({ receivedUsdc: '4.90', signature: 'legit-pay', status: 'paid' })
    expect(c.sigQueries).toEqual([
      { commitment: 'confirmed', limit: SIGNATURES_PAGE_LIMIT },
      { before: 'spam-9', commitment: 'confirmed', limit: SIGNATURES_PAGE_LIMIT },
      { before: 'spam-19', commitment: 'confirmed', limit: SIGNATURES_PAGE_LIMIT },
    ])
  })

  it('caps backwards pagination at 5 pages of 10 signatures', async () => {
    const flood = Array.from({ length: 65 }, (_, i) => ({ err: { Custom: 1 }, signature: `flood-${i}` }))
    const c = client(flood, {})
    const res = await findReference(c, EXPECTED)
    expect(res).toEqual({ status: 'waiting' })
    expect(c.sigQueries).toHaveLength(MAX_SIGNATURE_PAGES)
  })

  it('rejects a zero expected amount before making any RPC call', async () => {
    const c = client([], {})
    await expect(findReference(c, { ...EXPECTED, amount: '0' })).rejects.toThrow(/greater than 0/)
    expect(c.calls).toEqual([])
  })
})
