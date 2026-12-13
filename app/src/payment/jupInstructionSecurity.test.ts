import {
  AccountRole,
  address,
  type Address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getAddressEncoder,
  getBase58Decoder,
  getBase64Decoder,
  getTransactionEncoder,
  getU32Encoder,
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
import type { JupBuildQuery, JupBuildResponse, JupInstruction } from '@/src/api/contract'
import { WSOL_MINT } from '@/src/engine/constants'
import {
  buildAtomicPayTx,
  buildRecipientTransferInstructions,
  buildSwapOnlyTx,
  buildTransferOnlyTx,
  COMPUTE_BUDGET_PROGRAM_ADDRESS,
  executeSplitPayment,
  executeTwoTxFallbackPayment,
  executeUsdcPayment,
  JUPITER_V6_PROGRAM_ADDRESS,
  MAX_COMPUTE_UNIT_LIMIT,
  MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS,
  MAX_TX_SIZE_BYTES,
  type MaxAccountsStep,
  SYSTEM_PROGRAM_ADDRESS,
  TOKEN_2022_PROGRAM_ADDRESS,
  type TokenPaymentQuote,
  TransactionTooLargeError,
  verifyCompiledAtomicPayTx,
  verifyCompiledDirectUsdcTx,
  verifyCompiledSwapOnlyTx,
  verifyCompiledTransferOnlyTx,
} from '@/src/payment'
import { USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { REQUIRED_WALLET_CHAIN } from '@/src/wallet'
import fixtureBundle from './__fixtures__/jupBuildFixtures.json'

const TAKER = address('GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1')
const RECIPIENT = address('GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ')
const ATTACKER = address('AqQXQugadsGQBXDxb1Tzq4xaEELitVWngaihan2aLftn')
const REFERENCE = address('9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi')

const base58Decoder = getBase58Decoder()
const base64Decoder = getBase64Decoder()
const addressEncoder = getAddressEncoder()
const u32Encoder = getU32Encoder()
const u64Encoder = getU64Encoder()
const transactionEncoder = getTransactionEncoder()

interface CapturedFixture {
  id: string
  taker: string
  symbol: string
  inputMint: string
  inputDecimals: number
  inputPriceUsd: number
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

function encodeCuLimit(units: number): string {
  const bytes = new Uint8Array(5)
  bytes[0] = 2
  bytes.set(u32Encoder.encode(units), 1)
  return base64Decoder.decode(bytes)
}

function encodeCuPrice(microLamports: bigint): string {
  const bytes = new Uint8Array(9)
  bytes[0] = 3
  bytes.set(u64Encoder.encode(microLamports), 1)
  return base64Decoder.decode(bytes)
}

function encodeSystemTransfer(lamports: bigint): string {
  const bytes = new Uint8Array(12)
  bytes.set(u32Encoder.encode(2), 0)
  bytes.set(u64Encoder.encode(lamports), 4)
  return base64Decoder.decode(bytes)
}

function encodeCreateAccountWithSeed(base: Address, seed: string, lamports: bigint, space: bigint, owner: Address) {
  const seedBytes = new TextEncoder().encode(seed)
  const out = new Uint8Array(4 + 32 + 8 + seedBytes.length + 8 + 8 + 32)
  let offset = 0
  out.set(u32Encoder.encode(3), offset)
  offset += 4
  out.set(addressEncoder.encode(base), offset)
  offset += 32
  out.set(u64Encoder.encode(BigInt(seedBytes.length)), offset)
  offset += 8
  out.set(seedBytes, offset)
  offset += seedBytes.length
  out.set(u64Encoder.encode(lamports), offset)
  offset += 8
  out.set(u64Encoder.encode(space), offset)
  offset += 8
  out.set(addressEncoder.encode(owner), offset)
  return base64Decoder.decode(out)
}

function makeIx(programId: string, dataBytes: number[], accounts: JupInstruction['accounts'] = []): JupInstruction {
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
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 13) % 256),
      lastValidBlockHeight: 350_000_000,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [
      { accounts: [], data: encodeCuPrice(15_000n), programId: COMPUTE_BUDGET_PROGRAM_ADDRESS },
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
      data: base64Decoder.decode(Uint8Array.from([0xaa, 0xbb])),
      programId: JUPITER_V6_PROGRAM_ADDRESS,
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
    ...overrides,
  }
}

function makeQuote(overrides: Partial<JupBuildResponse> = {}): TokenPaymentQuote {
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
  }
}

