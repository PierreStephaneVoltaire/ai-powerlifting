import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'

export const unstable_settings = { anchor: 'sessions' }

const TITLES: Record<string, StringKey> = {
  sessions: 'nav.sessions',
  calendar: 'nav.sessions',
  list: 'nav.sessions',
  'list/[date]': 'nav.sessions',
  'list/[date]/[index]': 'nav.sessions',
  'session/[date]': 'nav.sessions',
  'session/[date]/[index]': 'nav.sessions',
}

export default function SessionsLayout() {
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
