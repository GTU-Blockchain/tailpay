import {
  type Address,
  generateKeyPair,
  getAddressFromPublicKey,
  getBase64Decoder,
  getTransactionDecoder,
  getTransactionEncoder,
  signBytes,
} from '@solana/kit'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Linking } from 'react-native'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import PayConfirmScreen from '@/app/pay/confirm'
import PayPaidScreen from '@/app/pay/paid'
import SettingsScreen from '@/app/settings'
import { MOCK_MINTS } from '@/src/api'
import { SelectedToken } from '@/src/engine/types'
import { SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE } from '@/src/payment/confirmFlow'
import { PaymentExecutionResult, UNKNOWN_PAYMENT_STATUS_MESSAGE } from '@/src/payment/types'
import { SolanaPayTransferRequest, USDC_MAINNET_MINT } from '@/src/solanaPay/types'
import { SettingsProvider } from '@/src/state/settings-context'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
const base64Decoder = getBase64Decoder()
const transactionDecoder = getTransactionDecoder()
const transactionEncoder = getTransactionEncoder()

interface MockWalletState {
  account?: { address: Address; label: string }
  chain: string
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  sendTransactions: ReturnType<typeof vi.fn>
  signMessages: ReturnType<typeof vi.fn>
  signTransactions: ReturnType<typeof vi.fn>
}

const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}))

const navigationMock = vi.hoisted(() => ({
  addListener: vi.fn(() => () => {}),
}))

const walletHolder = vi.hoisted(() => ({
  current: null as MockWalletState | null,
}))

const payFlowHolder = vi.hoisted(() => ({
  executionResult: null as PaymentExecutionResult | null,
  parsedRequest: null as SolanaPayTransferRequest | null,
  resetPayFlow: vi.fn(),
  selectedToken: null as SelectedToken | null,
  setExecutionResult: vi.fn(),
}))

const settingsHolder = vi.hoisted(() => ({
  setSimulateOnly: vi.fn(),
  simulateOnly: true,
}))

const proxyClientMock = vi.hoisted(() => ({
  buildSwap: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('expo-router', () => ({
  useNavigation: () => navigationMock,
  useRouter: () => routerMock,
}))

vi.mock('@/components/seeker-wallet-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/seeker-wallet-provider')>()),
  useSeekerWallet: () => walletHolder.current,
}))

vi.mock('@/src/state/pay-flow-context', () => ({
  usePayFlow: () => payFlowHolder,
}))

vi.mock('@/src/state/settings-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/state/settings-context')>()),
  useSettings: () => settingsHolder,
}))

vi.mock('@/src/api/proxyClient', () => ({
  proxyClient: proxyClientMock,
}))

const SAMPLE_TOKEN: SelectedToken = {
  costSource: 'jupiter',
  dataSource: 'mock',
  decimals: 6,
  locked: false,
  mint: MOCK_MINTS.WIF,
  paymentCost: 0.1012,
  priceUsd: 2.45,
  reasons: ['Lowest estimated payment cost', 'Deep liquidity on Raydium'],
  referenceConfidence: 0.95,
  riskLabel: 'green',
  symbol: 'WIF',
}

let keyPair: CryptoKeyPair
let walletAddress: Address

beforeAll(async () => {
  keyPair = await generateKeyPair()
  walletAddress = await getAddressFromPublicKey(keyPair.publicKey)
})

function makeWalletMock(overrides: Partial<MockWalletState> = {}): MockWalletState {
  return {
    account: { address: walletAddress, label: 'Throwaway Seeker' },
    chain: 'solana:mainnet',
    connect: vi.fn(async () => ({ address: walletAddress, label: 'Throwaway Seeker' })),
    disconnect: vi.fn(async () => {}),
    sendTransactions: vi.fn(async () => 'NeverCalled'),
    signMessages: vi.fn(async () => new Uint8Array()),
    signTransactions: vi.fn(async (payloads: Uint8Array[]) => [await signWithThrowaway(payloads[0])]),
    ...overrides,
  }
}

