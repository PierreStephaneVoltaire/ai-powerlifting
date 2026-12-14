import { Stack, router } from 'expo-router'
import { t } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'
import { ToolbarButton } from '@/ui/toolbar-actions'

export default function PublicLayout() {
  const screenOptions = useStackScreenOptions()
  return (
    <Stack screenOptions={screenOptions}>
      <Stack.Screen name="index" options={{ title: t('nav.home') }}>
        <Stack.Toolbar placement="right">
          <ToolbarButton
            icon="info.circle"
            androidIcon="info"
            label={t('nav.about')}
            onPress={() => router.push('/about')}
          />
        </Stack.Toolbar>
      </Stack.Screen>
      <Stack.Screen name="profiles" options={{ title: t('nav.search') }} />
      <Stack.Screen name="profiles/[nickname]" options={{ title: t('nav.profile') }} />
      <Stack.Screen name="about" options={{ title: t('nav.about') }} />
      <Stack.Screen name="login" options={{ title: t('nav.signIn') }} />
    </Stack>
  )
}
