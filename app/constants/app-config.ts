import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'
import { getConfiguredNetworks } from '@/src/wallet/cluster'

const DEFAULT_MAINNET = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })

export class AppConfig {
  // Temporary repository URL until Tap & Swap Pay has a dedicated website; swap `uri` (and add a
  // relative `icon` path hosted under that domain, e.g. 'favicon.ico') once a site is live.
  static identity: DappIdentity = { name: 'Tap & Swap Pay', uri: 'https://github.com/GTU-Blockchain/tap-swap-pay' }
  static networks: SolanaCluster[] = getConfiguredNetworks(process.env.EXPO_PUBLIC_SOLANA_CLUSTER, DEFAULT_MAINNET)
}
