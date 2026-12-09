import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { Linking } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PayScanOrPasteScreen from '@/app/pay/index'
import PayScanScreen from '@/app/pay/scan'
import { buildSolanaPayUrl, USDC_MAINNET_MINT } from '@/src/solanaPay'

const RECIPIENT = 'GkwFnmMDvn3HGMpJpWBg8tgJxr3NxNvg3AXxvXVPbRGJ'

interface FakePermission {
  granted: boolean
  canAskAgain: boolean
}

const routerMock = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }))

const cameraHolder = vi.hoisted(() => ({
  onBarcodeScanned: null as null | ((result: { data: string; type: string }) => void),
  permission: null as FakePermission | null,
  requestPermission: vi.fn(),
}))

const payFlowHolder = vi.hoisted(() => ({
  setParsedRequest: vi.fn(),
  setSelectedToken: vi.fn(),
}))

vi.mock('expo-router', () => ({ useRouter: () => routerMock }))

// The real camera needs native hardware; this stand-in exposes the scan callback to the test.
vi.mock('expo-camera', async () => {
  const { View } = await import('react-native')
  return {
    CameraView: (props: { onBarcodeScanned?: (result: { data: string; type: string }) => void; testID?: string }) => {
      cameraHolder.onBarcodeScanned = props.onBarcodeScanned ?? null
      return <View testID={props.testID} />
    },
    useCameraPermissions: () => [cameraHolder.permission, cameraHolder.requestPermission],
  }
})

vi.mock('@/src/state/pay-flow-context', () => ({ usePayFlow: () => payFlowHolder }))

const VALID_QR = buildSolanaPayUrl({
  amount: '0.10',
  label: 'Coffee Stand',
  recipient: RECIPIENT,
  splToken: USDC_MAINNET_MINT,
}).url

async function scan(data: string) {
  await act(async () => {
    cameraHolder.onBarcodeScanned?.({ data, type: 'qr' })
  })
}

describe('PayScanScreen', () => {
  beforeEach(() => {
    routerMock.back.mockReset()
    routerMock.push.mockReset()
    routerMock.replace.mockReset()
    payFlowHolder.setParsedRequest.mockReset()
    payFlowHolder.setSelectedToken.mockReset()
    cameraHolder.onBarcodeScanned = null
    cameraHolder.permission = { canAskAgain: true, granted: true }
    cameraHolder.requestPermission.mockReset()
  })

  it('opens the token list for a valid Solana Pay QR and handles it only once', async () => {
    const screen = await render(<PayScanScreen />)
    expect(screen.getByTestId('scan-camera')).toBeTruthy()

    await scan(VALID_QR)
    await scan(VALID_QR)

    expect(payFlowHolder.setSelectedToken).toHaveBeenCalledWith(null)
    expect(payFlowHolder.setParsedRequest).toHaveBeenCalledTimes(1)
    expect(payFlowHolder.setParsedRequest).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '0.10', recipient: RECIPIENT, splToken: USDC_MAINNET_MINT }),
    )
    expect(routerMock.replace).toHaveBeenCalledTimes(1)
    expect(routerMock.replace).toHaveBeenCalledWith('/pay/tokens')
  })

  it('shows an error for a non-Solana-Pay QR and keeps scanning', async () => {
    const screen = await render(<PayScanScreen />)

    await scan('https://example.com/menu')

    expect(screen.getByTestId('scan-error').props.children).toMatch(/INVALID_SCHEME|Unsupported link/)
    expect(routerMock.replace).not.toHaveBeenCalled()

    await scan(VALID_QR)
    expect(routerMock.replace).toHaveBeenCalledWith('/pay/tokens')
  })

  it('asks for camera permission once on open and offers an Allow button', async () => {
    cameraHolder.permission = { canAskAgain: true, granted: false }

    const screen = await render(<PayScanScreen />)

    expect(cameraHolder.requestPermission).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('scan-camera')).toBeNull()

    await fireEvent.press(screen.getByTestId('scan-allow-camera'))
    expect(cameraHolder.requestPermission).toHaveBeenCalledTimes(2)
  })

  it('points to system settings when permission is permanently denied', async () => {
    cameraHolder.permission = { canAskAgain: false, granted: false }
    const openSettings = vi.spyOn(Linking, 'openSettings').mockResolvedValue(undefined)

    const screen = await render(<PayScanScreen />)

    expect(cameraHolder.requestPermission).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByTestId('scan-open-settings'))
    expect(openSettings).toHaveBeenCalledTimes(1)

    await fireEvent.press(screen.getByTestId('scan-paste-instead'))
    expect(routerMock.back).toHaveBeenCalledTimes(1)
  })

  it('waits while the permission status is loading', async () => {
    cameraHolder.permission = null

    const screen = await render(<PayScanScreen />)

    expect(screen.getByTestId('scan-permission-loading')).toBeTruthy()
    expect(screen.queryByTestId('scan-camera')).toBeNull()
  })
})

describe('PayScanOrPasteScreen', () => {
  it('opens the scanner from the Scan QR Code button', async () => {
    const screen = await render(<PayScanOrPasteScreen />)

    await fireEvent.press(screen.getByTestId('pay-scan-qr'))

    expect(routerMock.push).toHaveBeenCalledWith('/pay/scan')
  })
})
