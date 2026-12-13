import {
  AccountRole,
  address,
  type Address,
  type AddressesByLookupTableAddress,
  decompileTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionMessageComputeUnitLimit,
  getTransactionMessageComputeUnitPrice,
  getU32Encoder,
  getU64Encoder,
} from '@solana/kit'
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  parseCreateAssociatedTokenIdempotentInstruction,
  parseTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'
import { describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, ProxyClient } from '@/src/api'
import { JupBuildQuery, JupBuildResponse, JupInstruction } from '@/src/api/contract'
import {
  buildAtomicPayTx,
  DEFAULT_COMPUTE_UNIT_LIMIT,
  DEFAULT_JUPITER_RETRY_DELAY_MS,
  getDefaultSimulateOnly,
  MAX_TX_SIZE_BYTES,
  quoteForToken,
  refreshQuoteBeforeSign,
  sendAndConfirm,
  shrinkIfTooLarge,
  TokenPaymentQuote,
  TransactionTooLargeError,
  USDC_DECIMALS,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const TAKER = 'GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1'
const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const base64Encoder = getBase64Encoder()
const transactionDecoder = getTransactionDecoder()
const compiledMessageDecoder = getCompiledTransactionMessageDecoder()
const u32Encoder = getU32Encoder()
const u64Encoder = getU64Encoder()

const noDelay = vi.fn(async () => {})

/** Deterministic valid 32-byte base58 Solana address generator for offline tests. */
function testAddress(seed: number): Address {
  const bytes = new Uint8Array(32)
  bytes[0] = (seed >> 8) & 0xff
  bytes[1] = seed & 0xff
  bytes[31] = 1
  return address(base58Decoder.decode(bytes))
}

function encodeComputeUnitLimitData(units: number): string {
  const bytes = new Uint8Array(5)
  bytes[0] = 2
  bytes.set(u32Encoder.encode(units), 1)
  return base64Decoder.decode(bytes)
}

function encodeComputeUnitPriceData(microLamports: bigint): string {
  const bytes = new Uint8Array(9)
  bytes[0] = 3
  bytes.set(u64Encoder.encode(microLamports), 1)
  return base64Decoder.decode(bytes)
}

function makeInstruction(
  programId: string,
  dataBytes: number[],
  accounts: JupInstruction['accounts'] = [],
): JupInstruction {
  return {
    accounts,
    data: base64Decoder.decode(Uint8Array.from(dataBytes)),
    programId,
  }
}

function makeJupBuild(overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 11) % 256),
      lastValidBlockHeight: 350_000_000,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [
      {
        accounts: [],
        data: encodeComputeUnitPriceData(4_472n),
        programId: COMPUTE_BUDGET_PROGRAM,
      },
    ],
    inAmount: '50000',
    inputMint: MOCK_MINTS.WIF,
    otherAmountThreshold: '101000',
    otherInstructions: [],
    outAmount: '102000',
    outputMint: USDC_MAINNET_MINT,
    priceImpactPct: '0.001',
    routePlan: [],
    setupInstructions: [],
    slippageBps: 100,
    swapInstruction: {
      accounts: [{ isSigner: true, isWritable: false, pubkey: TAKER }],
      data: base64Decoder.decode(Uint8Array.from([0xaa, 0xbb, 0xcc])),
      programId: JUPITER_PROGRAM,
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
    ...overrides,
  }
}

function makeQuote(
  jupBuildOverrides: Partial<JupBuildResponse> = {},
  quoteOverrides: Partial<TokenPaymentQuote> = {},
): TokenPaymentQuote {
  const jupBuild = makeJupBuild(jupBuildOverrides)
  return {
    bufferPct: 2,
    estimatedChangeBaseUnits: '2000',
    expectedOutputBaseUnits: jupBuild.outAmount,
    inputAmountBaseUnits: jupBuild.inAmount,
    inputMint: jupBuild.inputMint,
    jupBuild,
    maxAccounts: 64,
    minOutputBaseUnits: jupBuild.otherAmountThreshold,
    outputMint: jupBuild.outputMint,
    quotedAtMs: Date.now(),
    ...quoteOverrides,
  }
}

function makeMockProxyClient(buildSwapImpl: (query: JupBuildQuery) => Promise<JupBuildResponse>): ProxyClient {
  const base = createProxyClient({ useMocks: true })
  return {
    ...base,
    buildSwap: buildSwapImpl,
  }
}

function toAltMap(raw: Record<string, string[]> | null): AddressesByLookupTableAddress {
  const out: Record<Address, Address[]> = {}
  if (!raw) return out
  for (const [k, v] of Object.entries(raw)) {
    out[address(k)] = v.map((entry) => address(entry))
  }
  return out
}

