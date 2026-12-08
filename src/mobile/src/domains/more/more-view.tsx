import { Host, List, ListItem } from '@expo/ui'
import { router } from 'expo-router'
import { useColorScheme } from 'react-native'
import { routePermission } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useSession } from '@/domains/auth'
import { useEntry } from '@/domains/entry'

const DESTINATIONS = [
  { path: '/designer', label: 'more.designer', testID: 'designer' },
  { path: '/analysis/custom-frames', label: 'more.customMetrics', testID: 'custom-frames' },
  { path: '/tools', label: 'more.tools', testID: 'tools' },
  { path: '/profile', label: 'more.profile', testID: 'profile' },
  { path: '/assistant', label: 'more.assistant', testID: 'assistant' },
  { path: '/videos', label: 'more.videos', testID: 'videos' },
  { path: '/exports', label: 'more.exports', testID: 'exports' },
  { path: '/settings', label: 'more.settings', testID: 'settings' },
  { path: '/profiles', label: 'more.search', testID: 'search' },
  { path: '/designer/competitions', label: 'more.competitions', testID: 'competitions' },
  { path: '/about', label: 'more.about', testID: 'about' },
  { path: '/roster', label: 'more.roster', testID: 'roster' },
  { path: '/inbox', label: 'more.inbox', testID: 'inbox' },
] as const

type DestinationPath = (typeof DESTINATIONS)[number]['path']

interface MoreRow {
  key: string
  label: string
  testID: string
  path?: DestinationPath
  onPress?: () => void
}

function isDestinationVisible(path: string, signedIn: boolean, permissions: string[]): boolean {
  const permission = routePermission(path)
  return permission === null || (signedIn && permissions.includes(permission))
}

export function MoreView() {
  const colorScheme = useColorScheme()
  const { status, user, signIn } = useSession()
  const { access } = useEntry()
  const signedIn = status === 'signed-in'
  const permissions = access?.permissions ?? user?.permissions ?? []

  const rows: MoreRow[] = []
  if (!signedIn) {
    rows.push({
      key: 'sign-in',
      label: t('nav.signIn'),
      testID: 'more-sign-in',
      onPress: () => {
        void signIn()
      },
    })
  }

  for (const destination of DESTINATIONS) {
    if (!isDestinationVisible(destination.path, signedIn, permissions)) continue
    rows.push({
      key: destination.path,
      label: t(destination.label),
      testID: `more-${destination.testID}`,
      path: destination.path,
    })
  }

  return (
    <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} style={{ flex: 1 }}>
      <List testID='more-view'>
        {rows.map(row => {
          const path = row.path
          return (
            <ListItem
              key={row.key}
              testID={row.testID}
              onPress={path ? () => router.push(path) : row.onPress}
            >
              {row.label}
            </ListItem>
          )
        })}
      </List>
    </Host>
  )
}
