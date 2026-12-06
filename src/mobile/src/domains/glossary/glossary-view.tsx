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
import type { GlossaryExercise, MuscleGroup } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { useEntry } from '@/domains/entry'
import { useThemeColors } from '@/theme/colors'
import { MuscleWorkloadMap } from '@/ui/muscle-workload-map'
import {
  archiveExercise,
  deleteExercise,
  estimateExercises,
  fetchGlossary,
  searchExercises,
  unarchiveExercise,
  upsertExercise,
  type EstimateResult,
} from './api'
import { ExerciseEditorModal } from './exercise-editor-modal'
import { ExerciseRow } from './exercise-row'
import {
  CATEGORY_LABELS,
  groupByCategory,
  needsE1rmEstimate,
  needsFatigueEstimate,
  needsMuscleEstimate,
} from './model'

const MUSCLE_EMPHASIS_VALUES: Record<'primary' | 'secondary' | 'tertiary', number> = {
  primary: 9,
  secondary: 5,
  tertiary: 2,
}

function collectMuscleCoverage(exercises: GlossaryExercise[]): Partial<Record<MuscleGroup, number>> {
  const coverage: Partial<Record<MuscleGroup, number>> = {}
  for (const exercise of exercises) {
    for (const muscle of exercise.primary_muscles ?? []) {
      coverage[muscle] = Math.max(coverage[muscle] ?? 0, MUSCLE_EMPHASIS_VALUES.primary)
    }
    for (const muscle of exercise.secondary_muscles ?? []) {
      coverage[muscle] = Math.max(coverage[muscle] ?? 0, MUSCLE_EMPHASIS_VALUES.secondary)
    }
    for (const muscle of exercise.tertiary_muscles ?? []) {
      coverage[muscle] = Math.max(coverage[muscle] ?? 0, MUSCLE_EMPHASIS_VALUES.tertiary)
    }
  }
  return coverage
}

