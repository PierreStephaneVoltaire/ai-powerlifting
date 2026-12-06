import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'

export const unstable_settings = { anchor: 'log' }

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
  return (
    <Stack>
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key) }} />
      ))}
    </Stack>
  )
}
