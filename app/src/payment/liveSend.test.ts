import {
  type Address,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase64Decoder,
  getTransactionDecoder,
  getTransactionEncoder,
  signBytes,
} from '@solana/kit'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyApiError, ProxyClient } from '@/src/api'
import { JupBuildQuery, JupBuildResponse } from '@/src/api/contract'
import {
  assertWithinLiveUsdcCap,
  clearLastSubmittedLiveTx,
  executeConfirmPayment,
  extractActualBalanceDeltasFromTransaction,
  getLastSubmittedLiveTx,
  getSolscanTxUrl,
  resolveMaxLiveUsdcCap,
  sendAndConfirm,
  UNKNOWN_PAYMENT_STATUS_MESSAGE,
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

beforeEach(() => {
  clearLastSubmittedLiveTx()
  noDelay.mockClear()
})

async function signWireTransaction(wireBytes: Uint8Array): Promise<{ signedBytes: Uint8Array; signature: string }> {
  const decoded = transactionDecoder.decode(wireBytes)
  const signatureBytes = await signBytes(throwawayKeyPair.privateKey, decoded.messageBytes)
  const signedBytes = new Uint8Array(
    transactionEncoder.encode({
      ...decoded,
      signatures: {
        ...decoded.signatures,
        [throwawayPayer]: signatureBytes,
      },
    }),
  )
  return {
    signature: base58Decoder.decode(signatureBytes),
    signedBytes,
  }
}

function makeJupBuildForQuery(query: JupBuildQuery, overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 23) % 256),
      lastValidBlockHeight: 350_000_100,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [{ accounts: [], data: 'A3gRAAAAAAAA', programId: COMPUTE_BUDGET_PROGRAM }],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: '1010000',
    otherInstructions: [],
    outAmount: '1020000',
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

function makeClient(
  rpcImpl: (method: string, params?: unknown) => Promise<unknown>,
  buildSwapImpl?: ProxyClient['buildSwap'],
): ProxyClient {
  const base = createProxyClient({ useMocks: true })
  return {
    ...base,
    buildSwap: buildSwapImpl ?? (async (query) => makeJupBuildForQuery(query)),
    rpc: rpcImpl as ProxyClient['rpc'],
  }
}

