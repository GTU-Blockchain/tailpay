import React, { useState } from 'react'
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { BackButton, PrimaryButton, SecondaryButton } from '../components/Buttons'
import { ErrorCircleIcon } from '../components/Icons'
import { Footer, PageTitle, Screen, TopBar } from '../components/Layout'
import { Txt, txtStyle } from '../components/Txt'
import { parseSolanaPayUrl } from '../lib/solanaPay'
import type { ScreenProps } from '../navigation/types'
import { useAppState } from '../state/AppState'
import { useTheme } from '../theme/ThemeProvider'

export function PasteScreen({ navigation, route }: ScreenProps<'Paste'>) {
  const t = useTheme()
  const { dispatch } = useAppState()
  const [value, setValue] = useState(route.params?.variant === 'error' ? 'https://kronotrop.coffee/pay/4.50' : '')
  const [forceError, setForceError] = useState(false)
  const [focused, setFocused] = useState(false)

  const trimmed = value.trim()
  const notSolana = trimmed.length > 0 && !trimmed.toLowerCase().startsWith('solana:')
  const showError = notSolana || forceError

  const onChange = (v: string) => {
    setValue(v)
    setForceError(false)
  }

  const paste = async () => {
    const text = await Clipboard.getStringAsync()
    onChange(text)
  }

  const submit = () => {
    const request = parseSolanaPayUrl(trimmed)
    if (!request) {
      setForceError(true)
      return
    }
    dispatch({ type: 'setRequest', request })
    navigation.replace('Quoting')
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <TopBar>
          <BackButton onPress={() => navigation.goBack()} />
        </TopBar>
        <PageTitle title="Paste a link" sub="Enter a Solana Pay link from a shop or message." />
        <View style={styles.body}>
          <TextInput
            value={value}
            onChangeText={onChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={Platform.OS === 'ios' ? 'url' : 'default'}
            placeholder={'solana:7xKp9m…'}
            placeholderTextColor={t.muted}
            accessibilityLabel="Payment link"
            style={[
              txtStyle(15, 400, 0, 1.45),
              styles.input,
              {
                color: t.ink,
                backgroundColor: t.surfacePanel,
                borderColor: showError || focused ? t.ink : t.hairlineStrong,
                borderWidth: showError ? 2 : 1.5,
              },
            ]}
          />
          {showError ? (
            <View style={styles.error} accessibilityRole="alert">
              <View style={{ marginTop: 2 }}>
                <ErrorCircleIcon color={t.ink} />
              </View>
              <Txt size={14} weight={600} lh={1.4} style={{ flex: 1 }}>
                {notSolana
                  ? 'This isn’t a payment link. It should start with solana:'
                  : 'This link is missing an address or amount.'}
              </Txt>
            </View>
          ) : null}
          <View style={styles.inline}>
            <Txt size={14} muted lh={1.35}>
              Starts with solana:
            </Txt>
            <SecondaryButton label="Paste" onPress={paste} style={{ width: 'auto', minWidth: 104 }} />
          </View>
        </View>
        <Footer style={{ paddingTop: 16 }}>
          <PrimaryButton label="Continue" onPress={submit} />
        </Footer>
      </Screen>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  body: { marginTop: 22, paddingHorizontal: 20, gap: 12 },
  input: {
    minHeight: 118,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    borderRadius: 14,
    textAlignVertical: 'top',
  },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingTop: 2 },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 4 },
})
