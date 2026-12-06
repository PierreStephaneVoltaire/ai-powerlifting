import type { TemplateListEntry } from '@powerlifting/types'
import { useCallback, useEffect, useState } from 'react'
import { router } from 'expo-router'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { Host, Switch } from '@expo/ui'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { fetchTemplates } from './templates-api'
import { ActionButton, Badge, EmptyBlock, ErrorBlock, SCREEN_RADIUS, cardStyle } from './templates-ui'

type LibraryFilter = 'published' | 'drafts' | 'all' | 'archived'

const FILTERS: readonly LibraryFilter[] = ['published', 'drafts', 'all', 'archived']

function entryMatchesFilter(entry: TemplateListEntry, filter: LibraryFilter, showArchived: boolean): boolean {
  if (filter !== 'archived' && entry.archived && showArchived) return false
  switch (filter) {
    case 'published':
      return entry.published !== false
    case 'drafts':
      return entry.published === false && entry.is_owner === true
    case 'archived':
      return entry.archived
    default:
      return true
  }
}

function filterLabel(filter: LibraryFilter): string {
  switch (filter) {
    case 'published':
      return t('templates.filterPublished')
    case 'drafts':
      return t('templates.filterDrafts')
    case 'archived':
      return t('templates.filterArchived')
    default:
      return t('templates.filterAll')
  }
}

function formatCreated(value: string | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString()
}

function TemplateCard({ entry }: { entry: TemplateListEntry }) {
  const colors = useThemeColors()
  const created = formatCreated(entry.created_at)
  return (
    <Pressable
      accessibilityRole="button"
      testID={`template-card-${entry.sk}`}
      onPress={() => router.push({ pathname: '/designer/templates/[sk]', params: { sk: entry.sk } })}
      style={({ pressed }) => [cardStyle(colors), styles.card, { opacity: pressed ? 0.88 : 1 }]}
    >
      <View style={styles.cardHeader}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
          {entry.name}
        </Text>
        <View style={styles.cardBadges}>
          {entry.published === false ? (
            <Badge label={t('templates.badgeDraft')} tone="warning" testID={`template-badge-draft-${entry.sk}`} />
          ) : null}
          {entry.archived ? (
            <Badge label={t('templates.badgeArchived')} testID={`template-badge-archived-${entry.sk}`} />
          ) : null}
        </View>
      </View>
      <Text style={[styles.cardMeta, { color: colors.textSecondary }, tabularNums]}>
        {t('templates.weeksDaysMeta', { weeks: entry.estimated_weeks, days: entry.days_per_week })}
      </Text>
      {entry.author ? (
        <Text style={[styles.cardMeta, { color: colors.textMuted }]} numberOfLines={1}>
          {t('templates.authorMeta', { author: entry.author })}
        </Text>
      ) : null}
      {created ? (
        <Text style={[styles.cardMeta, { color: colors.textMuted }, tabularNums]} numberOfLines={1}>
          {t('templates.createdMeta', { date: created })}
        </Text>
      ) : null}
      <Text style={[styles.cardLink, { color: colors.accent }]}>{t('templates.viewDetail')}</Text>
    </Pressable>
  )
}

export function TemplateLibraryView() {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const [entries, setEntries] = useState<TemplateListEntry[]>([])
  const [filter, setFilter] = useState<LibraryFilter>('published')
  const [showArchived, setShowArchived] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const refresh = useCallback(() => {
    setReloadToken(token => token + 1)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(null)
      try {
        const list = await fetchTemplates()
        if (!active) return
        setEntries(list)
      } catch {
        if (!active) return
        setError(t('templates.loadError'))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [reloadToken])

  const visible = entries.filter(entry => entryMatchesFilter(entry, filter, showArchived))

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('templates.title')}</Text>
        <View style={styles.headerActions}>
          <ActionButton
            label={t('templates.newTemplate')}
            testID="templates-new"
            onPress={() => router.push('/designer/templates/new')}
          />
          <ActionButton
            label={t('templates.importTemplate')}
            testID="templates-import"
            prominent
            onPress={() => router.push('/designer/templates/import')}
          />
        </View>
      </View>

      <View style={styles.filtersRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {FILTERS.map(option => {
            const active = filter === option
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                testID={`templates-filter-${option}`}
                onPress={() => setFilter(option)}
                style={({ pressed }) => [
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.accent : colors.bgElevated,
                    borderColor: colors.borderSubtle,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? colors.onAccent : colors.textSecondary,
                    fontSize: 13,
                    fontWeight: '600',
                  }}
                >
                  {filterLabel(option)}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
        <View style={styles.archiveToggle}>
          <Text style={[styles.archiveToggleLabel, { color: colors.textSecondary }]}>
            {t('templates.showArchived')}
          </Text>
          <Host colorScheme={colorScheme === 'dark' ? 'dark' : 'light'} matchContents>
            <Switch
              testID="templates-archive-switch"
              value={showArchived}
              onValueChange={setShowArchived}
            />
          </Host>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.list} contentInsetAdjustmentBehavior="automatic">
        <View style={styles.listFooterRow}>
          <ActionButton
            label={t('templates.refresh')}
            testID="templates-refresh"
            onPress={refresh}
            disabled={loading}
          />
          {loading ? <ActivityIndicator color={colors.accent} /> : null}
        </View>
        {loading && entries.length === 0 ? (
          <View style={styles.centerBlock}>
            <ActivityIndicator color={colors.accent} />
            <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
          </View>
        ) : error ? (
          <ErrorBlock message={error} onRetry={refresh} />
        ) : visible.length === 0 ? (
          <EmptyBlock message={t('templates.empty')} />
        ) : (
          visible.map(entry => <TemplateCard key={entry.sk} entry={entry} />)
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
  },
  header: {
    gap: 10,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 30,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  filtersRow: {
    gap: 8,
  },
  filters: {
    gap: 8,
    paddingRight: 8,
  },
  filterChip: {
    minHeight: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  archiveToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  archiveToggleLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  list: {
    gap: 12,
    paddingBottom: 32,
  },
  listFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  centerBlock: {
    paddingVertical: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  card: {
    borderRadius: SCREEN_RADIUS - 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 21,
  },
  cardBadges: {
    flexDirection: 'row',
    gap: 6,
  },
  cardMeta: {
    fontSize: 13,
    lineHeight: 18,
  },
  cardLink: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
})
