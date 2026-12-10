import type { KitMobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol-kit'
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getAddressEncoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
  type Transaction,
} from '@solana/kit'
import { describe, expect, it, vi } from 'vitest'
import { signTransactionsWithMwa, type TransactFn } from '@/src/wallet/mwaSigning'

const PAYER = '9MiYisxWjScTp1x74Ahewf3mQ7tH55Fq2ExJTd5H1oZi'
const OTHER = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const IDENTITY = { name: 'Tap & Swap Pay', uri: 'https://example.com' }

function toBase64(addr: string): string {
  const bytes = getAddressEncoder().encode(address(addr))
  return globalThis.btoa(String.fromCharCode(...bytes))
}

function unsignedPayload(): Uint8Array {
  const transaction = pipe(
    createTransactionMessage({ version: 0 }),
    (message) => setTransactionMessageFeePayer(address(PAYER), message),
    (message) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: '11111111111111111111111111111111' as Blockhash, lastValidBlockHeight: 1n },
        message,
      ),
    (message) => appendTransactionMessageInstructions([], message),
    compileTransaction,
  )
  return new Uint8Array(getTransactionEncoder().encode(transaction))
}

function fakeWallet(authorizedAddress: string) {
  const signature = new Uint8Array(64).fill(7)
  const wallet = {
    authorize: vi.fn(async () => ({
      accounts: [{ address: toBase64(authorizedAddress) }],
      auth_token: 'fresh-token',
      wallet_uri_base: 'https://phantom.app',
    })),
    reauthorize: vi.fn(),
    signTransactions: vi.fn(async ({ transactions }: { transactions: Transaction[] }) =>
      transactions.map((tx) => ({ ...tx, signatures: { ...tx.signatures, [PAYER]: signature } })),
    ),
  }
  const transact: TransactFn = async (callback) => callback(wallet as unknown as KitMobileWallet)
  return { wallet, transact, signature }
}

describe('signTransactionsWithMwa', () => {
  it('authorizes without an auth token and signs in the same session, never calling reauthorize', async () => {
    const { wallet, transact, signature } = fakeWallet(PAYER)
    const payload = unsignedPayload()

    const signedPayloads = await signTransactionsWithMwa({
      transact,
      identity: IDENTITY,
      chain: 'solana:mainnet',
      expectedAddress: PAYER,
      payloads: [payload],
    })

    // Exactly these params: an auth_token here becomes `reauthorize` in Phantom's legacy session.
    expect(wallet.authorize.mock.calls[0]).toEqual([
      { identity: { name: IDENTITY.name, uri: IDENTITY.uri, icon: undefined }, chain: 'solana:mainnet' },
    ])
    expect(wallet.reauthorize).not.toHaveBeenCalled()
    expect(wallet.signTransactions).toHaveBeenCalledTimes(1)
    expect(signedPayloads).toHaveLength(1)
    // Same length as the unsigned wire bytes, with the payer's signature slot filled in.
    expect(signedPayloads[0]).toHaveLength(payload.length)
    expect(Array.from(signedPayloads[0].slice(1, 65))).toEqual(Array.from(signature))
  })

  it('refuses to sign when the wallet authorizes a different account', async () => {
    const { wallet, transact } = fakeWallet(OTHER)

    await expect(
      signTransactionsWithMwa({
        transact,
        identity: IDENTITY,
        chain: 'solana:mainnet',
        expectedAddress: PAYER,
        payloads: [unsignedPayload()],
      }),
    ).rejects.toThrow(/different account/)
    expect(wallet.signTransactions).not.toHaveBeenCalled()
  })

  it('passes wallet errors through unchanged', async () => {
    const { wallet, transact } = fakeWallet(PAYER)
    wallet.signTransactions.mockRejectedValueOnce(new Error('User rejected the request'))

    await expect(
      signTransactionsWithMwa({
        transact,
        identity: IDENTITY,
        chain: 'solana:mainnet',
        expectedAddress: PAYER,
        payloads: [unsignedPayload()],
      }),
    ).rejects.toThrow('User rejected the request')
  })
})
