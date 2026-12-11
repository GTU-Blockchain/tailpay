import { useEffect } from 'react'
import { BackHandler } from 'react-native'

/**
 * Android's back button on a screen after a payment was sent goes Home. Going back would land
 * on Confirm or Choose, where the same payment could be made a second time.
 */
export function useBackToHome(navigation: { popToTop: () => void }, enabled = true): void {
  useEffect(() => {
    if (!enabled) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      navigation.popToTop()
      return true
    })
    return () => sub.remove()
  }, [navigation, enabled])
}
