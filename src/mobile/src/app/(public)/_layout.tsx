import { Stack } from 'expo-router'
import { t } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'

export default function PublicLayout() {
  const screenOptions = useStackScreenOptions()
  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="index" options={{ title: t('nav.home'), headerShown: false }} />
      <Stack.Screen name="profiles" options={{ title: t('nav.search') }} />
      <Stack.Screen name="profiles/[nickname]" options={{ title: t('nav.profile') }} />
      <Stack.Screen name="about" options={{ title: t('nav.about') }} />
      <Stack.Screen name="login" options={{ title: t('nav.signIn') }} />
    </Stack>
  )
}
