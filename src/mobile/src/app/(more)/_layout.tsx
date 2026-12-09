import { Stack, router } from 'expo-router'
import { Pressable } from 'react-native'
import { AppIcon } from '@/ui/app-icon'
import { useThemeColors } from '@/theme/colors'
import { t, type StringKey } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'

const TITLES: Record<string, StringKey> = {
  more: 'nav.more',
  designer: 'nav.designer',
  'designer/phases': 'designer.phases.title',
  'designer/sessions': 'designer.sessions.title',
  'designer/goals': 'nav.designer',
  'designer/federations': 'nav.designer',
  'designer/competitions': 'nav.competitions',
  'designer/glossary': 'nav.designer',
  'designer/import': 'nav.designer',
  'designer/templates': 'nav.designer',
  'designer/templates/new': 'nav.designer',
  'designer/templates/import': 'nav.designer',
  'designer/templates/[sk]': 'nav.designer',
  'designer/templates/[sk]/edit': 'nav.designer',
  'designer/template': 'nav.designer',
  'designer/template/edit': 'nav.designer',
  exports: 'more.exports',
  tools: 'nav.tools',
  'tools/plate': 'tools.plate.title',
  'tools/dots': 'tools.dots.title',
  'tools/weight': 'tools.weight.title',
  'tools/percent': 'nav.tools',
  'tools/converter': 'nav.tools',
  'tools/attempts': 'nav.tools',
  profile: 'nav.profile',
  settings: 'nav.settings',
  onboarding: 'accessGate.editOnboarding',
  athlete: 'profiles.roleAthlete',
  roster: 'nav.roster',
  inbox: 'nav.inbox',
  'lift-profiles/[lift]': 'nav.profile',
}

export default function MoreLayout() {
  const screenOptions = useStackScreenOptions()
  const colors = useThemeColors()
  return (
    <Stack
      screenOptions={({ navigation }) => ({
        ...screenOptions,
        ...(navigation.canGoBack()
          ? {}
          : {
              headerLeft: () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back"
                  hitSlop={10}
                  onPress={() => (router.canGoBack() ? router.back() : router.replace('/dashboard'))}
                >
                  <AppIcon ios="chevron.left" android="arrow_back" size={20} color={colors.accent} />
                </Pressable>
              ),
            }),
      })}
    >
      {Object.entries(TITLES).map(([name, key]) => (
        <Stack.Screen key={name} name={name} options={{ title: t(key) }} />
      ))}
    </Stack>
  )
}
