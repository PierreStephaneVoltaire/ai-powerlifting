import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'

export const unstable_settings = { anchor: 'analysis' }

const TITLES: Record<string, StringKey> = {
  analysis: 'nav.analysis',
  'analysis/custom-frames': 'nav.customFrames',
  rankings: 'nav.analysis',
  maxes: 'nav.analysis',
}

export default function AnalysisLayout() {
  return (
    <Stack
      screenOptions={{
        headerTransparent: true,
        headerLargeTitleEnabled: true,
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerLargeStyle: { backgroundColor: 'transparent' },
        headerBlurEffect: 'none',
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key) }} />
      ))}
    </Stack>
  )
}
