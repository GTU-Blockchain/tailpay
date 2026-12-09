import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PayTokenListScreen from '@/app/pay/tokens'
import { MOCK_MINTS } from '@/src/api'
import { SelectedToken } from '@/src/engine/types'
import { SolanaPayTransferRequest, USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const TEST_ADDRESS = 'GsbwXfJraMomNxBcjK9jJ3YuPBQTd7pTvbwEfJvvZoP1'

/** Fresh query cache per test with one retry, matching the screen's own retry setting. */
async function renderScreen() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <PayTokenListScreen />
    </QueryClientProvider>,
  )
}

const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

const walletHolder = vi.hoisted(() => ({
  current: null as null | {
    account?: { address: string; label: string }
    chain: string
    connect: ReturnType<typeof vi.fn>
  },
}))

const payFlowHolder = vi.hoisted(() => ({
  parsedRequest: null as SolanaPayTransferRequest | null,
  setSelectedToken: vi.fn<(token: SelectedToken | null) => void>(),
}))

const proxyClientMock = vi.hoisted(() => ({
  getPools: vi.fn(),
  getPrices: vi.fn(),
  rpc: vi.fn(),
  useMocks: false,
}))

vi.mock('expo-router', () => ({ useRouter: () => routerMock }))

vi.mock('@/components/seeker-wallet-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/seeker-wallet-provider')>()),
  useSeekerWallet: () => walletHolder.current,
}))

vi.mock('@/src/state/pay-flow-context', () => ({ usePayFlow: () => payFlowHolder }))

vi.mock('@/src/api/proxyClient', () => ({ proxyClient: proxyClientMock }))

function mockLiveWallet() {
  proxyClientMock.rpc.mockImplementation(async (method: string) => {
    if (method === 'getBalance') return { value: 1_000_000_000 }
    return {
      value: [
        {
          account: {
            data: { parsed: { info: { mint: MOCK_MINTS.WIF, tokenAmount: { amount: '18500000', decimals: 6 } } } },
          },
        },
      ],
    }
  })
  proxyClientMock.getPools.mockResolvedValue({
    cached: false,
    network: 'solana',
    tokens: {
      [MOCK_MINTS.WIF]: {
        address: MOCK_MINTS.WIF,
        coingeckoCoinId: 'dogwifcoin',
        decimals: 6,
        imageUrl: null,
        name: 'dogwifhat',
        priceUsd: '2.40',
        symbol: 'WIF',
        topPools: [],
        totalReserveInUsd: '8500000',
        volume24hUsd: '15000000',
      },
    },
  })
  proxyClientMock.getPrices.mockResolvedValue({
    cached: false,
    network: 'solana',
    prices: {
      [MOCK_MINTS.WIF]: {
        h24PriceChangePercentage: '1.5',
        h24VolumeUsd: '15000000',
        priceUsd: '2.45',
        totalReserveInUsd: '8500000',
      },
    },
  })
}

describe('PayTokenListScreen', () => {
  beforeEach(() => {
    routerMock.push.mockReset()
    payFlowHolder.setSelectedToken.mockReset()
    payFlowHolder.parsedRequest = {
      amount: '0.10',
      label: 'Coffee Stand',
      recipient: 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ',
      references: [],
      splToken: USDC_MAINNET_MINT,
    }
    proxyClientMock.useMocks = false
    proxyClientMock.rpc.mockReset()
    proxyClientMock.getPools.mockReset()
    proxyClientMock.getPrices.mockReset()
    walletHolder.current = {
      account: { address: TEST_ADDRESS, label: 'Test' },
      chain: 'solana:mainnet',
      connect: vi.fn(async () => ({ address: TEST_ADDRESS, label: 'Test' })),
    }
    mockLiveWallet()
  })

  it('asks to connect the wallet before reading any balances', async () => {
    walletHolder.current!.account = undefined

    const screen = await renderScreen()

    expect(screen.getByTestId('tokens-connect')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('tokens-connect-wallet'))
    expect(walletHolder.current!.connect).toHaveBeenCalledTimes(1)
    expect(proxyClientMock.rpc).not.toHaveBeenCalled()
  })

  it('ranks real wallet tokens and selects them as live with real decimals and price', async () => {
    const screen = await renderScreen()

    await fireEvent.press(await screen.findByTestId('tokens-pay-recommended'))

    expect(screen.getByTestId('tokens-data-source').props.children).toContain('Live wallet data')
    expect(screen.getByTestId('coingecko-attribution')).toBeTruthy()
    expect(payFlowHolder.setSelectedToken).toHaveBeenCalledWith(
      expect.objectContaining({ dataSource: 'live', decimals: 6, mint: MOCK_MINTS.WIF, priceUsd: 2.45, symbol: 'WIF' }),
    )
    expect(routerMock.push).toHaveBeenCalledWith('/pay/confirm')
  })

  it('shows an error with a working retry when loading fails', async () => {
    proxyClientMock.getPrices.mockRejectedValue(new Error('CoinGecko unavailable'))

    const screen = await renderScreen()

    expect((await screen.findByTestId('tokens-error', {}, { timeout: 5000 })).props).toBeTruthy()
    expect(screen.getByText(/CoinGecko unavailable/)).toBeTruthy()

    mockLiveWallet()
    await fireEvent.press(screen.getByTestId('tokens-retry'))

    await waitFor(() => expect(screen.getByTestId('tokens-pay-recommended')).toBeTruthy(), { timeout: 5000 })
  })

  it('uses mock fixtures tagged as mock when EXPO_PUBLIC_USE_MOCKS is on', async () => {
    proxyClientMock.useMocks = true
    walletHolder.current!.account = undefined

    const screen = await renderScreen()

    expect(screen.getByTestId('tokens-data-source').props.children).toContain('Mock data')
    await fireEvent.press(screen.getByTestId('tokens-pay-recommended'))

    expect(payFlowHolder.setSelectedToken).toHaveBeenCalledWith(expect.objectContaining({ dataSource: 'mock' }))
    expect(proxyClientMock.rpc).not.toHaveBeenCalled()
  })
})
