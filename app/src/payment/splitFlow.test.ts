import {
  address,
  type Address,
  decompileTransactionMessage,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase58Decoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  signBytes,
} from '@solana/kit'
import { parseTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyClient } from '@/src/api'
import { ProxyApiError } from '@/src/api/proxyClient'
import { JupBuildQuery, JupBuildResponse } from '@/src/api/contract'
import {
  executeSplitPayment,
  ExecuteSplitPaymentParams,
  executeUsdcPayment,
  ExecuteUsdcPaymentParams,
  SIMULATE_ONLY_SPLIT_NOTE,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { REQUIRED_WALLET_CHAIN } from '@/src/wallet'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

const base58Decoder = getBase58Decoder()
const transactionDecoder = getTransactionDecoder()
const transactionEncoder = getTransactionEncoder()
const compiledMessageDecoder = getCompiledTransactionMessageDecoder()

const noDelay = vi.fn(async () => {})

let throwawayKeyPair: CryptoKeyPair
let throwawayPayer: Address

beforeAll(async () => {
  throwawayKeyPair = await generateKeyPair()
  throwawayPayer = await getAddressFromPublicKey(throwawayKeyPair.publicKey)
})

function testAddress(seed: number): Address {
  const bytes = new Uint8Array(32)
  bytes[0] = (seed >> 8) & 0xff
  bytes[1] = seed & 0xff
  bytes[31] = 1
  return address(base58Decoder.decode(bytes))
}

async function signWire(
  wireBytes: Uint8Array,
  kp: CryptoKeyPair = throwawayKeyPair,
  signer: Address = throwawayPayer,
): Promise<{ signedBytes: Uint8Array; signature: string }> {
  const decoded = transactionDecoder.decode(wireBytes)
  const sigBytes = await signBytes(kp.privateKey, decoded.messageBytes)
  const signedBytes = new Uint8Array(
    transactionEncoder.encode({
      ...decoded,
      signatures: {
        ...decoded.signatures,
        [signer]: sigBytes,
      },
    }),
  )
  return {
    signature: base58Decoder.decode(sigBytes),
    signedBytes,
  }
}

const MIN_EXTRA = 5_000n
const TOTAL = 500_000n
const SHARES = [175_000n, 325_000n] as const
/** A three-coin split of the same 0.50 USDC. */
const SHARES3: Record<string, bigint> = {
  [MOCK_MINTS.WIF]: 100_000n,
  [MOCK_MINTS.POPCAT]: 150_000n,
  [MOCK_MINTS.BONK]: 250_000n,
}
let threeCoins = false
const OK = { context: { slot: 1 }, value: { err: null, logs: [] } }
const BLOCK_HEIGHT = 360_000_100

/** Each coin gets a quote just above its share, with its own blockhash. */
function build(query: JupBuildQuery, overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  const first = query.inputMint === MOCK_MINTS.WIF
  const share = threeCoins ? SHARES3[query.inputMint] : first ? SHARES[0] : SHARES[1]
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, i) => (i + (first ? 31 : 77)) % 256),
      lastValidBlockHeight: BLOCK_HEIGHT,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [{ accounts: [], data: 'A3gRAAAAAAAA', programId: COMPUTE_BUDGET_PROGRAM }],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: (share + MIN_EXTRA).toString(),
    otherInstructions: [],
    outAmount: (share + 2n * MIN_EXTRA).toString(),
    outputMint: query.outputMint,
    priceImpactPct: '0.001',
    routePlan: [],
    setupInstructions: [],
    slippageBps: 100,
    swapInstruction: {
      accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
      data: 'AAAA',
      programId: JUPITER_PROGRAM,
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
    ...overrides,
  }
}

/** Instruction order in Tx 2: CU limit, CU price, swap, create ATA, transfer. */
const TRANSFER_INDEX = 4
const shortAt = (index: number) => ({
  context: { slot: 2 },
  value: { err: { InstructionError: [index, { Custom: 1 }] }, logs: ['Program log: Error: insufficient funds'] },
})

interface World {
  signatures: string[]
  sent: string[]
  order: string[]
  signTransactions: ReturnType<typeof vi.fn<(payloads: Uint8Array[]) => Promise<Uint8Array[]>>>
  client: ProxyClient
  payloads: Uint8Array[]
}

