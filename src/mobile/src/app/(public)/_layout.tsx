import { Stack } from 'expo-router'
import { t } from '@/i18n/strings'

export default function PublicLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerTransparent: true,
        headerLargeTitleEnabled: true,
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerLargeStyle: { backgroundColor: 'transparent' },
        headerBlurEffect: 'none',
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="index" options={{ title: t('nav.home'), headerShown: false }} />
      <Stack.Screen name="profiles" options={{ title: t('nav.search') }} />
      <Stack.Screen name="profiles/[nickname]" options={{ title: t('nav.profile') }} />
      <Stack.Screen name="about" options={{ title: t('nav.about') }} />
      <Stack.Screen name="login" options={{ title: t('nav.signIn') }} />
    </Stack>
  )
}
