import React from 'react'
import { Linking, StyleSheet, View } from 'react-native'
import { BackButton, PrimaryButton, SecondaryButton } from '../components/Buttons'
import { CameraOffIcon } from '../components/Icons'
import { BodyCopy, Footer, Screen, TopBar } from '../components/Layout'
import { Txt } from '../components/Txt'
import type { ScreenProps } from '../navigation/types'
import { useTheme } from '../theme/ThemeProvider'

export function CamDeniedScreen({ navigation }: ScreenProps<'CamDenied'>) {
  const t = useTheme()
  return (
    <Screen>
      <TopBar>
        <BackButton icon="close" label="Close" onPress={() => navigation.popToTop()} />
      </TopBar>
      <View style={styles.body}>
        <View style={{ marginBottom: 20 }}>
          <CameraOffIcon color={t.muted} />
        </View>
        <Txt size={24} weight={700} ls={-0.025} lh={1.15}>
          Camera access is off
        </Txt>
        <BodyCopy>
          Allow camera access in your phone settings to scan Solana Pay codes, or paste a payment link instead.
        </BodyCopy>
      </View>
      <Footer>
        <PrimaryButton label="Open settings" onPress={() => Linking.openSettings()} />
        <SecondaryButton
          label="Paste a link instead"
          onPress={() => navigation.navigate('Paste', { variant: 'empty' })}
        />
      </Footer>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { marginVertical: 'auto', paddingHorizontal: 24, paddingBottom: 36, alignItems: 'flex-start' },
})
