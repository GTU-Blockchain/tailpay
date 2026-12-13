import {
  address,
  type Address,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase64Decoder,
  getTransactionDecoder,
  getTransactionEncoder,
  signBytes,
} from '@solana/kit'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyClient } from '@/src/api'
import { JupBuildQuery, JupBuildResponse } from '@/src/api/contract'
import { NATIVE_SOL_MINT, setSkrSpendable, SKR_MINT, WSOL_MINT } from '@/src/engine/constants'
import {
  assertIdenticalTransactionMessageBytes,
  buildAtomicPayTx,
  ConfirmPaymentStage,
  executeConfirmPayment,
  PaymentFlowAbortedError,
  resolveSelectedTokenMetadata,
  resolveUsdcPaymentRequest,
  verifyCompiledAtomicPayTx,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { REQUIRED_WALLET_CHAIN } from '@/src/wallet'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const transactionDecoder = getTransactionDecoder()
const transactionEncoder = getTransactionEncoder()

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

async function signWireTransaction(
  wireBytes: Uint8Array,
  keyPair: CryptoKeyPair,
  signerAddress: Address,
): Promise<Uint8Array> {
  const decoded = transactionDecoder.decode(wireBytes)
  const signature = await signBytes(keyPair.privateKey, decoded.messageBytes)
  const signed = {
    ...decoded,
    signatures: {
      ...decoded.signatures,
      [signerAddress]: signature,
    },
  }
  return new Uint8Array(transactionEncoder.encode(signed))
}

function makeJupBuildForQuery(query: JupBuildQuery, overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 17) % 256),
      lastValidBlockHeight: 350_000_000,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [
      {
        accounts: [],
        data: 'A3gRAAAAAAAA',
        programId: COMPUTE_BUDGET_PROGRAM,
      },
    ],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: '101000',
    otherInstructions: [],
    outAmount: '102000',
    outputMint: query.outputMint,
    priceImpactPct: '0.001',
    routePlan: [],
    setupInstructions: [],
    slippageBps: Number(query.slippageBps ?? '100'),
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

function makeClient(options?: { buildSwap?: ProxyClient['buildSwap']; rpc?: ProxyClient['rpc'] }): ProxyClient {
  const base = createProxyClient({ useMocks: true })
  return {
    ...base,
    buildSwap: options?.buildSwap ?? (async (query) => makeJupBuildForQuery(query)),
    rpc:
      options?.rpc ??
      (async <T = unknown>(method: Parameters<ProxyClient['rpc']>[0], params?: Parameters<ProxyClient['rpc']>[1]) =>
        base.rpc<T>(method, params)),
  }
}

describe('resolveUsdcPaymentRequest', () => {
  it('rejects Solana Pay requests with an amount and no splToken (native SOL)', () => {
    expect(() =>
      resolveUsdcPaymentRequest({
        amount: '0.5',
        recipient: RECIPIENT,
        references: [],
      }),
    ).toThrow(/Native SOL payment requests.*not supported/i)
  })

  it('rejects non-USDC splToken requests with or without an amount', () => {
    expect(() =>
      resolveUsdcPaymentRequest({
        amount: '1.00',
        recipient: RECIPIENT,
        references: [],
        splToken: MOCK_MINTS.WIF,
      }),
    ).toThrow(/Only mainnet USDC payments are supported/)

    expect(() =>
      resolveUsdcPaymentRequest({
        recipient: RECIPIENT,
        references: [],
        splToken: MOCK_MINTS.BONK,
      }),
    ).toThrow(/Only mainnet USDC payments are supported/)
  })

  it('allows a bare address request with no amount and resolves to default 0.10 USDC', () => {
    const resolved = resolveUsdcPaymentRequest({
      recipient: RECIPIENT,
      references: [],
    })
    expect(resolved.isDefaultAmount).toBe(true)
    expect(resolved.amountUsdc).toBe('0.10')
    expect(resolved.amountDisplay).toBe('0.10 USDC (default)')
    expect(resolved.transferAmountBaseUnits).toBe(100_000n)
    expect(resolved.outputMint).toBe(USDC_MAINNET_MINT)
  })

  it('parses USDC request amounts with exact BigInt decimal parsing (no floating point)', () => {
    const resolved = resolveUsdcPaymentRequest({
      amount: '1000000000000.000001',
      recipient: RECIPIENT,
      references: [testAddress(77)],
      splToken: USDC_MAINNET_MINT,
    })
    expect(resolved.isDefaultAmount).toBe(false)
    expect(resolved.amountDisplay).toBe('1000000000000.000001 USDC')
    expect(resolved.transferAmountBaseUnits).toBe(1_000_000_000_000_000_001n)
  })
})

