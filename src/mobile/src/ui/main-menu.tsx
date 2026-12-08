import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text } from 'react-native'
import { router, type Href } from 'expo-router'
import { routePermission } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useSession } from '@/domains/auth'
import { useEntry } from '@/domains/entry'
import { AppIcon } from './app-icon'
import type { AndroidSymbol, SFSymbol } from 'expo-symbols'

interface MenuItem {
  path: string
  label: StringKey
  ios: SFSymbol
  android: AndroidSymbol
}

const MENU_ITEMS: MenuItem[] = [
  { path: '/designer', label: 'more.designer', ios: 'square.and.pencil', android: 'edit_note' },
  { path: '/videos', label: 'more.videos', ios: 'film', android: 'movie' },
  { path: '/designer/competitions', label: 'more.competitions', ios: 'trophy', android: 'emoji_events' },
  { path: '/analysis/custom-frames', label: 'more.customMetrics', ios: 'function', android: 'functions' },
  { path: '/tools', label: 'more.tools', ios: 'wrench.and.screwdriver', android: 'build' },
  { path: '/assistant', label: 'more.assistant', ios: 'sparkles', android: 'auto_awesome' },
  { path: '/exports', label: 'more.exports', ios: 'square.and.arrow.up', android: 'ios_share' },
  { path: '/profile', label: 'more.profile', ios: 'person.crop.circle', android: 'account_circle' },
  { path: '/profiles', label: 'more.search', ios: 'magnifyingglass', android: 'search' },
  { path: '/roster', label: 'more.roster', ios: 'person.2', android: 'groups' },
  { path: '/inbox', label: 'more.inbox', ios: 'tray', android: 'inbox' },
  { path: '/settings', label: 'more.settings', ios: 'gearshape', android: 'settings' },
  { path: '/about', label: 'more.about', ios: 'info.circle', android: 'info' },
]

function visible(path: string, signedIn: boolean, permissions: string[]): boolean {
  const permission = routePermission(path)
  return permission === null || (signedIn && permissions.includes(permission))
}

export function MainMenuButton() {
  const colors = useThemeColors()
  const { status, user, signIn } = useSession()
  const { access } = useEntry()
  const [open, setOpen] = useState(false)
  const signedIn = status === 'signed-in'
  const permissions = access?.permissions ?? user?.permissions ?? []
  const items = MENU_ITEMS.filter(item => visible(item.path, signedIn, permissions))

  const go = (path: string) => {
    setOpen(false)
    router.push(path as Href)
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('nav.more')}
        testID="main-menu-button"
        hitSlop={10}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, paddingHorizontal: 4 })}
      >
        <AppIcon ios="line.3.horizontal" android="menu" size={22} color={colors.accent} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable
            style={[styles.panel, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}
            onPress={() => undefined}
            testID="main-menu"
          >
            <ScrollView bounces={false}>
              {!signedIn ? (
                <Pressable
                  accessibilityRole="button"
                  testID="main-menu-sign-in"
                  onPress={() => { setOpen(false); void signIn() }}
                  style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <AppIcon ios="person.crop.circle" android="login" size={18} color={colors.accent} />
                  <Text style={[styles.label, { color: colors.accent }]}>{t('nav.signIn')}</Text>
                </Pressable>
              ) : null}
              {items.map(item => (
                <Pressable
                  key={item.path}
                  accessibilityRole="button"
                  testID={`main-menu-${item.path.replace(/[^a-z]/g, '-')}`}
                  onPress={() => go(item.path)}
                  style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
                >
                  <AppIcon ios={item.ios} android={item.android} size={18} color={colors.textSecondary} />
                  <Text style={[styles.label, { color: colors.textPrimary }]}>{t(item.label)}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'flex-end',
    paddingTop: 96,
    paddingHorizontal: 12,
  },
  panel: {
    width: 240,
    maxHeight: '70%',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 44,
  },
  label: {
    fontSize: 15,
    fontWeight: '500',
  },
})
