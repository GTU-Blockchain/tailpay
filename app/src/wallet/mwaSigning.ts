import type { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import type { KitMobileWallet } from '@solana-mobile/mobile-wallet-adapter-protocol-kit'
import { getBase58Decoder, getTransactionDecoder, getTransactionEncoder } from '@solana/kit'

/** Runs `callback` inside one MWA session (the real one is `transact` from the MWA kit package). */
export type TransactFn = <T>(callback: (wallet: KitMobileWallet) => T) => Promise<T>

export interface SignWithMwaParams {
  transact: TransactFn
  identity: DappIdentity
  chain: string
  /** Address the app shows as connected. The wallet must authorize this same account. */
  expectedAddress: string
  /** Serialized unsigned transactions (wire format). */
  payloads: Uint8Array[]
}

/**
 * Signs transactions in a single MWA session: a plain `authorize` followed by `signTransactions`.
 *
 * No cached auth token is sent on purpose. Phantom opens a legacy (pre-2.0) MWA session, where
 * `authorize` with an `auth_token` is turned into the deprecated `reauthorize` request, and Phantom
 * declines `reauthorize` without showing a prompt ("-1/authorization request failed"). Seeker
 * Connect 0.2.0 signs the same way, so it also failed with Phantom.
 */
export async function signTransactionsWithMwa(params: SignWithMwaParams): Promise<Uint8Array[]> {
  const { transact, identity, chain, expectedAddress, payloads } = params
  const transactionDecoder = getTransactionDecoder()
  const transactionEncoder = getTransactionEncoder()
  const transactions = payloads.map((payload) => transactionDecoder.decode(payload))

  return await transact(async (wallet): Promise<Uint8Array[]> => {
    const authorization = await wallet.authorize({
      identity: { name: identity.name, uri: identity.uri, icon: identity.icon },
      // Cluster ids from cluster.ts are CAIP-2 style (`solana:mainnet`), which MWA accepts as a chain.
      chain: chain as `${string}:${string}`,
    })

    const authorizedAddresses = authorization.accounts.map((account) => base64AddressToBase58(account.address))
    if (!authorizedAddresses.includes(expectedAddress)) {
      throw new Error(
        `The wallet authorized a different account (${authorizedAddresses[0] ?? 'none'}). ` +
          `Switch the wallet to ${expectedAddress} or reconnect.`,
      )
    }

    const signed = await wallet.signTransactions({ transactions })
    return signed.map((transaction) => new Uint8Array(transactionEncoder.encode(transaction)))
  })
}

function base64AddressToBase58(base64Address: string): string {
  const binary = globalThis.atob(base64Address)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return getBase58Decoder().decode(bytes)
}
