import { Fragment } from 'react'
import { Host, List, ListItem, Text } from '@expo/ui'
import { router } from 'expo-router'
import { StyleSheet, View, useColorScheme } from 'react-native'
import type { AndroidSymbol, SFSymbol } from 'expo-symbols'
import { routePermission } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { useSession } from '@/domains/auth'
import { useEntry } from '@/domains/entry'
import { useThemeColors } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'

interface Destination {
  path: string
  label: StringKey
  testID: string
  ios: SFSymbol
  android: AndroidSymbol
}

const SECTIONS: { title: StringKey; destinations: Destination[] }[] = [
  {
    title: 'more.sections.training',
    destinations: [
      { path: '/designer', label: 'more.designer', testID: 'designer', ios: 'slider.horizontal.3', android: 'tune' },
      { path: '/designer/competitions', label: 'more.competitions', testID: 'competitions', ios: 'trophy', android: 'emoji_events' },
    ],
  },
  {
    title: 'more.sections.analytics',
    destinations: [
      { path: '/analysis/custom-frames', label: 'more.customMetrics', testID: 'custom-frames', ios: 'chart.xyaxis.line', android: 'monitoring' },
      { path: '/custom-exports', label: 'more.customExports', testID: 'custom-exports', ios: 'square.and.arrow.up.on.square', android: 'cloud_upload' },
      { path: '/tools', label: 'more.tools', testID: 'tools', ios: 'wrench.and.screwdriver', android: 'build' },
      { path: '/exports', label: 'more.exports', testID: 'exports', ios: 'square.and.arrow.down', android: 'download' },
    ],
  },
  {
    title: 'more.sections.account',
    destinations: [
      { path: '/profile', label: 'more.profile', testID: 'profile', ios: 'person.crop.circle', android: 'account_circle' },
      { path: '/profiles', label: 'more.search', testID: 'search', ios: 'magnifyingglass', android: 'search' },
      { path: '/assistant', label: 'more.assistant', testID: 'assistant', ios: 'sparkles', android: 'auto_awesome' },
      { path: '/videos', label: 'more.videos', testID: 'videos', ios: 'video', android: 'videocam' },
      { path: '/roster', label: 'more.roster', testID: 'roster', ios: 'person.2', android: 'group' },
      { path: '/inbox', label: 'more.inbox', testID: 'inbox', ios: 'tray', android: 'inbox' },
      { path: '/settings', label: 'more.settings', testID: 'settings', ios: 'gearshape', android: 'settings' },
      { path: '/about', label: 'more.about', testID: 'about', ios: 'info.circle', android: 'info' },
    ],
  },
]

function isDestinationVisible(path: string, signedIn: boolean, permissions: string[]): boolean {
  const permission = routePermission(path)
  return permission === null || (signedIn && permissions.includes(permission))
}

export function MoreView() {
  const colorScheme = useColorScheme()
  const colors = useThemeColors()
  const { status, user, signIn } = useSession()
  const { access } = useEntry()
  const signedIn = status === 'signed-in'
  const permissions = access?.permissions ?? user?.permissions ?? []

  return (
    <View
      testID="more-view"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
    >
      <Host style={styles.listHost} colorScheme={colorScheme === 'dark' ? 'dark' : 'light'}>
        <List>
          {SECTIONS.map(section => {
            const destinations = section.destinations.filter(destination =>
              isDestinationVisible(destination.path, signedIn, permissions),
            )
            const showSignIn = !signedIn && section.title === 'more.sections.account'
            if (destinations.length === 0 && !showSignIn) return null
            return (
              <Fragment key={section.title}>
                <Text textStyle={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.6, color: colors.textMuted }}>
                  {t(section.title).toUpperCase()}
                </Text>
                {destinations.map(destination => (
                  <ListItem
                    key={destination.path}
                    testID={`more-${destination.testID}`}
                    onPress={() => router.push(destination.path as never)}
                  >
                    <ListItem.Leading>
                      <AppIcon ios={destination.ios} android={destination.android} size={20} color={colors.accent} />
                    </ListItem.Leading>
                    {t(destination.label)}
                  </ListItem>
                ))}
                {showSignIn ? (
                  <ListItem testID="more-sign-in" onPress={() => { void signIn() }}>
                    <ListItem.Leading>
                      <AppIcon ios="person.badge.key" android="login" size={20} color={colors.accent} />
                    </ListItem.Leading>
                    {t('nav.signIn')}
                  </ListItem>
                ) : null}
              </Fragment>
            )
          })}
        </List>
      </Host>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  listHost: {
    flex: 1,
  },
})