describe('payment module', () => {
  it('defaults SIMULATE_ONLY to true when env var is unset', () => {
    const prev = process.env.EXPO_PUBLIC_SIMULATE_ONLY
    delete process.env.EXPO_PUBLIC_SIMULATE_ONLY
    try {
      expect(getDefaultSimulateOnly()).toBe(true)
    } finally {
      if (prev !== undefined) {
        process.env.EXPO_PUBLIC_SIMULATE_ONLY = prev
      }
    }
  })

  it('sendAndConfirm ONLY calls simulateTransaction (never sendTransaction) when simulateOnly is true', async () => {
    const mockClient = createProxyClient({ useMocks: true })
    const rpcSpy = vi.spyOn(mockClient, 'rpc')

    const result = await sendAndConfirm({
      client: mockClient as ProxyClient,
      estimatedChangeBaseUnits: '2000',
      signedTransactionBase64: 'STUB_SIGNED_TX',
      simulateOnly: true,
    })

    expect(result.simulated).toBe(true)
    expect(result.signature).toBeNull()
    expect(result.estimatedChangeUsdc).toBe('0.0020')
    expect(rpcSpy).toHaveBeenCalledTimes(1)
    expect(rpcSpy).toHaveBeenCalledWith('simulateTransaction', [
      'STUB_SIGNED_TX',
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    expect(rpcSpy).not.toHaveBeenCalledWith('sendTransaction', expect.anything())
  })

  it('sendAndConfirm throws a clear error when simulateTransaction returns non-null value.err or JSON-RPC error', async () => {
    const errClient = createProxyClient({ useMocks: true })
    vi.spyOn(errClient, 'rpc').mockResolvedValueOnce({
      context: { slot: 300_000_000 },
      value: {
        err: { InstructionError: [4, { Custom: 6001 }] },
        logs: ['Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x1771'],
      },
    })

    await expect(
      sendAndConfirm({
        client: errClient,
        signedTransactionBase64: 'STUB_SIGNED_TX',
        simulateOnly: true,
      }),
    ).rejects.toThrow(/Signed transaction simulation failed:.*InstructionError/)

    const rpcErrClient = createProxyClient({ useMocks: true })
    vi.spyOn(rpcErrClient, 'rpc').mockResolvedValueOnce({
      error: { code: -32002, message: 'Transaction simulation failed: Blockhash not found' },
    })

    await expect(
      sendAndConfirm({
        client: rpcErrClient,
        signedTransactionBase64: 'STUB_SIGNED_TX',
        simulateOnly: true,
      }),
    ).rejects.toThrow(/Blockhash not found/)
  })

  it('sendAndConfirm in live mode aborts before sendTransaction when signed-tx simulation fails', async () => {
    const mockClient = createProxyClient({ useMocks: true })
    const rpcSpy = vi.spyOn(mockClient, 'rpc').mockResolvedValueOnce({
      context: { slot: 300_000_000 },
      value: { err: 'InsufficientFundsForFee', logs: [] },
    })

    await expect(
      sendAndConfirm({
        client: mockClient,
        signedTransactionBase64: 'STUB_SIGNED_TX',
        simulateOnly: false,
      }),
    ).rejects.toThrow(/Signed transaction simulation failed:.*InsufficientFundsForFee/)
    expect(rpcSpy).toHaveBeenCalledTimes(1)
    expect(rpcSpy).toHaveBeenCalledWith('simulateTransaction', [
      'STUB_SIGNED_TX',
      { commitment: 'confirmed', encoding: 'base64', sigVerify: true },
    ])
    expect(rpcSpy).not.toHaveBeenCalledWith('sendTransaction', expect.anything())
  })

  it('runs quote -> build -> shrink -> refresh pipeline cleanly', async () => {
    const client = createProxyClient({ useMocks: true })
    const quoteParams = {
      client,
      delayFn: noDelay,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.45,
      outputMint: MOCK_MINTS.USDC,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    }

    const quote = await quoteForToken(quoteParams)
    expect(quote.maxAccounts).toBe(64)

    const tx = await buildAtomicPayTx({
      payer: TAKER,
      quote,
      request: { amount: '0.10', recipient: RECIPIENT, references: [] },
      transferAmountBaseUnits: 100_000n,
    })
    expect(tx.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)
    expect(base64Encoder.encode(tx.serializedBase64).byteLength).toBe(tx.byteLength)

    const shrunk = await shrinkIfTooLarge({
      delayFn: noDelay,
      quoteParams,
      request: { amount: '0.10', recipient: RECIPIENT, references: [] },
      transferAmountBaseUnits: 100_000n,
      tx: { ...tx, byteLength: 1400 },
    })
    expect(shrunk.maxAccounts).toBe(40)
    expect(shrunk.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)

    const fresh = await refreshQuoteBeforeSign({
      currentQuote: { ...quote, quotedAtMs: Date.now() - 30_000 },
      maxAgeMs: 15_000,
      quoteParams,
    })
    expect(fresh.quotedAtMs).toBeGreaterThan(quote.quotedAtMs - 1)
  })
})

describe('buildAtomicPayTx — wire decoding, instruction order, ALTs, and accounts', () => {
  it('compiles an unsigned v0 tx with exact 9-part instruction order, transferChecked, references, ALT compression, and real wire byteLength', async () => {
    const SYSTEM_PROGRAM = '11111111111111111111111111111111'
    const [[payerUsdcAta], [payerWsolAta]] = await Promise.all([
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: address(TAKER),
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
      findAssociatedTokenPda({
        mint: address(MOCK_MINTS.WSOL),
        owner: address(TAKER),
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])
    const makeCreatePayerAtaIx = (ata: Address, mint: string): JupInstruction =>
      makeInstruction(
        ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        [1],
        [
          { isSigner: true, isWritable: true, pubkey: TAKER },
          { isSigner: false, isWritable: true, pubkey: ata },
          { isSigner: false, isWritable: false, pubkey: TAKER },
          { isSigner: false, isWritable: false, pubkey: mint },
          { isSigner: false, isWritable: false, pubkey: SYSTEM_PROGRAM },
          { isSigner: false, isWritable: false, pubkey: TOKEN_PROGRAM_ADDRESS },
        ],
      )
    const closeWsolIx = makeInstruction(
      TOKEN_PROGRAM_ADDRESS,
      [9],
      [
        { isSigner: false, isWritable: true, pubkey: payerWsolAta },
        { isSigner: false, isWritable: true, pubkey: TAKER },
        { isSigner: true, isWritable: false, pubkey: TAKER },
      ],
    )
    const heapFrameBytes = new Uint8Array(5)
    heapFrameBytes[0] = 1
    heapFrameBytes.set(u32Encoder.encode(65_536), 1)
    const loadedSizeBytes = new Uint8Array(5)
    loadedSizeBytes[0] = 4
    loadedSizeBytes.set(u32Encoder.encode(1_048_576), 1)
    const selfSystemTransferBytes = new Uint8Array(12)
    selfSystemTransferBytes.set(u32Encoder.encode(2), 0)
    selfSystemTransferBytes.set(u64Encoder.encode(0n), 4)

    const altAddress = testAddress(200)
    const refA = testAddress(301)
    const refB = testAddress(302)

    const swapPoolAccounts = Array.from({ length: 8 }, (_, idx) => testAddress(400 + idx))
    const altEntries = [...swapPoolAccounts, testAddress(500), testAddress(501)]
    const rawBlockhashBytes = Array.from({ length: 32 }, (_, idx) => (idx * 7 + 3) % 256)
    const expectedBlockhash = base58Decoder.decode(Uint8Array.from(rawBlockhashBytes))

    const jupBuild = makeJupBuild({
      addressesByLookupTableAddress: {
        [altAddress]: altEntries,
      },
      blockhashWithMetadata: {
        blockhash: rawBlockhashBytes,
        lastValidBlockHeight: 457_147_507,
      },
      cleanupInstruction: closeWsolIx,
      computeBudgetInstructions: [
        {
          accounts: [],
          data: encodeComputeUnitPriceData(4_472n),
          programId: COMPUTE_BUDGET_PROGRAM,
        },
      ],
      inAmount: '123456',
      otherAmountThreshold: '3010000',
      otherInstructions: [
        makeInstruction(COMPUTE_BUDGET_PROGRAM, Array.from(heapFrameBytes)),
        makeInstruction(COMPUTE_BUDGET_PROGRAM, Array.from(loadedSizeBytes)),
      ],
      outAmount: '3050000',
      setupInstructions: [
        makeCreatePayerAtaIx(payerWsolAta, MOCK_MINTS.WSOL),
        makeCreatePayerAtaIx(payerUsdcAta, USDC_MAINNET_MINT),
      ],
      swapInstruction: makeInstruction(
        JUPITER_PROGRAM,
        [0x44, 0x55],
        [
          { isSigner: true, isWritable: false, pubkey: TAKER },
          ...swapPoolAccounts.map((pubkey, idx) => ({
            isSigner: false,
            isWritable: idx % 2 === 0,
            pubkey,
          })),
        ],
      ),
      tipInstruction: makeInstruction(SYSTEM_PROGRAM, Array.from(selfSystemTransferBytes), [
        { isSigner: true, isWritable: true, pubkey: TAKER },
        { isSigner: false, isWritable: true, pubkey: TAKER },
      ]),
    })

    const quote = makeQuote(jupBuild)
    const transferAmount = 3_000_000n

    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote,
      request: {
        amount: '3.00',
        recipient: RECIPIENT,
        references: [refB, refA],
        splToken: USDC_MAINNET_MINT,
      },
      transferAmountBaseUnits: transferAmount,
    })

    // Decode wire bytes and assert full wire transaction format (signature slots included).
    const wireBytes = base64Encoder.encode(built.serializedBase64)
    expect(wireBytes.byteLength).toBe(built.byteLength)
    expect(built.byteLength).toBeGreaterThan(65)
    expect(built.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)
    expect(wireBytes[0]).toBe(1) // short_u16 signature count = 1
    expect(Array.from(wireBytes.slice(1, 65)).every((b) => b === 0)).toBe(true) // empty unsigned 64-byte slot

    const decodedTx = transactionDecoder.decode(wireBytes)
    expect(Object.keys(decodedTx.signatures)).toEqual([TAKER])
    expect(decodedTx.signatures[address(TAKER)]).toBeNull()

    const compiledMsg = compiledMessageDecoder.decode(decodedTx.messageBytes)
    expect(compiledMsg.version).toBe(0)
    if (compiledMsg.version !== 0) {
      throw new Error('Expected v0 compiled transaction message')
    }
    expect(compiledMsg.staticAccounts[0]).toBe(TAKER)
    expect(compiledMsg.header.numSignerAccounts).toBe(1)
    expect(compiledMsg.header.numReadonlySignerAccounts).toBe(0)
    expect(compiledMsg.lifetimeToken).toBe(expectedBlockhash)
    expect(compiledMsg.addressTableLookups).toHaveLength(1)
    expect(compiledMsg.addressTableLookups?.[0]?.lookupTableAddress).toBe(altAddress)

    // Verify ALT compression actually reduced the wire byte length compared to no ALTs.
    const builtWithoutAlts = await buildAtomicPayTx({
      payer: TAKER,
      quote: makeQuote({ ...jupBuild, addressesByLookupTableAddress: null }),
      request: {
        amount: '3.00',
        recipient: RECIPIENT,
        references: [refB, refA],
        splToken: USDC_MAINNET_MINT,
      },
      transferAmountBaseUnits: transferAmount,
    })
    expect(built.byteLength).toBeLessThan(builtWithoutAlts.byteLength)

    // Decompile message with lookup tables and verify exact instruction sequence & payloads.
    const decompiled = decompileTransactionMessage(compiledMsg, {
      addressesByLookupTableAddress: toAltMap(jupBuild.addressesByLookupTableAddress),
    })
    if (decompiled.version !== 0) {
      throw new Error('Expected v0 decompiled transaction message')
    }

    expect(getTransactionMessageComputeUnitLimit(decompiled)).toBe(DEFAULT_COMPUTE_UNIT_LIMIT)
    expect(getTransactionMessageComputeUnitPrice(decompiled)).toBe(4_472n)

    const ixs = decompiled.instructions
    expect(ixs).toHaveLength(11)
    expect(ixs.map((ix) => ix.programAddress)).toEqual([
      COMPUTE_BUDGET_PROGRAM, // 1. Compute unit limit (added at position 1)
      COMPUTE_BUDGET_PROGRAM, // 2. Compute unit price (from Jupiter)
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS, // 3a. Jupiter setup (wSOL ATA)
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS, // 3b. Jupiter setup (USDC ATA)
      JUPITER_PROGRAM, // 4. Jupiter swap
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS, // 5. Idempotent recipient USDC ATA creation
      TOKEN_PROGRAM_ADDRESS, // 6. USDC transferChecked + references
      TOKEN_PROGRAM_ADDRESS, // 7. Jupiter cleanup (CloseAccount wSOL)
      COMPUTE_BUDGET_PROGRAM, // 8a. Jupiter otherInstructions
      COMPUTE_BUDGET_PROGRAM, // 8b. Jupiter otherInstructions
      SYSTEM_PROGRAM, // 9. Jupiter tipInstruction (self transfer)
    ])

    // Verify compute budget discriminators: position 0 = limit (2), position 1 = price (3)
    expect(ixs[0].data?.[0]).toBe(2)
    expect(ixs[1].data?.[0]).toBe(3)

    // Verify derived ATAs
    const [[expectedPayerAta], [expectedRecipientAta]] = await Promise.all([
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: address(TAKER),
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: address(RECIPIENT),
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])

    // Verify instruction 5: createAssociatedTokenIdempotent
    const parsedCreateAta = parseCreateAssociatedTokenIdempotentInstruction(
      ixs[5] as Parameters<typeof parseCreateAssociatedTokenIdempotentInstruction>[0],
    )
    expect(parsedCreateAta.data.discriminator).toBe(1)
    expect(parsedCreateAta.accounts.payer.address).toBe(TAKER)
    expect(parsedCreateAta.accounts.ata.address).toBe(expectedRecipientAta)
    expect(parsedCreateAta.accounts.owner.address).toBe(RECIPIENT)
    expect(parsedCreateAta.accounts.mint.address).toBe(USDC_MAINNET_MINT)
    expect(parsedCreateAta.accounts.tokenProgram.address).toBe(TOKEN_PROGRAM_ADDRESS)

    // Verify instruction 6: transferChecked + ordered read-only non-signer references
    const transferIx = ixs[6]
    const parsedTransfer = parseTransferCheckedInstruction(
      transferIx as Parameters<typeof parseTransferCheckedInstruction>[0],
    )
    expect(parsedTransfer.data.amount).toBe(transferAmount)
    expect(parsedTransfer.data.decimals).toBe(USDC_DECIMALS)
    expect(parsedTransfer.accounts.source.address).toBe(expectedPayerAta)
    expect(parsedTransfer.accounts.mint.address).toBe(USDC_MAINNET_MINT)
    expect(parsedTransfer.accounts.destination.address).toBe(expectedRecipientAta)
    expect(parsedTransfer.accounts.authority.address).toBe(TAKER)

    const transferAccounts = transferIx.accounts ?? []
    expect(transferAccounts).toHaveLength(6) // 4 standard + 2 references
    expect(transferAccounts[4]).toEqual({ address: refB, role: AccountRole.READONLY })
    expect(transferAccounts[5]).toEqual({ address: refA, role: AccountRole.READONLY })
  })

  it('preserves Jupiter SetComputeUnitLimit in position 1 without duplicating it, even if Jupiter returns it after price or twice', async () => {
    const quote = makeQuote({
      computeBudgetInstructions: [
        { accounts: [], data: encodeComputeUnitPriceData(9_000n), programId: COMPUTE_BUDGET_PROGRAM },
        { accounts: [], data: encodeComputeUnitLimitData(250_000), programId: COMPUTE_BUDGET_PROGRAM },
        { accounts: [], data: encodeComputeUnitLimitData(300_000), programId: COMPUTE_BUDGET_PROGRAM },
      ],
    })

    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote,
      request: { amount: '0.10', recipient: RECIPIENT, references: [] },
      transferAmountBaseUnits: 100_000n,
    })

    const decodedTx = transactionDecoder.decode(base64Encoder.encode(built.serializedBase64))
    const compiledMsg = compiledMessageDecoder.decode(decodedTx.messageBytes)
    const decompiled = decompileTransactionMessage(compiledMsg)
    if (decompiled.version !== 0) {
      throw new Error('Expected v0 decompiled transaction message')
    }

    const limitIxs = decompiled.instructions.filter(
      (ix) => ix.programAddress === COMPUTE_BUDGET_PROGRAM && ix.data?.[0] === 2,
    )
    const priceIxs = decompiled.instructions.filter(
      (ix) => ix.programAddress === COMPUTE_BUDGET_PROGRAM && ix.data?.[0] === 3,
    )

    expect(limitIxs).toHaveLength(1)
    expect(priceIxs).toHaveLength(1)
    expect(decompiled.instructions[0].data?.[0]).toBe(2)
    expect(decompiled.instructions[1].data?.[0]).toBe(3)
    expect(getTransactionMessageComputeUnitLimit(decompiled)).toBe(250_000)
    expect(getTransactionMessageComputeUnitPrice(decompiled)).toBe(9_000n)
  })

  it('validates high-precision request.amount using exact string/BigInt parsing (no floating-point loss)', async () => {
    // 1000000000000.000001 loses precision in IEEE 754 float64 when multiplied by 1e6.
    const exactBaseUnits = 1_000_000_000_000_000_001n
    const quote = makeQuote({
      otherAmountThreshold: exactBaseUnits.toString(),
      outAmount: exactBaseUnits.toString(),
    })

    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote,
      request: { amount: '1000000000000.000001', recipient: RECIPIENT, references: [] },
      transferAmountBaseUnits: exactBaseUnits,
    })
    expect(built.byteLength).toBeGreaterThan(65)

    // Off by 1 base unit (what float64 rounding produces) MUST fail.
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '1000000000000.000001', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 1_000_000_000_000_000_000n,
      }),
    ).rejects.toThrow(/does not match transferAmountBaseUnits/)
  })
})