describe('resolveSelectedTokenMetadata', () => {
  it('rejects live mode when real decimals/priceUsd are not supplied yet', () => {
    expect(() => resolveSelectedTokenMetadata(MOCK_MINTS.WIF, { useMocks: false })).toThrow(
      /Token data not available yet/,
    )
  })

  it('rejects missing decimals or price instead of falling back to 6 or 1', () => {
    const unknownMint = testAddress(888)
    expect(() => resolveSelectedTokenMetadata(unknownMint, { useMocks: true })).toThrow(
      /Missing or invalid token decimals/,
    )
    expect(() =>
      resolveSelectedTokenMetadata(MOCK_MINTS.WIF, {
        liveMetadata: { decimals: 6, priceUsd: null },
      }),
    ).toThrow(/Missing or invalid USD price/)
    expect(() =>
      resolveSelectedTokenMetadata(MOCK_MINTS.WIF, {
        liveMetadata: { decimals: undefined, priceUsd: 2.45 },
      }),
    ).toThrow(/Missing or invalid token decimals/)
  })

  it('resolves mock token metadata when mock mode is enabled', () => {
    expect(resolveSelectedTokenMetadata(MOCK_MINTS.WIF, { useMocks: true })).toEqual({
      decimals: 6,
      priceUsd: 2.45,
    })
  })
})