function makeJupResponse(query: { amount: string; inputMint: string; outputMint: string; taker: string }) {
  return {
    addressesByLookupTableAddress: {},
    blockhashWithMetadata: {
      blockhash: Array.from({ length: 32 }, (_, idx) => (idx + 9) % 256),
      lastValidBlockHeight: 350_000_000,
    },
    cleanupInstruction: null,
    computeBudgetInstructions: [
      { accounts: [], data: 'A3gRAAAAAAAA', programId: 'ComputeBudget111111111111111111111111111111' },
    ],
    inAmount: query.amount,
    inputMint: query.inputMint,
    otherAmountThreshold: '101000',
    otherInstructions: [],
    outAmount: '102000',
    outputMint: query.outputMint,
    priceImpactPct: '0.001',
    routePlan: [],
    setupInstructions: [],
    slippageBps: 100,
    swapInstruction: {
      accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
      data: 'AAAA',
      programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    },
    swapMode: 'ExactIn',
    tipInstruction: null,
    transactionVersion: 0,
  }
}

async function signWithThrowaway(wireBytes: Uint8Array): Promise<Uint8Array> {
  const decoded = transactionDecoder.decode(wireBytes)
  const signature = await signBytes(keyPair.privateKey, decoded.messageBytes)
  return new Uint8Array(
    transactionEncoder.encode({
      ...decoded,
      signatures: { [walletAddress]: signature },
    }),
  )
}

