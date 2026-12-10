import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import RequestMoneyScreen from '@/app/request/index'
import { ProxyApiError } from '@/src/api/proxyClient'
import { parseSolanaPayUrl } from '@/src/solanaPay'

const WALLET_ADDRESS = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))

const walletHolder = vi.hoisted(() => ({
  current: null as null | {
    account?: { address: string; label: string }
    chain: string
    connect: ReturnType<typeof vi.fn>
  },
}))

const payFlowHolder = vi.hoisted(() => ({ setRequestSnapshot: vi.fn() }))

const proxyClientMock = vi.hoisted(() => ({ getFiatRates: vi.fn(), useMocks: false }))

vi.mock('expo-router', () => ({ useRouter: () => routerMock }))

vi.mock('@/components/seeker-wallet-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/seeker-wallet-provider')>()),
  useSeekerWallet: () => walletHolder.current,
}))

vi.mock('@/src/state/pay-flow-context', () => ({ usePayFlow: () => payFlowHolder }))

vi.mock('@/src/api/proxyClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/api/proxyClient')>()),
  proxyClient: proxyClientMock,
}))

// The QR drawing is not under test; the URL is shown as text next to it.
vi.mock('@/src/components/QrCodeView', async () => {
  const { View } = await import('react-native')
  return { QrCodeView: () => <View testID="qr-code" /> }
})

const LIVE_RATES = { base: 'usd-coin', cached: false, lastUpdatedAt: 1, rates: { eur: 0.85, try: 51, usd: 1 } }

/** Fresh query cache per test; the wrapper keeps the provider across rerenders. */
async function renderScreen() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  return render(<RequestMoneyScreen />, { wrapper })
}

describe('RequestMoneyScreen', () => {
  beforeEach(() => {
    routerMock.push.mockReset()
    payFlowHolder.setRequestSnapshot.mockReset()
    proxyClientMock.getFiatRates.mockReset()
    walletHolder.current = {
      account: { address: WALLET_ADDRESS, label: 'Test' },
      chain: 'solana:mainnet',
      connect: vi.fn(),
    }
  })

  it('builds the QR for the connected wallet with the live CoinGecko rate', async () => {
    proxyClientMock.getFiatRates.mockResolvedValue(LIVE_RATES)
    const screen = await renderScreen()

    await fireEvent.press(await screen.findByText('TRY'))
    await fireEvent.changeText(screen.getByTestId('request-amount-input'), '51')
    await fireEvent.press(screen.getByTestId('request-generate'))

    const url = screen.getByTestId('request-qr-url').props.children as string
    const parsed = parseSolanaPayUrl(url)
    if (!parsed.ok || parsed.type !== 'transfer') throw new Error('QR URL did not parse as a transfer')
    expect(parsed.request.recipient).toBe(WALLET_ADDRESS)
    expect(parsed.request.amount).toBe('1')
    expect(payFlowHolder.setRequestSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ fiatAmount: '51', fiatCurrency: 'TRY', usdcAmount: '1' }),
    )
  })

  it('does not build a QR without a connected wallet and offers to connect', async () => {
    proxyClientMock.getFiatRates.mockResolvedValue(LIVE_RATES)
    walletHolder.current = { chain: 'solana:mainnet', connect: vi.fn().mockResolvedValue(undefined) }
    const screen = await renderScreen()

    await screen.findByTestId('request-converted')
    expect(screen.getByTestId('request-connect')).toBeTruthy()
    expect(screen.queryByTestId('request-generate')).toBeNull()
    expect(screen.queryByTestId('request-qr')).toBeNull()

    await fireEvent.press(screen.getByTestId('request-connect-wallet'))
    await waitFor(() => expect(walletHolder.current?.connect).toHaveBeenCalledTimes(1))
    expect(payFlowHolder.setRequestSnapshot).not.toHaveBeenCalled()
  })

  it('does not build a QR when the rate cannot be loaded, and can retry', async () => {
    proxyClientMock.getFiatRates.mockRejectedValue(new ProxyApiError(502, 'UPSTREAM_ERROR', 'upstream down'))
    const screen = await renderScreen()

    await screen.findByTestId('request-rates-error')
    await fireEvent.press(screen.getByTestId('request-generate'))
    expect(screen.queryByTestId('request-qr')).toBeNull()
    expect(payFlowHolder.setRequestSnapshot).not.toHaveBeenCalled()

    proxyClientMock.getFiatRates.mockResolvedValue(LIVE_RATES)
    await fireEvent.press(screen.getByTestId('request-rates-retry'))
    await screen.findByTestId('request-converted')
  })

  it('does not build a QR when the selected currency has no rate', async () => {
    proxyClientMock.getFiatRates.mockResolvedValue({ ...LIVE_RATES, rates: { eur: 0.85, usd: 1 } })
    const screen = await renderScreen()

    await screen.findByTestId('request-converted')
    await fireEvent.press(screen.getByText('TRY'))
    expect(screen.getByTestId('request-rates-error')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('request-generate'))
    expect(screen.queryByTestId('request-qr')).toBeNull()
  })

  it('shows a loading state until the rate arrives', async () => {
    proxyClientMock.getFiatRates.mockReturnValue(new Promise(() => {}))
    const screen = await renderScreen()

    expect(screen.getByTestId('request-rates-loading')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('request-generate'))
    expect(screen.queryByTestId('request-qr')).toBeNull()
  })

  it('hides the QR when the wallet disconnects', async () => {
    proxyClientMock.getFiatRates.mockResolvedValue(LIVE_RATES)
    const screen = await renderScreen()

    await screen.findByTestId('request-converted')
    await fireEvent.press(screen.getByTestId('request-generate'))
    expect(screen.getByTestId('request-qr')).toBeTruthy()

    walletHolder.current = { chain: 'solana:mainnet', connect: vi.fn() }
    await screen.rerender(<RequestMoneyScreen />)
    expect(screen.queryByTestId('request-qr')).toBeNull()
  })
})
