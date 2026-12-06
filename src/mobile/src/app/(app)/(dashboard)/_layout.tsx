import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'

export const unstable_settings = { anchor: 'dashboard' }

const TITLES: Record<string, StringKey> = {
  dashboard: 'nav.dashboard',
}

export default function DashboardLayout() {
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
