import { NavigationContainer, NavigationIndependentTree } from '@react-navigation/native'
import { Stack, useRouter } from 'expo-router'
import React from 'react'
import { TailpayRoot } from '@/src/tailpay/TailpayRoot'

// expo-router ships its own copy of React Navigation, so tailpay's stack
// (built on @react-navigation/native) needs its own container here.
/**
 * The app opens on tailpay. In development builds the first app's screens stay reachable from
 * tailpay's Settings ("Old screens"); release builds don't show the link.
 */
export default function TailpayRoute() {
  const router = useRouter()

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <NavigationIndependentTree>
        <NavigationContainer>
          <TailpayRoot onOpenLegacy={__DEV__ ? () => router.push('/legacy') : undefined} />
        </NavigationContainer>
      </NavigationIndependentTree>
    </>
  )
}
