import type { Program } from '@powerlifting/types'
import { routePermission } from '@powerlifting/types'
import { useCallback, useEffect, useState } from 'react'
import { router } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { Host, List, ListItem } from '@expo/ui'
import type { AndroidSymbol, SFSymbol } from 'expo-symbols'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { AppIcon } from '@/ui/app-icon'
import { designerFetchProgram } from './api'
import { BlockTransitionPanel } from './block-transition-panel'
import { DesignerBanner, DesignerCard } from './ui'

interface DesignerDestination {
  path: string
  title: StringKey
  description: StringKey
  ios: SFSymbol
  android: AndroidSymbol
}

const SECTIONS: { title: StringKey; items: DesignerDestination[] }[] = [
  {
    title: 'designer.sections.currentBlock',
    items: [
      { path: '/designer/phases', title: 'designer.items.phasesTitle', description: 'designer.items.phasesDesc', ios: 'chart.bar.doc.horizontal', android: 'view_agenda' },
      { path: '/designer/sessions', title: 'designer.items.sessionsTitle', description: 'designer.items.sessionsDesc', ios: 'calendar', android: 'event' },
      { path: '/designer/templates', title: 'designer.items.templatesTitle', description: 'designer.items.templatesDesc', ios: 'square.stack.3d.up', android: 'layers' },
      { path: '/designer/import', title: 'designer.items.importTitle', description: 'designer.items.importDesc', ios: 'square.and.arrow.down', android: 'download' },
    ],
  },
  {
    title: 'designer.sections.standards',
    items: [
      { path: '/designer/glossary', title: 'designer.items.glossaryTitle', description: 'designer.items.glossaryDesc', ios: 'book.closed', android: 'menu_book' },
      { path: '/designer/competitions', title: 'designer.items.competitionsTitle', description: 'designer.items.competitionsDesc', ios: 'trophy', android: 'emoji_events' },
      { path: '/designer/goals', title: 'designer.items.goalsTitle', description: 'designer.items.goalsDesc', ios: 'target', android: 'flag' },
      { path: '/designer/federations', title: 'designer.items.federationsTitle', description: 'designer.items.federationsDesc', ios: 'building.columns', android: 'account_balance' },
    ],
  },
]

function destinationVisible(path: string, signedIn: boolean, permissions: string[]): boolean {
  const permission = routePermission(path)
  return permission === null || (signedIn && permissions.includes(permission))
}

export function DesignerView() {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { access, readOnly, selectedAthlete } = useEntry()
  const signedIn = access !== null
  const permissions = access?.permissions ?? []
  const [program, setProgram] = useState<Program | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const reload = useCallback(async () => {
    setReloadKey(previous => previous + 1)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const result = await designerFetchProgram()
        if (active) setProgram(result)
      } catch {
        if (active) setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  return (
    <ScrollView
      style={{ backgroundColor: colors.bgBase }}
      contentContainerStyle={styles.screen}
      contentInsetAdjustmentBehavior="automatic"
      testID="designer-view"
    >
      {readOnly ? <DesignerBanner tone="info" title={t('designer.readOnly')} testID="designer-read-only" /> : null}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : null}
      {error ? (
        <>
          <DesignerBanner tone="danger" title={t('designer.loadFailed')} testID="designer-load-error" />
          <DesignerCard testID="designer-retry-card">
            <Pressable
              accessibilityRole="button"
              testID="designer-retry"
              onPress={() => { void reload() }}
              style={({ pressed }) => [styles.retry, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.retryText, { color: colors.textPrimary }]}>{t('common.retry')}</Text>
            </Pressable>
          </DesignerCard>
        </>
      ) : null}
      {program ? <BlockTransitionPanel program={program} reload={reload} /> : null}
      {SECTIONS.map(section => {
        const items = section.items.filter(item => destinationVisible(item.path, signedIn, permissions))
        if (items.length === 0) return null
        return (
          <View key={section.title} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>{t(section.title)}</Text>
            <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
              <List>
                {items.map(item => (
                  <ListItem
                    key={item.path}
                    testID={`designer-destination-${item.path.replace(/[^a-z]/g, '-')}`}
                    supportingText={t(item.description)}
                    onPress={() => router.push(item.path as never)}
                  >
                    <ListItem.Leading>
                      <AppIcon ios={item.ios} android={item.android} size={20} color={colors.accent} />
                    </ListItem.Leading>
                    {t(item.title)}
                  </ListItem>
                ))}
              </List>
            </Host>
          </View>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    padding: 16,
    gap: 14,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  center: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  retry: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 15,
    fontWeight: '600',
  },
})