function world(
  options: {
    /** Simulation result of Tx 2 while Tx 1 is not on-chain. */
    paySimulation?: unknown
    status?: (index: number) => unknown
    usdcBalance?: string
    blockHeight?: () => number
    send?: (index: number, signature: string) => unknown
    buildSwap?: ProxyClient['buildSwap']
  } = {},
): World {
  const w = { order: [], payloads: [], sent: [], signatures: [] } as unknown as World
  let wires: string[] = []
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
  w.signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
    w.order.push('sign')
    w.payloads = payloads
    const signed = await Promise.all(payloads.map((p) => signWire(p)))
    w.signatures = signed.map((s) => s.signature)
    wires = signed.map((s) => base64(s.signedBytes))
    return signed.map((s) => s.signedBytes)
  })
  let unsignedSimulations = 0
  w.client = {
    ...createProxyClient({ useMocks: true }),
    buildSwap: options.buildSwap ?? (async (q) => build(q)),
    rpc: (async (method: string, params: unknown[]) => {
      w.order.push(method)
      if (method === 'simulateTransaction') {
        const signedIndex = wires.indexOf(params[0] as string)
        const wire = Uint8Array.from(Buffer.from(params[0] as string, 'base64'))
        const isPay = transfersIn(wire).length > 0
        void signedIndex
        void unsignedSimulations
        return isPay && w.sent.length === 0 ? (options.paySimulation ?? shortAt(TRANSFER_INDEX)) : OK
      }
      if (method === 'sendTransaction') {
        const index = wires.indexOf(params[0] as string)
        w.sent.push(w.signatures[index])
        return options.send ? options.send(index, w.signatures[index]) : w.signatures[index]
      }
      if (method === 'getSignatureStatuses') {
        const index = w.signatures.indexOf((params[0] as string[])[0])
        return { value: [options.status ? options.status(index) : { confirmationStatus: 'confirmed', err: null }] }
      }
      if (method === 'getTokenAccountsByOwner') {
        const amount = options.usdcBalance ?? '185000'
        return { value: [{ account: { data: { parsed: { info: { tokenAmount: { amount, decimals: 6 } } } } } }] }
      }
      if (method === 'getBlockHeight') return options.blockHeight?.() ?? BLOCK_HEIGHT - 50
      if (method === 'getLatestBlockhash') {
        return { value: { blockhash: testAddress(777), lastValidBlockHeight: BLOCK_HEIGHT } }
      }
      if (method === 'getTransaction') return null
      throw new Error(`Unexpected method ${method}`)
    }) as ProxyClient['rpc'],
  }
  return w
}

function pay(w: World, overrides: Partial<ExecuteSplitPaymentParams> = {}) {
  return executeSplitPayment({
    client: w.client,
    delayFn: noDelay,
    legs: [
      { mint: MOCK_MINTS.WIF, shareBaseUnits: SHARES[0], tokenMetadata: { decimals: 6, priceUsd: 2.45 } },
      { mint: MOCK_MINTS.BONK, shareBaseUnits: SHARES[1], tokenMetadata: { decimals: 5, priceUsd: 0.000028 } },
    ],
    maxLiveUsdc: '1.00',
    request: {
      amount: '0.50',
      recipient: RECIPIENT,
      references: [testAddress(310)],
      splToken: USDC_MAINNET_MINT,
    },
    simulateOnly: false,
    wallet: {
      account: { address: throwawayPayer, label: 'Throwaway' },
      chain: REQUIRED_WALLET_CHAIN,
      signTransactions: w.signTransactions,
    },
    ...overrides,
  })
}

function transfersIn(wire: Uint8Array) {
  const message = decompileTransactionMessage(
    compiledMessageDecoder.decode(transactionDecoder.decode(wire).messageBytes) as Parameters<
      typeof decompileTransactionMessage
    >[0],
  )
  return message.instructions
    .filter((ix) => ix.programAddress === TOKEN_PROGRAM_ADDRESS && ix.data?.[0] === 12)
    .map((ix) => parseTransferCheckedInstruction(ix as Parameters<typeof parseTransferCheckedInstruction>[0]).data)
}

