import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'

export const unstable_settings = { anchor: 'analysis' }

const TITLES: Record<string, StringKey> = {
  analysis: 'nav.analysis',
  'analysis/custom-frames': 'nav.customFrames',
  rankings: 'rankings.title',
  maxes: 'analysis.maxesTab',
}

export default function AnalysisLayout() {
  const screenOptions = useStackScreenOptions()
  return (
    <Stack screenOptions={screenOptions}>
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key) }} />
      ))}
    </Stack>
  )
}
