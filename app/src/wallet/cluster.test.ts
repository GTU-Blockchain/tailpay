import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppConfig } from '@/constants/app-config'
import { getConfiguredNetworks, resolveSolanaCluster } from '@/src/wallet/cluster'

const ORIGINAL_CLUSTER = process.env.EXPO_PUBLIC_SOLANA_CLUSTER
const ORIGINAL_PROXY_URL = process.env.EXPO_PUBLIC_PROXY_URL

afterEach(() => {
  if (ORIGINAL_CLUSTER === undefined) {
    delete process.env.EXPO_PUBLIC_SOLANA_CLUSTER
  } else {
    process.env.EXPO_PUBLIC_SOLANA_CLUSTER = ORIGINAL_CLUSTER
  }
  if (ORIGINAL_PROXY_URL === undefined) {
    delete process.env.EXPO_PUBLIC_PROXY_URL
  } else {
    process.env.EXPO_PUBLIC_PROXY_URL = ORIGINAL_PROXY_URL
  }
})

describe('resolveSolanaCluster', () => {
  it('defaults to solana:mainnet when unset or blank', () => {
    delete process.env.EXPO_PUBLIC_SOLANA_CLUSTER
    expect(resolveSolanaCluster().id).toBe('solana:mainnet')
    expect(resolveSolanaCluster(undefined).id).toBe('solana:mainnet')
    expect(resolveSolanaCluster('   ').id).toBe('solana:mainnet')
  })

  it('maps mainnet-beta and mainnet aliases to solana:mainnet', () => {
    expect(resolveSolanaCluster('mainnet-beta').id).toBe('solana:mainnet')
    expect(resolveSolanaCluster('MAINNET-BETA').id).toBe('solana:mainnet')
    expect(resolveSolanaCluster('mainnet').id).toBe('solana:mainnet')
    expect(resolveSolanaCluster('solana:mainnet').id).toBe('solana:mainnet')
    expect(resolveSolanaCluster('solana:mainnet-beta').id).toBe('solana:mainnet')
  })

  it('maps devnet, testnet, and localnet values to their CAIP-2 chain ids', () => {
    expect(resolveSolanaCluster('devnet').id).toBe('solana:devnet')
    expect(resolveSolanaCluster('solana:devnet').id).toBe('solana:devnet')
    expect(resolveSolanaCluster('testnet').id).toBe('solana:testnet')
    expect(resolveSolanaCluster('solana:testnet').id).toBe('solana:testnet')
    expect(resolveSolanaCluster('localnet').id).toBe('solana:localnet')
    expect(resolveSolanaCluster('solana:localnet').id).toBe('solana:localnet')
  })

  it('reads EXPO_PUBLIC_SOLANA_CLUSTER from process.env when no argument is passed', () => {
    process.env.EXPO_PUBLIC_SOLANA_CLUSTER = 'devnet'
    expect(resolveSolanaCluster().id).toBe('solana:devnet')

    process.env.EXPO_PUBLIC_SOLANA_CLUSTER = 'mainnet-beta'
    expect(resolveSolanaCluster().id).toBe('solana:mainnet')
  })

  it('falls back to solana:mainnet for unknown cluster values', () => {
    expect(resolveSolanaCluster('unknown-cluster').id).toBe('solana:mainnet')
  })
})

describe('getConfiguredNetworks', () => {
  it('places the resolved cluster first without duplicates', () => {
    const mainnetNetworks = getConfiguredNetworks('mainnet-beta')
    expect(mainnetNetworks[0].id).toBe('solana:mainnet')
    expect(new Set(mainnetNetworks.map((n) => n.id)).size).toBe(4)

    const devnetNetworks = getConfiguredNetworks('devnet')
    expect(devnetNetworks[0].id).toBe('solana:devnet')
    expect(new Set(devnetNetworks.map((n) => n.id)).size).toBe(4)
  })
})

describe('AppConfig.identity', () => {
  it('uses tailpay MWA identity metadata with relative icon path', () => {
    expect(AppConfig.identity).toEqual({
      name: 'tailpay',
      uri: 'https://proxy-murex-pi.vercel.app',
      icon: 'icon.png',
    })
  })

  it('uses EXPO_PUBLIC_PROXY_URL when https and falls back to the deployed proxy otherwise', async () => {
    process.env.EXPO_PUBLIC_PROXY_URL = 'https://custom.tailpay.example///'
    vi.resetModules()
    const customMod = await import('@/constants/app-config')
    expect(customMod.AppConfig.identity).toEqual({
      name: 'tailpay',
      uri: 'https://custom.tailpay.example',
      icon: 'icon.png',
    })

    process.env.EXPO_PUBLIC_PROXY_URL = 'http://10.0.2.2:8787'
    vi.resetModules()
    const localMod = await import('@/constants/app-config')
    expect(localMod.AppConfig.identity).toEqual({
      name: 'tailpay',
      uri: 'https://proxy-murex-pi.vercel.app',
      icon: 'icon.png',
    })
  })
})
