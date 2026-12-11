/**
 * Development-only index of every screen and variant from the original design
 * gallery, so each state can be opened directly. Reachable from Settings in __DEV__.
 */
import React from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BackButton } from '../components/Buttons'
import { RightChevron } from '../components/Icons'
import { PageTitle, Screen, TopBar } from '../components/Layout'
import { Txt } from '../components/Txt'
import type { CoinId } from '../data/coins'
import type { ScreenProps } from '../navigation/types'
import { buildQuotes } from '../services/payments'
import { useAppState, type WalletVariant } from '../state/AppState'
import { usePracticeMode } from '../state/practice'
import { DEMO_REQUEST } from '../state/usePayment'
import { useTheme } from '../theme/ThemeProvider'

type Entry = { label: string; run: () => void }

export function DevGalleryScreen({ navigation }: ScreenProps<'DevGallery'>) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const { state, dispatch } = useAppState()
  const [, setPractice] = usePracticeMode()

  const seedPayment = (coinId: CoinId = 'bonk', practice = false) => {
    // Practice mode is the real simulate-only setting: the gallery may turn it on, never off.
    if (practice) setPractice(true)
    dispatch({ type: 'setRequest', request: DEMO_REQUEST })
    dispatch({ type: 'setQuotes', quotes: buildQuotes(DEMO_REQUEST, state.balances, state.coins) })
    dispatch({ type: 'selectCoin', coinId })
  }
  const wallet = (variant: WalletVariant) => {
    dispatch({ type: 'loadWalletVariant', variant })
    navigation.popToTop()
  }

  const groups: { title: string; items: Entry[] }[] = [
    {
      title: 'Ana akış',
      items: [
        { label: 'Ana ekran · Standart', run: () => wallet('standard') },
        { label: 'Ana ekran · Uzun rakam', run: () => wallet('large') },
        { label: 'Coin seçimi', run: () => (seedPayment(), navigation.navigate('Choose')) },
        {
          label: 'Tüm coinler',
          run: () => (seedPayment(), navigation.navigate('Choose'), navigation.navigate('AllCoins')),
        },
        { label: 'Onay', run: () => (seedPayment(), navigation.navigate('Confirm')) },
        { label: 'İki adımlı onay (SAMO)', run: () => (seedPayment('samo'), navigation.navigate('Confirm')) },
        {
          label: 'Ödendi',
          run: () => {
            seedPayment()
            const q = buildQuotes(DEMO_REQUEST, state.balances, state.coins).find((x) => x.coinId === 'bonk')
            if (q) dispatch({ type: 'completePayment', quote: q })
            navigation.navigate('Paid', { animate: true })
          },
        },
      ],
    },
    {
      title: 'Başlangıç',
      items: [
        { label: 'Cüzdan bağla', run: () => dispatch({ type: 'disconnect' }) },
        { label: 'Boş cüzdan', run: () => navigation.navigate('Empty') },
      ],
    },
    {
      title: 'Ödeme durumları',
      items: [
        { label: 'QR tara', run: () => navigation.navigate('Scan') },
        { label: 'Kamera izni yok', run: () => navigation.navigate('CamDenied') },
        { label: 'Bağlantı yapıştır · Hata', run: () => navigation.navigate('Paste', { variant: 'error' }) },
        { label: 'Bağlantı yapıştır · Boş', run: () => navigation.navigate('Paste', { variant: 'empty' }) },
        {
          label: 'Fiyatlar bulunuyor · 2 / 5',
          run: () => (seedPayment(), navigation.navigate('Quoting', { previewCount: 2 })),
        },
        { label: 'Fiyatlar bulunuyor · Oynat', run: () => (seedPayment(), navigation.navigate('Quoting')) },
        { label: 'Yeterli coin yok', run: () => (seedPayment(), navigation.navigate('NoCoin')) },
        {
          label: 'Cüzdan onayı',
          run: () => (seedPayment(), navigation.navigate('Sending', { previewPhase: 'wallet' })),
        },
        {
          label: 'Onaylanıyor',
          run: () => (seedPayment(), navigation.navigate('Sending', { previewPhase: 'confirming' })),
        },
        { label: 'Ödeme başarısız', run: () => (seedPayment(), navigation.navigate('Failed')) },
        { label: 'Durum belirsiz', run: () => (seedPayment(), navigation.navigate('Unknown')) },
        { label: 'Limit aşıldı', run: () => (seedPayment(), navigation.navigate('OverLimit')) },
        { label: 'Deneme modu · Sonuç', run: () => (seedPayment('bonk', true), navigation.navigate('PracticeResult')) },
        { label: 'Deneme modu · Onayda', run: () => (seedPayment('bonk', true), navigation.navigate('Confirm')) },
      ],
    },
    {
      title: 'Para isteme',
      items: [
        { label: 'Tutar gir', run: () => navigation.navigate('RequestAmount') },
        { label: 'Ödeme kodu', run: () => navigation.navigate('RequestCode') },
        {
          label: 'Ödeme alındı',
          run: () => navigation.navigate('RequestReceived', { usdc: 4.9, from: '9sTr4k…2mNp' }),
        },
        { label: 'Kur alınamadı', run: () => navigation.navigate('RateUnavailable') },
      ],
    },
    {
      title: 'Diğer',
      items: [
        { label: 'Hareketler', run: () => navigation.navigate('Activity') },
        {
          label: 'Makbuz detayı',
          run: () => state.activity[0] && navigation.navigate('Receipt', { id: state.activity[0].id }),
        },
        { label: 'Coin detayı · BONK', run: () => navigation.navigate('CoinDetail', { coinId: 'bonk' }) },
        { label: 'Coin detayı · SOL', run: () => navigation.navigate('CoinDetail', { coinId: 'sol' }) },
        { label: 'Logosuz coin (DRIFT cüzdanı)', run: () => wallet('nologo') },
        { label: 'Boş cüzdan + boş hareketler', run: () => wallet('empty') },
      ],
    },
  ]

  return (
    <Screen>
      <TopBar>
        <BackButton onPress={() => navigation.goBack()} />
      </TopBar>
      <PageTitle title="Tüm ekranlar" sub="Sadece geliştirme sürümünde görünür" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 + insets.bottom }}>
        {groups.map((g) => (
          <View key={g.title} style={{ marginTop: 22 }}>
            <Txt size={14} weight={600} muted style={{ marginBottom: 4 }}>
              {g.title}
            </Txt>
            {g.items.map((it) => (
              <Pressable
                key={it.label}
                accessibilityRole="button"
                onPress={it.run}
                style={({ pressed }) => [styles.row, { borderBottomColor: t.hairline, opacity: pressed ? 0.55 : 1 }]}
              >
                <Txt size={16} weight={500}>
                  {it.label}
                </Txt>
                <RightChevron color={t.muted} />
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
})
