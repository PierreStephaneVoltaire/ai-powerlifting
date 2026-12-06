import { Link } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { routePermission } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useSession } from '@/domains/auth/session'
import { useThemeColors, type ThemeColors } from '@/theme/colors'

const DESTINATIONS = [
  { path: '/designer', label: 'more.designer', testID: 'designer' },
  { path: '/analysis/custom-frames', label: 'more.customMetrics', testID: 'custom-frames' },
  { path: '/tools', label: 'more.tools', testID: 'tools' },
  { path: '/profile', label: 'more.profile', testID: 'profile' },
  { path: '/assistant', label: 'more.assistant', testID: 'assistant' },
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

interface MoreRowProps {
  row: MoreRow
  first: boolean
  colors: ThemeColors
}

function MoreRowItem({ row, first, colors }: MoreRowProps) {
  const interactive = (
    <Pressable
      accessibilityRole={row.path ? 'link' : 'button'}
      accessibilityLabel={row.label}
      hitSlop={4}
      onPress={row.path ? undefined : row.onPress}
      testID={row.testID}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.bgElevated : 'transparent' },
        first
          ? null
          : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle },
      ]}
    >
      <Text
        numberOfLines={2}
        style={[
          styles.rowLabel,
          { color: row.path ? colors.textPrimary : colors.accent },
        ]}
      >
        {row.label}
      </Text>
      {row.path ? (
        <View
          pointerEvents="none"
          style={[styles.chevron, { borderTopColor: colors.textMuted, borderRightColor: colors.textMuted }]}
        />
      ) : null}
    </Pressable>
  )

  if (!row.path) return interactive

  return (
    <Link href={row.path} asChild>
      {interactive}
    </Link>
  )
}

export function MoreView() {
  const colors = useThemeColors()
  const { status, user, signIn } = useSession()
  const signedIn = status === 'signed-in'
  const permissions = user?.permissions ?? []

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
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      testID="more-view"
    >
      <View style={[styles.group, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
        {rows.map((row, index) => (
          <MoreRowItem key={row.key} row={row} first={index === 0} colors={colors} />
        ))}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
  },
  group: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  rowLabel: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 22,
  },
  chevron: {
    width: 8,
    height: 8,
    borderTopWidth: 2,
    borderRightWidth: 2,
    transform: [{ rotate: '45deg' }],
  },
})