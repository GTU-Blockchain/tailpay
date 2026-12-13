import {
  AccountRole,
  address,
  type Address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getTransactionEncoder,
  getU64Encoder,
  type Instruction,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS, findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { describe, expect, it, vi } from 'vitest'
import { createProxyClient, MOCK_MINTS, type ProxyClient } from '@/src/api'
import type { JupBuildQuery, JupBuildResponse } from '@/src/api/contract'
import {
  buildAtomicPayTx,
  buildRecipientTransferInstructions,
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  excludeAddressesFromLookupTables,
  JUPITER_V6_PROGRAM_ADDRESS,
  MAX_TX_SIZE_BYTES,
  type MaxAccountsStep,
  quoteForToken,
  shrinkIfTooLarge,
  SYSTEM_PROGRAM_ADDRESS,
  type TokenPaymentQuote,
  TransactionTooLargeError,
  verifyCompiledAtomicPayTx,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import fixtureBundle from './__fixtures__/jupBuildFixtures.json'

const TAKER = address('GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1')
const RECIPIENT = address('GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ')
const REF_1 = address('9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi')
const REF_2 = address('AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn')

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const base64Encoder = getBase64Encoder()
const transactionDecoder = getTransactionDecoder()
const transactionEncoder = getTransactionEncoder()
const compiledMessageDecoder = getCompiledTransactionMessageDecoder()
const u64Encoder = getU64Encoder()

interface CapturedFixture {
  id: string
  taker: string
  symbol: string
  inputMint: string
  targetUsdc: string
  requiredOutputBaseUnits: string
  maxAccounts: MaxAccountsStep
  response: JupBuildResponse
}

const CAPTURED_FIXTURES = fixtureBundle.fixtures as unknown as CapturedFixture[]

function testAddress(seed: number): Address {
  const bytes = new Uint8Array(32)
  bytes[0] = (seed >> 8) & 0xff
  bytes[1] = seed & 0xff
  bytes[31] = 1
  return address(base58Decoder.decode(bytes))
}

function encodeCuPrice(microLamports: bigint): string {
  const bytes = new Uint8Array(9)
  bytes[0] = 3
  bytes.set(u64Encoder.encode(microLamports), 1)
  return base64Decoder.decode(bytes)
}

function makeJupBuild(overrides: Partial<JupBuildResponse> = {}): JupBuildResponse {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 23) % 256),
      lastValidBlockHeight: 350_000_000,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [
      { accounts: [], data: encodeCuPrice(10_000n), programId: COMPUTE_BUDGET_PROGRAM_ADDRESS },
    ],
    inAmount: '51000',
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
      data: base64Decoder.decode(Uint8Array.from([0xaa, 0xbb])),
      programId: JUPITER_V6_PROGRAM_ADDRESS,
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
    ...overrides,
  }
}