export function GlossaryView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [rows, setRows] = useState<GlossaryExercise[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [editorFor, setEditorFor] = useState<'new' | GlossaryExercise | null>(null)
  const [estimateRunning, setEstimateRunning] = useState(false)
  const [estimateResult, setEstimateResult] = useState<EstimateResult | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  const load = useCallback(async (searchTerm: string) => {
    const trimmed = searchTerm.trim()
    if (trimmed) {
      try {
        const found = await searchExercises(trimmed)
        setRows(found)
      } catch {
        setError(true)
      }
      return
    }
    const fetched = await fetchGlossary()
    setRows(fetched)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      setError(false)
      try {
        const data = await fetchGlossary()
        if (!active) return
        setRows(data)
      } catch {
        if (!active) return
        setError(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [reloadToken])

  const runSearch = useCallback(async (term: string) => {
    const trimmed = term.trim()
    setError(false)
    try {
      await load(trimmed)
    } catch {
      setError(true)
    }
  }, [load])

  const visible = useMemo(() => {
    const filtered = showArchived ? rows : rows.filter((row) => !row.archived)
    return groupByCategory(filtered)
  }, [rows, showArchived])

  const muscleCoverage = useMemo(
    () => collectMuscleCoverage(showArchived ? rows : rows.filter((row) => !row.archived)),
    [rows, showArchived],
  )
  const hasMuscleCoverage = Object.keys(muscleCoverage).length > 0

  const runEstimate = useCallback(async (
    kind: 'fatigue' | 'muscles' | 'e1rm',
  ) => {
    if (estimateRunning) return
    setEstimateRunning(true)
    setEstimateResult(null)
    try {
      const candidates = rows.filter((row) => {
        if (kind === 'fatigue') return needsFatigueEstimate(row)
        if (kind === 'muscles') return needsMuscleEstimate(row)
        return needsE1rmEstimate(row)
      })
      const field = kind === 'fatigue'
        ? 'fatigue_profile'
        : kind === 'muscles'
          ? 'primary_muscles'
          : 'e1rm_estimate' as const
      const result = await estimateExercises(
        candidates.map((row) => row.id).filter((id): id is string => Boolean(id)),
        [field],
      )
      setEstimateResult(result)
      setReloadToken((token) => token + 1)
    } finally {
      setEstimateRunning(false)
    }
  }, [rows, estimateRunning])

  const replaceRow = useCallback((row: GlossaryExercise) => {
    setRows((previous) => previous.map((item) => (item.id === row.id ? row : item)))
  }, [])

  const handleSave = useCallback(async (exercise: Partial<GlossaryExercise> & { name: string }) => {
    const saved = await upsertExercise(exercise)
    setRows((previous) => {
      const index = previous.findIndex((item) => item.id === saved.id)
      if (index === -1) return [...previous, saved]
      const next = [...previous]
      next[index] = saved
      return next
    })
    setEditorFor(null)
  }, [])

  const handleArchiveToggle = useCallback(async (row: GlossaryExercise) => {
    const updated = row.archived
      ? await unarchiveExercise(row.id)
      : await archiveExercise(row.id)
    replaceRow(updated)
  }, [replaceRow])

  const handleDelete = useCallback(async (row: GlossaryExercise) => {
    if (!row.id) return
    await deleteExercise(row.id)
    setRows((previous) => previous.filter((item) => item.id !== row.id))
  }, [])

  const header = (
    <View style={[styles.header, { backgroundColor: colors.bgSurface, borderBottomColor: colors.borderSubtle }]}>
      <Text style={[styles.heading, { color: colors.textSecondary }]}>
        {t('glossary.heading')}
      </Text>
      <View style={styles.searchRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void runSearch(query)}
          placeholder={t('glossary.searchPlaceholder')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          testID="glossary-search"
          accessibilityLabel={t('glossary.searchPlaceholder')}
          style={[styles.searchInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgBase }]}
        />
        <Pressable
          accessibilityRole="button"
          testID="glossary-search-button"
          onPress={() => void runSearch(query)}
          style={({ pressed }) => [styles.searchButton, { backgroundColor: colors.accent, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={{ color: colors.onAccent, fontSize: 13, fontWeight: '700' }}>{t('glossary.search')}</Text>
        </Pressable>
      </View>
      <View style={styles.filterRow}>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: showArchived }}
          testID="glossary-toggle-archived"
          onPress={() => setShowArchived((current) => !current)}
          style={({ pressed }) => [
            styles.filterChip,
            {
              borderColor: showArchived ? colors.accent : colors.borderSubtle,
              backgroundColor: showArchived ? colors.accentBlueDim : colors.bgElevated,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Text style={{ color: showArchived ? colors.accent : colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
            {t('glossary.showArchived')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="glossary-estimate-fatigue"
          disabled={readOnly || estimateRunning}
          onPress={() => void runEstimate('fatigue')}
          style={({ pressed }) => [
            styles.filterChip,
            { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated, opacity: readOnly || estimateRunning ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
            {t('glossary.estimateFatigue')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="glossary-estimate-muscles"
          disabled={readOnly || estimateRunning}
          onPress={() => void runEstimate('muscles')}
          style={({ pressed }) => [
            styles.filterChip,
            { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated, opacity: readOnly || estimateRunning ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
            {t('glossary.estimateMuscles')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="glossary-estimate-e1rm"
          disabled={readOnly || estimateRunning}
          onPress={() => void runEstimate('e1rm')}
          style={({ pressed }) => [
            styles.filterChip,
            { borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated, opacity: readOnly || estimateRunning ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
            {t('glossary.estimateE1rm')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="glossary-add"
          disabled={readOnly}
          onPress={() => setEditorFor('new')}
          style={({ pressed }) => [
            styles.filterChip,
            { borderColor: colors.accent, backgroundColor: colors.bgElevated, opacity: readOnly ? 0.5 : pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>
            {t('glossary.addExercise')}
          </Text>
        </Pressable>
      </View>
      {estimateRunning ? (
        <View style={styles.estimateRow}>
          <ActivityIndicator color={colors.accent} size="small" />
          <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
            {t('glossary.estimateRunning')}
          </Text>
        </View>
      ) : null}
      {estimateResult ? (
        <Text style={{ color: estimateResult.failed > 0 ? colors.destructive : colors.statusCompleted, fontSize: 12 }}>
          {t('glossary.estimateResult', {
            saved: String(estimateResult.saved),
            failed: String(estimateResult.failed),
          })}
        </Text>
      ) : null}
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
          <Text style={{ color: colors.destructive, fontSize: 14 }}>{t('glossary.loadFailed')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="glossary-retry"
            onPress={() => setReloadToken((token) => token + 1)}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '700' }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : visible.length === 0 ? (
        <View style={styles.centerBlock}>
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
            {t('glossary.empty')}
          </Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(group) => group.category}
          renderItem={({ item }) => {
            const label = CATEGORY_LABELS[item.category] ?? item.category
            return (
              <View style={styles.group}>
                <Text style={[styles.groupLabel, { color: colors.textMuted }]}>
                  {label}
                </Text>
                {item.items.map((row) => (
                  <ExerciseRow
                    key={row.id}
                    exercise={row}
                    readOnly={readOnly}
                    onEdit={() => setEditorFor(row)}
                    onArchiveToggle={() => void handleArchiveToggle(row)}
                    onDelete={() => void handleDelete(row)}
                  />
                ))}
              </View>
            )
          }}
          ListHeaderComponent={hasMuscleCoverage ? (
            <MuscleWorkloadMap
              setsPerWeek={muscleCoverage}
              analysisWeeks={1}
              title={t('glossary.muscleMapTitle')}
              subtitle={t('glossary.muscleMapSubtitle')}
              testID="glossary-muscle-map"
            />
          ) : undefined}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="on-drag"
        />
      )}

      {editorFor ? (
        <ExerciseEditorModal
          exercise={editorFor === 'new' ? null : editorFor}
          onClose={() => setEditorFor(null)}
          onSave={handleSave}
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
  searchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  searchButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filterChip: {
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  estimateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    gap: 16,
    paddingBottom: 32,
  },
  group: {
    gap: 8,
  },
  groupLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
})