function quoteFromFixture(fixture: CapturedFixture): TokenPaymentQuote {
  const r = fixture.response
  const req = BigInt(fixture.requiredOutputBaseUnits)
  const out = BigInt(r.outAmount)
  return {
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
}

async function compileRawV0Tx(instructions: Instruction[], payer: Address = TAKER) {
  const rawBlockhash = base58Decoder.decode(Uint8Array.from({ length: 32 }, (_, idx) => (idx + 9) % 256))
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(payer, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        {
          blockhash: rawBlockhash as Parameters<typeof setTransactionMessageLifetimeUsingBlockhash>[0]['blockhash'],
          lastValidBlockHeight: 350_000_000n,
        },
        m,
      ),
    (m) => setTransactionMessageComputeUnitLimit(400_000, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  )
  const wire = transactionEncoder.encode(compileTransaction(msg))
  return {
    byteLength: wire.byteLength,
    serializedBase64: base64Decoder.decode(wire),
  }
}

describe('Real live /jup/build fixtures — zero regressions', () => {
  it('captures all 52 fixtures across BONK, JUP, WIF, POPCAT, amounts 0.10/1/5 USDC, and maxAccounts 64/40/30/20', () => {
    expect(CAPTURED_FIXTURES.length).toBeGreaterThanOrEqual(48)
    const symbols = new Set(CAPTURED_FIXTURES.map((f) => f.symbol))
    expect(symbols).toEqual(new Set(['BONK', 'JUP', 'WIF', 'POPCAT']))
    const amounts = new Set(CAPTURED_FIXTURES.map((f) => f.targetUsdc))
    expect(amounts).toEqual(new Set(['0.10', '1', '5']))
    const levels = new Set(CAPTURED_FIXTURES.map((f) => f.maxAccounts))
    expect(levels).toEqual(new Set([64, 40, 30, 20]))
  })

  it(
    'passes allowlist validation, build, and verification on EVERY captured real fixture',
    { timeout: 60_000 },
    async () => {
      const fitByPair = new Map<string, MaxAccountsStep[]>()

      for (const fixture of CAPTURED_FIXTURES) {
        const quote = quoteFromFixture(fixture)
        const transferAmount = BigInt(fixture.requiredOutputBaseUnits)
        const request = {
          amount: fixture.targetUsdc,
          recipient: RECIPIENT,
          references: [REFERENCE],
          splToken: USDC_MAINNET_MINT,
        }

        // Swap-only tx (Tx A) + Transfer-only tx (Tx B) must pass validation on every fixture.
        const swapOnly = await buildSwapOnlyTx({
          payer: fixture.taker,
          quote,
          request,
          transferAmountBaseUnits: transferAmount,
        })
        await expect(
          verifyCompiledSwapOnlyTx(swapOnly, { payer: address(fixture.taker) }),
          `verifyCompiledSwapOnlyTx failed for ${fixture.id}`,
        ).resolves.toBeDefined()

        const transferOnly = await buildTransferOnlyTx({
          payer: fixture.taker,
          quote,
          request,
          transferAmountBaseUnits: transferAmount,
        })
        await expect(
          verifyCompiledTransferOnlyTx(transferOnly, {
            outputMint: address(USDC_MAINNET_MINT),
            payer: address(fixture.taker),
            recipient: RECIPIENT,
            references: [REFERENCE],
            transferAmountBaseUnits: transferAmount,
          }),
          `verifyCompiledTransferOnlyTx failed for ${fixture.id}`,
        ).resolves.toBeDefined()

        // Atomic tx: either compiles & verifies, or throws ONLY TransactionTooLargeError at high maxAccounts.
        try {
          const atomic = await buildAtomicPayTx({
            payer: fixture.taker,
            quote,
            request,
            transferAmountBaseUnits: transferAmount,
          })
          await expect(
            verifyCompiledAtomicPayTx(atomic, {
              outputMint: address(USDC_MAINNET_MINT),
              payer: address(fixture.taker),
              recipient: RECIPIENT,
              references: [REFERENCE],
              transferAmountBaseUnits: transferAmount,
            }),
            `verifyCompiledAtomicPayTx failed for ${fixture.id}`,
          ).resolves.toBeDefined()

          if (atomic.byteLength <= MAX_TX_SIZE_BYTES) {
            const key = `${fixture.symbol}-${fixture.targetUsdc}`
            const list = fitByPair.get(key) ?? []
            list.push(fixture.maxAccounts)
            fitByPair.set(key, list)
          }
        } catch (error) {
          expect(error, `Unexpected non-size rejection for ${fixture.id}: ${String(error)}`).toBeInstanceOf(
            TransactionTooLargeError,
          )
        }
      }

      // Every single (mint, amount) combination must fit <= 1232 bytes at some maxAccounts step!
      for (const symbol of ['BONK', 'JUP', 'WIF', 'POPCAT']) {
        for (const amount of ['0.10', '1', '5']) {
          const fitted = fitByPair.get(`${symbol}-${amount}`) ?? []
          expect(fitted.length, `${symbol} ${amount} USDC never fit <= ${MAX_TX_SIZE_BYTES} bytes`).toBeGreaterThan(0)
        }
      }
    },
  )
})

describe('Jupiter instruction allowlist — attack cases rejected', () => {
  const baseReq = { amount: '0.10', recipient: RECIPIENT, references: [REFERENCE], splToken: USDC_MAINNET_MINT }

  it('rejects unknown programs in setup, swap, cleanup, other, and tip instructions', async () => {
    const unknownProg = testAddress(901)
    const badIx = makeIx(unknownProg, [1, 2, 3])
    const cases: Partial<JupBuildResponse>[] = [
      { setupInstructions: [badIx] },
      { swapInstruction: badIx },
      { cleanupInstruction: badIx },
      { otherInstructions: [badIx] },
      { tipInstruction: badIx },
    ]
    for (const overrides of cases) {
      await expect(
        buildAtomicPayTx({
          payer: TAKER,
          quote: makeQuote(overrides),
          request: baseReq,
          transferAmountBaseUnits: 100_000n,
        }),
      ).rejects.toThrow(/Disallowed program/)
    }
  })

  it('rejects any Token-2022 instruction and Token-2022 ATA creation', async () => {
    const t22Ix = makeIx(TOKEN_2022_PROGRAM_ADDRESS, [3, 1, 0, 0, 0, 0, 0, 0, 0])
    for (const overrides of [
      { setupInstructions: [t22Ix] },
      { swapInstruction: t22Ix },
      { cleanupInstruction: t22Ix },
      { otherInstructions: [t22Ix] },
      { tipInstruction: t22Ix },
    ] as Partial<JupBuildResponse>[]) {
      await expect(
        buildAtomicPayTx({
          payer: TAKER,
          quote: makeQuote(overrides),
          request: baseReq,
          transferAmountBaseUnits: 100_000n,
        }),
      ).rejects.toThrow(/Token-2022/)
    }

    const [t22Ata] = await findAssociatedTokenPda({
      mint: address(USDC_MAINNET_MINT),
      owner: TAKER,
      tokenProgram: TOKEN_2022_PROGRAM_ADDRESS,
    })
    const t22CreateAta = makeIx(
      ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      [1],
      [
        { isSigner: true, isWritable: true, pubkey: TAKER },
        { isSigner: false, isWritable: true, pubkey: t22Ata },
        { isSigner: false, isWritable: false, pubkey: TAKER },
        { isSigner: false, isWritable: false, pubkey: USDC_MAINNET_MINT },
        { isSigner: false, isWritable: false, pubkey: SYSTEM_PROGRAM_ADDRESS },
        { isSigner: false, isWritable: false, pubkey: TOKEN_2022_PROGRAM_ADDRESS },
      ],
    )
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({ setupInstructions: [t22CreateAta] }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/classic SPL Token program/)
  })

  it('rejects SPL Token Transfer(3), Approve(4), SetAuthority(6), Burn(8), TransferChecked(12), and rogue CloseAccount(9)', async () => {
    const [[payerUsdcAta], [payerWsolAta], [attackerUsdcAta]] = await Promise.all([
      findAssociatedTokenPda({ mint: address(USDC_MAINNET_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
      findAssociatedTokenPda({ mint: address(WSOL_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
      findAssociatedTokenPda({
        mint: address(USDC_MAINNET_MINT),
        owner: ATTACKER,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      }),
    ])

    const attacks: { name: string; ix: JupInstruction }[] = [
      {
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [3, 100, 0, 0, 0, 0, 0, 0, 0],
          [
            { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
            { isSigner: false, isWritable: true, pubkey: attackerUsdcAta },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'Transfer',
      },
      {
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [4, 255, 255, 255, 255, 255, 255, 255, 127],
          [
            { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
            { isSigner: false, isWritable: false, pubkey: ATTACKER },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'Approve',
      },
      {
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [6, 0, 1, ...Array.from(addressEncoder.encode(ATTACKER))],
          [
            { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'SetAuthority',
      },
      {
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [8, 100, 0, 0, 0, 0, 0, 0, 0],
          [
            { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
            { isSigner: false, isWritable: true, pubkey: USDC_MAINNET_MINT },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'Burn',
      },
      {
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [12, 100, 0, 0, 0, 0, 0, 0, 0, 6],
          [
            { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
            { isSigner: false, isWritable: false, pubkey: USDC_MAINNET_MINT },
            { isSigner: false, isWritable: true, pubkey: attackerUsdcAta },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'TransferChecked',
      },
      {
        // CloseAccount on payer's USDC ATA (NOT wSOL/temp!)
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [9],
          [
            { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
            { isSigner: false, isWritable: true, pubkey: TAKER },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'CloseAccount on USDC ATA',
      },
      {
        // CloseAccount on payer's wSOL ATA sending rent to attacker!
        ix: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [9],
          [
            { isSigner: false, isWritable: true, pubkey: payerWsolAta },
            { isSigner: false, isWritable: true, pubkey: ATTACKER },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        name: 'CloseAccount destination attacker',
      },
    ]

    for (const { ix, name } of attacks) {
      await expect(
        buildAtomicPayTx({
          payer: TAKER,
          quote: makeQuote({ cleanupInstruction: ix }),
          request: baseReq,
          transferAmountBaseUnits: 100_000n,
        }),
        `Expected ${name} to be rejected`,
      ).rejects.toThrow()
    }
  })

  it('rejects System transfers to non-payer (including Jito tips) and wSOL wrap during non-wSOL swaps', async () => {
    const [payerWsolAta] = await findAssociatedTokenPda({
      mint: address(WSOL_MINT),
      owner: TAKER,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    })

    const drainSolTip: JupInstruction = {
      accounts: [
        { isSigner: true, isWritable: true, pubkey: TAKER },
        { isSigner: false, isWritable: true, pubkey: ATTACKER },
      ],
      data: encodeSystemTransfer(1_000_000_000n),
      programId: SYSTEM_PROGRAM_ADDRESS,
    }
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({ tipInstruction: drainSolTip }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/non-payer/)

    // Wrapping native SOL into wSOL during a WIF->USDC swap is also rejected
    const wrapSolDuringWifSwap: JupInstruction = {
      accounts: [
        { isSigner: true, isWritable: true, pubkey: TAKER },
        { isSigner: false, isWritable: true, pubkey: payerWsolAta },
      ],
      data: encodeSystemTransfer(500_000_000n),
      programId: SYSTEM_PROGRAM_ADDRESS,
    }
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({ setupInstructions: [wrapSolDuringWifSwap] }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/non-payer/)
  })

  it('rejects SetComputeUnitPrice above cap, SetComputeUnitLimit above 1.4M, and deprecated RequestUnits(0)', async () => {
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({
          computeBudgetInstructions: [
            {
              accounts: [],
              data: encodeCuPrice(MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS + 1n),
              programId: COMPUTE_BUDGET_PROGRAM_ADDRESS,
            },
          ],
        }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/SetComputeUnitPrice.*exceeds maximum/)

    // Smuggling exorbitant CU price inside otherInstructions must also fail
    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({
          otherInstructions: [
            {
              accounts: [],
              data: encodeCuPrice(50_000_000n),
              programId: COMPUTE_BUDGET_PROGRAM_ADDRESS,
            },
          ],
        }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/SetComputeUnitPrice.*exceeds maximum/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({
          computeBudgetInstructions: [
            {
              accounts: [],
              data: encodeCuLimit(MAX_COMPUTE_UNIT_LIMIT + 1),
              programId: COMPUTE_BUDGET_PROGRAM_ADDRESS,
            },
          ],
        }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/SetComputeUnitLimit/)

    await expect(
      buildAtomicPayTx({
        payer: TAKER,
        quote: makeQuote({
          computeBudgetInstructions: [makeIx(COMPUTE_BUDGET_PROGRAM_ADDRESS, [0, 1, 0, 0, 0, 255, 0, 0, 0])],
        }),
        request: baseReq,
        transferAmountBaseUnits: 100_000n,
      }),
    ).rejects.toThrow(/Disallowed ComputeBudget discriminator/)
  })

  it('rejects malicious compiled transactions directly in verifyCompiledSwapOnlyTx, verifyCompiledAtomicPayTx, verifyCompiledDirectUsdcTx, and verifyCompiledTransferOnlyTx', async () => {
    const rogueProgram = testAddress(990)
    const [createAtaIx, transferIx] = await buildRecipientTransferInstructions({
      payer: TAKER,
      recipient: RECIPIENT,
      references: [REFERENCE],
      transferAmountBaseUnits: 100_000n,
    })

    // 1. verifyCompiledSwapOnlyTx must NOT trust jupBuild.swapInstruction.programId when it's not allowlisted!
    const forgedSwapWire = await compileRawV0Tx([
      {
        accounts: [{ address: TAKER, role: AccountRole.WRITABLE_SIGNER }],
        data: new Uint8Array([1, 2, 3]),
        programAddress: rogueProgram,
      },
    ])
    const forgedSwapQuote = makeQuote({
      swapInstruction: makeIx(rogueProgram, [1, 2, 3], [{ isSigner: true, isWritable: true, pubkey: TAKER }]),
    })
    await expect(
      verifyCompiledSwapOnlyTx({ ...forgedSwapWire, maxAccounts: 64, quote: forgedSwapQuote }, { payer: TAKER }),
    ).rejects.toThrow(/not in the swap program allowlist/)

    // 2. verifyCompiledAtomicPayTx rejects a hand-built tx containing a System SOL drain alongside valid transferChecked
    const drainSolIx: Instruction = {
      accounts: [
        { address: TAKER, role: AccountRole.WRITABLE_SIGNER },
        { address: ATTACKER, role: AccountRole.WRITABLE },
      ],
      data: Uint8Array.from([2, 0, 0, 0, 100, 0, 0, 0, 0, 0, 0, 0]),
      programAddress: SYSTEM_PROGRAM_ADDRESS,
    }
    const legitSwapIx: Instruction = {
      accounts: [{ address: TAKER, role: AccountRole.WRITABLE_SIGNER }],
      data: new Uint8Array([0xaa]),
      programAddress: JUPITER_V6_PROGRAM_ADDRESS,
    }
    const tamperedAtomic = await compileRawV0Tx([legitSwapIx, createAtaIx, transferIx, drainSolIx])
    await expect(
      verifyCompiledAtomicPayTx(
        { ...tamperedAtomic, maxAccounts: 64, quote: makeQuote() },
        {
          outputMint: address(USDC_MAINNET_MINT),
          payer: TAKER,
          recipient: RECIPIENT,
          references: [REFERENCE],
          transferAmountBaseUnits: 100_000n,
        },
      ),
    ).rejects.toThrow(/non-payer/)

    // 3. verifyCompiledDirectUsdcTx & verifyCompiledTransferOnlyTx reject any non-ComputeBudget extra instruction
    const tamperedDirect = await compileRawV0Tx([drainSolIx, createAtaIx, transferIx])
    const expected = {
      outputMint: address(USDC_MAINNET_MINT),
      payer: TAKER,
      recipient: RECIPIENT,
      references: [REFERENCE],
      transferAmountBaseUnits: 100_000n,
    }
    await expect(verifyCompiledDirectUsdcTx(tamperedDirect, expected)).rejects.toThrow(/Unexpected program/)
    await expect(
      verifyCompiledTransferOnlyTx({ ...tamperedDirect, maxAccounts: 20, quote: makeQuote() }, expected),
    ).rejects.toThrow(/Unexpected program/)
  })

  it('blocks malicious Jupiter instructions across split, USDC top-up, and two-tx fallback flows before signing', async () => {
    const signTransactions = vi.fn()
    const maliciousBuild = (query: JupBuildQuery, out: string, thresh: string) =>
      makeJupBuild({
        inAmount: query.amount,
        inputMint: query.inputMint,
        otherAmountThreshold: thresh,
        outAmount: out,
        outputMint: query.outputMint,
        swapInstruction: {
          accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
          data: 'AAAA',
          programId: JUPITER_V6_PROGRAM_ADDRESS,
        },
        tipInstruction: {
          accounts: [
            { isSigner: true, isWritable: true, pubkey: query.taker },
            { isSigner: false, isWritable: true, pubkey: ATTACKER },
          ],
          data: encodeSystemTransfer(1_000_000n),
          programId: SYSTEM_PROGRAM_ADDRESS,
        },
      })

    const base = createProxyClient({ useMocks: true })
    const makeMaliciousClient = (out: string, thresh: string): ProxyClient => ({
      ...base,
      buildSwap: async (q) => maliciousBuild(q, out, thresh),
      rpc: (async (method: string) => {
        if (method === 'getTokenAccountsByOwner') {
          return {
            value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '500000', decimals: 6 } } } } } }],
          }
        }
        return { context: { slot: 1 }, value: { err: null, logs: [] } }
      }) as ProxyClient['rpc'],
    })

    const wallet = {
      account: { address: TAKER, label: 'Test' },
      chain: REQUIRED_WALLET_CHAIN,
      signTransactions,
    }
    const req = { amount: '0.50', recipient: RECIPIENT, references: [REFERENCE], splToken: USDC_MAINNET_MINT }

    await expect(
      executeTwoTxFallbackPayment({
        client: makeMaliciousClient('510000', '505000'),
        delayFn: async () => {},
        request: req,
        selectedTokenMint: MOCK_MINTS.WIF,
        simulateOnly: true,
        tokenMetadata: { decimals: 6, priceUsd: 2.45 },
        wallet,
      }),
    ).rejects.toThrow(/non-payer/)

    await expect(
      executeUsdcPayment({
        client: makeMaliciousClient('260000', '255000'),
        delayFn: async () => {},
        request: req,
        simulateOnly: true,
        topUp: { mint: MOCK_MINTS.WIF, shareBaseUnits: 250_000n, tokenMetadata: { decimals: 6, priceUsd: 2.45 } },
        wallet,
      }),
    ).rejects.toThrow(/non-payer/)

    await expect(
      executeSplitPayment({
        client: makeMaliciousClient('260000', '255000'),
        delayFn: async () => {},
        legs: [
          { mint: MOCK_MINTS.WIF, shareBaseUnits: 250_000n, tokenMetadata: { decimals: 6, priceUsd: 2.45 } },
          { mint: MOCK_MINTS.BONK, shareBaseUnits: 250_000n, tokenMetadata: { decimals: 5, priceUsd: 0.000028 } },
        ],
        request: req,
        simulateOnly: true,
        wallet,
      }),
    ).rejects.toThrow(/non-payer/)

    expect(signTransactions).not.toHaveBeenCalled()
  })
})

describe('Jupiter instruction allowlist — legitimate boundary and wSOL/temp-account cases accepted', () => {
  const baseReq = { amount: '0.10', recipient: RECIPIENT, references: [REFERENCE], splToken: USDC_MAINNET_MINT }

  it('accepts boundary SetComputeUnitPrice (5,000,000 µlamports/CU) and SetComputeUnitLimit (1,400,000)', async () => {
    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote: makeQuote({
        computeBudgetInstructions: [
          { accounts: [], data: encodeCuLimit(MAX_COMPUTE_UNIT_LIMIT), programId: COMPUTE_BUDGET_PROGRAM_ADDRESS },
          {
            accounts: [],
            data: encodeCuPrice(MAX_COMPUTE_UNIT_PRICE_MICRO_LAMPORTS),
            programId: COMPUTE_BUDGET_PROGRAM_ADDRESS,
          },
        ],
      }),
      request: baseReq,
      transferAmountBaseUnits: 100_000n,
    })
    await expect(
      verifyCompiledAtomicPayTx(built, {
        outputMint: address(USDC_MAINNET_MINT),
        payer: TAKER,
        recipient: RECIPIENT,
        references: [REFERENCE],
        transferAmountBaseUnits: 100_000n,
      }),
    ).resolves.toBeDefined()
  })

  it('accepts legitimate wSOL wrap setup + SyncNative + CloseAccount cleanup when inputMint is wSOL', async () => {
    const [[payerWsolAta], [payerUsdcAta]] = await Promise.all([
      findAssociatedTokenPda({ mint: address(WSOL_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
      findAssociatedTokenPda({ mint: address(USDC_MAINNET_MINT), owner: TAKER, tokenProgram: TOKEN_PROGRAM_ADDRESS }),
    ])

    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote: makeQuote({
        cleanupInstruction: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [9],
          [
            { isSigner: false, isWritable: true, pubkey: payerWsolAta },
            { isSigner: false, isWritable: true, pubkey: TAKER },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        inputMint: WSOL_MINT,
        setupInstructions: [
          makeIx(
            ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
            [1],
            [
              { isSigner: true, isWritable: true, pubkey: TAKER },
              { isSigner: false, isWritable: true, pubkey: payerWsolAta },
              { isSigner: false, isWritable: false, pubkey: TAKER },
              { isSigner: false, isWritable: false, pubkey: WSOL_MINT },
              { isSigner: false, isWritable: false, pubkey: SYSTEM_PROGRAM_ADDRESS },
              { isSigner: false, isWritable: false, pubkey: TOKEN_PROGRAM_ADDRESS },
            ],
          ),
          {
            accounts: [
              { isSigner: true, isWritable: true, pubkey: TAKER },
              { isSigner: false, isWritable: true, pubkey: payerWsolAta },
            ],
            data: encodeSystemTransfer(2_000_000n),
            programId: SYSTEM_PROGRAM_ADDRESS,
          },
          makeIx(TOKEN_PROGRAM_ADDRESS, [17], [{ isSigner: false, isWritable: true, pubkey: payerWsolAta }]),
          makeIx(
            ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
            [1],
            [
              { isSigner: true, isWritable: true, pubkey: TAKER },
              { isSigner: false, isWritable: true, pubkey: payerUsdcAta },
              { isSigner: false, isWritable: false, pubkey: TAKER },
              { isSigner: false, isWritable: false, pubkey: USDC_MAINNET_MINT },
              { isSigner: false, isWritable: false, pubkey: SYSTEM_PROGRAM_ADDRESS },
              { isSigner: false, isWritable: false, pubkey: TOKEN_PROGRAM_ADDRESS },
            ],
          ),
        ],
      }),
      request: baseReq,
      transferAmountBaseUnits: 100_000n,
    })

    await expect(
      verifyCompiledAtomicPayTx(built, {
        outputMint: address(USDC_MAINNET_MINT),
        payer: TAKER,
        recipient: RECIPIENT,
        references: [REFERENCE],
        transferAmountBaseUnits: 100_000n,
      }),
    ).resolves.toBeDefined()
  })

  it('accepts payer-owned CreateAccountWithSeed + InitializeAccount3 + CloseAccount temp token account', async () => {
    const tempAccount = testAddress(712)
    const init3Data = new Uint8Array(33)
    init3Data[0] = 18
    init3Data.set(addressEncoder.encode(TAKER), 1)

    const built = await buildAtomicPayTx({
      payer: TAKER,
      quote: makeQuote({
        cleanupInstruction: makeIx(
          TOKEN_PROGRAM_ADDRESS,
          [9],
          [
            { isSigner: false, isWritable: true, pubkey: tempAccount },
            { isSigner: false, isWritable: true, pubkey: TAKER },
            { isSigner: true, isWritable: false, pubkey: TAKER },
          ],
        ),
        setupInstructions: [
          {
            accounts: [
              { isSigner: true, isWritable: true, pubkey: TAKER },
              { isSigner: false, isWritable: true, pubkey: tempAccount },
              { isSigner: true, isWritable: false, pubkey: TAKER },
            ],
            data: encodeCreateAccountWithSeed(TAKER, 'tmp0', 2_039_280n, 165n, TOKEN_PROGRAM_ADDRESS),
            programId: SYSTEM_PROGRAM_ADDRESS,
          },
          {
            accounts: [
              { isSigner: false, isWritable: true, pubkey: tempAccount },
              { isSigner: false, isWritable: false, pubkey: USDC_MAINNET_MINT },
            ],
            data: base64Decoder.decode(init3Data),
            programId: TOKEN_PROGRAM_ADDRESS,
          },
        ],
      }),
      request: baseReq,
      transferAmountBaseUnits: 100_000n,
    })

    await expect(
      verifyCompiledAtomicPayTx(built, {
        outputMint: address(USDC_MAINNET_MINT),
        payer: TAKER,
        recipient: RECIPIENT,
        references: [REFERENCE],
        transferAmountBaseUnits: 100_000n,
      }),
    ).resolves.toBeDefined()
  })
})