describe('live USDC cap (EXPO_PUBLIC_MAX_LIVE_USDC)', () => {
  it('defaults to 1.00 USDC when unset and allows amounts equal to or below the cap', () => {
    expect(resolveMaxLiveUsdcCap(undefined)).toEqual({ capBaseUnits: 1_000_000n, capUsdc: '1.00' })
    expect(assertWithinLiveUsdcCap(1_000_000n, '1.00').capBaseUnits).toBe(1_000_000n)
    expect(assertWithinLiveUsdcCap(100_000n, '1.00').capBaseUnits).toBe(1_000_000n)
  })

  it('rejects live amounts above the cap and rejects invalid cap values', () => {
    expect(() => assertWithinLiveUsdcCap(1_000_001n, '1.00')).toThrow(/exceeds the live safety cap/)

    for (const badCap of ['', '   ', 'abc', '0', '-1', '1e2', '1.0000001']) {
      expect(() => resolveMaxLiveUsdcCap(badCap)).toThrow(/Invalid EXPO_PUBLIC_MAX_LIVE_USDC cap/)
    }
  })

  it('live mode rejects invalid cap or amount above cap BEFORE opening the wallet; simulate mode ignores cap', async () => {
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => [
      (await signWireTransaction(payloads[0])).signedBytes,
    ])
    const rpcSpy = vi.fn(async <T = unknown>() => ({ context: { slot: 1 }, value: { err: null, logs: [] } }) as T)

    // Live mode with invalid cap -> never opens wallet
    await expect(
      executeConfirmPayment({
        client: makeClient(rpcSpy),
        delayFn: noDelay,
        maxLiveUsdc: 'not-a-number',
        request: { amount: '0.10', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: false,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/Invalid EXPO_PUBLIC_MAX_LIVE_USDC cap/)
    expect(signTransactions).not.toHaveBeenCalled()

    // Simulate mode ignores cap (even 50.00 USDC with invalid cap succeeds)
    const simClient = makeClient(rpcSpy, async (query) =>
      makeJupBuildForQuery(query, {
        otherAmountThreshold: '50100000',
        outAmount: '50200000',
      }),
    )
    const simResult = await executeConfirmPayment({
      client: simClient,
      delayFn: noDelay,
      maxLiveUsdc: 'not-a-number',
      request: { amount: '50.00', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: true,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })
    expect(simResult.simulated).toBe(true)
    expect(simResult.status).toBe('confirmed')
    expect(signTransactions).toHaveBeenCalledTimes(1)
  })
})

describe('live sendAndConfirm and executeConfirmPayment', () => {
  it('completes live payment at cap (= 1.00 USDC), verifies signature, resends identical bytes, and computes actual balance deltas', async () => {
    let expectedSig = ''
    let expectedSignedBase64 = ''
    const sentPayloads: string[] = []
    let statusPolls = 0

    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      const { signature, signedBytes } = await signWireTransaction(payloads[0])
      expectedSig = signature
      expectedSignedBase64 = base64Decoder.decode(signedBytes)
      return [signedBytes]
    })

    const rpc = vi.fn(async <T = unknown>(method: string, params?: unknown) => {
      if (method === 'simulateTransaction') {
        return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      }
      if (method === 'sendTransaction') {
        const [b64, opts] = params as [string, Record<string, unknown>]
        expect(opts).toEqual({
          encoding: 'base64',
          maxRetries: 0,
          preflightCommitment: 'confirmed',
          skipPreflight: false,
        })
        sentPayloads.push(b64)
        return expectedSig as T
      }
      if (method === 'getSignatureStatuses') {
        statusPolls += 1
        if (statusPolls === 1) {
          return { context: { slot: 10 }, value: [null] } as T
        }
        return { context: { slot: 11 }, value: [{ confirmationStatus: 'confirmed', err: null }] } as T
      }
      if (method === 'getBlockHeight') {
        return 350_000_050 as T
      }
      if (method === 'getTransaction') {
        expect(params).toEqual([
          expectedSig,
          { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
        ])
        return {
          meta: {
            postTokenBalances: [
              { mint: USDC_MAINNET_MINT, owner: throwawayPayer, uiTokenAmount: { amount: '10002500', decimals: 6 } },
              { mint: MOCK_MINTS.WIF, owner: throwawayPayer, uiTokenAmount: { amount: '583670', decimals: 6 } },
            ],
            preTokenBalances: [
              { mint: USDC_MAINNET_MINT, owner: throwawayPayer, uiTokenAmount: { amount: '10000000', decimals: 6 } },
              { mint: MOCK_MINTS.WIF, owner: throwawayPayer, uiTokenAmount: { amount: '1000000', decimals: 6 } },
            ],
          },
        } as T
      }
      throw new Error(`Unexpected RPC method: ${method}`)
    })

    const result = await executeConfirmPayment({
      client: makeClient(rpc),
      delayFn: noDelay,
      maxLiveUsdc: '1.00',
      pollIntervalMs: 2_000,
      request: { amount: '1.00', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: false,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(signTransactions).toHaveBeenCalledTimes(1)
    expect(sentPayloads).toHaveLength(2)
    expect(sentPayloads[0]).toBe(expectedSignedBase64)
    expect(sentPayloads[1]).toBe(expectedSignedBase64)

    expect(result.simulated).toBe(false)
    expect(result.status).toBe('confirmed')
    expect(result.signature).toBe(expectedSig)
    expect(result.solscanUrl).toBe(getSolscanTxUrl(expectedSig))
    expect(result.actualChangeBaseUnits).toBe('2500')
    expect(result.actualChangeUsdc).toBe('0.0025')
    expect(result.changeIsEstimated).toBe(false)
    expect(result.actualInputSpentBaseUnits).toBe('416330')
    expect(result.actualInputSpentUi).toBe('0.41633')
    expect(result.inputSpentIsEstimated).toBe(false)
    expect(getLastSubmittedLiveTx()?.signature).toBe(expectedSig)
  })

  it('tracks its own signature when RPC sendTransaction answers with a different one, never calling it failed', async () => {
    const expected = 'ExpectedSig111111111111111111111111111111111111111111111111111111111111111'
    const send = (landed: boolean) => {
      const asked: string[] = []
      const rpc = vi.fn(async <T = unknown>(method: string, params?: unknown) => {
        if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
        if (method === 'sendTransaction') {
          return 'WrongSignature11111111111111111111111111111111111111111111111111111111111111' as T
        }
        if (method === 'getSignatureStatuses') {
          asked.push(...((params as [string[]])[0] ?? []))
          return { value: [landed ? { confirmationStatus: 'confirmed', err: null } : null] } as T
        }
        if (method === 'getTransaction') return null as T
        throw new Error(`Unexpected method ${method}`)
      })
      let now = 0
      return {
        asked,
        result: sendAndConfirm({
          client: makeClient(rpc),
          confirmTimeoutMs: 10_000,
          delayFn: noDelay,
          expectedSignature: expected,
          nowFn: () => (now += 3_000),
          payer: 'Payer1111111111111111111111111111111111111111',
          signedTransactionBase64: 'AAAA',
          simulateOnly: false,
        }),
      }
    }

    // It did land: the payment is confirmed, under our signature.
    const landed = send(true)
    expect(await landed.result).toMatchObject({ signature: expected, status: 'confirmed' })
    expect(new Set(landed.asked)).toEqual(new Set([expected]))

    // It never shows up: unknown, so the screen sends the user to Solscan instead of offering a retry.
    expect(await send(false).result).toMatchObject({ signature: expected, status: 'unknown' })
  })

  it('returns status failed with chain error reason when getSignatureStatuses reports err', async () => {
    const sig = 'ConfirmedFailSig11111111111111111111111111111111111111111111111111111111111'
    const rpc = vi.fn(async <T = unknown>(method: string) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      if (method === 'sendTransaction') return sig as T
      if (method === 'getSignatureStatuses') {
        return {
          context: { slot: 10 },
          value: [{ confirmationStatus: 'confirmed', err: { InstructionError: [4, { Custom: 6001 }] } }],
        } as T
      }
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await sendAndConfirm({
      client: makeClient(rpc),
      delayFn: noDelay,
      expectedSignature: sig,
      signedTransactionBase64: 'AAAA',
      simulateOnly: false,
    })

    expect(result.status).toBe('failed')
    expect(result.signature).toBe(sig)
    expect(result.solscanUrl).toBe(getSolscanTxUrl(sig))
    expect(result.errorMessage).toMatch(/InstructionError/)
  })

  it('performs one final status check on blockhash expiry before declaring unknown (and catches late confirmation)', async () => {
    const sig = 'ExpirySig11111111111111111111111111111111111111111111111111111111111111111'

    // Case A: Still unknown on final check -> status 'unknown' with Solscan link & no extra resend
    let statusCallsA = 0
    let sendCallsA = 0
    const rpcUnknown = vi.fn(async <T = unknown>(method: string) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      if (method === 'sendTransaction') {
        sendCallsA += 1
        return sig as T
      }
      if (method === 'getSignatureStatuses') {
        statusCallsA += 1
        return { context: { slot: 10 }, value: [null] } as T
      }
      if (method === 'getBlockHeight') return 350_000_200 as T // > lastValidBlockHeight
      throw new Error(`Unexpected method ${method}`)
    })

    const unknownRes = await sendAndConfirm({
      client: makeClient(rpcUnknown),
      delayFn: noDelay,
      expectedSignature: sig,
      lastValidBlockHeight: 350_000_100n,
      signedTransactionBase64: 'AAAA',
      simulateOnly: false,
    })
    expect(unknownRes.status).toBe('unknown')
    expect(unknownRes.errorMessage).toBe(UNKNOWN_PAYMENT_STATUS_MESSAGE)
    expect(unknownRes.solscanUrl).toBe(getSolscanTxUrl(sig))
    expect(statusCallsA).toBe(2) // initial check + mandatory final check after expiry
    expect(sendCallsA).toBe(1) // never resent after blockhash expired

    // Case B: Landed right as blockhash expired -> final status check sees confirmed!
    let statusCallsB = 0
    const rpcLateConfirm = vi.fn(async <T = unknown>(method: string) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      if (method === 'sendTransaction') return sig as T
      if (method === 'getSignatureStatuses') {
        statusCallsB += 1
        if (statusCallsB === 1) return { context: { slot: 10 }, value: [null] } as T
        return { context: { slot: 11 }, value: [{ confirmationStatus: 'finalized', err: null }] } as T
      }
      if (method === 'getBlockHeight') return 350_000_200 as T
      if (method === 'getTransaction') return null as T
      throw new Error(`Unexpected method ${method}`)
    })

    const confirmedRes = await sendAndConfirm({
      client: makeClient(rpcLateConfirm),
      delayFn: noDelay,
      expectedSignature: sig,
      lastValidBlockHeight: 350_000_100n,
      signedTransactionBase64: 'AAAA',
      simulateOnly: false,
    })
    expect(confirmedRes.status).toBe('confirmed')
    expect(statusCallsB).toBe(2)
  })

  it('returns unknown status after ~90s overall timeout with a final status check', async () => {
    const sig = 'TimeoutSig1111111111111111111111111111111111111111111111111111111111111111'
    let now = 1_000_000
    let statusCalls = 0

    const rpc = vi.fn(async <T = unknown>(method: string) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      if (method === 'sendTransaction') return sig as T
      if (method === 'getSignatureStatuses') {
        statusCalls += 1
        return { context: { slot: 10 }, value: [null] } as T
      }
      if (method === 'getBlockHeight') return 350_000_010 as T
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await sendAndConfirm({
      client: makeClient(rpc),
      confirmTimeoutMs: 90_000,
      delayFn: async (ms) => {
        now += ms
      },
      expectedSignature: sig,
      lastValidBlockHeight: 350_000_999n,
      nowFn: () => now,
      pollIntervalMs: 30_000,
      signedTransactionBase64: 'AAAA',
      simulateOnly: false,
    })

    expect(result.status).toBe('unknown')
    expect(result.errorMessage).toBe(UNKNOWN_PAYMENT_STATUS_MESSAGE)
    expect(result.solscanUrl).toBe(getSolscanTxUrl(sig))
    expect(statusCalls).toBeGreaterThanOrEqual(4)
  })

  it('keeps polling on network errors after sendTransaction and never reports failure unless chain says so', async () => {
    const sig = 'NetworkFlakeSig11111111111111111111111111111111111111111111111111111111111'
    let statusAttempts = 0
    let sendAttempts = 0

    const rpc = vi.fn(async <T = unknown>(method: string) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      if (method === 'sendTransaction') {
        sendAttempts += 1
        if (sendAttempts === 1) return sig as T
        throw new ProxyApiError(0, 'NETWORK_ERROR', 'Network dropped during resend')
      }
      if (method === 'getSignatureStatuses') {
        statusAttempts += 1
        if (statusAttempts <= 2) {
          throw new ProxyApiError(0, 'NETWORK_ERROR', 'Temporary disconnect')
        }
        return { context: { slot: 15 }, value: [{ confirmationStatus: 'confirmed', err: null }] } as T
      }
      if (method === 'getBlockHeight') {
        throw new ProxyApiError(504, 'UPSTREAM_TIMEOUT', 'Block height timeout')
      }
      if (method === 'getTransaction') {
        throw new ProxyApiError(0, 'NETWORK_ERROR', 'getTransaction offline')
      }
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await sendAndConfirm({
      client: makeClient(rpc),
      delayFn: noDelay,
      estimatedChangeBaseUnits: '2500',
      estimatedInputAmountBaseUnits: '41633',
      expectedSignature: sig,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      lastValidBlockHeight: 350_000_100n,
      payer: throwawayPayer,
      signedTransactionBase64: 'AAAA',
      simulateOnly: false,
    })

    expect(result.status).toBe('confirmed')
    expect(statusAttempts).toBe(3)
    expect(result.changeIsEstimated).toBe(true)
    expect(result.estimatedChangeUsdc).toBe('0.0025')
    expect(result.inputSpentIsEstimated).toBe(true)
    expect(result.estimatedInputSpentUi).toBe('0.041633')
  })

  it('stops resending when shouldStopResending becomes true while preserving signature and Solscan link', async () => {
    const sig = 'UnmountSig1111111111111111111111111111111111111111111111111111111111111111'
    let unmounted = false
    let sendCalls = 0
    const onSubmitted = vi.fn()

    const rpc = vi.fn(async <T = unknown>(method: string) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } } as T
      if (method === 'sendTransaction') {
        sendCalls += 1
        return sig as T
      }
      if (method === 'getSignatureStatuses') {
        unmounted = true
        return { context: { slot: 10 }, value: [null] } as T
      }
      if (method === 'getBlockHeight') return 350_000_010 as T
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await sendAndConfirm({
      client: makeClient(rpc),
      delayFn: noDelay,
      expectedSignature: sig,
      lastValidBlockHeight: 350_000_999n,
      onSubmitted,
      shouldStopResending: () => unmounted,
      signedTransactionBase64: 'AAAA',
      simulateOnly: false,
    })

    expect(sendCalls).toBe(1) // no resends after unmount
    expect(onSubmitted).toHaveBeenCalledWith({ signature: sig, solscanUrl: getSolscanTxUrl(sig) })
    expect(result.status).toBe('unknown')
    expect(result.signature).toBe(sig)
    expect(result.solscanUrl).toBe(getSolscanTxUrl(sig))
  })
})

describe('extractActualBalanceDeltasFromTransaction', () => {
  it('computes normal pre/post deltas for payer USDC and input token', () => {
    const deltas = extractActualBalanceDeltasFromTransaction({
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      payer: throwawayPayer,
      transaction: {
        meta: {
          postTokenBalances: [
            { mint: USDC_MAINNET_MINT, owner: throwawayPayer, uiTokenAmount: { amount: '5003400', decimals: 6 } },
            { mint: USDC_MAINNET_MINT, owner: RECIPIENT, uiTokenAmount: { amount: '1000000', decimals: 6 } },
            { mint: MOCK_MINTS.WIF, owner: throwawayPayer, uiTokenAmount: { amount: '200000', decimals: 6 } },
          ],
          preTokenBalances: [
            { mint: USDC_MAINNET_MINT, owner: throwawayPayer, uiTokenAmount: { amount: '5000000', decimals: 6 } },
            { mint: MOCK_MINTS.WIF, owner: throwawayPayer, uiTokenAmount: { amount: '616330', decimals: 6 } },
          ],
        },
      },
    })

    expect(deltas.actualChangeBaseUnits).toBe(3400n)
    expect(deltas.actualChangeUsdc).toBe('0.0034')
    expect(deltas.actualInputSpentBaseUnits).toBe(416330n)
    expect(deltas.actualInputSpentUi).toBe('0.41633')
  })

  it('handles a newly created payer USDC ATA with no preTokenBalances entry (pre = 0) and closed input ATA (post = 0)', () => {
    const deltas = extractActualBalanceDeltasFromTransaction({
      inputDecimals: 5,
      inputMint: MOCK_MINTS.BONK,
      payer: throwawayPayer,
      transaction: {
        meta: {
          postTokenBalances: [
            // Newly created USDC ATA -> no entry in preTokenBalances
            { mint: USDC_MAINNET_MINT, owner: throwawayPayer, uiTokenAmount: { amount: '1850', decimals: 6 } },
          ],
          preTokenBalances: [
            // Closed BONK ATA -> no entry in postTokenBalances
            { mint: MOCK_MINTS.BONK, owner: throwawayPayer, uiTokenAmount: { amount: '36428571', decimals: 5 } },
          ],
        },
      },
    })

    expect(deltas.actualChangeBaseUnits).toBe(1850n)
    expect(deltas.actualChangeUsdc).toBe('0.00185')
    expect(deltas.actualInputSpentBaseUnits).toBe(36428571n)
    expect(deltas.actualInputSpentUi).toBe('364.28571')
  })

  it('returns null deltas when getTransaction response or meta is missing', () => {
    expect(
      extractActualBalanceDeltasFromTransaction({
        inputDecimals: 6,
        inputMint: MOCK_MINTS.WIF,
        payer: throwawayPayer,
        transaction: null,
      }),
    ).toEqual({
      actualChangeBaseUnits: null,
      actualChangeUsdc: null,
      actualInputSpentBaseUnits: null,
      actualInputSpentUi: null,
    })
  })
})
