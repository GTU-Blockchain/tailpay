import { NavigationContainer, NavigationIndependentTree } from '@react-navigation/native'
import { Stack, useRouter } from 'expo-router'
import React from 'react'
import { TailpayRoot } from '@/src/tailpay/TailpayRoot'

// expo-router ships its own copy of React Navigation, so tailpay's stack
// (built on @react-navigation/native) needs its own container here.
/** The app opens on tailpay. The first app's screens stay reachable from tailpay's Settings. */
export default function TailpayRoute() {
  const router = useRouter()

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <NavigationIndependentTree>
        <NavigationContainer>
          <TailpayRoot onOpenLegacy={() => router.push('/legacy')} />
        </NavigationContainer>
      </NavigationIndependentTree>
    </>
  )
}
