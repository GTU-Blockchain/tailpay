import React, { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/ThemeProvider'
import { Txt } from './Txt'

const ToastContext = createContext<(msg: string) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback((m: string) => {
    if (timer.current) clearTimeout(timer.current)
    setMsg(m)
    setOpen(true)
    timer.current = setTimeout(() => setOpen(false), 1600)
  }, [])

  const anim = useAnimatedStyle(() => ({
    opacity: withTiming(open ? 1 : 0, { duration: 160 }),
    transform: [{ translateY: withTiming(open ? 0 : 8, { duration: 160 }) }],
  }))

  return (
    <ToastContext.Provider value={show}>
      {children}
      <Animated.View
        pointerEvents="none"
        accessibilityLiveRegion="polite"
        style={[styles.toast, { backgroundColor: t.ink, bottom: 84 + insets.bottom }, anim]}
      >
        <Txt size={14} weight={600} align="center" color={t.bg}>
          {msg}
        </Txt>
      </Animated.View>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 20,
    right: 20,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    zIndex: 50,
    elevation: 50,
  },
})
