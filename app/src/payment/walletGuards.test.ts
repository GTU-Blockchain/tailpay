import {
  AccountRole,
  address,
  type Address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  type Instruction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'
import { describe, expect, it } from 'vitest'
import { assertIdenticalTransactionMessageBytes, LIGHTHOUSE_PROGRAM_ADDRESS } from './verifyTx'

const PAYER = address('9xqwMpYQdKcjVaE1JVuETN6pW7qnrj2t1p2QeoUJpYw2')
const PAYER_ATA = address('8Mk6YTQ6Qe1bUdPctu3bDjfF2TeBtk5j5NZTrjAkjq3R')
const RECIPIENT_ATA = address('9iCpiJBWXP4D6cnDBXUWtsTWQzwV3mdG7CbBk5RM4Kty')
const USDC = address('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
const TOKEN = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const SYSTEM = address('11111111111111111111111111111111')
const STRANGER = address('5v4tuvCHzMbUgGCwXbAuThWiQSmYHgsvh6XG1RJBqsBc')
const HASH_A = 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N'
const HASH_B = '4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZAMdL4VZHirAn'

const transfer = (data = new Uint8Array([12, 0xa0, 0x86, 1, 0, 0, 0, 0, 0, 6])): Instruction => ({
  accounts: [
    { address: PAYER_ATA, role: AccountRole.WRITABLE },
    { address: USDC, role: AccountRole.READONLY },
    { address: RECIPIENT_ATA, role: AccountRole.WRITABLE },
    { address: PAYER, role: AccountRole.WRITABLE_SIGNER },
  ],
  data,
  programAddress: TOKEN,
})

const guard = (
  accounts: { address: Address; role: AccountRole }[] = [{ address: PAYER, role: AccountRole.READONLY }],
) => ({ accounts, data: new Uint8Array([6, 4, 3, 0]), programAddress: LIGHTHOUSE_PROGRAM_ADDRESS }) as Instruction

function messageBytes(instructions: Instruction[], hash = HASH_A): Uint8Array {
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(PAYER, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash(hash), lastValidBlockHeight: 100n }, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  )
  return new Uint8Array(compileTransaction(message).messageBytes)
}

describe('assertIdenticalTransactionMessageBytes: wallet guard instructions', () => {
  const expected = messageBytes([transfer()])

  it('accepts identical bytes', () => {
    expect(() => assertIdenticalTransactionMessageBytes(expected, messageBytes([transfer()]))).not.toThrow()
  })

  it("accepts Phantom's appended Lighthouse guards that check the payer's own accounts", () => {
    const signed = messageBytes([
      transfer(),
      guard([{ address: PAYER, role: AccountRole.READONLY }]),
      guard([{ address: PAYER_ATA, role: AccountRole.READONLY }]),
    ])
    expect(signed.byteLength).toBeGreaterThan(expected.byteLength)
    expect(() => assertIdenticalTransactionMessageBytes(expected, signed)).not.toThrow()
  })

  it('rejects an appended instruction from any other program', () => {
    const signed = messageBytes([
      transfer(),
      {
        accounts: [{ address: PAYER, role: AccountRole.WRITABLE_SIGNER }],
        data: new Uint8Array([2]),
        programAddress: SYSTEM,
      },
    ])
    expect(() => assertIdenticalTransactionMessageBytes(expected, signed)).toThrow(/Wallet modified/)
  })

  it('rejects a guard that brings in a new account', () => {
    const signed = messageBytes([transfer(), guard([{ address: STRANGER, role: AccountRole.READONLY }])])
    expect(() => assertIdenticalTransactionMessageBytes(expected, signed)).toThrow(/Wallet modified/)
  })

  it('rejects a guard that makes a read-only account writable', () => {
    const signed = messageBytes([transfer(), guard([{ address: USDC, role: AccountRole.WRITABLE }])])
    expect(() => assertIdenticalTransactionMessageBytes(expected, signed)).toThrow(/Wallet modified/)
  })

  it('rejects a guard inserted before our instructions', () => {
    const signed = messageBytes([guard(), transfer()])
    expect(() => assertIdenticalTransactionMessageBytes(expected, signed)).toThrow(/Wallet modified/)
  })

  it('rejects changed instruction data even with a guard appended', () => {
    const tampered = transfer(new Uint8Array([12, 0xff, 0x86, 1, 0, 0, 0, 0, 0, 6]))
    expect(() => assertIdenticalTransactionMessageBytes(expected, messageBytes([tampered, guard()]))).toThrow(
      /Wallet modified/,
    )
  })

  it('rejects a changed blockhash', () => {
    expect(() => assertIdenticalTransactionMessageBytes(expected, messageBytes([transfer(), guard()], HASH_B))).toThrow(
      /Wallet modified/,
    )
  })

  it('rejects too many appended guards', () => {
    const signed = messageBytes([transfer(), guard(), guard(), guard(), guard(), guard()])
    expect(() => assertIdenticalTransactionMessageBytes(expected, signed)).toThrow(/Wallet modified/)
  })

  it('rejects dropped instructions', () => {
    const twoIx = messageBytes([transfer(), transfer()])
    expect(() => assertIdenticalTransactionMessageBytes(twoIx, messageBytes([transfer(), guard()]))).toThrow(
      /Wallet modified/,
    )
  })
})
