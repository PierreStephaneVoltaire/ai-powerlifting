import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'
import { MainMenuButton } from '@/ui/main-menu'

export const unstable_settings = { anchor: 'log' }

const ROOT = 'log'

const TITLES: Record<string, StringKey> = {
  log: 'nav.log',
  notes: 'log.notesTitle',
  supplements: 'log.supplementsTitle',
  assistant: 'nav.assistant',
  biometrics: 'log.biometricsTitle',
  diet: 'log.biometricsTitle',
  videos: 'publicProfile.videos',
}

export default function LogLayout() {
  const screenOptions = useStackScreenOptions()
  return (
    <Stack screenOptions={screenOptions}>
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key), ...(name === ROOT ? { headerRight: () => <MainMenuButton /> } : {}) }} />
      ))}
    </Stack>
  )
}
