import {
  createSolanaDevnet,
  createSolanaLocalnet,
  createSolanaMainnet,
  createSolanaTestnet,
  SolanaCluster,
} from '@wallet-ui/react-native-kit'

export const MAINNET_CLUSTER: SolanaCluster = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })
export const DEVNET_CLUSTER: SolanaCluster = createSolanaDevnet({ url: 'https://api.devnet.solana.com' })
export const TESTNET_CLUSTER: SolanaCluster = createSolanaTestnet({ url: 'https://api.testnet.solana.com' })
export const LOCALNET_CLUSTER: SolanaCluster = createSolanaLocalnet({ url: 'http://localhost:8899' })

/**
 * Maps `EXPO_PUBLIC_SOLANA_CLUSTER` (`mainnet-beta`, `mainnet`, `devnet`, `testnet`, `localnet`,
 * or CAIP-2 `solana:*` forms) to the corresponding `@wallet-ui/react-native-kit` `SolanaCluster`
 * whose `.id` (`solana:mainnet`, `solana:devnet`, …) is passed as `chain` to MWA / Seeker Connect.
 *
 * Defaults to mainnet (`solana:mainnet`) when unset, blank, or unrecognized.
 */
export function resolveSolanaCluster(
  rawCluster: string | undefined = process.env.EXPO_PUBLIC_SOLANA_CLUSTER,
  mainnetCluster: SolanaCluster = MAINNET_CLUSTER,
): SolanaCluster {
  const normalized = rawCluster?.trim().toLowerCase()
  switch (normalized) {
    case 'devnet':
    case 'solana:devnet':
      return DEVNET_CLUSTER
    case 'testnet':
    case 'solana:testnet':
      return TESTNET_CLUSTER
    case 'localnet':
    case 'solana:localnet':
      return LOCALNET_CLUSTER
    case 'mainnet':
    case 'mainnet-beta':
    case 'solana:mainnet':
    case 'solana:mainnet-beta':
    case undefined:
    case '':
    default:
      return mainnetCluster
  }
}

/**
 * Returns the ordered network list with the active cluster first so `NetworkProvider`
 * selects it as the initial `selectedNetwork` for `SeekerWalletProvider`.
 */
export function getConfiguredNetworks(
  rawCluster: string | undefined = process.env.EXPO_PUBLIC_SOLANA_CLUSTER,
  mainnetCluster: SolanaCluster = MAINNET_CLUSTER,
): SolanaCluster[] {
  const allClusters: readonly SolanaCluster[] = [mainnetCluster, DEVNET_CLUSTER, TESTNET_CLUSTER, LOCALNET_CLUSTER]
  const primary = resolveSolanaCluster(rawCluster, mainnetCluster)
  return [primary, ...allClusters.filter((cluster) => cluster.id !== primary.id)]
}
