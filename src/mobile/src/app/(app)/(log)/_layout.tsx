import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'

export const unstable_settings = { anchor: 'log' }

const TITLES: Record<string, StringKey> = {
  log: 'nav.log',
  notes: 'nav.log',
  supplements: 'nav.log',
  assistant: 'nav.assistant',
  biometrics: 'nav.log',
  diet: 'nav.log',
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