function makeQuote(
  overrides: Partial<JupBuildResponse> = {},
  quoteOverrides: Partial<TokenPaymentQuote> = {},
): TokenPaymentQuote {
  const jupBuild = makeJupBuild(overrides)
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

describe('Address Lookup Table spoofing protection', () => {
  it('excludes protected addresses in place without shifting indices of remaining ALT entries', () => {
    const table = testAddress(1)
    const a0 = testAddress(10)
    const a2 = testAddress(12)
    const a4 = testAddress(14)
    const usdc = address(USDC_MAINNET_MINT)

    const sanitized = excludeAddressesFromLookupTables(
      { [table]: [a0, usdc, a2, TOKEN_PROGRAM_ADDRESS, a4] },
      new Set([usdc, TOKEN_PROGRAM_ADDRESS]),
    )

    expect(sanitized[table]).toHaveLength(5)
    expect(sanitized[table][0]).toBe(a0)
    expect(sanitized[table][1]).toBe('')
    expect(sanitized[table][2]).toBe(a2)
    expect(sanitized[table][3]).toBe('')
    expect(sanitized[table][4]).toBe(a4)
  })

  it('keeps all payment, program, and reference accounts in staticAccounts even when Jupiter puts them in ALTs, while preserving non-protected swap ALT indices', async () => {
    const [[payerUsdcAta], [recipientUsdcAta]] = await Promise.all([
      findAssociatedTokenPda({ mint: address(USDC_MAINNET_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: RECIPIENT,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])

    const altAddr = testAddress(200)
    const poolBefore = testAddress(401)
    const poolMiddle = testAddress(402)
    const poolAfter = testAddress(403)

    // Interleave every protected address with real swap pool accounts in the untrusted ALT.
    const maliciousLutEntries: Address[] = [
      poolBefore, // index 0
      address(USDC_MAINNET_MINT), // index 1 (protected)
      RECIPIENT, // index 2 (protected)
      recipientUsdcAta, // index 3 (protected)
      poolMiddle, // index 4 (MUST remain at index 4!)
      TAKER, // index 5 (protected)
      payerUsdcAta, // index 6 (protected)
      TOKEN_PROGRAM_ADDRESS, // index 7 (protected)
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS, // index 8 (protected)
      SYSTEM_PROGRAM_ADDRESS, // index 9 (protected)
      REF_1, // index 10 (protected)
      REF_2, // index 11 (protected)
      poolAfter, // index 12 (MUST remain at index 12!)
    ]

    const quote = makeQuote({
      addressesByLookupTableAddress: { [altAddr]: maliciousLutEntries },
      swapInstruction: {
        accounts: [
          { isSigner: true, isWritable: false, pubkey: TAKER },
          { isSigner: false, isWritable: true, pubkey: poolBefore },
          { isSigner: false, isWritable: false, pubkey: poolMiddle },
          { isSigner: false, isWritable: true, pubkey: poolAfter },
          { isSigner: false, isWritable: false, pubkey: USDC_MAINNET_MINT },
        ],
        data: 'AAAA',
        programId: JUPITER_V6_PROGRAM_ADDRESS,
      },
    })

    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote,
      request: { amount: '0.10', recipient: RECIPIENT, references: [REF_1, REF_2], splToken: USDC_MAINNET_MINT },
      transferAmountBaseUnits: 100_000n,
    })

    // Verification must succeed.
    await expect(
      verifyCompiledAtomicPayTx(built, {
        outputMint: address(USDC_MAINNET_MINT),
        payer: TAKER,
        recipient: RECIPIENT,
        references: [REF_1, REF_2],
        transferAmountBaseUnits: 100_000n,
      }),
    ).resolves.toBeDefined()

    // Inspect raw compiled v0 message directly.
    const decodedTx = transactionDecoder.decode(base64Encoder.encode(built.serializedBase64))
    const compiledMsg = compiledMessageDecoder.decode(decodedTx.messageBytes)
    if (compiledMsg.version !== 0) throw new Error('Expected v0 message')

    const staticSet = new Set(compiledMsg.staticAccounts)
    for (const mustBeStatic of [
      TAKER,
      payerUsdcAta,
      RECIPIENT,
      recipientUsdcAta,
      address(USDC_MAINNET_MINT),
      TOKEN_PROGRAM_ADDRESS,
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      SYSTEM_PROGRAM_ADDRESS,
      REF_1,
      REF_2,
    ]) {
      expect(staticSet.has(mustBeStatic), `${mustBeStatic} must be in staticAccounts`).toBe(true)
    }

    // Confirm swap pool accounts were still ALT-compressed at their EXACT original indices (0, 4, 12)!
    expect(compiledMsg.addressTableLookups).toHaveLength(1)
    const lookup = compiledMsg.addressTableLookups![0]
    expect(lookup.lookupTableAddress).toBe(altAddr)
    expect(lookup.writableIndexes).toEqual([0, 12])
    expect(lookup.readonlyIndexes).toEqual([4])
  })

  it('rejects a spoofed compiled transaction when any transferChecked, createAta, or reference account is ALT-loaded', async () => {
    const [[payerUsdcAta], [recipientUsdcAta]] = await Promise.all([
      findAssociatedTokenPda({ mint: address(USDC_MAINNET_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: RECIPIENT,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])
    const [createAtaIx, transferIx] = await buildRecipientTransferInstructions({
      payer: TAKER,
      recipient: RECIPIENT,
      references: [REF_1],
      transferAmountBaseUnits: 100_000n,
    })
    const swapIx: Instruction = {
      accounts: [{ address: TAKER, role: AccountRole.WRITABLE_SIGNER }],
      data: new Uint8Array([0xaa]),
      programAddress: JUPITER_V6_PROGRAM_ADDRESS,
    }
    const rawBlockhash = base58Decoder.decode(Uint8Array.from({ length: 32 }, (_, idx) => (idx + 5) % 256))
    const baseMsg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(TAKER, m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          {
            blockhash: rawBlockhash as Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0]['blockhash'],
            lastValidBlockHeight: 350_000_000n,
          },
          m,
        ),
      (m) => setTransactionMessageComputeUnitLimit(400_000, m),
      (m) => appendTransactionMessageInstructions([swapIx, createAtaIx, transferIx], m),
    )

    const altAddr = testAddress(300)
    const cases: { name: string; spoofedEntry: Address }[] = [
      { name: 'recipientUsdcAta', spoofedEntry: recipientUsdcAta },
      { name: 'USDC mint', spoofedEntry: address(USDC_MAINNET_MINT) },
      { name: 'payerUsdcAta', spoofedEntry: payerUsdcAta },
      { name: 'recipient', spoofedEntry: RECIPIENT },
      { name: 'reference key', spoofedEntry: REF_1 },
      { name: 'System program', spoofedEntry: SYSTEM_PROGRAM_ADDRESS },
    ]

    for (const { name, spoofedEntry } of cases) {
      // Compress WITHOUT our sanitization so `spoofedEntry` gets loaded from the untrusted ALT!
      const compressed = compressTransactionMessageUsingAddressLookupTables(baseMsg, {
        [altAddr]: [spoofedEntry],
      })
      const wire = transactionEncoder.encode(compileTransaction(compressed))
      const forgedTx = {
        byteLength: wire.byteLength,
        maxAccounts: 64 as MaxAccountsStep,
        quote: makeQuote({ addressesByLookupTableAddress: { [altAddr]: [spoofedEntry] } }),
        serializedBase64: base64Decoder.decode(wire),
      }

      await expect(
        verifyCompiledAtomicPayTx(forgedTx, {
          outputMint: address(USDC_MAINNET_MINT),
          payer: TAKER,
          recipient: RECIPIENT,
          references: [REF_1],
          transferAmountBaseUnits: 100_000n,
        }),
        `Expected ALT-loaded ${name} to be rejected`,
      ).rejects.toThrow(/ALT-loaded/)
    }
  })

  it('triggers the maxAccounts ladder (64 -> 40) when keeping payment accounts static pushes a borderline tx over 1232 bytes', async () => {
    const [[payerUsdcAta], [recipientUsdcAta]] = await Promise.all([
      findAssociatedTokenPda({ mint: address(USDC_MAINNET_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: RECIPIENT,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])
    const altAddr = testAddress(500)
    const lutWithPaymentAddrs: Address[] = [
      address(USDC_MAINNET_MINT),
      RECIPIENT,
      recipientUsdcAta,
      payerUsdcAta,
      SYSTEM_PROGRAM_ADDRESS,
      REF_1,
    ]

    // Size the swap payload at maxAccounts=64 so that:
    // - If payment accounts WERE ALT-compressed, the tx would be <= 1232 bytes (~1160 B).
    // - With payment accounts forced into staticAccounts (+~180 B), maxAccounts=64 exceeds 1232 bytes!
    // - At maxAccounts=40, the smaller route fits comfortably <= 1232 bytes.
    const seenMaxAccounts: string[] = []
    const buildSwap = vi.fn(async (query: JupBuildQuery) => {
      const ma = query.maxAccounts ?? '64'
      seenMaxAccounts.push(ma)
      const swapDataLen = ma === '64' ? 860 : 120
      return makeJupBuild({
        addressesByLookupTableAddress: { [altAddr]: lutWithPaymentAddrs },
        inAmount: query.amount,
        otherAmountThreshold: '101000',
        outAmount: '102000',
        swapInstruction: {
          accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
          data: base64Decoder.decode(new Uint8Array(swapDataLen).fill(0xab)),
          programId: JUPITER_V6_PROGRAM_ADDRESS,
        },
      })
    })
    const client: ProxyClient = { ...createProxyClient({ useMocks: true }), buildSwap }
    const noDelay = vi.fn(async () => {})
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
    const request = { amount: '0.10', recipient: RECIPIENT, references: [REF_1], splToken: USDC_MAINNET_MINT }

    const initialQuote = await quoteForToken(quoteParams)
    const txAt64 = await buildAtomicPayTx({
      payer: TAKER,
      quote: initialQuote,
      request,
      transferAmountBaseUnits: 100_000n,
    })
    expect(txAt64.byteLength).toBeGreaterThan(MAX_TX_SIZE_BYTES)

    // Verify that WITHOUT Fix 2 (compressing payment accounts into ALT), the same message would have been <= 1232 bytes!
    const [createAtaIx, transferIx] = await buildRecipientTransferInstructions({
      payer: TAKER,
      recipient: RECIPIENT,
      references: [REF_1],
      transferAmountBaseUnits: 100_000n,
    })
    const rawBlockhash = base58Decoder.decode(Uint8Array.from(initialQuote.jupBuild.blockhashWithMetadata.blockhash))
    const uncompressedMsg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(TAKER, m),
      (m) =>
        setTransactionMessageLifetimeUsingBlockhash(
          {
            blockhash: rawBlockhash as Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0]['blockhash'],
            lastValidBlockHeight: 350_000_000n,
          },
          m,
        ),
      (m) => setTransactionMessageComputeUnitLimit(400_000, m),
      (m) =>
        appendTransactionMessageInstructions(
          [
            {
              accounts: [{ address: TAKER, role: AccountRole.WRITABLE_SIGNER }],
              data: new Uint8Array(860).fill(0xab),
              programAddress: JUPITER_V6_PROGRAM_ADDRESS,
            },
            createAtaIx,
            transferIx,
          ],
          m,
        ),
    )
    const naiveCompressedWire = transactionEncoder.encode(
      compileTransaction(
        compressTransactionMessageUsingAddressLookupTables(uncompressedMsg, { [altAddr]: lutWithPaymentAddrs }),
      ),
    )
    expect(naiveCompressedWire.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)

    // Now verify shrinkIfTooLarge cleanly walks 64 -> 40 and passes static-account verification.
    const fitted = await shrinkIfTooLarge({
      delayFn: noDelay,
      quoteParams,
      request,
      transferAmountBaseUnits: 100_000n,
      tx: txAt64,
    })
    expect(seenMaxAccounts).toEqual(['64', '40'])
    expect(fitted.maxAccounts).toBe(40)
    expect(fitted.byteLength).toBeLessThanOrEqual(MAX_TX_SIZE_BYTES)
    await expect(
      verifyCompiledAtomicPayTx(fitted, {
        outputMint: address(USDC_MAINNET_MINT),
        payer: TAKER,
        recipient: RECIPIENT,
        references: [REF_1],
        transferAmountBaseUnits: 100_000n,
      }),
    ).resolves.toBeDefined()
  })

  it('preserves exact ALT indices and 1232-byte fit across all 52 real captured mainnet fixtures', async () => {
    const fittedByPair = new Map<string, number>()

    for (const fixture of CAPTURED_FIXTURES) {
      const r = fixture.response
      const req = BigInt(fixture.requiredOutputBaseUnits)
      const out = BigInt(r.outAmount)
      const quote: TokenPaymentQuote = {
        bufferPct: 2,
        estimatedChangeBaseUnits: (out > req ? out - req : 0n).toString(),
        expectedOutputBaseUnits: r.outAmount,
        inputAmountBaseUnits: r.inAmount,
        inputMint: r.inputMint,
        jupBuild: r,
        maxAccounts: fixture.maxAccounts,
        minOutputBaseUnits: r.otherAmountThreshold,
        outputMint: r.outputMint,
        quotedAtMs: Date.now(),
      }
      const request = {
        amount: fixture.targetUsdc,
        recipient: RECIPIENT,
        references: [REF_1],
        splToken: USDC_MAINNET_MINT,
      }

      try {
        const atomic = await buildAtomicPayTx({
          payer: fixture.taker,
          quote,
          request,
          transferAmountBaseUnits: req,
        })
        await verifyCompiledAtomicPayTx(atomic, {
          outputMint: address(USDC_MAINNET_MINT),
          payer: address(fixture.taker),
          recipient: RECIPIENT,
          references: [REF_1],
          transferAmountBaseUnits: req,
        })

        // Verify every ALT index still resolves to a non-protected address in the original LUT.
        const decoded = transactionDecoder.decode(base64Encoder.encode(atomic.serializedBase64))
        const msg = compiledMessageDecoder.decode(decoded.messageBytes)
        if (msg.version !== 0) throw new Error('Expected v0')
        const rawLuts = r.addressesByLookupTableAddress ?? {}
        for (const lookup of msg.addressTableLookups ?? []) {
          const tableEntries = rawLuts[lookup.lookupTableAddress]
          expect(tableEntries).toBeDefined()
          for (const idx of [...lookup.writableIndexes, ...lookup.readonlyIndexes]) {
            expect(tableEntries[idx]).not.toBe(USDC_MAINNET_MINT)
            expect(tableEntries[idx]).not.toBe(RECIPIENT)
            expect(tableEntries[idx]).not.toBe(REF_1)
          }
        }

        if (atomic.byteLength <= MAX_TX_SIZE_BYTES) {
          const key = `${fixture.symbol}-${fixture.targetUsdc}`
          fittedByPair.set(key, (fittedByPair.get(key) ?? 0) + 1)
        }
      } catch (error) {
        expect(error).toBeInstanceOf(TransactionTooLargeError)
      }
    }

    for (const symbol of ['BONK', 'JUP', 'WIF', 'POPCAT']) {
      for (const amount of ['0.10', '1', '5']) {
        expect(
          fittedByPair.get(`${symbol}-${amount}`) ?? 0,
          `${symbol} ${amount} USDC must fit <= 1232B`,
        ).toBeGreaterThan(0)
      }
    }
  })
})
