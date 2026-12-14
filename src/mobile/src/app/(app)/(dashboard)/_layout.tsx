import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'

export const unstable_settings = { anchor: 'dashboard' }

const TITLES: Record<string, StringKey> = {
  dashboard: 'nav.dashboard',
}

export default function DashboardLayout() {
  const screenOptions = useStackScreenOptions()
  return (
    <Stack screenOptions={screenOptions}>
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key) }} />
      ))}
    </Stack>
  )
}
