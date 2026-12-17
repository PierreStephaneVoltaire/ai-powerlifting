import { Stack, router } from 'expo-router'
import { Pressable } from 'react-native'
import { AppIcon } from '@/ui/app-icon'
import { useThemeColors } from '@/theme/colors'
import { t, type StringKey } from '@/i18n/strings'
import { useStackScreenOptions } from '@/theme/navigation'

export const unstable_settings = { anchor: 'more' }

const TITLES: Record<string, StringKey> = {
  more: 'nav.more',
  designer: 'nav.designer',
  'designer/phases': 'designer.items.phasesTitle',
  'designer/sessions': 'designer.items.sessionsTitle',
  'designer/goals': 'designer.items.goalsTitle',
  'designer/federations': 'designer.items.federationsTitle',
  'designer/competitions': 'designer.items.competitionsTitle',
  'designer/glossary': 'designer.items.glossaryTitle',
  'designer/import': 'designer.items.importTitle',
  'designer/templates': 'templates.title',
  'designer/templates/new': 'templates.newTitle',
  'designer/templates/import': 'templates.importTitle',
  'designer/templates/[sk]': 'templates.title',
  'designer/templates/[sk]/edit': 'templates.editTitle',
  'designer/template': 'templates.title',
  'designer/template/edit': 'templates.editTitle',
  exports: 'exports.title',
  'custom-exports': 'customExports.title',
  tools: 'nav.tools',
  'tools/plate': 'tools.plate.title',
  'tools/dots': 'tools.dots.title',
  'tools/weight': 'tools.weight.title',
  'tools/percent': 'tools.percent.title',
  'tools/converter': 'tools.converter.title',
  'tools/attempts': 'tools.attempts.title',
  profile: 'nav.profile',
  'settings/index': 'nav.settings',
  'settings/profile': 'settings.tabs.profile',
  'settings/preferences': 'settings.tabs.preferences',
  'settings/access': 'settings.tabs.roster',
  'settings/account': 'settings.tabs.account',
  onboarding: 'accessGate.editOnboarding',
  athlete: 'profiles.roleAthlete',
  roster: 'nav.roster',
  inbox: 'nav.inbox',
  'lift-profiles/[lift]': 'liftProfiles.heading',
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