describe('executeSplitPayment', () => {
  it('signs both transactions at once and pays the full amount only in the second', async () => {
    const w = world()
    const result = await pay(w)

    expect(w.signTransactions).toHaveBeenCalledTimes(1)
    expect(w.payloads).toHaveLength(2)
    expect(transfersIn(w.payloads[0])).toEqual([])
    expect(transfersIn(w.payloads[1]).map((t) => t.amount)).toEqual([TOTAL])

    expect(w.sent).toEqual(w.signatures)
    // The second one waits for the first to be confirmed.
    const sends = w.order.flatMap((m, i) => (m === 'sendTransaction' ? [i] : []))
    expect(w.order.slice(sends[0], sends[1])).toContain('getSignatureStatuses')

    expect(result).toMatchObject({ signature: w.signatures[1], simulated: false, status: 'confirmed' })
    expect(result.split?.legs.map((l) => l.mint)).toEqual([MOCK_MINTS.WIF, MOCK_MINTS.BONK])
    expect(result.estimatedChangeUsdc).toBe('0.0200')
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(false)
  })

  it('simulates without sending, and accepts a shortfall only at the transfer', async () => {
    const w = world()
    const result = await pay(w, { simulateOnly: true })
    expect(result).toMatchObject({ signature: null, simulated: true, status: 'confirmed' })
    expect(result.twoTxFallback?.transferSimulationNote).toBe(SIMULATE_ONLY_SPLIT_NOTE)
    expect(w.sent).toEqual([])
  })

  it('does not open the wallet when the second swap itself would fail', async () => {
    const w = world({ paySimulation: shortAt(TRANSFER_INDEX - 2) })
    await expect(pay(w)).rejects.toThrow(/last swap and payment simulation/)
    expect(w.signTransactions).not.toHaveBeenCalled()
  })

  it.each([
    ['failed', { confirmationStatus: 'confirmed', err: 'SlippageExceeded' }],
    ['unknown', null],
  ] as const)('never sends the payment when the first swap is %s', async (status, entry) => {
    let height = BLOCK_HEIGHT - 50
    const w = world({ blockHeight: () => height, status: () => ((height = BLOCK_HEIGHT + 1), entry) })
    const result = await pay(w)
    expect(new Set(w.sent)).toEqual(new Set([w.signatures[0]]))
    expect(result.status).toBe(status)
    expect(result.twoTxFallback).toMatchObject({ transferStep: { status: 'skipped' }, userKeepsUsdc: false })
  })

  it('says the payer keeps the USDC when the second transaction fails on-chain', async () => {
    const w = world({
      status: (i) => ({ confirmationStatus: 'confirmed', err: i === 1 ? 'SlippageExceeded' : null }),
    })
    const result = await pay(w)
    expect(result.status).toBe('failed')
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(true)
    // Only the first coin was spent.
    expect(result.split?.legs.map((l) => l.mint)).toEqual([MOCK_MINTS.WIF])
  })

  it('does not send the payment when the USDC is missing or the signed payment expired', async () => {
    const short = world({ usdcBalance: '1000' })
    expect((await pay(short)).twoTxFallback).toMatchObject({
      transferStep: { status: 'skipped' },
      userKeepsUsdc: true,
    })
    expect(short.sent).toHaveLength(1)

    const expired = world({ blockHeight: () => BLOCK_HEIGHT + 1 })
    expect((await pay(expired)).twoTxFallback).toMatchObject({
      transferStep: { status: 'expired' },
      userKeepsUsdc: true,
    })
    expect(expired.sent).toHaveLength(1)
  })

  it('reports unknown, not failed, when the RPC answers oddly and the payment never shows up', async () => {
    let height = BLOCK_HEIGHT - 50
    const w = world({
      blockHeight: () => height,
      // The RPC answers with someone else's signature, and ours is never seen on-chain.
      send: (i) => ((height = i === 1 ? BLOCK_HEIGHT + 1 : height), 'something-else'),
      status: (i) => (i === 1 ? null : { confirmationStatus: 'confirmed', err: null }),
    })
    const result = await pay(w)
    expect(result).toMatchObject({ signature: w.signatures[1], status: 'unknown' })
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(false)
  })

  it('confirms the payment when the RPC answers oddly but the chain has it', async () => {
    const w = world({ send: () => 'something-else' })
    expect(await pay(w)).toMatchObject({ signature: w.signatures[1], status: 'confirmed' })
    expect(w.sent).toEqual(w.signatures)
  })

  it('rejects bad shares, one coin twice, and payments over the live cap before quoting', async () => {
    const buildSwap = vi.fn(async (q: JupBuildQuery) => build(q))
    const w = world({ buildSwap })
    const leg = (mint: string, shareBaseUnits: bigint) => ({
      mint,
      shareBaseUnits,
      tokenMetadata: { decimals: 6, priceUsd: 1 },
    })
    await expect(pay(w, { legs: [leg(MOCK_MINTS.WIF, 175_000n), leg(MOCK_MINTS.BONK, 324_999n)] })).rejects.toThrow(
      /do not add up/,
    )
    await expect(pay(w, { legs: [leg(MOCK_MINTS.WIF, 600_000n), leg(MOCK_MINTS.BONK, -100_000n)] })).rejects.toThrow(
      /do not add up/,
    )
    await expect(pay(w, { legs: [leg(MOCK_MINTS.WIF, 175_000n), leg(MOCK_MINTS.WIF, 325_000n)] })).rejects.toThrow(
      /different coins/,
    )
    // Both shares (0.175, 0.325) are under 0.40 and the total (0.50) is over it: the cap is on the total.
    await expect(pay(w, { maxLiveUsdc: '0.40' })).rejects.toThrow(/live safety cap/)
    await expect(pay(w, { legs: [leg(MOCK_MINTS.SKR, 175_000n), leg(MOCK_MINTS.BONK, 325_000n)] })).rejects.toThrow(
      /locked or already USDC/,
    )
    await expect(pay(w, { legs: [leg(USDC_MAINNET_MINT, 175_000n), leg(MOCK_MINTS.BONK, 325_000n)] })).rejects.toThrow(
      /locked or already USDC/,
    )
    expect(buildSwap).not.toHaveBeenCalled()
  })

  it('does not apply the live cap in practice', async () => {
    const w = world()
    const result = await pay(w, { maxLiveUsdc: '0.40', simulateOnly: true })
    expect(result).toMatchObject({ simulated: true, status: 'confirmed' })
    expect(w.sent).toEqual([])
  })

  it('reports unknown, not failed, when the first swap may have been sent', async () => {
    let height = BLOCK_HEIGHT - 50
    const w = world({
      blockHeight: () => height,
      send: () => ((height = BLOCK_HEIGHT + 1), 'something-else'),
      status: () => null,
    })
    const result = await pay(w)
    expect(result).toMatchObject({ signature: w.signatures[0], status: 'unknown' })
    expect(result.solscanUrl).toContain(w.signatures[0])
    expect(result.twoTxFallback).toMatchObject({ transferStep: { status: 'skipped' }, userKeepsUsdc: false })
    // The payment itself was never sent.
    expect(w.sent).toEqual([w.signatures[0]])
  })

  it('fails like any payment when the first swap is rejected before it is sent', async () => {
    const w = world({
      send: () => {
        throw new ProxyApiError(400, 'RPC_ERROR', 'Transaction simulation failed')
      },
    })
    await expect(pay(w)).rejects.toThrow(/simulation failed/)
  })

  it('refuses a second swap whose guaranteed output does not cover the rest', async () => {
    const w = world({
      buildSwap: async (q) =>
        build(q, q.inputMint === MOCK_MINTS.BONK ? { otherAmountThreshold: (SHARES[1] - 1n).toString() } : {}),
    })
    await expect(pay(w)).rejects.toThrow(/below required output/)
    expect(w.signTransactions).not.toHaveBeenCalled()
  })

  it('stops before signing when quotes keep going stale', async () => {
    let now = 0
    const w = world()
    await expect(pay(w, { nowFn: () => (now += 10_000) })).rejects.toThrow(/Quotes expired/)
    expect(w.signTransactions).not.toHaveBeenCalled()
  })
})

