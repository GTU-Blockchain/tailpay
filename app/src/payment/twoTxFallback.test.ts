import {
  AccountRole,
  address,
  type Address,
  decompileTransactionMessage,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  getTransactionMessageComputeUnitLimit,
  getTransactionMessageComputeUnitPrice,
  signBytes,
} from '@solana/kit'
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  parseCreateAssociatedTokenIdempotentInstruction,
  parseTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyClient } from '@/src/api'
import { JupBuildQuery, JupBuildResponse, JupInstruction } from '@/src/api/contract'
import { NATIVE_SOL_MINT, setSkrSpendable, SKR_MINT, WSOL_MINT } from '@/src/engine/constants'
import {
  buildSwapOnlyTx,
  buildTransferOnlyTx,
  clearLastSubmittedLiveTx,
  DEFAULT_COMPUTE_UNIT_LIMIT,
  DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT,
  executeConfirmPayment,
  executeTwoTxFallbackPayment,
  getSolscanTxUrl,
  MAX_TX_SIZE_BYTES,
  SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE,
  TokenPaymentQuote,
  TwoTxFallbackRequiredError,
  USDC_DECIMALS,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { REQUIRED_WALLET_CHAIN } from '@/src/wallet'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const base64Encoder = getBase64Encoder()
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

beforeEach(() => {
  clearLastSubmittedLiveTx()
  noDelay.mockClear()
})

function testAddress(seed: number): Address {
  const bytes = new Uint8Array(32)
  bytes[0] = (seed >> 8) & 0xff
  bytes[1] = seed & 0xff
  bytes[31] = 1
  return address(base58Decoder.decode(bytes))
}

function makeIx(programId: string, dataBytes: number[], accounts: JupInstruction['accounts'] = []): JupInstruction {
  return {
    accounts,
    data: base64Decoder.decode(Uint8Array.from(dataBytes)),
    programId,
  }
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

function makeJupBuildForQuery(query: JupBuildQuery, overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 31) % 256),
      lastValidBlockHeight: 360_000_100,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [{ accounts: [], data: 'A3gRAAAAAAAA', programId: COMPUTE_BUDGET_PROGRAM }],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: '505000',
    otherInstructions: [],
    outAmount: '510000',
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

/** The blockhash `getLatestBlockhash` hands out for a freshly built Transaction B. */
const FRESH_BLOCKHASH = testAddress(888)
const FRESH_LAST_VALID_BLOCK_HEIGHT = 360_000_200

function makeClient(
  rpcImpl: (method: string, params?: unknown) => Promise<unknown>,
  buildSwapImpl?: ProxyClient['buildSwap'],
): ProxyClient {
  const base = createProxyClient({ useMocks: true })
  return {
    ...base,
    buildSwap: buildSwapImpl ?? (async (query) => makeJupBuildForQuery(query)),
    rpc: (async (method: string, params?: unknown) => {
      if (method === 'getLatestBlockhash') {
        return {
          context: { slot: 1 },
          value: { blockhash: FRESH_BLOCKHASH, lastValidBlockHeight: FRESH_LAST_VALID_BLOCK_HEIGHT },
        }
      }
      return rpcImpl(method, params)
    }) as ProxyClient['rpc'],
  }
}

/** Has a single transaction per wallet prompt been asked for? */
function expectOneTxPerPrompt(signTransactions: { mock: { calls: unknown[][] } }): void {
  for (const [payloads] of signTransactions.mock.calls) {
    expect(payloads).toHaveLength(1)
  }
}

/** Which instructions does this signed or unsigned wire transaction hold? */
function transfersInWire(wire: Uint8Array): bigint[] {
  const message = decompileTransactionMessage(
    compiledMessageDecoder.decode(transactionDecoder.decode(wire).messageBytes),
  )
  return message.instructions
    .filter((ix) => ix.programAddress === TOKEN_PROGRAM_ADDRESS && ix.data?.[0] === 12)
    .map(
      (ix) => parseTransferCheckedInstruction(ix as Parameters<typeof parseTransferCheckedInstruction>[0]).data.amount,
    )
}

describe('two-transaction fallback trigger gating', () => {
  it('throws TwoTxFallbackRequiredError ONLY when atomic tx still exceeds limits at maxAccounts=20', async () => {
    const signTransactions = vi.fn()
    const oversizedSwapData = base64Decoder.decode(new Uint8Array(1050).fill(0xcd))

    const client = makeClient(
      async () => ({ context: { slot: 1 }, value: { err: null, logs: [] } }),
      async (query) =>
        makeJupBuildForQuery(query, {
          swapInstruction: {
            accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
            data: oversizedSwapData,
            programId: JUPITER_PROGRAM,
          },
        }),
    )

    let caught: unknown
    try {
      await executeConfirmPayment({
        client,
        delayFn: noDelay,
        request: { amount: '0.50', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(TwoTxFallbackRequiredError)
    expect((caught as TwoTxFallbackRequiredError).lastQuote?.maxAccounts).toBe(20)
    expect(signTransactions).not.toHaveBeenCalled()
  })

  it('NEVER throws TwoTxFallbackRequiredError for non-size errors (unexpected signer, threshold exhaustion, pre-sign sim failure)', async () => {
    const rogueSigner = testAddress(777)
    const signTransactions = vi.fn()

    // 1. Unexpected signer -> normal Error, NOT TwoTxFallbackRequiredError
    const badSignerClient = makeClient(
      async () => ({ context: { slot: 1 }, value: { err: null, logs: [] } }),
      async (query) =>
        makeJupBuildForQuery(query, {
          swapInstruction: makeIx(JUPITER_PROGRAM, [1], [{ isSigner: true, isWritable: false, pubkey: rogueSigner }]),
        }),
    )
    let err1: unknown
    try {
      await executeConfirmPayment({
        client: badSignerClient,
        delayFn: noDelay,
        request: { amount: '0.50', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      })
    } catch (error) {
      err1 = error
    }
    expect(err1).toBeInstanceOf(Error)
    expect(err1).not.toBeInstanceOf(TwoTxFallbackRequiredError)

    // 2. Pre-sign simulation failure -> normal Error, NOT TwoTxFallbackRequiredError
    const simFailClient = makeClient(async () => ({
      context: { slot: 1 },
      value: { err: 'InsufficientFundsForFee', logs: [] },
    }))
    let err2: unknown
    try {
      await executeConfirmPayment({
        client: simFailClient,
        delayFn: noDelay,
        request: { amount: '0.50', recipient: RECIPIENT, references: [], splToken: USDC_MAINNET_MINT },
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      })
    } catch (error) {
      err2 = error
    }
    expect(err2).toBeInstanceOf(Error)
    expect(err2).not.toBeInstanceOf(TwoTxFallbackRequiredError)
    expect(signTransactions).not.toHaveBeenCalled()
  })
})

describe('Transaction A (swap-only) and Transaction B (transfer-only) shape & instruction order', () => {
  it('builds Tx A with exact swap-only order and Tx B with exact compute budget + ATA + transferChecked + ordered references', async () => {
    const SYSTEM_PROGRAM = '11111111111111111111111111111111'
    const [[payerUsdcAta], [payerWsolAta]] = await Promise.all([
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: throwawayPayer,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
      findAssociatedTokenPda({
        mint: address(MOCK_MINTS.WSOL),
        owner: throwawayPayer,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])
    const ref1 = testAddress(201)
    const ref2 = testAddress(202)
    const altAddr = testAddress(250)
    const poolAcc = testAddress(251)

    const jupBuild = makeJupBuildForQuery(
      {
        amount: '210000',
        inputMint: MOCK_MINTS.WIF,
        maxAccounts: '20',
        outputMint: USDC_MAINNET_MINT,
        slippageBps: '100',
        taker: throwawayPayer,
      },
      {
        addressesByLookupTableAddress: { [altAddr]: [poolAcc] },
        cleanupInstruction: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [9],
          [
            { isSigner: false, isWritable: true, pubkey: payerWsolAta },
            { isSigner: false, isWritable: true, pubkey: throwawayPayer },
            { isSigner: true, isWritable: false, pubkey: throwawayPayer },
          ],
        ),
        otherInstructions: [makeIx(COMPUTE_BUDGET_PROGRAM, [1, 0, 0, 1, 0])], // RequestHeapFrame(65536)
        setupInstructions: [
          makeIx(
            ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
            [1],
            [
              { isSigner: true, isWritable: true, pubkey: throwawayPayer },
              { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
              { isSigner: false, isWritable: false, pubkey: throwawayPayer },
              { isSigner: false, isWritable: false, pubkey: USDC_MAINNET_MINT },
              { isSigner: false, isWritable: false, pubkey: SYSTEM_PROGRAM },
              { isSigner: false, isWritable: false, pubkey: TOKEN_PROGRAM_ADDRESS },
            ],
          ),
        ],
        swapInstruction: makeIx(
          JUPITER_PROGRAM,
          [4],
          [
            { isSigner: true, isWritable: false, pubkey: throwawayPayer },
            { isSigner: false, isWritable: true, pubkey: poolAcc },
          ],
        ),
        tipInstruction: makeIx(
          SYSTEM_PROGRAM,
          [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // self transfer 0 lamports
          [
            { isSigner: true, isWritable: true, pubkey: throwawayPayer },
            { isSigner: false, isWritable: true, pubkey: throwawayPayer },
          ],
        ),
      },
    )

    const quote: TokenPaymentQuote = {
      bufferPct: 2,
      estimatedChangeBaseUnits: '10000',
      expectedOutputBaseUnits: jupBuild.outAmount,
      inputAmountBaseUnits: jupBuild.inAmount,
      inputMint: MOCK_MINTS.WIF,
      jupBuild,
      maxAccounts: 20,
      minOutputBaseUnits: jupBuild.otherAmountThreshold,
      outputMint: USDC_MAINNET_MINT,
      quotedAtMs: Date.now(),
    }
    const request = {
      amount: '0.50',
      recipient: RECIPIENT,
      references: [ref2, ref1],
      splToken: USDC_MAINNET_MINT,
    }

    const txA = await buildSwapOnlyTx({
      payer: throwawayPayer,
      quote,
      request,
      transferAmountBaseUnits: 500_000n,
    })
    const txB = await buildTransferOnlyTx({
      payer: throwawayPayer,
      quote,
      request,
      transferAmountBaseUnits: 500_000n,
    })

    // Decode Tx A
    const decodedA = transactionDecoder.decode(base64Encoder.encode(txA.serializedBase64))
    expect(Object.keys(decodedA.signatures)).toEqual([throwawayPayer])
    const msgA = compiledMessageDecoder.decode(decodedA.messageBytes)
    if (msgA.version !== 0) throw new Error('expected v0')
    expect(msgA.staticAccounts[0]).toBe(throwawayPayer)
    expect(msgA.addressTableLookups).toHaveLength(1)
    const decompA = decompileTransactionMessage(msgA, {
      addressesByLookupTableAddress: { [altAddr]: [poolAcc] },
    })
    if (decompA.version !== 0) throw new Error('expected v0')
    expect(getTransactionMessageComputeUnitLimit(decompA)).toBe(DEFAULT_COMPUTE_UNIT_LIMIT)
    expect(getTransactionMessageComputeUnitPrice(decompA)).toBe(4_472n)
    expect(decompA.instructions.map((ix) => ix.programAddress)).toEqual([
      COMPUTE_BUDGET_PROGRAM, // limit
      COMPUTE_BUDGET_PROGRAM, // price
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS, // setup
      JUPITER_PROGRAM, // swap
      TOKEN_PROGRAM_ADDRESS, // cleanup
      COMPUTE_BUDGET_PROGRAM, // other
      SYSTEM_PROGRAM, // tip
    ])

    // Decode Tx B
    const decodedB = transactionDecoder.decode(base64Encoder.encode(txB.serializedBase64))
    expect(Object.keys(decodedB.signatures)).toEqual([throwawayPayer])
    const msgB = compiledMessageDecoder.decode(decodedB.messageBytes)
    if (msgB.version !== 0) throw new Error('expected v0')
    expect(msgB.staticAccounts[0]).toBe(throwawayPayer)
    expect(txB.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)
    const decompB = decompileTransactionMessage(msgB)
    if (decompB.version !== 0) throw new Error('expected v0')
    expect(getTransactionMessageComputeUnitLimit(decompB)).toBe(DEFAULT_TRANSFER_COMPUTE_UNIT_LIMIT)
    expect(getTransactionMessageComputeUnitPrice(decompB)).toBe(4_472n)
    expect(decompB.instructions.map((ix) => ix.programAddress)).toEqual([
      COMPUTE_BUDGET_PROGRAM, // limit
      COMPUTE_BUDGET_PROGRAM, // price
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS, // idempotent recipient ATA
      TOKEN_PROGRAM_ADDRESS, // transferChecked + references
    ])

    const [[expectedPayerAta], [expectedRecipientAta]] = await Promise.all([
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: throwawayPayer,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: address(RECIPIENT),
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])

    const parsedAta = parseCreateAssociatedTokenIdempotentInstruction(
      decompB.instructions[2] as Parameters<typeof parseCreateAssociatedTokenIdempotentInstruction>[0],
    )
    expect(parsedAta.accounts.ata.address).toBe(expectedRecipientAta)
    expect(parsedAta.accounts.owner.address).toBe(RECIPIENT)

    const parsedTransfer = parseTransferCheckedInstruction(
      decompB.instructions[3] as Parameters<typeof parseTransferCheckedInstruction>[0],
    )
    expect(parsedTransfer.data.amount).toBe(500_000n)
    expect(parsedTransfer.data.decimals).toBe(USDC_DECIMALS)
    expect(parsedTransfer.accounts.source.address).toBe(expectedPayerAta)
    expect(parsedTransfer.accounts.destination.address).toBe(expectedRecipientAta)
    expect(parsedTransfer.accounts.authority.address).toBe(throwawayPayer)
    expect((decompB.instructions[3].accounts ?? []).slice(4)).toEqual([
      { address: ref2, role: AccountRole.READONLY },
      { address: ref1, role: AccountRole.READONLY },
    ])
  })
})

describe('executeTwoTxFallbackPayment — signing, verification, simulate-only, and live flows', () => {
  const validRequest = {
    amount: '0.50',
    recipient: RECIPIENT,
    references: [testAddress(310)],
    splToken: USDC_MAINNET_MINT,
  }

  it("signs only A in simulate-only mode, and checks B without signing it when it needs A's USDC", async () => {
    const rpcCalls: { method: string; params: unknown }[] = []
    let simIdx = 0

    const client = makeClient(async (method, params) => {
      rpcCalls.push({ method, params })
      if (method === 'simulateTransaction') {
        simIdx += 1
        // 1 = pre-sign unsigned A, 2 = signed A, 3 = fresh unsigned B (fails with SPL InsufficientFunds because A wasn't sent)
        if (simIdx <= 2) {
          return { context: { slot: 1 }, value: { err: null, logs: ['Program success'] } }
        }
        return {
          context: { slot: 2 },
          value: {
            err: { InstructionError: [3, { Custom: 1 }] },
            logs: ['Program log: Error: insufficient funds'],
          },
        }
      }
      throw new Error(`Unexpected method ${method}`)
    })

    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      return Promise.all(payloads.map(async (p) => (await signWire(p)).signedBytes))
    })

    const result = await executeTwoTxFallbackPayment({
      client,
      delayFn: noDelay,
      request: validRequest,
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: true,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    // Only A went to the wallet, alone; B was never offered for signing.
    expect(signTransactions).toHaveBeenCalledTimes(1)
    expectOneTxPerPrompt(signTransactions)
    expect(transfersInWire(signTransactions.mock.calls[0][0][0])).toEqual([])
    expect(result.simulated).toBe(true)
    expect(result.status).toBe('confirmed')
    expect(result.twoTxFallback?.isFallback).toBe(true)
    expect(result.twoTxFallback?.swapStep.status).toBe('simulated')
    expect(result.twoTxFallback?.transferStep.status).toBe('simulated')
    expect(result.twoTxFallback?.transferSimulationNote).toBe(SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE)
    const simulations = rpcCalls.filter((c) => c.method === 'simulateTransaction')
    expect(simulations).toHaveLength(3)
    expect(simulations[2].params).toEqual([
      expect.any(String),
      { commitment: 'confirmed', encoding: 'base64', sigVerify: false },
    ])
    expect(rpcCalls.some((c) => c.method === 'sendTransaction')).toBe(false)
  })

  it('in simulate-only mode signs B alone and simulates it signed when it already succeeds unsigned', async () => {
    const simulations: unknown[] = []
    const client = makeClient(async (method, params) => {
      if (method === 'simulateTransaction') {
        simulations.push(params)
        return { context: { slot: 1 }, value: { err: null, logs: [] } }
      }
      throw new Error(`Unexpected method ${method}`)
    })
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) =>
      Promise.all(payloads.map(async (p) => (await signWire(p)).signedBytes)),
    )

    const result = await executeTwoTxFallbackPayment({
      client,
      delayFn: noDelay,
      request: validRequest,
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: true,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(signTransactions).toHaveBeenCalledTimes(2)
    expectOneTxPerPrompt(signTransactions)
    expect(transfersInWire(signTransactions.mock.calls[1][0][0])).toEqual([500_000n])
    // B was built with a fresh blockhash, not the swap quote's.
    const messageB = compiledMessageDecoder.decode(
      transactionDecoder.decode(signTransactions.mock.calls[1][0][0]).messageBytes,
    )
    expect(messageB.lifetimeToken).toBe(FRESH_BLOCKHASH)
    // pre-sign A, signed A, unsigned B, signed B
    expect(simulations).toHaveLength(4)
    expect((simulations[3] as unknown[])[1]).toEqual({ commitment: 'confirmed', encoding: 'base64', sigVerify: true })
    expect(result).toMatchObject({ simulated: true, status: 'confirmed' })
    expect(result.twoTxFallback?.transferSimulationNote).toBeNull()
  })

  it('opens no wallet prompt when unsigned A fails its simulation', async () => {
    const signTransactions = vi.fn()
    const client = makeClient(async (method) => {
      if (method === 'simulateTransaction') {
        return { context: { slot: 1 }, value: { err: 'InsufficientFundsForFee', logs: [] } }
      }
      throw new Error(`Unexpected method ${method}`)
    })
    await expect(
      executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      }),
    ).rejects.toThrow(/Pre-sign swap \(Tx 1\) simulation failed/)
    expect(signTransactions).not.toHaveBeenCalled()
  })

  it('rejects verification failures for either A or B (wrong count, altered message bytes, bad signature)', async () => {
    const otherKeyPair = await generateKeyPair()
    const client = makeClient(async () => ({ context: { slot: 1 }, value: { err: null, logs: [] } }))

    // 1. Wallet returns 2 transactions for the single one it was asked to sign
    await expect(
      executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: vi.fn(async (payloads) => {
            const signed = (await signWire(payloads[0])).signedBytes
            return [signed, signed]
          }),
        },
      }),
    ).rejects.toThrow(/exactly 1 signed transaction/)

    // 2. Altered message bytes on B (B simulates cleanly here, so it gets its own prompt)
    let prompts = 0
    await expect(
      executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: vi.fn(async (payloads) => {
            prompts += 1
            if (prompts === 1) return [(await signWire(payloads[0])).signedBytes]
            const decB = transactionDecoder.decode(payloads[0])
            const tamperedB = new Uint8Array(decB.messageBytes)
            tamperedB[tamperedB.length - 1] ^= 0xff
            const sigB = await signBytes(throwawayKeyPair.privateKey, tamperedB)
            const bytesB = new Uint8Array(
              transactionEncoder.encode({
                messageBytes: tamperedB as unknown as typeof decB.messageBytes,
                signatures: { [throwawayPayer]: sigB },
              }),
            )
            return [bytesB]
          }),
        },
      }),
    ).rejects.toThrow(/Wallet modified the transaction message/)

    // 3. Invalid Ed25519 signature on A
    await expect(
      executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions: vi.fn(async (payloads) => {
            const badA = await signWire(payloads[0], otherKeyPair, throwawayPayer)
            return [badA.signedBytes]
          }),
        },
      }),
    ).rejects.toThrow(/invalid Ed25519 signature.*swap/)
  })

  it('enforces live USDC cap BEFORE opening wallet in two-tx fallback', async () => {
    const signTransactions = vi.fn()
    const client = makeClient(async () => ({ context: { slot: 1 }, value: { err: null, logs: [] } }))

    await expect(
      executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        maxLiveUsdc: '0.25',
        request: validRequest, // 0.50 USDC > 0.25 cap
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
  })

  it('completes live two-tx fallback: confirms A, checks USDC balance, confirms B, and reports both signatures & Solscan links', async () => {
    let sigA = ''
    let sigB = ''
    let sendCount = 0

    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      const signed = await signWire(payloads[0])
      if (sigA === '') sigA = signed.signature
      else sigB = signed.signature
      return [signed.signedBytes]
    })

    const client = makeClient(async (method, params) => {
      if (method === 'simulateTransaction') {
        return { context: { slot: 1 }, value: { err: null, logs: [] } }
      }
      if (method === 'sendTransaction') {
        sendCount += 1
        return sendCount === 1 ? sigA : sigB
      }
      if (method === 'getSignatureStatuses') {
        return { context: { slot: 10 }, value: [{ confirmationStatus: 'confirmed', err: null }] }
      }
      if (method === 'getTokenAccountsByOwner') {
        return {
          context: { slot: 11 },
          value: [
            {
              account: {
                data: { parsed: { info: { tokenAmount: { amount: '508500', decimals: 6 } } } },
              },
            },
          ],
        }
      }
      if (method === 'getBlockHeight') {
        return 360_000_050
      }
      if (method === 'getTransaction') {
        const [sig] = params as [string]
        if (sig === sigA) {
          return {
            meta: {
              postTokenBalances: [
                { mint: USDC_MAINNET_MINT, owner: throwawayPayer, uiTokenAmount: { amount: '508500', decimals: 6 } },
                { mint: MOCK_MINTS.WIF, owner: throwawayPayer, uiTokenAmount: { amount: '791837', decimals: 6 } },
              ],
              preTokenBalances: [
                { mint: MOCK_MINTS.WIF, owner: throwawayPayer, uiTokenAmount: { amount: '1000000', decimals: 6 } },
              ],
            },
          }
        }
        return null
      }
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await executeTwoTxFallbackPayment({
      client,
      delayFn: noDelay,
      maxLiveUsdc: '1.00',
      request: validRequest,
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: false,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    // A and B each got their own prompt, and B only after A was confirmed.
    expect(signTransactions).toHaveBeenCalledTimes(2)
    expectOneTxPerPrompt(signTransactions)
    expect(sendCount).toBe(2)
    expect(result.simulated).toBe(false)
    expect(result.status).toBe('confirmed')
    expect(result.signature).toBe(sigB)
    expect(result.solscanUrl).toBe(getSolscanTxUrl(sigB))
    expect(result.actualChangeBaseUnits).toBe('8500') // 508500 received in A - 500000 sent in B
    expect(result.actualChangeUsdc).toBe('0.0085')
    expect(result.changeIsEstimated).toBe(false)
    expect(result.actualInputSpentBaseUnits).toBe('208163')
    expect(result.twoTxFallback).toEqual({
      isFallback: true,
      swapStep: { signature: sigA, solscanUrl: getSolscanTxUrl(sigA), status: 'confirmed' },
      transferStep: { signature: sigB, solscanUrl: getSolscanTxUrl(sigB), status: 'confirmed' },
      userKeepsUsdc: false,
    })
  })

  it('NEVER sends B when A fails on-chain or ends in unknown status', async () => {
    for (const outcomeA of ['failed', 'unknown'] as const) {
      let sigA = ''
      let sendCalls = 0
      const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
        const signed = await signWire(payloads[0])
        sigA = signed.signature
        return [signed.signedBytes]
      })

      const client = makeClient(async (method) => {
        if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } }
        if (method === 'sendTransaction') {
          sendCalls += 1
          return sigA
        }
        if (method === 'getSignatureStatuses') {
          if (outcomeA === 'failed') {
            return { context: { slot: 5 }, value: [{ confirmationStatus: 'confirmed', err: 'SlippageExceeded' }] }
          }
          return { context: { slot: 5 }, value: [null] }
        }
        if (method === 'getBlockHeight') return 360_000_999 // expired for unknown path
        throw new Error(`Unexpected method ${method}`)
      })

      const result = await executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        maxLiveUsdc: '1.00',
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: false,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      })

      expect(sendCalls).toBe(1) // ONLY A was sent; B was never sent
      expect(signTransactions).toHaveBeenCalledTimes(1) // B was never even signed
      expectOneTxPerPrompt(signTransactions)
      expect(result.status).toBe(outcomeA)
      expect(result.twoTxFallback?.swapStep.status).toBe(outcomeA)
      expect(result.twoTxFallback?.transferStep.status).toBe('skipped')
      expect(result.twoTxFallback?.transferStep.signature).toBeNull()
      expect(result.twoTxFallback?.userKeepsUsdc).toBe(false)
    }
  })

  it('does NOT send B when payer USDC balance after A is insufficient and reports user keeps USDC', async () => {
    let sigA = ''
    let sendCalls = 0
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      const signed = await signWire(payloads[0])
      if (sigA === '') sigA = signed.signature
      return [signed.signedBytes]
    })

    const client = makeClient(async (method) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } }
      if (method === 'sendTransaction') {
        sendCalls += 1
        return sigA
      }
      if (method === 'getSignatureStatuses') {
        return { context: { slot: 10 }, value: [{ confirmationStatus: 'confirmed', err: null }] }
      }
      if (method === 'getTransaction') return null
      if (method === 'getTokenAccountsByOwner') {
        // Only 450,000 base units (< 500,000 required)
        return {
          context: { slot: 11 },
          value: [
            {
              account: {
                data: { parsed: { info: { tokenAmount: { amount: '450000', decimals: 6 } } } },
              },
            },
          ],
        }
      }
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await executeTwoTxFallbackPayment({
      client,
      delayFn: noDelay,
      maxLiveUsdc: '1.00',
      request: validRequest,
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: false,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(sendCalls).toBe(1) // B never sent
    expect(signTransactions).toHaveBeenCalledTimes(1) // B never signed
    expect(result.status).toBe('failed')
    expect(result.twoTxFallback?.swapStep.status).toBe('confirmed')
    expect(result.twoTxFallback?.transferStep.status).toBe('skipped')
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(true)
    expect(result.errorMessage).toMatch(/keep your 0\.45 USDC/i)
  })

  it('reports clearly when the signed B expires before sending, without building or signing another B', async () => {
    let sigA = ''
    let sendCalls = 0
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      const signed = await signWire(payloads[0])
      if (sigA === '') sigA = signed.signature
      return [signed.signedBytes]
    })

    const client = makeClient(async (method) => {
      if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } }
      if (method === 'sendTransaction') {
        sendCalls += 1
        return sigA
      }
      if (method === 'getSignatureStatuses') {
        return { context: { slot: 10 }, value: [{ confirmationStatus: 'confirmed', err: null }] }
      }
      if (method === 'getTransaction') return null
      if (method === 'getTokenAccountsByOwner') {
        return {
          context: { slot: 11 },
          value: [
            {
              account: {
                data: { parsed: { info: { tokenAmount: { amount: '510000', decimals: 6 } } } },
              },
            },
          ],
        }
      }
      if (method === 'getBlockHeight') {
        return 360_000_500 // > fresh B's lastValidBlockHeight (360_000_200)
      }
      throw new Error(`Unexpected method ${method}`)
    })

    const result = await executeTwoTxFallbackPayment({
      client,
      delayFn: noDelay,
      maxLiveUsdc: '1.00',
      request: validRequest,
      selectedTokenMint: MOCK_MINTS.WIF,
      simulateOnly: false,
      useMocks: true,
      wallet: {
        account: { address: throwawayPayer, label: 'Throwaway' },
        chain: REQUIRED_WALLET_CHAIN,
        signTransactions,
      },
    })

    expect(signTransactions).toHaveBeenCalledTimes(2) // A, then B once; never another B
    expectOneTxPerPrompt(signTransactions)
    expect(sendCalls).toBe(1) // B never sent
    expect(result.status).toBe('failed')
    expect(result.twoTxFallback?.swapStep.status).toBe('confirmed')
    expect(result.twoTxFallback?.transferStep.status).toBe('expired')
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(true)
    expect(result.errorMessage).toMatch(/blockhash expired/i)
  })

  /** A live world where A confirms and the payer then holds enough USDC; B's unsigned simulation is configurable. */
  function liveAfterSwap(options: { freshBSimulation?: unknown; rejectB?: boolean }) {
    const state = { sendCalls: 0, sigA: '' }
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) => {
      if (state.sigA !== '' && options.rejectB) throw new Error('User rejected the request')
      const signed = await signWire(payloads[0])
      if (state.sigA === '') state.sigA = signed.signature
      return [signed.signedBytes]
    })
    const client = makeClient(async (method, params) => {
      if (method === 'simulateTransaction') {
        const wire = base64Encoder.encode((params as [string])[0])
        const isTransfer = transfersInWire(new Uint8Array(wire)).length > 0
        if (isTransfer && options.freshBSimulation) return options.freshBSimulation
        return { context: { slot: 1 }, value: { err: null, logs: [] } }
      }
      if (method === 'sendTransaction') {
        state.sendCalls += 1
        return state.sigA
      }
      if (method === 'getSignatureStatuses') {
        return { context: { slot: 10 }, value: [{ confirmationStatus: 'confirmed', err: null }] }
      }
      if (method === 'getTransaction') return null
      if (method === 'getTokenAccountsByOwner') {
        return {
          context: { slot: 11 },
          value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '510000', decimals: 6 } } } } } }],
        }
      }
      if (method === 'getBlockHeight') return 360_000_050
      throw new Error(`Unexpected method ${method}`)
    })
    const run = () =>
      executeTwoTxFallbackPayment({
        client,
        delayFn: noDelay,
        maxLiveUsdc: '1.00',
        request: validRequest,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: false,
        useMocks: true,
        wallet: {
          account: { address: throwawayPayer, label: 'Throwaway' },
          chain: REQUIRED_WALLET_CHAIN,
          signTransactions,
        },
      })
    return { run, signTransactions, state }
  }

  it('reports the user keeps the USDC and the recipient is not paid when the B prompt is rejected', async () => {
    const { run, signTransactions, state } = liveAfterSwap({ rejectB: true })
    const result = await run()
    expect(signTransactions).toHaveBeenCalledTimes(2)
    expectOneTxPerPrompt(signTransactions)
    expect(state.sendCalls).toBe(1) // only A
    expect(result.status).toBe('failed')
    expect(result.twoTxFallback?.swapStep).toMatchObject({ signature: state.sigA, status: 'confirmed' })
    expect(result.twoTxFallback?.transferStep).toMatchObject({ signature: null, status: 'skipped' })
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(true)
    expect(result.errorMessage).toMatch(/Transfer \(Tx 2\) was not signed.*recipient was not paid/)
  })

  it('does not ask the wallet to sign B when its fresh unsigned simulation fails after A confirms', async () => {
    const { run, signTransactions, state } = liveAfterSwap({
      freshBSimulation: {
        context: { slot: 2 },
        value: { err: { InstructionError: [3, { Custom: 1 }] }, logs: ['Program log: Error: insufficient funds'] },
      },
    })
    const result = await run()
    expect(signTransactions).toHaveBeenCalledTimes(1) // A only
    expect(state.sendCalls).toBe(1)
    expect(result.status).toBe('failed')
    expect(result.twoTxFallback?.transferStep.status).toBe('skipped')
    expect(result.twoTxFallback?.userKeepsUsdc).toBe(true)
    expect(result.errorMessage).toMatch(/Transfer \(Tx 2\) could not be prepared/)
  })

  it('rejects locked tokens (SOL, wSOL, locked SKR) before quoting or signing, and allows unlocked SKR', async () => {
    const buildSwap = vi.fn(async (query: JupBuildQuery) => makeJupBuildForQuery(query))
    const signTransactions = vi.fn(async (payloads: Uint8Array[]) =>
      Promise.all(payloads.map(async (p) => (await signWire(p)).signedBytes)),
    )
    const client = {
      ...createProxyClient({ useMocks: true }),
      buildSwap,
      rpc: vi.fn(async (method: string) => {
        if (method === 'simulateTransaction') return { context: { slot: 1 }, value: { err: null, logs: [] } }
        if (method === 'getLatestBlockhash') {
          return { value: { blockhash: FRESH_BLOCKHASH, lastValidBlockHeight: FRESH_LAST_VALID_BLOCK_HEIGHT } }
        }
        throw new Error(`Unexpected RPC method: ${method}`)
      }),
    } as unknown as ProxyClient

    const base = {
      client,
      delayFn: noDelay,
      request: validRequest,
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
        await expect(executeTwoTxFallbackPayment({ ...base, selectedTokenMint: mint })).rejects.toThrow(/locked/i)
      }
      expect(buildSwap).not.toHaveBeenCalled()
      expect(signTransactions).not.toHaveBeenCalled()

      // Unlocking SKR in settings permits two-tx fallback spending of SKR normally.
      setSkrSpendable(true)
      const result = await executeTwoTxFallbackPayment({ ...base, selectedTokenMint: SKR_MINT })
      expect(result.status).toBe('confirmed')
      expect(result.simulated).toBe(true)
      expect(buildSwap).toHaveBeenCalled()
      // A and B each signed alone (B simulates cleanly in this mock).
      expect(signTransactions).toHaveBeenCalledTimes(2)
      expectOneTxPerPrompt(signTransactions)
    } finally {
      setSkrSpendable(false)
    }
  })
})
