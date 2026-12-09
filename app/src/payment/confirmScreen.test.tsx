import {
  type Address,
  generateKeyPair,
  getAddressFromPublicKey,
  getTransactionDecoder,
  getTransactionEncoder,
  signBytes,
} from '@solana/kit'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import PayConfirmScreen from '@/app/pay/confirm'
import PayPaidScreen from '@/app/pay/paid'
import { MOCK_MINTS } from '@/src/api'
import { TokenScore } from '@/src/engine/types'
import { PaymentExecutionResult } from '@/src/payment/types'
import { SolanaPayTransferRequest, USDC_MAINNET_MINT } from '@/src/solanaPay/types'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'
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

const walletHolder = vi.hoisted(() => ({
  current: null as MockWalletState | null,
}))

const payFlowHolder = vi.hoisted(() => ({
  executionResult: null as PaymentExecutionResult | null,
  parsedRequest: null as SolanaPayTransferRequest | null,
  resetPayFlow: vi.fn(),
  selectedToken: null as TokenScore | null,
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
  useRouter: () => routerMock,
}))

vi.mock('@/components/seeker-wallet-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/seeker-wallet-provider')>()),
  useSeekerWallet: () => walletHolder.current,
}))

vi.mock('@/src/state/pay-flow-context', () => ({
  usePayFlow: () => payFlowHolder,
}))

vi.mock('@/src/state/settings-context', () => ({
  useSettings: () => settingsHolder,
}))

vi.mock('@/src/api/proxyClient', () => ({
  proxyClient: proxyClientMock,
}))

const SAMPLE_TOKEN: TokenScore = {
  locked: false,
  mint: MOCK_MINTS.WIF,
  paymentCost: 0.1012,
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
    }

    const screen = await render(<PayPaidScreen />)

    expect(screen.getByTestId('paid-screen-title').props.children).not.toBe('Paid')
    expect(screen.getByTestId('paid-screen-subtitle').props.children).toBe('Simulation successful, no payment was sent')
  })
})
