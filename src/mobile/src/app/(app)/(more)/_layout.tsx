import { Stack } from 'expo-router'
import { t, type StringKey } from '@/i18n/strings'

export const unstable_settings = { anchor: 'more' }

const TITLES: Record<string, StringKey> = {
  more: 'nav.more',
  designer: 'nav.designer',
  'designer/phases': 'nav.designer',
  'designer/sessions': 'nav.designer',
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
  'tools/plate': 'nav.tools',
  'tools/dots': 'nav.tools',
  'tools/weight': 'nav.tools',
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