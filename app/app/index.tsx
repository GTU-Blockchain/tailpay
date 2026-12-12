import { NavigationContainer, NavigationIndependentTree } from '@react-navigation/native'
import { Stack } from 'expo-router'
import React from 'react'
import { TailpayRoot } from '@/src/tailpay/TailpayRoot'

// expo-router ships its own copy of React Navigation, so tailpay's stack
// (built on @react-navigation/native) needs its own container here.
/** The app opens on tailpay. */
export default function TailpayRoute() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <NavigationIndependentTree>
        <NavigationContainer>
          <TailpayRoot />
        </NavigationContainer>
      </NavigationIndependentTree>
    </>
  )
}
