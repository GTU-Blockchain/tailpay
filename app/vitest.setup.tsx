import { vi } from 'vitest'

// @expo/vector-icons ships untranspiled JSX and loads its font through Expo's native core,
// neither of which runs under Node. Tests render each icon as a plain view named after it.
vi.mock('@expo/vector-icons/Feather', async () => {
  const { View } = await import('react-native')
  return { default: ({ name }: { name: string }) => <View testID={`icon-${name}`} /> }
})