describe('executeConfirmPayment', () => {
  it('completes the full simulate-only happy path with one signature request, sigVerify false->true, and no sendTransaction', async () => {
    const ref1 = testAddress(41)
    const ref2 = testAddress(42)
    const stages: ConfirmPaymentStage[] = []
    const rpcCalls: { method: string; params: unknown }[] = []

    const client = makeClient({
      rpc: async <T = unknown>(method: string, params?: unknown) => {
        rpcCalls.push({ method, params })
        return {
          context: { slot: 300_000_000 },
          value: { err: null, logs: ['Program success'], unitsConsumed: 120_000 },
        } as T
      },
    })

    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => [
      await signWireTransaction(payloads[0], throwawayKeyPair, throwawayPayer),
    ])

    const result = await executeConfirmPayment({
      client,
      delayFn: noDelay,
      onProgress: (stage) => stages.push(stage),
      request: {
        amount: '0.10',
        recipient: RECIPIENT,
        references: [ref1, ref2],
        splToken: USDC_MAINNET_MINT,
      },
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: true,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway Wallet' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(result.simulated).toBe(true)
    expect(result.signature).toBeNull()
    expect(result.estimatedChangeUsdc).toBe('0.0020')
    expect(stages).toEqual(['quoting', 'checking', 'signing', 'simulating'])
    expect(signTransactions).toHaveBeenCalledTimes(1)
    expect(signTransactions.mock.calls[0][0]).toHaveLength(1)

    expect(rpcCalls).toHaveLength(2)
    expect(rpcCalls[0].method).toBe('simulateTransaction')
    expect(rpcCalls[0].params).toEqual([
      expect.any(String),
      { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
    ])
    expect(rpcCalls[1].method).toBe('simulateTransaction')
    expect(rpcCalls[1].params).toEqual([
      expect.any(String),
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    expect(rpcCalls.some((c) => c.method === 'sendTransaction')).toBe(false)
  })

  it('rejects disconnected wallet and non-mainnet chain before opening the wallet', async () => {
    const signTransactions = vi.fn()
    const client = makeClient()
    const validRequest = { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT }

    await expect(
      executeConfirmPayment({
        client,
        delayFn: noDelay,
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: { account: undefined, chain: REQUIRED_WALLET_CHAIN, signTransactions },
      }),
    ).rejects.toThrow(/Connect a Solana wallet/)

    await expect(
      executeConfirmPayment({
        client,
        delayFn: noDelay,
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Devnet Wallet' },
          chain: 'solana:devnet',
          signTransactions,
        },
      }),
    ).rejects.toThrow(/solana:mainnet/)

    expect(signTransactions).not.toHaveBeenCalled()
  })

  it('rejects live mode above the USDC cap BEFORE requesting a wallet signature or calling RPC', async () => {
    const signTransactions = vi.fn()
    const rpcSpy = vi.fn()
    const buildSwapSpy = vi.fn()

    await expect(
      executeConfirmPayment({
        client: makeClient({ buildSwap: buildSwapSpy, rpc: rpcSpy }),
        delayFn: noDelay,
        maxLiveUsdc: '1.00',
        request: { amount: '1.01', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: false,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/exceeds the live safety cap/)

    expect(signTransactions).not.toHaveBeenCalled()
    expect(rpcSpy).not.toHaveBeenCalled()
    expect(buildSwapSpy).not.toHaveBeenCalled()
  })

  it('does not request a signature when pre-sign unsigned simulation fails (value.err or JSON-RPC error)', async () => {
    const signTransactions = vi.fn()

    const valueErrClient = makeClient({
      rpc: async <T = unknown>() =>
        ({
          context: { slot: 1 },
          value: { err: { InstructionError: [3, 'InsufficientFunds'] }, logs: ['Program failed: insufficient funds'] },
        }) as T,
    })

    await expect(
      executeConfirmPayment({
        client: valueErrClient,
        delayFn: noDelay,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/Pre-sign simulation failed:.*InsufficientFunds/)

    const rpcErrClient = makeClient({
      rpc: async () => {
        throw new Error('RPC simulateTransaction error (-32002): AccountNotFound')
      },
    })

    await expect(
      executeConfirmPayment({
        client: rpcErrClient,
        delayFn: noDelay,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/AccountNotFound/)

    expect(signTransactions).not.toHaveBeenCalled()
  })

  it('throws on failed post-sign simulation instead of succeeding', async () => {
    let simCall = 0
    const client = makeClient({
      rpc: async <T = unknown>() => {
        simCall += 1
        if (simCall === 1) {
          return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
        }
        return {
          context: { slot: 2 },
          value: { err: 'SignatureFailure', logs: ['Program failed: bad sig'] },
        } as T
      },
    })

    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => [
      await signWireTransaction(payloads[0], throwawayKeyPair, throwawayPayer),
    ])

    await expect(
      executeConfirmPayment({
        client,
        delayFn: noDelay,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/Signed transaction simulation failed:.*SignatureFailure/)
  })

  it('rejects altered message bytes returned by the wallet and never simulates the tampered tx', async () => {
    const rpcSpy = vi.fn(async () => ({ context: { slot: 1 }, value: { err: null, logs: [] } }))
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      const decoded = transactionDecoder.decode(payloads[0])
      const tamperedMessage = new Uint8Array(decoded.messageBytes)
      tamperedMessage[tamperedMessage.length - 1] ^= 0xff
      const sig = await signBytes(throwawayKeyPair.privateKey, tamperedMessage)
      return [
        new Uint8Array(
          transactionEncoder.encode({
            messageBytes: tamperedMessage as unknown as typeof decoded.messageBytes,
            signatures: { [throwawayPayer]: sig },
          }),
        ),
      ]
    })

    await expect(
      executeConfirmPayment({
        client: makeClient({ rpc: (async () => rpcSpy()) as ProxyClient['rpc'] }),
        delayFn: noDelay,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/Wallet modified the transaction message/)

    // Only pre-sign simulation ran; post-sign simulation was never called.
    expect(rpcSpy).toHaveBeenCalledTimes(1)
  })

  it('rejects bad Ed25519 signature, missing signature, and wrong signed payload count from wallet', async () => {
    const otherKeyPair = await generateKeyPair()
    const request = { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT }

    // 1. Signed with wrong private key (invalid Ed25519 signature for payer)
    const wrongSigSign = vi.fn(async (payloads: Uint8Array[]) => [
      await signWireTransaction(payloads[0], otherKeyPair, throwawayPayer),
    ])
    await expect(
      executeConfirmPayment({
        client: makeClient(),
        delayFn: noDelay,
        request,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: wrongSigSign,
        },
      }),
    ).rejects.toThrow(/invalid Ed25519 signature/)

    // 2. Missing signature (unsigned payload echoed back)
    const unsignedEcho = vi.fn(async (payloads: Uint8Array[]) => [payloads[0]])
    await expect(
      executeConfirmPayment({
        client: makeClient(),
        delayFn: noDelay,
        request,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: unsignedEcho,
        },
      }),
    ).rejects.toThrow(/without a valid payer signature/)

    // 3. Wrong count returned (2 transactions)
    const twoReturned = vi.fn(async (payloads: Uint8Array[]) => {
      const signed = await signWireTransaction(payloads[0], throwawayKeyPair, throwawayPayer)
      return [signed, signed]
    })
    await expect(
      executeConfirmPayment({
        client: makeClient(),
        delayFn: noDelay,
        request,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: twoReturned,
        },
      }),
    ).rejects.toThrow(/exactly 1 signed transaction/)
  })

  it('formats user wallet rejection cleanly so the user can retry', async () => {
    const signTransactions = vi.fn(async () => {
      const err = new Error('Local association cancelled by user')
      ;(err as Error & { code?: string }).code = 'ERROR_ASSOCIATION_CANCELLED'
      throw err
    })

    await expect(
      executeConfirmPayment({
        client: makeClient(),
        delayFn: noDelay,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/rejected or cancelled/)
  })

  it('refreshes and rebuilds when the size ladder makes a quote stale, and bounds freshness retries', async () => {
    let nowMs = 1_000_000
    const seenMaxAccounts: string[] = []
    let buildCount = 0

    // Attempt 1: maxAccounts=64 is oversized (>1232), ladder steps to 40 and takes 16s (stale > 15s).
    // Attempt 2: rebuilds directly at maxAccounts=40 within 1s -> fresh -> signs once!
    const client = makeClient({
      buildSwap: async (query) => {
        buildCount += 1
        const maxAcc = query.maxAccounts ?? '64'
        seenMaxAccounts.push(maxAcc)
        if (maxAcc === '64') {
          return makeJupBuildForQuery(query, {
            swapInstruction: {
              accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
              data: base64Decoder.decode(new Uint8Array(1100).fill(0xab)),
              programId: JUPITER_PROGRAM,
            },
          })
        }
        return makeJupBuildForQuery(query)
      },
      rpc: async <T = unknown>() => {
        if (buildCount === 2) {
          // Simulate slow pre-sign / ladder elapsed time on first attempt only
          nowMs += 20_000
        }
        return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      },
    })

    const delaySpy = vi.fn(async () => {
      nowMs += 1_100
    })
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => [
      await signWireTransaction(payloads[0], throwawayKeyPair, throwawayPayer),
    ])

    const result = await executeConfirmPayment({
      client,
      delayFn: delaySpy,
      maxFreshnessAttempts: 3,
      maxQuoteAgeMs: 15_000,
      nowFn: () => nowMs,
      request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: true,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(result.simulated).toBe(true)
    expect(seenMaxAccounts).toEqual(['64', '40', '40'])
    expect(signTransactions).toHaveBeenCalledTimes(1)

    // Now test bounded exhaustion when every pre-sign check pushes the quote past maxQuoteAgeMs.
    let staleClock = 2_000_000
    const signNeverCalled = vi.fn()
    const alwaysStaleClient = makeClient({
      rpc: async <T = unknown>() => {
        staleClock += 20_000
        return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      },
    })

    await expect(
      executeConfirmPayment({
        client: alwaysStaleClient,
        delayFn: noDelay,
        maxFreshnessAttempts: 2,
        maxQuoteAgeMs: 15_000,
        nowFn: () => staleClock,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: signNeverCalled,
        },
      }),
    ).rejects.toThrow(/Quote expired before wallet signing after 2 attempts/)

    expect(signNeverCalled).not.toHaveBeenCalled()
  })

  it('does not open the wallet if the flow is abandoned or the account changes mid-flow', async () => {
    // 1. Abandoned mid-quote
    let aborted = false
    const signAborted = vi.fn()
    const abortingClient = makeClient({
      buildSwap: async (query) => {
        aborted = true
        return makeJupBuildForQuery(query)
      },
    })

    await expect(
      executeConfirmPayment({
        client: abortingClient,
        delayFn: noDelay,
        isAborted: () => aborted,
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: signAborted,
        },
      }),
    ).rejects.toBeInstanceOf(PaymentFlowAbortedError)

    expect(signAborted).not.toHaveBeenCalled()

    // 2. Account changes mid-flow
    let currentAccount: { address: Address; label: string } = { address: throwawayPayer, label: 'Wallet A' }
    const otherAccount: { address: Address; label: string } = { address: testAddress(555), label: 'Wallet B' }
    const signChanged = vi.fn()
    const switchingClient = makeClient({
      rpc: async <T = unknown>() => {
        currentAccount = otherAccount
        return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      },
    })

    await expect(
      executeConfirmPayment({
        client: switchingClient,
        delayFn: noDelay,
        getCurrentWallet: () => ({ account: currentAccount, chain: REQUIRED_WALLET_CHAIN }),
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Wallet A' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: signChanged,
        },
      }),
    ).rejects.toThrow(/account changed mid-flow/)

    expect(signChanged).not.toHaveBeenCalled()
  })

  it('verifies compiled tx details right before signing and isolates message-byte equality check', async () => {
    const query: JupBuildQuery = {
      amount: '50000',
      inputMint: MOCK_MINTS.WIF,
      maxAccounts: '64',
      outputMint: USDC_MAINNET_MINT,
      slippageBps: '100',
      taker: throwawayPayer,
    }
    const jupBuild = makeJupBuildForQuery(query)
    const tx = await buildAtomicPayTx({
      payer: throwawayPayer,
      quote: {
        bufferPct: 2,
        estimatedChangeBaseUnits: '2000',
        expectedOutputBaseUnits: jupBuild.outAmount,
        inputAmountBaseUnits: jupBuild.inAmount,
        inputMint: MOCK_MINTS.WIF,
        jupBuild,
        maxAccounts: 64,
        minOutputBaseUnits: jupBuild.otherAmountThreshold,
        outputMint: USDC_MAINNET_MINT,
        quotedAtMs: Date.now(),
      },
      request: { amount: '0.10', recipient: RECIPIENT, references: [testAddress(91)], splToken: USDC_MAINNET_MINT },
      transferAmountBaseUnits: 100_000n,
    })

    // Wrong expected recipient must be rejected by pre-sign decode verification
    await expect(
      verifyCompiledAtomicPayTx(tx, {
        payer: throwawayPayer,
        recipient: testAddress(999),
        references: [testAddress(91)],
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/does not match/)

    // Wrong expected amount must be rejected
    await expect(
      verifyCompiledAtomicPayTx(tx, {
        payer: throwawayPayer,
        recipient: address(RECIPIENT),
        references: [testAddress(91)],
        transferAmountBaseUnits: 100_001n,
      }),
    ).rejects.toThrow(/Transfer amount.*does not match/)

    // Isolated identical-bytes check
    expect(() => assertIdenticalTransactionMessageBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toThrow(
      /Wallet modified the transaction message/,
    )
  })

  it('rejects locked tokens (SOL, wSOL, locked SKR) before quoting or signing, and allows unlocked SKR', async () => {
    const buildSwap = vi.fn(async (query: JupBuildQuery) => makeJupBuildForQuery(query))
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) =>
      Promise.all(payloads.map((wire) => signWireTransaction(wire, throwawayKeyPair, throwawayPayer))),
    )
    const client = {
      ...createProxyClient({ useMocks: true }),
      buildSwap,
      rpc: vi.fn(async (method: string) => {
        if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } }
        throw new Error(`Unexpected RPC method: ${method}`)
      }),
    } as unknown as ProxyClient

    const base = {
      client,
      delayFn: noDelay,
      request: { amount: '0.10', recipient: RECIPIENT, references: [testAddress(92)], splToken: USDC_MAINNET_MINT },
      simulateOnly: true,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    }

    setSkrSpendable(false)
    try {
      for (const mint of [NATIVE_SOL_MINT, WSOL_MINT, SKR_MINT]) {
        await expect(executeConfirmPayment({ ...base, selectedTokenMint: mint })).rejects.toThrow(/locked/i)
      }
      expect(buildSwap).not.toHaveBeenCalled()
      expect(signTransactions).not.toHaveBeenCalled()

      // Unlocking SKR in settings permits spending SKR normally.
      setSkrSpendable(true)
      const result = await executeConfirmPayment({ ...base, selectedTokenMint: SKR_MINT })
      expect(result.status).toBe('confirmed')
      expect(result.simulated).toBe(true)
      expect(buildSwap).toHaveBeenCalled()
      expect(signTransactions).toHaveBeenCalledTimes(1)
    } finally {
      setSkrSpendable(false)
    }
  })
})
