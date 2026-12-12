import { Address, Instruction } from '@solana/kit'
import { useCallback } from 'react'
import { SeekerWalletAccount, useSeekerWallet } from '@/components/seeker-wallet-provider'
import { waitUntilForeground } from '@/src/wallet/foreground'

export type WalletAccount = SeekerWalletAccount

export interface WalletAdapter {
  /** Active authorized account, or undefined when disconnected. */
  account?: WalletAccount
  /** Convenience boolean derived from `account`. */
  connected: boolean
  /** Active Solana cluster chain id (e.g. `solana:mainnet` or `solana:devnet`). */
  chain: string
  /** Opens the MWA / Seeker wallet session to authorize an account. */
  connect: () => Promise<WalletAccount>
  /** Clears cached authorization locally without launching the wallet app. */
  disconnect: () => Promise<void>
  /** Signs one or more serialized transactions via MWA without broadcasting. */
  signTransactions: (transactions: Uint8Array[]) => Promise<Uint8Array[]>
  /** Convenience helper from template provider for building + signing + sending instructions. */
  sendTransactions: (instructions: Instruction[]) => Promise<string>
  /** Signs an arbitrary message payload with the connected wallet. */
  signMessages: (message: Uint8Array) => Promise<Uint8Array>
}

export type WalletPublicKey = Address

/**
 * Thin wrapper over the template's `useSeekerWallet()` (Seeker Connect / MWA).
 * Reuses the existing `SeekerWalletProvider` mounted in `components/app-providers.tsx`.
 */
export function useWallet(): WalletAdapter {
  const {
    account,
    chain,
    connect,
    disconnect,
    sendTransactions,
    signMessages,
    signTransactions: sign,
  } = useSeekerWallet()

  // Every payment flow sends a request right after signing: let the app come back first.
  const signTransactions = useCallback(
    async (transactions: Uint8Array[]) => {
      const signed = await sign(transactions)
      await waitUntilForeground()
      return signed
    },
    [sign],
  )

  return {
    account,
    chain,
    connect,
    connected: Boolean(account),
    disconnect,
    sendTransactions,
    signMessages,
    signTransactions,
  }
}