describe('buildAtomicPayTx — safety checks', () => {
  it('rejects output mint that is not mainnet USDC', async () => {
    const quote = makeQuote({ outputMint: MOCK_MINTS.WIF })
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '0.10', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Output mint must be mainnet USDC/)
  })

  it('rejects request.splToken when set and different from quote output mint', async () => {
    const quote = makeQuote()
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: {
          amount: '0.10',
          recipient: RECIPIENT,
          references: [],
          splToken: MOCK_MINTS.WIF,
        },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/splToken.*does not match/)
  })

  it('rejects when quote and jupBuild disagree on input mint, output mint, or amounts', async () => {
    const req = { amount: '0.10', recipient: RECIPIENT, references: [] }

    // Input mint disagreement
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({}, { inputMint: MOCK_MINTS.BONK }),
        request: req,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/mints disagree/)

    // Output mint disagreement
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({ outputMint: MOCK_MINTS.BONK }, { outputMint: USDC_MAINNET_MINT }),
        request: req,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Output mint must be mainnet USDC/)

    // inAmount disagreement
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({}, { inputAmountBaseUnits: '99999' }),
        request: req,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/amounts disagree/)

    // outAmount disagreement
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({}, { expectedOutputBaseUnits: '103000' }),
        request: req,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/amounts disagree/)

    // otherAmountThreshold disagreement
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({}, { minOutputBaseUnits: '100500' }),
        request: req,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/amounts disagree/)
  })

  it('rejects when minimum output < transfer amount or transfer amount <= 0', async () => {
    const req = { recipient: RECIPIENT, references: [] }

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({ otherAmountThreshold: '99999' }),
        request: { ...req, amount: '0.10' },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/below required transfer amount/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote(),
        request: req,
        transferAmountBaseUnits: 0n,
      }),
    ).rejects.toThrow(/greater than 0/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote(),
        request: req,
        transferAmountBaseUnits: -10n,
      }),
    ).rejects.toThrow(/greater than 0/)
  })

  it('rejects when request.amount is present and does not match transferAmountBaseUnits or is malformed', async () => {
    const quote = makeQuote()

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '0.10', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_001n,
      }),
    ).rejects.toThrow(/does not match transferAmountBaseUnits/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '0.1000001', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/more than 6 decimal places/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '1e-1', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Invalid payment amount/)
  })

  it('rejects any Jupiter instruction requiring a signer other than payer', async () => {
    const rogueSigner = testAddress(999)
    const rogueIx = makeInstruction(JUPITER_PROGRAM, [1], [{ isSigner: true, isWritable: false, pubkey: rogueSigner }])
    const req = { amount: '0.10', recipient: RECIPIENT, references: [] }

    const cases: Partial<JupBuildResponse>[] = [
      { setupInstructions: [rogueIx] },
      { swapInstruction: rogueIx },
      { cleanupInstruction: rogueIx },
      { otherInstructions: [rogueIx] },
      { tipInstruction: rogueIx },
    ]

    for (const overrides of cases) {
      await expect(
        buildAtomicPayTx({
          payer: TAKER,
          quote: makeQuote(overrides),
          request: req,
          transferAmountBaseUnits: 100_000n,
        }),
      ).rejects.toThrow(/unexpected signer/)
    }
  })

  it('rejects invalid addresses and malformed blockhashWithMetadata', async () => {
    const quote = makeQuote()

    await expect(
      buildAtomicPayTx({
        payer: 'not-a-valid-address',
        quote,
        request: { amount: '0.10', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Invalid payer address/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '0.10', recipient: 'bad-recipient', references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Invalid recipient address/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote,
        request: { amount: '0.10', recipient: RECIPIENT, references: ['bad-ref'] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Invalid request\.references\[0\] address/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({
          addressesByLookupTableAddress: { 'bad-alt': [testAddress(1)] },
        }),
        request: { amount: '0.10', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Invalid address lookup table address/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({
          blockhashWithMetadata: { blockhash: [1, 2, 3], lastValidBlockHeight: 100 },
        }),
        request: { amount: '0.10', recipient: RECIPIENT, references: [] },
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Invalid blockhashWithMetadata\.blockhash/)
  })
})

describe('quoteForToken — input validation and threshold retry loop', () => {
  it('rejects non-positive and non-finite inputPriceUsd instead of falling back to 1', async () => {
    const client = createProxyClient({ useMocks: true })
    const badPrices = [0, -1, -0.0001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]

    for (const inputPriceUsd of badPrices) {
      await expect(
        quoteForToken({
          client,
          delayFn: noDelay,
          inputDecimals: 6,
          inputMint: MOCK_MINTS.WIF,
          inputPriceUsd,
          outputMint: USDC_MAINNET_MINT,
          requiredOutputBaseUnits: 100_000n,
          taker: TAKER,
        }),
      ).rejects.toThrow(/inputPriceUsd must be a positive finite number/)
    }
  })

  it('bumps bufferPct by +1 point and spaces retries when otherAmountThreshold < requiredOutputBaseUnits until threshold is met', async () => {
    const requestedAmounts: string[] = []
    const thresholds = ['98000', '99500', '100250']
    let callIdx = 0

    const client = makeMockProxyClient(async (query) => {
      requestedAmounts.push(query.amount)
      const threshold = thresholds[callIdx++]
      return makeJupBuild({
        inAmount: query.amount,
        otherAmountThreshold: threshold,
        outAmount: String(Number(threshold) + 1000),
      })
    })

    const delaySpy = vi.fn(async () => {})
    const quote = await quoteForToken({
      client,
      delayFn: delaySpy,
      initialBufferPct: 2,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.0,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    })

    expect(quote.bufferPct).toBe(4)
    expect(BigInt(quote.minOutputBaseUnits)).toBe(100_250n)
    expect(requestedAmounts).toEqual(['51000', '51500', '52000'])
    expect(delaySpy).toHaveBeenCalledTimes(2)
    expect(delaySpy).toHaveBeenNthCalledWith(1, DEFAULT_JUPITER_RETRY_DELAY_MS)
    expect(delaySpy).toHaveBeenNthCalledWith(2, DEFAULT_JUPITER_RETRY_DELAY_MS)
  })

  it('throws a clear error when threshold retries are exhausted and never returns an under-threshold quote', async () => {
    const buildSwapSpy = vi.fn(async (query: JupBuildQuery) =>
      makeJupBuild({
        inAmount: query.amount,
        otherAmountThreshold: '95000',
        outAmount: '96000',
      }),
    )
    const client = makeMockProxyClient(buildSwapSpy)
    const delaySpy = vi.fn(async () => {})

    await expect(
      quoteForToken({
        client,
        delayFn: delaySpy,
        initialBufferPct: 2,
        inputDecimals: 6,
        inputMint: MOCK_MINTS.WIF,
        inputPriceUsd: 2.0,
        maxRetries: 3,
        outputMint: USDC_MAINNET_MINT,
        requiredOutputBaseUnits: 100_000n,
        retryDelayMs: 1_250,
        taker: TAKER,
      }),
    ).rejects.toThrow(/remained below required output.*after 4 attempts/)

    expect(buildSwapSpy).toHaveBeenCalledTimes(4)
    expect(delaySpy).toHaveBeenCalledTimes(3)
    expect(delaySpy).toHaveBeenCalledWith(1_250)
  })

  it('rejects mismatched jupBuild.inAmount (both larger and smaller) immediately without retrying', async () => {
    for (const returnedInAmount of ['5100000', '50999']) {
      const buildSwapSpy = vi.fn(async () =>
        makeJupBuild({
          inAmount: returnedInAmount,
          otherAmountThreshold: '101000',
          outAmount: '102000',
        }),
      )
      const delaySpy = vi.fn(async () => {})

      await expect(
        quoteForToken({
          client: makeMockProxyClient(buildSwapSpy),
          delayFn: delaySpy,
          initialBufferPct: 2,
          inputDecimals: 6,
          inputMint: MOCK_MINTS.WIF,
          inputPriceUsd: 2.0,
          outputMint: USDC_MAINNET_MINT,
          requiredOutputBaseUnits: 100_000n,
          taker: TAKER,
        }),
      ).rejects.toThrow(/inAmount mismatch/)

      expect(buildSwapSpy).toHaveBeenCalledTimes(1)
      expect(delaySpy).not.toHaveBeenCalled()
    }
  })

  it('rejects mismatched jupBuild.inAmount on a retry attempt without continuing retries', async () => {
    let call = 0
    const buildSwapSpy = vi.fn(async (query: JupBuildQuery) => {
      call += 1
      if (call === 1) {
        return makeJupBuild({
          inAmount: query.amount,
          otherAmountThreshold: '95000',
          outAmount: '96000',
        })
      }
      return makeJupBuild({
        inAmount: String(BigInt(query.amount) * 10n),
        otherAmountThreshold: '101000',
        outAmount: '102000',
      })
    })
    const delaySpy = vi.fn(async () => {})

    await expect(
      quoteForToken({
        client: makeMockProxyClient(buildSwapSpy),
        delayFn: delaySpy,
        initialBufferPct: 2,
        inputDecimals: 6,
        inputMint: MOCK_MINTS.WIF,
        inputPriceUsd: 2.0,
        maxRetries: 5,
        outputMint: USDC_MAINNET_MINT,
        requiredOutputBaseUnits: 100_000n,
        taker: TAKER,
      }),
    ).rejects.toThrow(/inAmount mismatch/)

    expect(buildSwapSpy).toHaveBeenCalledTimes(2)
    expect(delaySpy).toHaveBeenCalledTimes(1)
  })

  it('computes exact BigInt input amounts above Number.MAX_SAFE_INTEGER for cheap long-tail tokens', async () => {
    const requestedAmounts: string[] = []
    const client = makeMockProxyClient(async (query) => {
      requestedAmounts.push(query.amount)
      return makeJupBuild({
        inAmount: query.amount,
        inputMint: query.inputMint,
        otherAmountThreshold: '5050000',
        outAmount: '5100000',
      })
    })

    const quote = await quoteForToken({
      client,
      delayFn: noDelay,
      initialBufferPct: 2,
      inputDecimals: 9,
      inputMint: MOCK_MINTS.POPCAT,
      inputPriceUsd: 1e-7,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 5_000_000n,
      taker: TAKER,
    })

    expect(requestedAmounts).toEqual(['51000000000000000'])
    expect(quote.inputAmountBaseUnits).toBe('51000000000000000')
  })

  it('handles scientific-notation prices accurately with BigInt rational math', async () => {
    const requestedAmounts: string[] = []
    const client = makeMockProxyClient(async (query) => {
      requestedAmounts.push(query.amount)
      return makeJupBuild({
        inAmount: query.amount,
        otherAmountThreshold: '1000000',
        outAmount: '1020000',
      })
    })

    // 1.00 USDC * 1.02 / 2.5e-8 * 10^6 = 40_800_000_000_000
    await quoteForToken({
      client,
      delayFn: noDelay,
      initialBufferPct: 2,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.5e-8,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 1_000_000n,
      taker: TAKER,
    })

    expect(requestedAmounts).toEqual(['40800000000000'])
  })

  it('rounds fractional input base units up with exact integer ceil division', async () => {
    const requestedAmounts: string[] = []
    const client = makeMockProxyClient(async (query) => {
      requestedAmounts.push(query.amount)
      return makeJupBuild({
        inAmount: query.amount,
        otherAmountThreshold: '100000',
        outAmount: '100000',
      })
    })

    // 100_000 * 1.00 / 3 = 33_333.333... -> ceil = 33_334
    await quoteForToken({
      client,
      delayFn: noDelay,
      initialBufferPct: 0,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 3,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    })

    expect(requestedAmounts).toEqual(['33334'])
  })

  it('rejects computed input amounts exceeding u64 maximum with a clear error', async () => {
    const buildSwapSpy = vi.fn(async (query: JupBuildQuery) => makeJupBuild({ inAmount: query.amount }))

    // 5.00 USDC * 1.02 / 1e-10 * 10^9 = 51_000_000_000_000_000_000 > u64 max (18_446_744_073_709_551_615)
    await expect(
      quoteForToken({
        client: makeMockProxyClient(buildSwapSpy),
        delayFn: noDelay,
        initialBufferPct: 2,
        inputDecimals: 9,
        inputMint: MOCK_MINTS.POPCAT,
        inputPriceUsd: 1e-10,
        outputMint: USDC_MAINNET_MINT,
        requiredOutputBaseUnits: 5_000_000n,
        taker: TAKER,
      }),
    ).rejects.toThrow(/exceeds u64 maximum/)

    expect(buildSwapSpy).not.toHaveBeenCalled()
  })

  it('supports fractional initialBufferPct across retries without float drift', async () => {
    const requestedAmounts: string[] = []
    let call = 0
    const client = makeMockProxyClient(async (query) => {
      requestedAmounts.push(query.amount)
      call += 1
      return makeJupBuild({
        inAmount: query.amount,
        otherAmountThreshold: call === 1 ? '99000' : '101000',
        outAmount: call === 1 ? '99500' : '102000',
      })
    })

    // Attempt 0 (2.5%): 100_000 * 1.025 / 2 = 51_250
    // Attempt 1 (3.5%): 100_000 * 1.035 / 2 = 51_750
    const quote = await quoteForToken({
      client,
      delayFn: noDelay,
      initialBufferPct: 2.5,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    })

    expect(requestedAmounts).toEqual(['51250', '51750'])
    expect(quote.bufferPct).toBe(3.5)
  })
})

describe('shrinkIfTooLarge — real wire size ladder (64 -> 40 -> 30 -> 20) and Kit overflow recovery', () => {
  function makeSizedJupBuild(
    query: JupBuildQuery,
    swapPayloadBytes: number,
    uniqueExtraAccounts = 0,
  ): JupBuildResponse {
    const extraAccounts = Array.from({ length: uniqueExtraAccounts }, (_, idx) => ({
      isSigner: false,
      isWritable: false,
      pubkey: testAddress(1000 + idx),
    }))
    return makeJupBuild({
      inAmount: query.amount,
      otherAmountThreshold: '101000',
      outAmount: '102000',
      swapInstruction: {
        accounts: [{ isSigner: true, isWritable: false, pubkey: TAKER }, ...extraAccounts],
        data: base64Decoder.decode(new Uint8Array(swapPayloadBytes).fill(0xab)),
        programId: JUPITER_PROGRAM,
      },
    })
  }

  it('walks 64 -> 40 -> 30 -> 20 on real compiled byte sizes with spaced re-quotes until tx fits <= 1232 bytes', async () => {
    const seenMaxAccounts: string[] = []
    const payloadByMaxAccounts: Record<string, number> = {
      '64': 1100, // real compiled wire size > 1232
      '40': 1050, // still > 1232
      '30': 1020, // still > 1232
      '20': 120, // fits comfortably <= 1232
    }

    const client = makeMockProxyClient(async (query) => {
      const maxAcc = query.maxAccounts ?? '64'
      seenMaxAccounts.push(maxAcc)
      return makeSizedJupBuild(query, payloadByMaxAccounts[maxAcc] ?? 120)
    })

    const delaySpy = vi.fn(async () => {})
    const quoteParams = {
      client,
      delayFn: delaySpy,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.0,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    }
    const request = { amount: '0.10', recipient: RECIPIENT, references: [] }

    const initialQuote = await quoteForToken(quoteParams)
    const oversizedTx = await buildAtomicPayTx({
      payer: TAKER,
      quote: initialQuote,
      request,
      transferAmountBaseUnits: 100_000n,
    })
    expect(oversizedTx.byteLength).toBeGreaterThan(MAX_TX_SIZE_BYTES)

    const fitted = await shrinkIfTooLarge({
      delayFn: delaySpy,
      quoteParams,
      request,
      transferAmountBaseUnits: 100_000n,
      tx: oversizedTx,
    })

    expect(seenMaxAccounts).toEqual(['64', '40', '30', '20'])
    expect(delaySpy).toHaveBeenCalledTimes(3)
    expect(delaySpy).toHaveBeenCalledWith(DEFAULT_JUPITER_RETRY_DELAY_MS)
    expect(fitted.maxAccounts).toBe(20)
    expect(fitted.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)
    expect(base64Encoder.encode(fitted.serializedBase64).byteLength).toBe(fitted.byteLength)
  })

  it('recovers through the ladder when Kit throws while compiling an oversized transaction (>64 unique accounts)', async () => {
    const seenMaxAccounts: string[] = []
    const client = makeMockProxyClient(async (query) => {
      const maxAcc = query.maxAccounts ?? '64'
      seenMaxAccounts.push(maxAcc)
      if (maxAcc === '64') {
        // 65 extra accounts + tx accounts > 64 -> Kit throws SOLANA_ERROR__TRANSACTION__TOO_MANY_ACCOUNT_ADDRESSES
        return makeSizedJupBuild(query, 32, 65)
      }
      if (maxAcc === '40') {
        // Still > 64 unique accounts to prove mid-ladder Kit compile throws keep walking
        return makeSizedJupBuild(query, 32, 65)
      }
      return makeSizedJupBuild(query, 64, 4)
    })

    const delaySpy = vi.fn(async () => {})
    const quoteParams = {
      client,
      delayFn: delaySpy,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.0,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    }
    const request = { amount: '0.10', recipient: RECIPIENT, references: [] }

    // Direct buildAtomicPayTx surfaces TransactionTooLargeError for >64 accounts
    const initialQuote = await quoteForToken(quoteParams)
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: initialQuote,
        request,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toBeInstanceOf(TransactionTooLargeError)

    // Passing initialQuote to shrinkIfTooLarge catches the Kit compile overflow and walks 64 -> 40 -> 30
    const fitted = await shrinkIfTooLarge({
      delayFn: delaySpy,
      initialQuote,
      quoteParams,
      request,
      transferAmountBaseUnits: 100_000n,
    })

    expect(seenMaxAccounts).toEqual(['64', '40', '30'])
    expect(delaySpy).toHaveBeenCalledTimes(2)
    expect(fitted.maxAccounts).toBe(30)
    expect(fitted.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)
  })

  it('throws TransactionTooLargeError when transaction still exceeds 1232 bytes at maxAccounts=20', async () => {
    const seenMaxAccounts: string[] = []
    const client = makeMockProxyClient(async (query) => {
      seenMaxAccounts.push(query.maxAccounts ?? '64')
      return makeSizedJupBuild(query, 1100)
    })

    const delaySpy = vi.fn(async () => {})
    const quoteParams = {
      client,
      delayFn: delaySpy,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.0,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    }
    const request = { amount: '0.10', recipient: RECIPIENT, references: [] }

    const initialQuote = await quoteForToken(quoteParams)
    const oversizedTx = await buildAtomicPayTx({
      payer: TAKER,
      quote: initialQuote,
      request,
      transferAmountBaseUnits: 100_000n,
    })

    await expect(
      shrinkIfTooLarge({
        delayFn: delaySpy,
        quoteParams,
        request,
        transferAmountBaseUnits: 100_000n,
        tx: oversizedTx,
      }),
    ).rejects.toThrow(/exceeds 1232 bytes even at maxAccounts=20/)

    expect(seenMaxAccounts).toEqual(['64', '40', '30', '20'])
    expect(delaySpy).toHaveBeenCalledTimes(3)
  })

  it('does not swallow safety errors during ladder retries', async () => {
    const rogueSigner = testAddress(998)
    const seenMaxAccounts: string[] = []
    const client = makeMockProxyClient(async (query) => {
      const maxAcc = query.maxAccounts ?? '64'
      seenMaxAccounts.push(maxAcc)
      if (maxAcc === '40') {
        return makeJupBuild({
          inAmount: query.amount,
          swapInstruction: makeInstruction(
            JUPITER_PROGRAM,
            [1],
            [{ isSigner: true, isWritable: false, pubkey: rogueSigner }],
          ),
        })
      }
      return makeSizedJupBuild(query, 1100)
    })

    const quoteParams = {
      client,
      delayFn: noDelay,
      inputDecimals: 6,
      inputMint: MOCK_MINTS.WIF,
      inputPriceUsd: 2.0,
      outputMint: USDC_MAINNET_MINT,
      requiredOutputBaseUnits: 100_000n,
      taker: TAKER,
    }
    const request = { amount: '0.10', recipient: RECIPIENT, references: [] }
    const initialQuote = await quoteForToken(quoteParams)
    const oversizedTx = await buildAtomicPayTx({
      payer: TAKER,
      quote: initialQuote,
      request,
      transferAmountBaseUnits: 100_000n,
    })

    await expect(
      shrinkIfTooLarge({
        delayFn: noDelay,
        quoteParams,
        request,
        transferAmountBaseUnits: 100_000n,
        tx: oversizedTx,
      }),
    ).rejects.toThrow(/unexpected signer/)

    expect(seenMaxAccounts).toEqual(['64', '40'])
  })
})