describe('PayConfirmScreen and PayPaidScreen', () => {
  const prevUseMocks = process.env.EXPO_PUBLIC_USE_MOCKS

  beforeEach(() => {
    process.env.EXPO_PUBLIC_USE_MOCKS = 'true'
    routerMock.push.mockReset()
    routerMock.replace.mockReset()
    payFlowHolder.setExecutionResult.mockReset()
    payFlowHolder.resetPayFlow.mockReset()
    payFlowHolder.executionResult = null
    payFlowHolder.parsedRequest = {
      amount: '0.10',
      label: 'Coffee Stand',
      recipient: RECIPIENT,
      references: [],
      splToken: USDC_MAINNET_MINT,
    }
    payFlowHolder.selectedToken = SAMPLE_TOKEN
    settingsHolder.simulateOnly = true
    walletHolder.current = makeWalletMock()

    proxyClientMock.buildSwap.mockReset()
    proxyClientMock.buildSwap.mockImplementation(async (query) => makeJupResponse(query))
    proxyClientMock.rpc.mockReset()
    proxyClientMock.rpc.mockResolvedValue({
      context: { slot: 300_000_000 },
      value: { err: null, logs: ['Program success'], unitsConsumed: 120_000 },
    })
  })

  afterEach(() => {
    if (prevUseMocks === undefined) {
      delete process.env.EXPO_PUBLIC_USE_MOCKS
    } else {
      process.env.EXPO_PUBLIC_USE_MOCKS = prevUseMocks
    }
  })

  it('offers Connect Wallet when disconnected and hides confirm action', async () => {
    walletHolder.current = makeWalletMock({ account: undefined })

    const screen = await render(<PayConfirmScreen />)

    expect(screen.getByTestId('confirm-connect-wallet')).toBeTruthy()
    expect(screen.queryByTestId('confirm-submit-button')).toBeNull()
    expect(screen.getByTestId('confirm-qr-recipient').props.children).toBe(RECIPIENT)
    expect(screen.getByTestId('confirm-qr-amount').props.children).toBe('0.10 USDC')
    expect(screen.getByText(/CoinGecko/i)).toBeTruthy()
    expect(screen.getByText(/Lowest estimated payment cost/)).toBeTruthy()

    await fireEvent.press(screen.getByTestId('confirm-connect-wallet'))
    expect(walletHolder.current.connect).toHaveBeenCalledTimes(1)
  })

  it('shows simulate-only signature notice and rejects native SOL requests on screen', async () => {
    payFlowHolder.parsedRequest = {
      amount: '0.5',
      recipient: RECIPIENT,
      references: [],
    }

    const screen = await render(<PayConfirmScreen />)

    expect(screen.getByTestId('confirm-mode-notice').props.children).toMatch(
      /wallet will ask for a signature.*will not send/i,
    )
    expect(screen.getByTestId('confirm-request-error').props.children).toMatch(/Native SOL payment requests/i)
    expect(screen.getByTestId('confirm-submit-button').props.accessibilityState?.disabled).toBe(true)
  })

  it('rejects non-mainnet cluster and disables confirmation', async () => {
    walletHolder.current = makeWalletMock({ chain: 'solana:devnet' })

    const screen = await render(<PayConfirmScreen />)

    expect(screen.getByText(/Switch wallet network to solana:mainnet/)).toBeTruthy()
    expect(screen.getByTestId('confirm-submit-button').props.accessibilityState?.disabled).toBe(true)
  })

  it('signs once, guards against double taps, and navigates to /pay/paid on successful simulation', async () => {
    let resolveQuote!: (value: ReturnType<typeof makeJupResponse>) => void
    proxyClientMock.buildSwap.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveQuote = resolve
        }),
    )

    const screen = await render(<PayConfirmScreen />)
    const button = screen.getByTestId('confirm-submit-button')

    // First tap starts the quote; a second tap while still in flight must be ignored.
    await fireEvent.press(button)
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))

    expect(proxyClientMock.buildSwap).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveQuote(
        makeJupResponse({
          amount: '41633',
          inputMint: MOCK_MINTS.WIF,
          outputMint: USDC_MAINNET_MINT,
          taker: walletAddress,
        }),
      )
    })

    await waitFor(() => {
      expect(routerMock.replace).toHaveBeenCalledWith('/pay/paid')
    })

    expect(walletHolder.current!.signTransactions).toHaveBeenCalledTimes(1)
    expect(walletHolder.current!.sendTransactions).not.toHaveBeenCalled()
    expect(payFlowHolder.setExecutionResult).toHaveBeenCalledWith(
      expect.objectContaining({ simulated: true, signature: null }),
    )
  })

  it('uses the selected live token decimals and priceUsd without mock fixtures', async () => {
    delete process.env.EXPO_PUBLIC_USE_MOCKS
    payFlowHolder.selectedToken = { ...SAMPLE_TOKEN, dataSource: 'live', priceUsd: 4.9 }

    const screen = await render(<PayConfirmScreen />)
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))

    await waitFor(() => {
      expect(routerMock.replace).toHaveBeenCalledWith('/pay/paid')
    })
    // Twice the mock WIF price, so the swap input is roughly half of the mock-priced amount (41633).
    const amount = Number(proxyClientMock.buildSwap.mock.calls[0][0].amount)
    expect(amount).toBeGreaterThan(15_000)
    expect(amount).toBeLessThan(25_000)
  })

  it('refuses to price a payment from mock-sourced token data when mocks are disabled', async () => {
    delete process.env.EXPO_PUBLIC_USE_MOCKS
    payFlowHolder.selectedToken = { ...SAMPLE_TOKEN, dataSource: 'mock' }

    const screen = await render(<PayConfirmScreen />)
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))

    const errorNode = await screen.findByTestId('confirm-error')
    expect(errorNode.props.children).toMatch(/Token data not available yet/)
    expect(proxyClientMock.buildSwap).not.toHaveBeenCalled()
    expect(walletHolder.current!.signTransactions).not.toHaveBeenCalled()
  })

  it('stays on confirm screen with error message when simulation fails', async () => {
    proxyClientMock.rpc.mockResolvedValueOnce({
      context: { slot: 300_000_000 },
      value: { err: { InstructionError: [4, { Custom: 1 }] }, logs: ['Program failed'] },
    })

    const screen = await render(<PayConfirmScreen />)
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))

    const errorNode = await screen.findByTestId('confirm-error')
    expect(errorNode.props.children).toMatch(/InstructionError/)
    expect(walletHolder.current!.signTransactions).not.toHaveBeenCalled()
    expect(routerMock.replace).not.toHaveBeenCalled()
  })

  it('shows clear message on user rejection and allows retry on confirm screen', async () => {
    walletHolder.current!.signTransactions.mockRejectedValueOnce(new Error('User rejected the request'))

    const screen = await render(<PayConfirmScreen />)
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))

    const errorNode = await screen.findByTestId('confirm-error')
    expect(errorNode.props.children).toMatch(/rejected or cancelled/i)
    expect(routerMock.replace).not.toHaveBeenCalled()

    // Retry succeeds on second tap
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))
    await waitFor(() => {
      expect(routerMock.replace).toHaveBeenCalledWith('/pay/paid')
    })
  })

  it('does not open wallet if confirm screen unmounts while quoting', async () => {
    let resolveQuote!: (value: ReturnType<typeof makeJupResponse>) => void
    proxyClientMock.buildSwap.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveQuote = resolve
        }),
    )

    const screen = await render(<PayConfirmScreen />)
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))
    await screen.unmount()

    await act(async () => {
      resolveQuote(
        makeJupResponse({
          amount: '41633',
          inputMint: MOCK_MINTS.WIF,
          outputMint: USDC_MAINNET_MINT,
          taker: walletAddress,
        }),
      )
    })

    expect(walletHolder.current!.signTransactions).not.toHaveBeenCalled()
    expect(routerMock.replace).not.toHaveBeenCalled()
  })

  it('PayPaidScreen in simulate mode says "Simulation successful, no payment was sent" and is NOT titled "Paid"', async () => {
    payFlowHolder.executionResult = {
      estimatedChangeUsdc: '0.0020',
      signature: null,
      simulated: true,
      solscanUrl: null,
      status: 'confirmed',
    }

    const screen = await render(<PayPaidScreen />)

    expect(screen.getByTestId('paid-screen-title').props.children).not.toBe('Paid')
    expect(screen.getByTestId('paid-screen-subtitle').props.children).toBe('Simulation successful, no payment was sent')
  })

  it('confirm screen in live mode clearly warns about real funds, shows amount+recipient on button, and blocks above cap', async () => {
    settingsHolder.simulateOnly = false
    payFlowHolder.parsedRequest = {
      amount: '0.50',
      recipient: RECIPIENT,
      references: [],
      splToken: USDC_MAINNET_MINT,
    }

    const screen = await render(<PayConfirmScreen />)

    expect(screen.getByTestId('confirm-mode-notice').props.children).toMatch(/LIVE MODE.*real mainnet funds/i)
    expect(screen.getByText(/Send 0\.50 USDC \(Real Money\) to GkwFnm…bRGJ/)).toBeTruthy()
    expect(screen.getByTestId('confirm-submit-button').props.accessibilityState?.disabled).toBe(false)

    // Above default 1.00 USDC cap -> error shown, button disabled
    payFlowHolder.parsedRequest = {
      amount: '2.50',
      recipient: RECIPIENT,
      references: [],
      splToken: USDC_MAINNET_MINT,
    }
    const overCapScreen = await render(<PayConfirmScreen />)
    expect(overCapScreen.getByTestId('confirm-cap-error').props.children).toMatch(/exceeds the live safety cap/i)
    expect(overCapScreen.getByTestId('confirm-submit-button').props.accessibilityState?.disabled).toBe(true)
  })

  it('PayPaidScreen renders live confirmed (Paid + Solscan Linking + actual/estimated deltas), unknown, and failed states honestly', async () => {
    const openUrlSpy = vi.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined)
    const sig = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d1234567890abcdef'
    const solscan = `https://solscan.io/tx/${sig}`

    // 1. Live confirmed with actual deltas
    payFlowHolder.executionResult = {
      actualChangeBaseUnits: '2500',
      actualChangeUsdc: '0.0025',
      actualInputSpentBaseUnits: '41633',
      actualInputSpentUi: '0.041633',
      changeIsEstimated: false,
      estimatedChangeUsdc: '0.0020',
      inputSpentIsEstimated: false,
      signature: sig,
      simulated: false,
      solscanUrl: solscan,
      status: 'confirmed',
    }
    const confirmedScreen = await render(<PayPaidScreen />)
    expect(confirmedScreen.getByTestId('paid-screen-title').props.children).toBe('Paid')
    expect(confirmedScreen.getByTestId('paid-change').props.children).toBe('+0.0025 USDC')
    expect(confirmedScreen.getByTestId('paid-input-spent').props.children).toBe('0.041633 WIF')
    await fireEvent.press(confirmedScreen.getByTestId('paid-solscan-link'))
    expect(openUrlSpy).toHaveBeenCalledWith(solscan)
    await confirmedScreen.unmount()

    // 2. Live confirmed with missing getTransaction -> clearly labelled "estimated"
    payFlowHolder.executionResult = {
      actualChangeUsdc: null,
      actualInputSpentUi: null,
      changeIsEstimated: true,
      estimatedChangeUsdc: '0.0020',
      estimatedInputSpentUi: '0.041633',
      inputSpentIsEstimated: true,
      signature: sig,
      simulated: false,
      solscanUrl: solscan,
      status: 'confirmed',
    }
    const estScreen = await render(<PayPaidScreen />)
    expect(estScreen.getByTestId('paid-change').props.children).toBe('+0.0020 USDC (estimated)')
    expect(estScreen.getByTestId('paid-input-spent').props.children).toBe('0.041633 WIF (estimated)')
    await estScreen.unmount()

    // 3. Live unknown -> NOT titled "Paid", shows exact warning + Solscan link
    payFlowHolder.executionResult = {
      changeIsEstimated: true,
      errorMessage: UNKNOWN_PAYMENT_STATUS_MESSAGE,
      estimatedChangeUsdc: '0.0020',
      signature: sig,
      simulated: false,
      solscanUrl: solscan,
      status: 'unknown',
    }
    const unknownScreen = await render(<PayPaidScreen />)
    expect(unknownScreen.getByTestId('paid-screen-title').props.children).not.toBe('Paid')
    expect(unknownScreen.getByTestId('paid-screen-subtitle').props.children).toBe(UNKNOWN_PAYMENT_STATUS_MESSAGE)
    expect(unknownScreen.getByTestId('paid-solscan-link')).toBeTruthy()
    await unknownScreen.unmount()

    // 4. Live failed -> NOT titled "Paid", shows chain failure reason + Solscan link
    payFlowHolder.executionResult = {
      changeIsEstimated: true,
      errorMessage: 'Transaction failed on-chain: InsufficientFunds',
      estimatedChangeUsdc: '0.0020',
      signature: sig,
      simulated: false,
      solscanUrl: solscan,
      status: 'failed',
    }
    const failedScreen = await render(<PayPaidScreen />)
    expect(failedScreen.getByTestId('paid-screen-title').props.children).toBe('Payment Failed')
    expect(failedScreen.getByTestId('paid-screen-subtitle').props.children).toMatch(/InsufficientFunds/)
    expect(failedScreen.getByTestId('paid-solscan-link')).toBeTruthy()
    openUrlSpy.mockRestore()
  })

  it('SettingsScreen defaults Simulation Mode ON and updates copy when disabled', async () => {
    settingsHolder.simulateOnly = true
    const screen = await render(
      <SettingsProvider>
        <SettingsScreen />
      </SettingsProvider>,
    )
    const onSwitch = screen.getByTestId('simulate-only-switch')
    expect(onSwitch.props.value ?? onSwitch.props.on ?? onSwitch.props.accessibilityState?.checked).toBe(true)
    expect(screen.getByText(/never send mainnet transactions/i)).toBeTruthy()
    await screen.unmount()

    settingsHolder.simulateOnly = false
    const liveScreen = await render(
      <SettingsProvider>
        <SettingsScreen />
      </SettingsProvider>,
    )
    const offSwitch = liveScreen.getByTestId('simulate-only-switch')
    expect(offSwitch.props.value ?? offSwitch.props.on ?? offSwitch.props.accessibilityState?.checked).toBe(false)
    expect(liveScreen.getByText(/LIVE MAINNET.*real mainnet transactions/i)).toBeTruthy()
  })

  it('requires an extra explicit confirm tap on confirm screen when atomic tx fails at maxAccounts=20', async () => {
    // 960 bytes swap data: atomic tx (with ATA + transferChecked) exceeds 1232 bytes at maxAccounts=20,
    // while Tx A (swap-only, without ATA + transferChecked) fits <= 1232 bytes!
    const swapPayloadB64 = base64Decoder.decode(new Uint8Array(960).fill(0xab))
    proxyClientMock.buildSwap.mockImplementation(async (query) => ({
      ...makeJupResponse(query),
      swapInstruction: {
        accounts: [{ isSigner: true, isWritable: false, pubkey: query.taker }],
        data: swapPayloadB64,
        programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
      },
    }))
    walletHolder.current!.signTransactions.mockImplementation(async (payloads: Uint8Array[]) =>
      Promise.all(payloads.map((p) => signWithThrowaway(p))),
    )

    const screen = await render(<PayConfirmScreen />)

    // First tap: tries atomic -> fails at maxAccounts=20 -> shows non-atomic warning, does NOT open wallet.
    await fireEvent.press(screen.getByTestId('confirm-submit-button'))

    expect(await screen.findByTestId('confirm-two-tx-warning', undefined, { timeout: 6_000 })).toBeTruthy()
    expect(screen.getByText(/you keep the USDC in your wallet and the recipient is not paid/i)).toBeTruthy()
    expect(walletHolder.current!.signTransactions).not.toHaveBeenCalled()

    // Second explicit tap: signs [A, B] in one wallet prompt and navigates to /pay/paid.
    await fireEvent.press(screen.getByTestId('confirm-two-tx-button'))

    await waitFor(
      () => {
        expect(routerMock.replace).toHaveBeenCalledWith('/pay/paid')
      },
      { timeout: 6_000 },
    )
    expect(walletHolder.current!.signTransactions).toHaveBeenCalledTimes(1)
    expect(walletHolder.current!.signTransactions.mock.calls[0][0]).toHaveLength(2)
  }, 15_000)

  it('PayPaidScreen displays both fallback steps, user-keeps-USDC banner, and simulate-only note', async () => {
    const sigA = 'SwapSig111111111111111111111111111111111111111111111111111111111111111111'
    const urlA = `https://solscan.io/tx/${sigA}`

    // 1. Live failure on Tx 2 after Tx 1 confirmed -> shows both steps + user keeps USDC notice
    payFlowHolder.executionResult = {
      changeIsEstimated: true,
      errorMessage: 'Swap (Tx 1) confirmed and you keep the USDC, but Transfer (Tx 2) blockhash expired.',
      estimatedChangeUsdc: '0.0020',
      signature: sigA,
      simulated: false,
      solscanUrl: urlA,
      status: 'failed',
      twoTxFallback: {
        isFallback: true,
        swapStep: { signature: sigA, solscanUrl: urlA, status: 'confirmed' },
        transferStep: { errorMessage: 'Blockhash expired', signature: null, solscanUrl: null, status: 'expired' },
        userKeepsUsdc: true,
      },
    }
    const failedTwoTxScreen = await render(<PayPaidScreen />)
    expect(failedTwoTxScreen.getByTestId('paid-two-tx-steps')).toBeTruthy()
    expect(failedTwoTxScreen.getByTestId('paid-swap-status').props.children).toBe('CONFIRMED')
    expect(failedTwoTxScreen.getByTestId('paid-transfer-status').props.children).toBe('EXPIRED')
    expect(failedTwoTxScreen.getByTestId('paid-swap-solscan-link')).toBeTruthy()
    expect(failedTwoTxScreen.getByTestId('paid-user-keeps-usdc').props.children).toMatch(
      /you keep the USDC.*recipient was not paid/i,
    )
    await failedTwoTxScreen.unmount()

    // 2. Simulate-only two-tx fallback with honest insufficient-funds note
    payFlowHolder.executionResult = {
      changeIsEstimated: true,
      estimatedChangeUsdc: '0.0020',
      signature: null,
      simulated: true,
      solscanUrl: null,
      status: 'confirmed',
      twoTxFallback: {
        isFallback: true,
        swapStep: { signature: null, solscanUrl: null, status: 'simulated' },
        transferSimulationNote: SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE,
        transferStep: {
          errorMessage: SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE,
          signature: null,
          solscanUrl: null,
          status: 'simulated',
        },
        userKeepsUsdc: false,
      },
    }
    const simTwoTxScreen = await render(<PayPaidScreen />)
    expect(simTwoTxScreen.getByTestId('paid-screen-title').props.children).toBe('Simulation Complete')
    expect(simTwoTxScreen.getByTestId('paid-two-tx-sim-note').props.children).toBe(SIMULATE_ONLY_TWO_TX_TRANSFER_NOTE)
  })
})
