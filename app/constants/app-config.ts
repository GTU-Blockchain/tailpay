import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaMainnet, SolanaCluster } from '@wallet-ui/react-native-kit'
import { getConfiguredNetworks } from '@/src/wallet/cluster'

const DEFAULT_MAINNET = createSolanaMainnet({ url: 'https://api.mainnet-beta.solana.com' })

export class AppConfig {
  // MWA resolves `icon` relative to `uri` (`https://.../icon.png`). Falls back to the deployed
  // HTTPS proxy origin when `EXPO_PUBLIC_PROXY_URL` is unset or non-HTTPS (e.g. local emulator).
  static identity: DappIdentity = {
    name: 'tailpay',
    uri: process.env.EXPO_PUBLIC_PROXY_URL?.trim().startsWith('https://')
      ? process.env.EXPO_PUBLIC_PROXY_URL.trim().replace(/\/+$/, '')
      : 'https://proxy-murex-pi.vercel.app',
    icon: 'icon.png',
  }
  static networks: SolanaCluster[] = getConfiguredNetworks(process.env.EXPO_PUBLIC_SOLANA_CLUSTER, DEFAULT_MAINNET)
}