describe('executeSplitPayment with three coins', () => {
  const legs = [MOCK_MINTS.WIF, MOCK_MINTS.POPCAT, MOCK_MINTS.BONK].map((mint) => ({
    mint,
    shareBaseUnits: SHARES3[mint],
    tokenMetadata: { decimals: 6, priceUsd: 1 },
  }))
  const pay3 = (w: World, overrides: Partial<ExecuteSplitPaymentParams> = {}) => pay(w, { legs, ...overrides })

  it('signs three transactions at once, sends them in order, and pays only in the last', async () => {
    threeCoins = true
    try {
      // After two swaps: 100k + 150k plus a little change; the last swap brings the rest.
      const w = world({ usdcBalance: '255000' })
      const result = await pay3(w)
      expect(w.signTransactions).toHaveBeenCalledTimes(1)
      expect(w.payloads).toHaveLength(3)
      expect(w.payloads.map((p) => transfersIn(p).map((t) => t.amount))).toEqual([[], [], [TOTAL]])
      expect(w.sent).toEqual(w.signatures)
      // Each send waits for the one before it to be confirmed.
      const sends = w.order.flatMap((m, i) => (m === 'sendTransaction' ? [i] : []))
      expect(sends).toHaveLength(3)
      for (let i = 1; i < sends.length; i++) {
        expect(w.order.slice(sends[i - 1], sends[i])).toContain('getSignatureStatuses')
      }
      expect(result).toMatchObject({ signature: w.signatures[2], status: 'confirmed' })
      expect(result.split?.legs.map((l) => l.mint)).toEqual(legs.map((l) => l.mint))
    } finally {
      threeCoins = false
    }
  })

  it('stops after a failed second swap: no payment, the first swap kept as USDC, the third coin unspent', async () => {
    threeCoins = true
    try {
      const w = world({
        status: (i) => ({ confirmationStatus: 'confirmed', err: i === 1 ? 'SlippageExceeded' : null }),
      })
      const result = await pay3(w)
      expect(w.sent).toEqual(w.signatures.slice(0, 2))
      expect(result.status).toBe('failed')
      expect(result.twoTxFallback?.userKeepsUsdc).toBe(true)
      expect(result.split?.legs.map((l) => l.mint)).toEqual([MOCK_MINTS.WIF])
    } finally {
      threeCoins = false
    }
  })

  it('after the first swap lands, never throws: a wallet switch changes nothing, closing the screen keeps the USDC', async () => {
    threeCoins = true
    try {
      // The wallet account changes once the first swap is on-chain: the signed transactions still go out.
      const switched = world({ usdcBalance: '255000' })
      const other = await getAddressFromPublicKey((await generateKeyPair()).publicKey)
      const result = await pay3(switched, {
        getCurrentWallet: () => ({
          account: { address: switched.sent.length > 0 ? other : throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
        }),
      })
      expect(result.status).toBe('confirmed')
      expect(switched.sent).toEqual(switched.signatures)

      // The screen closes after the first swap: no throw, the swapped USDC stays, nothing else is sent.
      const closed = world({ usdcBalance: '255000' })
      const kept = await pay3(closed, { isAborted: () => closed.sent.length > 0 })
      expect(kept).toMatchObject({ status: 'failed', twoTxFallback: { userKeepsUsdc: true } })
      expect(closed.sent).toEqual(closed.signatures.slice(0, 1))
    } finally {
      threeCoins = false
    }
  })

  it('reports unknown, not "the rest was not spent", when a later swap may still land', async () => {
    threeCoins = true
    try {
      let height = BLOCK_HEIGHT - 50
      const w = world({
        blockHeight: () => height,
        send: (i, signature) => ((height = i === 1 ? BLOCK_HEIGHT + 1 : height), signature),
        status: (i) => (i === 1 ? null : { confirmationStatus: 'confirmed', err: null }),
        usdcBalance: '255000',
      })
      const result = await pay3(w)
      expect(result).toMatchObject({ signature: w.signatures[1], status: 'unknown' })
      expect(result.twoTxFallback?.userKeepsUsdc).toBe(false)
      expect(result.split?.legs.map((l) => l.mint)).toEqual([MOCK_MINTS.WIF, MOCK_MINTS.POPCAT])
      // The payment itself was never sent.
      expect(w.sent).toEqual(w.signatures.slice(0, 2))
    } finally {
      threeCoins = false
    }
  })

  it('refuses more than three coins', async () => {
    const w = world()
    const four = [...legs, { mint: testAddress(901), shareBaseUnits: 1n, tokenMetadata: legs[0].tokenMetadata }]
    await expect(pay(w, { legs: four })).rejects.toThrow(/2 to 3 coins/)
  })
})

describe('executeUsdcPayment', () => {
  function payUsdc(w: World, overrides: Partial<ExecuteUsdcPaymentParams> = {}) {
    return executeUsdcPayment({
      client: w.client,
      delayFn: noDelay,
      maxLiveUsdc: '1.00',
      request: { amount: '0.50', recipient: RECIPIENT, references: [testAddress(310)], splToken: USDC_MAINNET_MINT },
      simulateOnly: false,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions: w.signTransactions,
      },
      ...overrides,
    })
  }
  // BONK pays 325k; the wallet's USDC pays the other 175k.
  const topUp = { mint: MOCK_MINTS.BONK, shareBaseUnits: SHARES[1], tokenMetadata: { decimals: 5, priceUsd: 0.000028 } }

  it('pays straight from USDC: one transaction with the exact transfer, no swap', async () => {
    const buildSwap = vi.fn(async (q: JupBuildQuery) => build(q))
    const w = world({ buildSwap, paySimulation: OK, usdcBalance: '600000' })
    const result = await payUsdc(w)
    expect(buildSwap).not.toHaveBeenCalled()
    expect(w.payloads).toHaveLength(1)
    expect(transfersIn(w.payloads[0]).map((t) => t.amount)).toEqual([TOTAL])
    expect(w.sent).toEqual(w.signatures)
    expect(result).toMatchObject({ signature: w.signatures[0], status: 'confirmed' })
  })

  it('does not open the wallet when the USDC is not enough', async () => {
    const w = world({ paySimulation: OK, usdcBalance: '499999' })
    await expect(payUsdc(w)).rejects.toThrow(/needs 0.50 USDC from it/)
    expect(w.signTransactions).not.toHaveBeenCalled()
  })

  it('tops up with one coin in the same transaction as the payment', async () => {
    const buildSwap = vi.fn(async (q: JupBuildQuery) => build(q))
    const w = world({ buildSwap, paySimulation: OK, usdcBalance: '175000' })
    const result = await payUsdc(w, { topUp })
    expect(buildSwap.mock.calls.map(([q]) => q.inputMint)).toEqual([MOCK_MINTS.BONK])
    expect(w.payloads).toHaveLength(1)
    expect(transfersIn(w.payloads[0]).map((t) => t.amount)).toEqual([TOTAL])
    expect(result.status).toBe('confirmed')
    // The USDC change on-chain also counts the USDC used, so the quote's estimate is reported instead.
    expect(result).toMatchObject({ actualChangeUsdc: null, changeIsEstimated: true })
  })

  it('refuses a top-up whose transaction would not go through as a whole', async () => {
    // A top-up has its USDC already, so even a shortfall at the transfer stops it before signing.
    const w = world({ paySimulation: shortAt(TRANSFER_INDEX), usdcBalance: '175000' })
    await expect(payUsdc(w, { topUp })).rejects.toThrow(/swap and payment simulation/)
    expect(w.signTransactions).not.toHaveBeenCalled()
  })

  it('refuses a top-up whose swap does not cover the rest', async () => {
    const w = world({
      buildSwap: async (q) => build(q, { otherAmountThreshold: (SHARES[1] - 1n).toString() }),
      paySimulation: OK,
      usdcBalance: '175000',
    })
    await expect(payUsdc(w, { topUp })).rejects.toThrow(/below required output/)
    expect(w.signTransactions).not.toHaveBeenCalled()
  })

  it('reports unknown, not failed, when the payment may have been sent', async () => {
    let height = BLOCK_HEIGHT - 50
    const w = world({
      blockHeight: () => height,
      paySimulation: OK,
      send: () => ((height = BLOCK_HEIGHT + 1), 'something-else'),
      status: () => null,
      usdcBalance: '600000',
    })
    const result = await payUsdc(w)
    expect(result).toMatchObject({ signature: w.signatures[0], status: 'unknown' })
    expect(result.solscanUrl).toContain(w.signatures[0])
  })

  it('refuses a locked coin or USDC as the top-up coin', async () => {
    const w = world({ paySimulation: OK, usdcBalance: '600000' })
    for (const mint of [MOCK_MINTS.SKR, USDC_MAINNET_MINT]) {
      await expect(payUsdc(w, { topUp: { ...topUp, mint } })).rejects.toThrow(/locked or already USDC/)
    }
    expect(w.signTransactions).not.toHaveBeenCalled()
  })

  it('rejects a share that is the whole payment or nothing', async () => {
    const w = world({ paySimulation: OK, usdcBalance: '600000' })
    await expect(payUsdc(w, { topUp: { ...topUp, shareBaseUnits: TOTAL } })).rejects.toThrow(/below the payment/)
    await expect(payUsdc(w, { topUp: { ...topUp, shareBaseUnits: 0n } })).rejects.toThrow(/above 0/)
  })
})
