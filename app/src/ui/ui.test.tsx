import AsyncStorage from '@react-native-async-storage/async-storage'
import { fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Pressable, Text } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { darkColors, lightColors, resolveColorScheme, THEME_STORAGE_KEY, ThemeProvider, useTheme } from '@/src/theme'
import { avatarColorForMint, Badge, Button, Notice, RISK_LABEL_TEXT, RiskBadge, Sheet, TokenAvatar } from '@/src/ui'

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

function ThemeProbe() {
  const { colors, preference, scheme, setPreference } = useTheme()
  return (
    <>
      <Text testID="scheme">{scheme}</Text>
      <Text testID="preference">{preference}</Text>
      <Text testID="background">{colors.background}</Text>
      <Pressable onPress={() => setPreference('dark')} testID="go-dark" />
    </>
  )
}

describe('resolveColorScheme', () => {
  it('follows the phone unless the user picked a theme', () => {
    expect(resolveColorScheme('system', 'dark')).toBe('dark')
    expect(resolveColorScheme('system', 'light')).toBe('light')
    expect(resolveColorScheme('system', null)).toBe('light')
    expect(resolveColorScheme('light', 'dark')).toBe('light')
    expect(resolveColorScheme('dark', 'light')).toBe('dark')
  })
})

describe('ThemeProvider', () => {
  beforeEach(async () => {
    await AsyncStorage.clear()
  })

  it('saves the chosen theme and switches the colors', async () => {
    const screen = await render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('preference').props.children).toBe('system')

    await fireEvent.press(screen.getByTestId('go-dark'))

    expect(screen.getByTestId('scheme').props.children).toBe('dark')
    expect(screen.getByTestId('background').props.children).toBe(darkColors.background)
    await waitFor(async () => expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe('dark'))
  })

  it('restores a saved theme', async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, 'dark')
    const saved = await render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    )
    await waitFor(() => expect(saved.getByTestId('scheme').props.children).toBe('dark'))
  })

  it('ignores an unknown saved value', async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, 'purple')
    const unknown = await render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>,
    )
    await waitFor(() => expect(unknown.getByTestId('preference').props.children).toBe('system'))
    expect(unknown.getByTestId('background').props.children).toBe(lightColors.background)
  })
})

describe('Button', () => {
  it('calls onPress when enabled', async () => {
    const onPress = vi.fn()
    const screen = await render(<Button label="Pay" onPress={onPress} testID="pay" />)
    await fireEvent.press(screen.getByTestId('pay'))
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Pay')).toBeTruthy()
  })

  it('ignores presses while disabled', async () => {
    const onPress = vi.fn()
    const disabled = await render(<Button disabled label="Pay" onPress={onPress} testID="pay" />)
    await fireEvent.press(disabled.getByTestId('pay'))
    expect(onPress).not.toHaveBeenCalled()
  })

  it('ignores presses while loading and shows a spinner', async () => {
    const onPress = vi.fn()
    const loading = await render(<Button label="Pay" loading onPress={onPress} testID="pay" />)
    await fireEvent.press(loading.getByTestId('pay'))
    expect(loading.getByTestId('pay-spinner')).toBeTruthy()
    expect(loading.getByTestId('pay').props.accessibilityState).toMatchObject({ busy: true, disabled: true })

    expect(onPress).not.toHaveBeenCalled()
  })
})

describe('Badges and notices', () => {
  it('spells out the risk level in words', async () => {
    const screen = await render(
      <>
        <RiskBadge risk="green" />
        <RiskBadge risk="yellow" />
        <RiskBadge risk="red" />
        <Badge label="Locked" icon="lock" />
      </>,
    )
    expect(screen.getByText(RISK_LABEL_TEXT.green)).toBeTruthy()
    expect(screen.getByText(RISK_LABEL_TEXT.yellow)).toBeTruthy()
    expect(screen.getByText(RISK_LABEL_TEXT.red)).toBeTruthy()
    expect(screen.getByText('Locked')).toBeTruthy()
  })

  it('renders a notice with its action', async () => {
    const onRetry = vi.fn()
    const screen = await render(
      <Notice message="Could not load rates." testID="notice" title="Error" tone="danger">
        <Button label="Retry" onPress={onRetry} testID="retry" />
      </Notice>,
    )
    expect(screen.getByText('Could not load rates.')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('TokenAvatar', () => {
  it('keeps the same color for a mint and shows the first letter', async () => {
    expect(avatarColorForMint(BONK_MINT)).toBe(avatarColorForMint(BONK_MINT))
    const screen = await render(<TokenAvatar mint={BONK_MINT} symbol="bonk" />)
    // The mark is decorative (hidden from screen readers), so the query includes hidden elements.
    expect(screen.getByText('B', { includeHiddenElements: true })).toBeTruthy()
  })
})

describe('Sheet', () => {
  it('closes from the close button', async () => {
    const onClose = vi.fn()
    const open = await render(
      <Sheet onClose={onClose} testID="sheet" title="Actions" visible>
        <Text>Body</Text>
      </Sheet>,
    )
    expect(open.getByText('Body')).toBeTruthy()
    await fireEvent.press(open.getByTestId('sheet-close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('cannot be closed while it is not dismissable', async () => {
    const onClose = vi.fn()
    const locked = await render(
      <Sheet dismissable={false} onClose={onClose} testID="sheet" title="Signing" visible>
        <Text>Body</Text>
      </Sheet>,
    )
    expect(locked.queryByTestId('sheet-close')).toBeNull()
    await fireEvent.press(locked.getByTestId('sheet-backdrop'))
    expect(onClose).not.toHaveBeenCalled()
  })
})
