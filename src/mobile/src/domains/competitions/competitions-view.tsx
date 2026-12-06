import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import type {
  PostMeetReport,
  UserCompetition,
  UserCompetitionUpdate,
} from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'
import { useThemeColors } from '@/theme/colors'
import {
  completeUserCompetition,
  fetchUserCompetitions,
  patchUserCompetition,
} from './api'
import { CompetitionEntryCard } from './competition-entry-card'
import {
  deriveResultsFromReport,
  reportFromCompetition,
  sortCompetitionsByDate,
} from './model'
import { PostMeetReportModal } from './post-meet-report-modal'

const ALL_STATES = '__all__'

export function CompetitionsView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [competitions, setCompetitions] = useState<UserCompetition[]>([])
  const [country, setCountry] = useState('')
  const [state, setState] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, UserCompetitionUpdate>>({})
  const [savingId, setSavingId] = useState<string | null>(null)
  const [reportFor, setReportFor] = useState<UserCompetition | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const rows = await fetchUserCompetitions({ country: country || undefined, state: state || undefined })
        if (!active) return
        setCompetitions(rows)
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [country, state, reloadToken])

  const setDraft = useCallback((masterId: string, updates: UserCompetitionUpdate) => {
    setDrafts((previous) => ({
      ...previous,
      [masterId]: { ...(previous[masterId] ?? {}), ...updates },
    }))
  }, [])

  const clearDraft = useCallback((masterId: string) => {
    setDrafts((previous) => {
      const next = { ...previous }
      delete next[masterId]
      return next
    })
  }, [])

  const saveDraft = useCallback(async (masterId: string) => {
    const draft = drafts[masterId]
    if (!draft || Object.keys(draft).length === 0) return
    setSavingId(masterId)
    try {
      const updated = await patchUserCompetition(masterId, draft)
      setCompetitions((previous) => previous.map((item) => (item.master_id === masterId ? updated : item)))
      clearDraft(masterId)
    } catch {
      setError(true)
    } finally {
      setSavingId(null)
    }
  }, [drafts, clearDraft])

  const stateOptions = useMemo(() => {
    const states = Array.from(new Set(
      competitions.map((item) => item.venue_state).filter((value): value is string => Boolean(value)),
    )).sort()
    return [{ value: ALL_STATES, label: t('competitions.allStates') }, ...states.map((value) => ({ value, label: value }))]
  }, [competitions])

  const completeCompetition = useCallback(async (masterId: string, bodyWeightKg: number, report: PostMeetReport) => {
    const results = deriveResultsFromReport(report)
    await completeUserCompetition(masterId, results, bodyWeightKg, report)
    setReportFor(null)
    setReloadToken((token) => token + 1)
  }, [])


  const visible = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return sortCompetitionsByDate(competitions.filter((item) => (
      item.user_status !== 'available' || (item.end_date ?? item.start_date) >= today
    )).filter((item) => !state || state === ALL_STATES || (item.venue_state ?? '').toLowerCase() === state.toLowerCase()))
  }, [competitions, state])

  const header = (
    <View style={[styles.header, { backgroundColor: colors.bgSurface, borderBottomColor: colors.borderSubtle }]}>
      <Text style={[styles.heading, { color: colors.textSecondary }]}>
        {t('competitions.heading')}
      </Text>
      <View style={styles.filterRow}>
        <TextInput
          value={country}
          onChangeText={setCountry}
          placeholder={t('competitions.countryFilter')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="characters"
          testID="competitions-country-filter"
          accessibilityLabel={t('competitions.countryFilter')}
          style={[styles.filterInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
        />
        <TextInput
          value={state}
          onChangeText={setState}
          placeholder={t('competitions.stateFilter')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="characters"
          testID="competitions-state-filter"
          accessibilityLabel={t('competitions.stateFilter')}
          style={[styles.filterInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
        />
      </View>
    </View>
  )

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      {header}
      {loading ? (
        <View style={styles.centerBlock}>
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
        </View>
      ) : error ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.destructive, fontSize: 14 }}>{t('competitions.loadFailed')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="competitions-retry"
            onPress={() => setReloadToken((token) => token + 1)}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : visible.length === 0 ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
            {t('competitions.empty')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => item.master_id}
          renderItem={({ item }) => (
            <CompetitionEntryCard
              competition={item}
              draft={drafts[item.master_id] ?? null}
              readOnly={readOnly}
              onDraftChange={(updates) => setDraft(item.master_id, updates)}
              onSave={() => void saveDraft(item.master_id)}
              saving={savingId === item.master_id}
              onOpenReport={() => setReportFor(item)}
            />
          )}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        />
      )}

      {reportFor ? (
        <PostMeetReportModal
          competition={reportFor}
          initialBodyWeightKg={reportFor.body_weight_kg ?? reportFor.weight_class_kg}
          initialReport={reportFromCompetition(reportFor)}
          readOnly={readOnly}
          onClose={() => setReportFor(null)}
          onComplete={(bodyWeightKg, report) => completeCompetition(reportFor.master_id, bodyWeightKg, report)}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  header: {
    padding: 16,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: {
    fontSize: 13,
    lineHeight: 18,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  centerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  retryButton: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  list: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
})
