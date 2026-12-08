import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'
import { MainMenuButton } from '@/ui/main-menu'

export const unstable_settings = { anchor: 'sessions' }

const ROOT = 'sessions'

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
  const screenOptions = useStackScreenOptions()
  return (
    <Stack screenOptions={screenOptions}>
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key), ...(name === ROOT ? { headerRight: () => <MainMenuButton /> } : {}) }} />
      ))}
    </Stack>
  )
}
