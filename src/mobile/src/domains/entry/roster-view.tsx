import { useCallback, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import { t } from '@/i18n/strings'
import { useThemeColors, tabularNums } from '@/theme/colors'
import { useEntry, type RosterAthlete, type RelationshipType } from '@/domains/entry'

function relationshipTypeLabel(type: RelationshipType): string {
  if (type === 'coach') return t('roster.type.coach')
  if (type === 'handler') return t('roster.type.handler')
  return t('roster.type.peer')
}

function expiryLabel(expiresAt: string): string {
  const date = new Date(expiresAt)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString()
}

export interface RosterViewProps {
  testID?: string
}

export function RosterView({ testID = 'roster-view' }: RosterViewProps) {
  const colors = useThemeColors()
  const { roster, rosterLoading, activeRole, selectedAthlete, selectAthlete } = useEntry()
  const [selecting, setSelecting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const open = useCallback(async (athlete: RosterAthlete) => {
    setSelecting(athlete.athlete_pk)
    setError(null)
    try {
      await selectAthlete(athlete.athlete_pk)
      router.push(activeRole === 'handler' ? '/athlete' : '/sessions')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('roster.selectFailed'))
    } finally {
      setSelecting(null)
    }
  }, [selectAthlete, activeRole])

  const renderRow = useCallback(({ item }: { item: RosterAthlete }) => {
    const busy = selecting === item.athlete_pk
    const selected = selectedAthlete === item.athlete_pk
    const expiry = expiryLabel(item.expires_at)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected, disabled: busy }}
        testID={`roster-row-${item.athlete_pk}`}
        onPress={() => { void open(item) }}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: colors.bgSurface,
            borderColor: selected ? colors.accent : colors.borderSubtle,
            opacity: pressed || busy ? 0.7 : 1,
          },
        ]}
      >
        <View style={styles.rowHeader}>
          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>
            {item.display_name}
          </Text>
          <View style={[styles.badge, { backgroundColor: colors.bgElevated, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.badgeText, { color: colors.textSecondary }]}>{relationshipTypeLabel(item.relationship_type)}</Text>
          </View>
        </View>
        <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>
          {expiry ? `${t('roster.accessThrough')} ${expiry}` : t('roster.teammateAccess')}
        </Text>
        {busy ? <ActivityIndicator style={styles.spinner} color={colors.accent} /> : null}
      </Pressable>
    )
  }, [selecting, selectedAthlete, colors, open])

  if (rosterLoading && roster.length === 0) {
    return (
      <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    )
  }

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
      {roster.length === 0 ? (
        <View style={[styles.empty, { borderColor: colors.borderSubtle, backgroundColor: colors.bgSurface }]}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{t('roster.empty')}</Text>
        </View>
      ) : (
        <FlatList
          data={roster}
          keyExtractor={item => item.relationship_id}
          renderItem={renderRow}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    padding: 16,
  },
  list: {
    gap: 10,
  },
  row: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 6,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  name: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    lineHeight: 21,
  },
  badge: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  meta: {
    fontSize: 13,
    lineHeight: 18,
  },
  spinner: {
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  error: {
    fontSize: 14,
    lineHeight: 19,
    marginBottom: 10,
  },
  empty: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
})