import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { router } from 'expo-router'
import type { Program } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { liftBench, liftDeadlift, liftSquat, tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { NativeChart } from '@/ui/native-chart'
import { fetchGlossary, fetchMaxesCurrent, fetchProgram, updateTargetMaxes } from './api'
import { categorizeExercise, executedSets, normalizeExerciseName, type LiftCategory } from './volume'
import { DASH, formatDateLabel, formatKg, formatNumber } from './format'
import { Badge, Body, Card, CardTitle, Chip, DataRow, LinkButton, Muted, Row } from './ui'
import type { GlossaryExerciseEntry } from './api'
import type { MaxHistoryStore, MaxesCurrentResponse } from './types'

const HISTORY_LIFTS = ['squat', 'bench', 'deadlift'] as const

const HISTORY_LIFT_COLORS: Record<(typeof HISTORY_LIFTS)[number], string> = {
  squat: liftSquat,
  bench: liftBench,
  deadlift: liftDeadlift,
}

interface ExerciseMax {
  key: string
  displayName: string
  kg: number
}

function buildExerciseMaxes(sessions: Program['sessions'], block: string): ExerciseMax[] {
  const maxes = new Map<string, ExerciseMax>()
  for (const session of sessions) {
    if ((session.block ?? 'current') !== block) continue
    if (!session.completed) continue
    for (const exercise of session.exercises) {
      if (exercise.kg == null || executedSets(exercise) <= 0) continue
      const key = normalizeExerciseName(exercise.name)
      const existing = maxes.get(key)
      if (!existing || exercise.kg > existing.kg) {
        maxes.set(key, { key, displayName: exercise.name, kg: exercise.kg })
      }
    }
  }
  return Array.from(maxes.values()).sort((a, b) => b.kg - a.kg)
}

function big3Maxes(maxes: ExerciseMax[], lookup: Map<string, string> | null): Record<LiftCategory, number> {
  const result: Record<LiftCategory, number> = { squat: 0, bench: 0, deadlift: 0, other: 0 }
  for (const max of maxes) {
    const category = categorizeExercise(max.displayName, lookup)
    if (category in result && max.kg > result[category]) result[category] = max.kg
  }
  return result
}

function liftHistorySeries(history: MaxHistoryStore['entries'], lift: (typeof HISTORY_LIFTS)[number]) {
  return history
    .filter((entry) => typeof entry[`${lift}_kg`] === 'number' && Number.isFinite(entry[`${lift}_kg`]))
    .map((entry) => ({ x: formatDateLabel(entry.date), y: entry[`${lift}_kg`] as number }))
    .sort((a, b) => a.x.localeCompare(b.x))
}

export function MaxesView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [programError, setProgramError] = useState<string | null>(null)
  const [maxesState, setMaxesState] = useState<MaxesCurrentResponse | null>(null)
  const [maxesError, setMaxesError] = useState<string | null>(null)
  const [glossary, setGlossary] = useState<GlossaryExerciseEntry[] | null>(null)
  const [block, setBlock] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draftSquat, setDraftSquat] = useState('')
  const [draftBench, setDraftBench] = useState('')
  const [draftDeadlift, setDraftDeadlift] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const reload = useCallback(async () => {
    try {
      const loaded = await fetchProgram()
      setProgram(loaded)
    } catch {
      setProgramError(t('analysis.programError'))
    }
    try {
      setMaxesState(await fetchMaxesCurrent())
      setMaxesError(null)
    } catch {
      setMaxesError(t('maxes.loadError'))
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) return
      await reload()
    })()
    return () => { active = false }
  }, [reload])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const entries = await fetchGlossary()
        if (active) setGlossary(entries)
      } catch {
        if (active) setGlossary(null)
      }
    })()
    return () => { active = false }
  }, [])

  const blocks = useMemo(() => {
    if (!program) return []
    const unique = new Set(program.sessions.map((session) => session.block ?? 'current'))
    return Array.from(unique).sort()
  }, [program])

  const categoryLookup = useMemo(() => {
    if (!glossary) return null
    const map = new Map<string, string>()
    for (const entry of glossary) map.set(normalizeExerciseName(entry.name), entry.category)
    return map
  }, [glossary])

  const exerciseMaxes = useMemo(
    () => (program ? buildExerciseMaxes(program.sessions, block ?? 'current') : []),
    [block, program],
  )

  const big3 = useMemo(() => big3Maxes(exerciseMaxes, categoryLookup), [categoryLookup, exerciseMaxes])

  const targets = maxesState?.targets ?? null
  const history = maxesState?.history?.entries ?? []
  const historySeries = useMemo(
    () => HISTORY_LIFTS.map((lift) => ({ lift, points: liftHistorySeries(maxesState?.history?.entries ?? [], lift) })),
    [maxesState],
  )
  const bodyweightLatest = useMemo(() => {
    if (!program) return null
    const sessionWeights = [...program.sessions]
      .reverse()
      .find((session) => typeof session.body_weight_kg === 'number')?.body_weight_kg ?? null
    return sessionWeights ?? program.meta?.current_body_weight_kg ?? null
  }, [program])

  const parseDraft = (value: string): number | null => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
  }

  const startEditing = () => {
    setDraftSquat(targets ? String(targets.squat_kg) : '')
    setDraftBench(targets ? String(targets.bench_kg) : '')
    setDraftDeadlift(targets ? String(targets.deadlift_kg) : '')
    setSaveError(null)
    setSaved(false)
    setEditing(true)
  }

  const saveTargets = async () => {
    const squat = parseDraft(draftSquat)
    const bench = parseDraft(draftBench)
    const deadlift = parseDraft(draftDeadlift)
    if (squat === null || bench === null || deadlift === null) {
      setSaveError(t('maxes.invalidValues'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateTargetMaxes({ squat_kg: squat, bench_kg: bench, deadlift_kg: deadlift })
      setMaxesState((previous) => previous
        ? { ...previous, targets: { ...previous.targets, squat_kg: squat, bench_kg: bench, deadlift_kg: deadlift, total_kg: squat + bench + deadlift } }
        : previous)
      setSaved(true)
      setEditing(false)
    } catch {
      setSaveError(t('maxes.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const loading = !program && !programError

  return (
    <ScrollView
      testID="maxes-view"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('maxes.title')}</Text>
        <LinkButton
          label={t('analysis.backToAnalysis')}
          testID="maxes-back-link"
          onPress={() => router.back()}
        />
      </View>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{t('maxes.subtitle')}</Text>

      {programError ? (
        <Card>
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{programError}</Text>
        </Card>
      ) : null}

      {loading ? (
        <View style={styles.loaderWrap} testID="maxes-loading">
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : null}

      {blocks.length > 1 ? (
        <Row testID="maxes-block-row">
          {blocks.map((candidate) => (
            <Chip
              key={candidate}
              label={candidate === 'current' ? t('maxes.currentBlock') : candidate}
              active={candidate === (block ?? 'current')}
              testID={`maxes-block-${candidate}`}
              onPress={() => setBlock(candidate)}
            />
          ))}
        </Row>
      ) : null}

      <Card testID="maxes-targets-card">
        <View style={styles.rowBetween}>
          <CardTitle>{t('maxes.targetMaxes')}</CardTitle>
          {!readOnly && !editing ? (
            <LinkButton
              label={t('common.edit')}
              testID="maxes-edit-targets"
              onPress={startEditing}
            />
          ) : null}
        </View>
        {maxesError ? (
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{maxesError}</Text>
        ) : targets ? (
          editing ? (
            <View style={styles.stack}>
              <View style={styles.inputRow}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('maxes.squat')}</Text>
                <TextInput
                  testID="maxes-input-squat"
                  value={draftSquat}
                  onChangeText={setDraftSquat}
                  keyboardType="decimal-pad"
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <View style={styles.inputRow}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('maxes.bench')}</Text>
                <TextInput
                  testID="maxes-input-bench"
                  value={draftBench}
                  onChangeText={setDraftBench}
                  keyboardType="decimal-pad"
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <View style={styles.inputRow}>
                <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>{t('maxes.deadlift')}</Text>
                <TextInput
                  testID="maxes-input-deadlift"
                  value={draftDeadlift}
                  onChangeText={setDraftDeadlift}
                  keyboardType="decimal-pad"
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              {saveError ? (
                <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{saveError}</Text>
              ) : null}
              <Row>
                <LinkButton
                  label={t('common.save')}
                  testID="maxes-save-targets"
                  disabled={saving}
                  onPress={() => { void saveTargets() }}
                />
                <LinkButton
                  label={t('common.cancel')}
                  testID="maxes-cancel-targets"
                  onPress={() => setEditing(false)}
                />
              </Row>
            </View>
          ) : (
            <View style={styles.stack}>
              <DataRow label={t('maxes.squat')} value={formatKg(targets.squat_kg)} valueStyle={tabularNums} />
              <DataRow label={t('maxes.bench')} value={formatKg(targets.bench_kg)} valueStyle={tabularNums} />
              <DataRow label={t('maxes.deadlift')} value={formatKg(targets.deadlift_kg)} valueStyle={tabularNums} />
              <DataRow
                label={t('maxes.total')}
                value={formatKg(targets.total_kg)}
                valueStyle={tabularNums}
              />
              {saved ? <Muted>{t('maxes.saved')}</Muted> : null}
            </View>
          )
        ) : (
          <Muted>{DASH}</Muted>
        )}
      </Card>

      <Card testID="maxes-big3-card">
        <CardTitle>{t('maxes.big3')}</CardTitle>
        <View style={styles.rowBetween}>
          {(['squat', 'bench', 'deadlift'] as const).map((lift) => (
            <View key={lift} style={styles.big3Cell}>
              <Muted>{t(`maxes.${lift}` as StringKey)}</Muted>
              <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                {big3[lift] > 0 ? formatKg(big3[lift]) : DASH}
              </Text>
            </View>
          ))}
        </View>
        {bodyweightLatest != null ? (
          <Muted style={tabularNums}>
            {t('maxes.bodyweightContext', { value: formatKg(bodyweightLatest) })}
          </Muted>
        ) : null}
      </Card>

      {historySeries.some((series) => series.points.length > 0) ? (
        <Card testID="maxes-history-charts-card">
          <CardTitle>{t('maxes.historyChart')}</CardTitle>
          {historySeries.map((series) => series.points.length > 0 ? (
            <NativeChart
              key={series.lift}
              type="line"
              data={series.points}
              color={HISTORY_LIFT_COLORS[series.lift]}
              pointStyle="circle"
              height={160}
              title={t(`maxes.${series.lift}Chart` as StringKey)}
              testID={`maxes-history-chart-${series.lift}`}
            />
          ) : null)}
        </Card>
      ) : null}

      <Card testID="maxes-history-card">
        <CardTitle>{t('maxes.history')}</CardTitle>
        {history.length === 0 ? (
          <Muted>{t('maxes.noHistory')}</Muted>
        ) : (
          [...history]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((entry) => (
              <View key={entry.entry_id ?? entry.id ?? entry.date} style={styles.historyRow}>
                <View style={styles.historyHeader}>
                  <Text style={[styles.valueText, { color: colors.textPrimary }, tabularNums]}>
                    {formatDateLabel(entry.date)}
                  </Text>
                  {entry.context ? <Badge label={entry.context} /> : null}
                  {entry.bodyweight_kg != null ? (
                    <Muted style={tabularNums}>{t('maxes.bodyweightValue', { value: formatKg(entry.bodyweight_kg) })}</Muted>
                  ) : null}
                </View>
                <Muted style={tabularNums}>
                  {[
                    entry.squat_kg != null ? `SQ ${formatNumber(entry.squat_kg, 1)}` : null,
                    entry.bench_kg != null ? `BP ${formatNumber(entry.bench_kg, 1)}` : null,
                    entry.deadlift_kg != null ? `DL ${formatNumber(entry.deadlift_kg, 1)}` : null,
                    entry.total_kg != null ? `T ${formatNumber(entry.total_kg, 1)}` : null,
                  ].filter(Boolean).join(' · ') || DASH}
                </Muted>
              </View>
            ))
        )}
      </Card>

      <Card testID="maxes-exercise-table">
        <CardTitle>{t('maxes.exerciseMaxes')}</CardTitle>
        {exerciseMaxes.length === 0 ? (
          <Muted>{t('maxes.noExerciseMaxes')}</Muted>
        ) : (
          <>
            {exerciseMaxes.slice(0, 20).map((max) => (
              <DataRow
                key={max.key}
                label={max.displayName}
                value={formatKg(max.kg)}
                valueStyle={tabularNums}
              />
            ))}
            {exerciseMaxes.length > 20 ? (
              <Body>{t('maxes.moreExercises', { count: String(exerciseMaxes.length - 20) })}</Body>
            ) : null}
          </>
        )}
      </Card>

      {program?.competitions && program.competitions.length > 0 ? (
        <Card testID="maxes-competition-goals-card">
          <CardTitle>{t('maxes.competitionGoals')}</CardTitle>
          {program.competitions
            .filter((competition) => competition.status !== 'skipped')
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((competition) => (
              <View key={`${competition.name}-${competition.date}`} style={styles.historyRow}>
                <Text style={[styles.valueText, { color: colors.textPrimary }]}>
                  {competition.name} · {formatDateLabel(competition.date)}
                </Text>
                <Muted style={tabularNums}>
                  {competition.federation} · {competition.weight_class_kg} kg
                </Muted>
                {competition.targets ? (
                  <Muted style={tabularNums}>
                    {t('maxes.targets', {
                      squat: formatNumber(competition.targets.squat_kg, 1),
                      bench: formatNumber(competition.targets.bench_kg, 1),
                      deadlift: formatNumber(competition.targets.deadlift_kg, 1),
                    })}
                  </Muted>
                ) : null}
              </View>
            ))}
        </Card>
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stack: {
    gap: 6,
  },
  loaderWrap: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  big3Cell: {
    flex: 1,
    gap: 2,
  },
  valueText: {
    fontSize: 15,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inputLabel: {
    width: 96,
    fontSize: 13,
  },
  input: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 15,
  },
  historyRow: {
    gap: 2,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.25)',
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
})
