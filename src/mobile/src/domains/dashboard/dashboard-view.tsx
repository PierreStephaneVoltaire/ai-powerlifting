import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import type { AthleteGoal, Phase, Program, Session, WellnessScore, WeightEntry } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import {
  fetchAnalysisManifest,
  fetchAnalysisSection,
  fetchDashboardProfile,
  fetchDashboardSettings,
  fetchGoals,
  fetchProgram,
  fetchRankingPercentile,
  fetchWeightLog,
  queueAnalysisSections,
  updateBodyWeight,
  updateMetaField,
  updateMetaFields,
  updateTargetMaxes,
} from './api'
import type { AnalysisSectionStatus, DashboardProfile, WeeklyAnalysisPayload } from './api'
import {
  LIFT_COLORS,
  LIFT_ORDER,
  type BigThreeLift,
  activeBlockId,
  blockLabel,
  blockWeekStartDay,
  computeBlockMaxes,
  currentPhaseName,
  daysUntil,
  findNextWorkout,
  formatDayMonth,
  formatSignedRate,
  formatWeight,
  latestWeightKg,
  parseOptionalWeight,
  parseWeightDraft,
  phaseState,
  phasesForBlock,
  plannedExercises,
  resolveTrainingWeek,
  sessionBlock,
  sessionTitle,
  today,
} from './model'

const DASHBOARD_ANALYSIS_WINDOW = 'block'
const DASHBOARD_ANALYSIS_SECTIONS = ['overview', 'fatigue_readiness', 'workload'] as const
const MAX_VISIBLE_EXERCISES = 3
const POLL_DELAY_MS = 2000
const MAX_POLL_ATTEMPTS = 3
const BODY_FAT_OPTIONS = ['under_10', '10_15', '15_20', '20_25', '25_30', 'over_30'] as const
const LEG_LANDMARK_OPTIONS = ['inseam', 'trochanterion'] as const
const RPE_TABLE_OPTIONS = ['rts', 'helms'] as const
const WELLNESS_METRICS = [
  { key: 'sleep', labelKey: 'sessions.wellnessSleep' as const as StringKey },
  { key: 'soreness', labelKey: 'sessions.wellnessSoreness' as const as StringKey },
  { key: 'mood', labelKey: 'sessions.wellnessMood' as const as StringKey },
  { key: 'stress', labelKey: 'sessions.wellnessStress' as const as StringKey },
  { key: 'energy', labelKey: 'sessions.wellnessEnergy' as const as StringKey },
] as const

type SectionKey = (typeof DASHBOARD_ANALYSIS_SECTIONS)[number]
type SectionPayloads = Partial<Record<SectionKey, WeeklyAnalysisPayload>>
type WellnessKey = (typeof WELLNESS_METRICS)[number]['key']
type FatigueStateKey = 'dashboard.fatigue.veryHigh' | 'dashboard.fatigue.high' | 'dashboard.fatigue.moderate' | 'dashboard.fatigue.low'

const LIFT_LABEL_KEYS: Record<BigThreeLift, StringKey> = {
  squat: 'dashboard.lift.squat',
  bench: 'dashboard.lift.bench',
  deadlift: 'dashboard.lift.deadlift',
}

const LANDMARK_LABEL_KEYS: Record<'inseam' | 'trochanterion', StringKey> = {
  inseam: 'dashboard.legLandmark.inseam',
  trochanterion: 'dashboard.legLandmark.trochanterion',
}

const BODY_FAT_LABEL_KEYS: Record<(typeof BODY_FAT_OPTIONS)[number], StringKey> = {
  under_10: 'dashboard.bodyFat.under_10',
  '10_15': 'dashboard.bodyFat.10_15',
  '15_20': 'dashboard.bodyFat.15_20',
  '20_25': 'dashboard.bodyFat.20_25',
  '25_30': 'dashboard.bodyFat.25_30',
  over_30: 'dashboard.bodyFat.over_30',
}

const PHASE_STATE_LABEL_KEYS: Record<'completed' | 'current' | 'upcoming', StringKey> = {
  completed: 'dashboard.phaseState.completed',
  current: 'dashboard.phaseState.current',
  upcoming: 'dashboard.phaseState.upcoming',
}

interface WellnessSummary {
  overallAverage: number | null
  metricAverages: Record<WellnessKey, number | null>
}

function wellnessAverage(session: Session): number | null {
  const wellness = session.wellness
  if (!wellness) return null
  const values = WELLNESS_METRICS
    .map(({ key }) => wellness[key])
    .filter((value): value is WellnessScore => typeof value === 'number')
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function buildWellnessSummary(sessions: Session[], todayStr: string): WellnessSummary {
  const metricTotals: Record<WellnessKey, { total: number; count: number }> = {
    sleep: { total: 0, count: 0 },
    soreness: { total: 0, count: 0 },
    mood: { total: 0, count: 0 },
    stress: { total: 0, count: 0 },
    energy: { total: 0, count: 0 },
  }
  let overallTotal = 0
  let overallCount = 0

  for (const session of sessions) {
    const average = wellnessAverage(session)
    if (average === null) continue
    const daysAgo = daysUntil(todayStr, session.date)
    if (daysAgo < 0 || daysAgo >= 28) continue
    overallTotal += average
    overallCount += 1
    const wellness = session.wellness
    if (!wellness) continue
    for (const { key } of WELLNESS_METRICS) {
      const value = wellness[key]
      if (typeof value !== 'number') continue
      metricTotals[key].total += value
      metricTotals[key].count += 1
    }
  }

  return {
    overallAverage: overallCount > 0 ? overallTotal / overallCount : null,
    metricAverages: Object.fromEntries(
      WELLNESS_METRICS.map(({ key }) => [
        key,
        metricTotals[key].count > 0 ? metricTotals[key].total / metricTotals[key].count : null,
      ]),
    ) as Record<WellnessKey, number | null>,
  }
}

function fatigueStateLabel(score: number | null): FatigueStateKey {
  if (score === null) return 'dashboard.fatigue.low'
  if (score >= 0.65) return 'dashboard.fatigue.veryHigh'
  if (score >= 0.45) return 'dashboard.fatigue.high'
  if (score >= 0.25) return 'dashboard.fatigue.moderate'
  return 'dashboard.fatigue.low'
}

function mergeSectionPayloads(payloads: SectionPayloads): WeeklyAnalysisPayload | null {
  const entries = DASHBOARD_ANALYSIS_SECTIONS
    .map((section) => payloads[section])
    .filter((payload): payload is WeeklyAnalysisPayload => Boolean(payload))
  if (entries.length === 0) return null
  return Object.assign({}, ...entries)
}

function topPercent(beaten: number | null | undefined): number | null {
  if (typeof beaten !== 'number') return null
  return Math.max(1, Math.round((100 - beaten) / 10) * 10)
}

export interface DashboardViewProps {
  testID?: string
}

export function DashboardView({ testID = 'dashboard-view' }: DashboardViewProps) {
  const colors = useThemeColors()
  const { readOnly, refresh: refreshEntry, selectedAthlete, access, activeRole, roster } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [programLoading, setProgramLoading] = useState(true)
  const [programError, setProgramError] = useState(false)
  const [weightLog, setWeightLog] = useState<WeightEntry[]>([])
  const [profile, setProfile] = useState<DashboardProfile | null>(null)
  const [goals, setGoals] = useState<AthleteGoal[]>([])
  const [rankingCountry, setRankingCountry] = useState<string | null>(null)
  const [rankingRegion, setRankingRegion] = useState<string | null>(null)
  const [ranking, setRanking] = useState<RankingPayload | null>(null)
  const [rankingLoading, setRankingLoading] = useState(false)
  const [sectionPayloads, setSectionPayloads] = useState<SectionPayloads>({})
  const [analysisFailed, setAnalysisFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  const [editingMaxes, setEditingMaxes] = useState(false)
  const [editingWeight, setEditingWeight] = useState(false)
  const [editingMeasurements, setEditingMeasurements] = useState(false)
  const [maxDrafts, setMaxDrafts] = useState<Record<string, string>>({ squat: '', bench: '', deadlift: '' })
  const [weightDraft, setWeightDraft] = useState('')
  const [heightDraft, setHeightDraft] = useState('')
  const [wingspanDraft, setWingspanDraft] = useState('')
  const [legLengthDraft, setLegLengthDraft] = useState('')
  const [legLandmark, setLegLandmark] = useState<string | null>(null)
  const [bodyFat, setBodyFat] = useState<string | null>(null)
  const [rpeSaving, setRpeSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      setProgramLoading(true)
      setProgramError(false)
      try {
        const [loadedProgram, loadedWeightLog, loadedProfile, loadedGoals] = await Promise.all([
          fetchProgram(),
          fetchWeightLog().catch(() => [] as WeightEntry[]),
          fetchDashboardProfile().catch(() => null as DashboardProfile | null),
          fetchGoals().catch(() => [] as AthleteGoal[]),
        ])
        if (!active) return
        setProgram(loadedProgram)
        setWeightLog(loadedWeightLog)
        setProfile(loadedProfile)
        setGoals(loadedGoals)
      } catch {
        if (active) setProgramError(true)
      } finally {
        if (active) setProgramLoading(false)
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const settings = await fetchDashboardSettings()
        if (!active) return
        setRankingCountry(settings.ranking_country ?? null)
        setRankingRegion(settings.ranking_region ?? null)
      } catch {
        if (active) {
          setRankingCountry(null)
          setRankingRegion(null)
        }
      }
    })()
    return () => { active = false }
  }, [selectedAthlete, reloadKey])

  const todayStr = useMemo(() => today(), [])

  const blockId = useMemo(
    () => (program ? activeBlockId(program.meta.blocks, program.meta.current_block_id) : 'current'),
    [program],
  )

  const blockSessions = useMemo(
    () => (program ? program.sessions.filter((session) => sessionBlock(session) === blockId) : []),
    [program, blockId],
  )

  const maxes = useMemo(() => computeBlockMaxes(blockSessions), [blockSessions])

  const nextWorkout = useMemo(
    () => (program ? findNextWorkout(blockSessions, todayStr) : null),
    [program, blockSessions, todayStr],
  )

  const weekStartDay = useMemo(() => blockWeekStartDay(program?.meta.blocks, blockId), [program, blockId])

  const currentWeek = useMemo(
    () => resolveTrainingWeek(program?.sessions ?? [], program?.meta.program_start, weekStartDay, todayStr, blockId),
    [program, weekStartDay, todayStr, blockId],
  )

  const blockPhases = useMemo(
    () => (program ? phasesForBlock(program.phases, blockId) : []),
    [program, blockId],
  )

  const phaseName = useMemo(
    () => (program ? currentPhaseName(program.sessions, blockId, todayStr) : null),
    [program, blockId, todayStr],
  )

  const latestWeight = useMemo(
    () => (program ? latestWeightKg(weightLog, program.meta.current_body_weight_kg) : 0),
    [program, weightLog],
  )

  const wellness = useMemo(() => buildWellnessSummary(program?.sessions ?? [], todayStr), [program, todayStr])

  const analysisPayload = useMemo(() => mergeSectionPayloads(sectionPayloads), [sectionPayloads])

  useEffect(() => {
    let active = true
    let attempts = 0
    void (async () => {
      if (!program) return
      setSectionPayloads({})
      setAnalysisFailed(false)
      try {
        const manifest = await fetchAnalysisManifest(todayStr, DASHBOARD_ANALYSIS_WINDOW)
        if (!active) return
        await queueAnalysisSections(todayStr, DASHBOARD_ANALYSIS_WINDOW, [...DASHBOARD_ANALYSIS_SECTIONS]).catch(() => undefined)
        while (active) {
          const results = await Promise.all(
            DASHBOARD_ANALYSIS_SECTIONS.map((section) =>
              fetchAnalysisSection(todayStr, DASHBOARD_ANALYSIS_WINDOW, section).catch(() => null as AnalysisSectionStatus | null),
            ),
          )
          if (!active) return
          const next: SectionPayloads = {}
          let allTerminal = true
          results.forEach((result, index) => {
            const section = DASHBOARD_ANALYSIS_SECTIONS[index]
            const status = result?.status ?? manifest.sections?.[section]?.status ?? 'missing'
            if (status !== 'complete' && status !== 'error') allTerminal = false
            if (result?.payload) next[section] = result.payload
          })
          setSectionPayloads(next)
          if (allTerminal || attempts >= MAX_POLL_ATTEMPTS) return
          attempts += 1
          await new Promise<void>((resolve) => {
            setTimeout(() => {
              if (active) resolve()
            }, POLL_DELAY_MS)
          })
        }
      } catch {
        if (active) setAnalysisFailed(true)
      }
    })()
    return () => { active = false }
  }, [program, todayStr])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!program) return
      const bodyweight = program.meta.current_body_weight_kg
      if (!bodyweight || bodyweight <= 0) return
      setRankingLoading(true)
      try {
        const result = await fetchRankingPercentile({
          squat_kg: maxes.squat > 0 ? maxes.squat : undefined,
          bench_kg: maxes.bench > 0 ? maxes.bench : undefined,
          deadlift_kg: maxes.deadlift > 0 ? maxes.deadlift : undefined,
          bodyweight_kg: bodyweight,
          sex_code: program.meta.sex === 'female' ? 'F' : 'M',
          country: rankingCountry ?? undefined,
          region: rankingRegion ?? undefined,
        })
        if (active) setRanking(result)
      } catch {
        if (active) setRanking(null)
      } finally {
        if (active) setRankingLoading(false)
      }
    })()
    return () => { active = false }
  }, [program, maxes, rankingCountry, rankingRegion])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refreshEntry().catch(() => undefined)
    setReloadKey((key) => key + 1)
    setRefreshing(false)
  }, [refreshEntry])

  const openNextWorkout = useCallback(() => {
    if (!program || !nextWorkout) return
    const { session, index } = nextWorkout
    if (session.id) {
      router.push(`/session/${encodeURIComponent(session.date)}?session=${encodeURIComponent(session.id)}`)
      return
    }
    router.push(`/session/${encodeURIComponent(session.date)}/${index}`)
  }, [program, nextWorkout])

  const startEditingMaxes = useCallback(() => {
    if (!program) return
    setMaxDrafts({
      squat: program.meta.target_squat_kg > 0 ? String(program.meta.target_squat_kg) : '',
      bench: program.meta.target_bench_kg > 0 ? String(program.meta.target_bench_kg) : '',
      deadlift: program.meta.target_dl_kg > 0 ? String(program.meta.target_dl_kg) : '',
    })
    setSaveError(null)
    setEditingMaxes(true)
  }, [program])

  const saveMaxes = useCallback(async () => {
    const squat = parseWeightDraft(maxDrafts.squat ?? '')
    const bench = parseWeightDraft(maxDrafts.bench ?? '')
    const deadlift = parseWeightDraft(maxDrafts.deadlift ?? '')
    if (squat === null || bench === null || deadlift === null) {
      setSaveError(t('dashboard.invalidValue'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateTargetMaxes({ squat_kg: squat, bench_kg: bench, deadlift_kg: deadlift })
      setEditingMaxes(false)
      setReloadKey((key) => key + 1)
    } catch {
      setSaveError(t('dashboard.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [maxDrafts])

  const startEditingWeight = useCallback(() => {
    if (!program) return
    setWeightDraft(latestWeight > 0 ? String(latestWeight) : '')
    setSaveError(null)
    setEditingWeight(true)
  }, [program, latestWeight])

  const saveWeight = useCallback(async () => {
    const weightKg = parseWeightDraft(weightDraft)
    if (weightKg === null || weightKg <= 0) {
      setSaveError(t('dashboard.invalidValue'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateBodyWeight(weightKg)
      setEditingWeight(false)
      setReloadKey((key) => key + 1)
    } catch {
      setSaveError(t('dashboard.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [weightDraft])

  const startEditingMeasurements = useCallback(() => {
    if (!program) return
    setHeightDraft(program.meta.height_cm != null ? String(program.meta.height_cm) : '')
    setWingspanDraft(program.meta.arm_wingspan_cm != null ? String(program.meta.arm_wingspan_cm) : '')
    setLegLengthDraft(program.meta.leg_length_cm != null ? String(program.meta.leg_length_cm) : '')
    setLegLandmark(program.meta.leg_length_landmark ?? null)
    setBodyFat(program.meta.body_fat_range ?? null)
    setSaveError(null)
    setEditingMeasurements(true)
  }, [program])

  const saveMeasurements = useCallback(async () => {
    const height = parseOptionalWeight(heightDraft)
    const wingspan = parseOptionalWeight(wingspanDraft)
    const legLength = parseOptionalWeight(legLengthDraft)
    if (height === undefined || wingspan === undefined || legLength === undefined) {
      setSaveError(t('dashboard.invalidValue'))
      return
    }
    if (legLength !== null && !legLandmark) {
      setSaveError(t('dashboard.legLandmarkRequired'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateMetaFields({
        height_cm: height,
        arm_wingspan_cm: wingspan,
        leg_length_cm: legLength,
        leg_length_landmark: legLength === null ? null : legLandmark,
        body_fat_range: bodyFat,
      })
      setEditingMeasurements(false)
      setReloadKey((key) => key + 1)
    } catch {
      setSaveError(t('dashboard.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [heightDraft, wingspanDraft, legLengthDraft, legLandmark, bodyFat])

  const saveRpeTable = useCallback(async (value: string) => {
    if (value !== 'rts' && value !== 'helms') return
    setRpeSaving(true)
    setSaveError(null)
    try {
      await updateMetaField('e1rm_rpe_table', value)
      setReloadKey((key) => key + 1)
    } catch {
      setSaveError(t('dashboard.saveFailed'))
    } finally {
      setRpeSaving(false)
    }
  }, [])

  const delegateName = access?.athlete_display_name ?? null
  const rosterSummary = roster.map((athlete) => athlete.display_name).join(', ')
  const isCoachOrHandler = activeRole === 'coach' || activeRole === 'handler'

  if (programLoading) {
    return (
      <View testID={`${testID}-loading`} style={[styles.screen, styles.center, { backgroundColor: colors.bgBase }]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (programError || !program) {
    return (
      <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
        <ReadOnlyBanner />
        <View style={[styles.card, styles.center, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="dashboard-retry"
            onPress={() => { void refreshEntry(); setReloadKey((key) => key + 1) }}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const targetTotal = program.meta.target_total_kg > 0
    ? program.meta.target_total_kg
    : program.meta.target_squat_kg + program.meta.target_bench_kg + program.meta.target_dl_kg
  const actualTotal = maxes.squat + maxes.bench + maxes.deadlift
  const weightClassProgress = program.meta.weight_class_kg > 0
    ? Math.min(100, (latestWeight / program.meta.weight_class_kg) * 100)
    : 0
  const nextSession = nextWorkout?.session ?? null
  const nextExercises = nextSession ? plannedExercises(nextSession) : []
  const visibleExercises = nextExercises.slice(0, MAX_VISIBLE_EXERCISES)
  const remainingExercises = nextExercises.length - visibleExercises.length
  const nextDaysUntil = nextSession ? daysUntil(nextSession.date, todayStr) : null
  const muscleWorkload = (() => {
    const muscles = analysisPayload?.muscle_volume?.muscles
    if (!muscles) return []
    return Object.entries(muscles)
      .map(([name, entry]) => ({ name, sets: typeof entry?.weekly_sets === 'number' ? entry.weekly_sets : null }))
      .filter((entry): entry is { name: string; sets: number } => entry.sets !== null)
      .sort((a, b) => b.sets - a.sets)
      .slice(0, 8)
  })()
  const fatigueIndex = typeof analysisPayload?.fatigue_index === 'number' ? analysisPayload.fatigue_index : null
  const fatigueComponents = analysisPayload?.fatigue_components ?? null
  const currentPhase: Phase | null = blockPhases.find((phase) => phaseState(phase, currentWeek) === 'current') ?? blockPhases[0] ?? null

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <ReadOnlyBanner />
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { void onRefresh() }} tintColor={colors.accent} />
        }
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('dashboard.exportsMenu')}
          testID="dashboard-exports-menu"
          onPress={() => router.push('/exports')}
          style={({ pressed }) => [styles.menuButton, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle, opacity: pressed ? 0.85 : 1 }]}
        >
          <Text style={[styles.menuButtonText, { color: colors.accent }]}>{t('dashboard.exportsMenu')}</Text>
        </Pressable>

        {isCoachOrHandler ? (
          <View testID="dashboard-context" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.rosterContext')}</Text>
            {delegateName ? (
              <Text style={[styles.strong, { color: colors.textPrimary }]}>{delegateName}</Text>
            ) : null}
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {rosterSummary || t('dashboard.rosterEmpty')}
            </Text>
            <View style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                testID="dashboard-open-roster"
                onPress={() => router.push('/roster')}
                style={({ pressed }) => [styles.linkButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 13 }}>{t('nav.roster')}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View testID="dashboard-block-context" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.block')}</Text>
          <Text style={[styles.strong, { color: colors.textPrimary }]}>{blockLabel(program.meta.blocks, blockId) ?? blockId}</Text>
          <Text style={[styles.body, { color: colors.textSecondary }, tabularNums]}>
            {`${t('dashboard.week')} ${currentWeek}${phaseName ? ` · ${phaseName}` : ''}`}
          </Text>
        </View>

        <View testID="dashboard-next-workout" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.nextWorkout')}</Text>
            {nextSession ? (
              <Pressable
                accessibilityRole="button"
                testID="dashboard-next-workout-open"
                onPress={openNextWorkout}
                style={({ pressed }) => [styles.linkButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontWeight: '700', fontSize: 13 }}>{t('dashboard.openSession')}</Text>
              </Pressable>
            ) : null}
          </View>
          {nextSession ? (
            <Pressable accessibilityRole="button" testID="dashboard-next-workout-card" onPress={openNextWorkout}>
              <View style={styles.rowWrap}>
                <Text style={[styles.strong, { color: colors.textPrimary }]}>
                  {`${sessionTitle(nextSession)} · ${formatDayMonth(nextSession.date)}`}
                </Text>
                {nextDaysUntil !== null && nextDaysUntil <= 0 ? (
                  <View style={[styles.pill, { backgroundColor: colors.accentBlueDim }]}>
                    <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('dashboard.today')}</Text>
                  </View>
                ) : nextDaysUntil === 1 ? (
                  <View style={[styles.pill, { backgroundColor: colors.accentBlueDim }]}>
                    <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{t('dashboard.tomorrow')}</Text>
                  </View>
                ) : nextDaysUntil !== null ? (
                  <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>{`${nextDaysUntil}d`}</Text>
                ) : null}
              </View>
              <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
                {`${t('sessions.week')} ${nextSession.week_number}${nextSession.phase?.name ? ` · ${nextSession.phase.name}` : ''}`}
              </Text>
              {visibleExercises.map((exercise, index) => (
                <View key={exercise.id ?? `${exercise.name}-${index}`} style={styles.exerciseRow}>
                  <Text style={[styles.exerciseName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {exercise.name}
                  </Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
                    {`${exercise.sets}×${exercise.reps ?? '--'}`}
                  </Text>
                  {typeof exercise.kg === 'number' && exercise.kg > 0 ? (
                    <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>{formatWeight(exercise.kg)}</Text>
                  ) : null}
                </View>
              ))}
              {remainingExercises > 0 ? (
                <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
                  {`+${remainingExercises} ${t('sessions.exercises')}`}
                </Text>
              ) : null}
            </Pressable>
          ) : (
            <Text style={[styles.body, { color: colors.textSecondary }]}>{t('dashboard.noPlannedWorkouts')}</Text>
          )}
        </View>

        <View testID="dashboard-targets" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.targets')}</Text>
            {readOnly ? null : editingMaxes ? (
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  testID="dashboard-cancel-target-maxes"
                  onPress={() => setEditingMaxes(false)}
                  style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>{t('common.cancel')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID="dashboard-save-target-maxes"
                  disabled={saving}
                  onPress={() => { void saveMaxes() }}
                  style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>{t('common.save')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                testID="dashboard-edit-target-maxes"
                onPress={startEditingMaxes}
                style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('common.edit')}</Text>
              </Pressable>
            )}
          </View>
          {LIFT_ORDER.map((lift) => {
            const target = lift === 'squat' ? program.meta.target_squat_kg : lift === 'bench' ? program.meta.target_bench_kg : program.meta.target_dl_kg
            const actual = maxes[lift]
            const pct = target > 0 ? Math.min(100, (actual / target) * 100) : 0
            return (
              <View key={lift} testID={`dashboard-target-${lift}`} style={styles.progressRow}>
                <Text style={[styles.progressLabel, { color: colors.textSecondary }]}>{t(LIFT_LABEL_KEYS[lift])}</Text>
                <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
                  <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: LIFT_COLORS[lift] }]} />
                </View>
                <Text style={[styles.progressValue, { color: colors.textPrimary }, tabularNums]}>{actual > 0 ? formatWeight(actual) : '--'}</Text>
                {editingMaxes ? (
                  <TextInput
                    accessibilityLabel={t(LIFT_LABEL_KEYS[lift])}
                    testID={`dashboard-input-target-${lift}`}
                    value={maxDrafts[lift] ?? ''}
                    onChangeText={(value) => setMaxDrafts((previous) => ({ ...previous, [lift]: value }))}
                    keyboardType="decimal-pad"
                    style={[styles.draftInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
                  />
                ) : (
                  <Text style={[styles.progressTarget, { color: colors.textMuted }, tabularNums]}>
                    {`↑ ${target > 0 ? formatWeight(target) : '--'}`}
                  </Text>
                )}
              </View>
            )
          })}
          <View style={[styles.totalRow, { borderTopColor: colors.borderSubtle }]}>
            <Text style={[styles.body, { color: colors.textSecondary }]}>{t('publicProfile.total')}</Text>
            <Text style={[styles.strong, { color: colors.textPrimary }, tabularNums]}>
              {`${actualTotal > 0 ? formatWeight(actualTotal) : '--'} / ${targetTotal > 0 ? formatWeight(targetTotal) : '--'}`}
            </Text>
          </View>
          {goals.length > 0 ? (
            <View style={styles.goalsBlock}>
              <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.goals')}</Text>
              {goals.map((goal) => (
                <View key={goal.id} testID={`dashboard-goal-${goal.id}`} style={styles.goalRow}>
                  <Text style={[styles.body, { color: colors.textPrimary }]} numberOfLines={1}>{goal.title}</Text>
                  <Text style={[styles.meta, { color: colors.textMuted }]}>
                    {goal.priority}
                    {goal.target_date ? ` · ${goal.target_date}` : ''}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View testID="dashboard-bodyweight" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.bodyweight')}</Text>
            {readOnly ? null : editingWeight ? (
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  testID="dashboard-cancel-body-weight"
                  onPress={() => setEditingWeight(false)}
                  style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>{t('common.cancel')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID="dashboard-save-body-weight"
                  disabled={saving}
                  onPress={() => { void saveWeight() }}
                  style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>{t('common.save')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                testID="dashboard-edit-body-weight"
                onPress={startEditingWeight}
                style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('common.edit')}</Text>
              </Pressable>
            )}
          </View>
          {editingWeight ? (
            <TextInput
              accessibilityLabel={t('dashboard.bodyweight')}
              testID="dashboard-input-body-weight"
              value={weightDraft}
              onChangeText={setWeightDraft}
              keyboardType="decimal-pad"
              style={[styles.draftInputLarge, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
            />
          ) : (
            <Text style={[styles.bigNumber, { color: colors.textPrimary }, tabularNums]}>
              {`${formatWeight(latestWeight)} kg`}
            </Text>
          )}
          <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
            {`${t('dashboard.weightClass')} ${program.meta.weight_class_kg > 0 ? program.meta.weight_class_kg : '--'} kg`}
          </Text>
          <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
            <View style={[styles.progressFill, { width: `${weightClassProgress}%`, backgroundColor: colors.accent }]} />
          </View>
          <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>
            {`${Math.round(weightClassProgress)}% ${t('dashboard.toClassLimit')}`}
          </Text>
          {weightLog.length > 0 ? (
            <View style={styles.subBlock}>
              <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.recentEntries')}</Text>
              {[...weightLog].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map((entry) => (
                <View key={entry.date} style={styles.goalRow}>
                  <Text style={[styles.body, { color: colors.textSecondary }, tabularNums]}>{entry.date}</Text>
                  <Text style={[styles.body, { color: colors.textPrimary }, tabularNums]}>{formatWeight(entry.kg)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <View testID="dashboard-measurements" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.anthropometrics')}</Text>
            {readOnly ? null : editingMeasurements ? (
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  testID="dashboard-cancel-measurements"
                  onPress={() => setEditingMeasurements(false)}
                  style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>{t('common.cancel')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  testID="dashboard-save-measurements"
                  disabled={saving}
                  onPress={() => { void saveMeasurements() }}
                  style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.accent, opacity: saving ? 0.5 : pressed ? 0.85 : 1 }]}
                >
                  <Text style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>{t('common.save')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                testID="dashboard-edit-measurements"
                onPress={startEditingMeasurements}
                style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>{t('common.edit')}</Text>
              </Pressable>
            )}
          </View>
          {editingMeasurements ? (
            <View style={styles.draftBlock}>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.height')}</Text>
              <TextInput
                accessibilityLabel={t('dashboard.height')}
                testID="dashboard-input-height"
                value={heightDraft}
                onChangeText={setHeightDraft}
                keyboardType="decimal-pad"
                style={[styles.draftInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              />
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.wingspan')}</Text>
              <TextInput
                accessibilityLabel={t('dashboard.wingspan')}
                testID="dashboard-input-wingspan"
                value={wingspanDraft}
                onChangeText={setWingspanDraft}
                keyboardType="decimal-pad"
                style={[styles.draftInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              />
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.legLength')}</Text>
              <TextInput
                accessibilityLabel={t('dashboard.legLength')}
                testID="dashboard-input-leg-length"
                value={legLengthDraft}
                onChangeText={setLegLengthDraft}
                keyboardType="decimal-pad"
                style={[styles.draftInput, { color: colors.textPrimary, borderColor: colors.borderSubtle, backgroundColor: colors.bgElevated }]}
              />
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.legLandmarkLabel')}</Text>
              <View style={styles.rowWrap}>
                {LEG_LANDMARK_OPTIONS.map((option) => (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: legLandmark === option }}
                    testID={`dashboard-landmark-${option}`}
                    onPress={() => setLegLandmark(legLandmark === option ? null : option)}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: legLandmark === option ? colors.accent : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: legLandmark === option ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      {t(LANDMARK_LABEL_KEYS[option])}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.bodyFatLabel')}</Text>
              <View style={styles.rowWrap}>
                {BODY_FAT_OPTIONS.map((option) => (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: bodyFat === option }}
                    testID={`dashboard-body-fat-${option}`}
                    onPress={() => setBodyFat(bodyFat === option ? null : option)}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: bodyFat === option ? colors.accent : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: bodyFat === option ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                      {t(BODY_FAT_LABEL_KEYS[option])}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            <View style={styles.measurementGrid}>
              {measurementRows(program.meta).map((row) => (
                <View key={row.labelKey} style={styles.measurementCell}>
                  <Text style={[styles.meta, { color: colors.textMuted }]}>{t(row.labelKey)}</Text>
                  <Text style={[styles.measurementValue, { color: colors.textPrimary }, tabularNums]}>
                    {row.value != null && row.value !== '' ? `${row.value}${row.unit ? ` ${row.unit}` : ''}` : '--'}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <View style={styles.subBlock}>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.rpeChart')}</Text>
            <View style={styles.rowWrap}>
              {RPE_TABLE_OPTIONS.map((option) => {
                const selected = (program.meta.e1rm_rpe_table ?? 'rts') === option
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    disabled={readOnly || rpeSaving}
                    testID={`dashboard-rpe-table-${option}`}
                    onPress={() => { void saveRpeTable(option) }}
                    style={({ pressed }) => [
                      styles.chip,
                      { backgroundColor: selected ? colors.accent : colors.bgElevated, opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <Text style={{ color: selected ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                      {option.toUpperCase()}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        </View>

        {profile ? (
          <View testID="dashboard-profile" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.profile')}</Text>
            <Text style={[styles.strong, { color: colors.textPrimary }]} numberOfLines={1}>{profile.display_name}</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {`${profile.federation ?? program.meta.federation ?? t('profiles.federationUnset')}${program.meta.weight_class_kg > 0 ? ` · ${program.meta.weight_class_kg} kg` : ''}${profile.practicing_for ? ` · ${profile.practicing_for}` : ''}`}
            </Text>
            {profile.bio ? (
              <Text style={[styles.body, { color: colors.textSecondary }]} numberOfLines={2}>{profile.bio}</Text>
            ) : null}
          </View>
        ) : null}

        <View testID="dashboard-ranking" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.rankings')}</Text>
          {rankingLoading ? (
            <View style={styles.rowWrap}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('common.loading')}</Text>
            </View>
          ) : ranking ? (
            rankingRows(ranking, maxes).map((row) => (
              <View key={row.lift} testID={`dashboard-ranking-${row.lift}`} style={styles.rankingRow}>
                <View style={[styles.progressTrack, { backgroundColor: colors.bgElevated }]}>
                  <View style={[styles.progressFill, { width: `${row.pct}%`, backgroundColor: LIFT_COLORS[row.lift] }]} />
                </View>
                <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>
                  {`top ${row.top}% · ${t('dashboard.worldwide')}`}
                </Text>
              </View>
            ))
          ) : (
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {program.meta.current_body_weight_kg > 0 ? t('dashboard.rankingUnavailable') : t('dashboard.rankingNeedsWeight')}
            </Text>
          )}
          {ranking?.weight_class_label ? (
            <Text style={[styles.meta, { color: colors.textMuted }]}>{ranking.weight_class_label}</Text>
          ) : null}
        </View>

        <View testID="dashboard-wellness" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.wellness')}</Text>
            {wellness.overallAverage !== null ? (
              <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>
                {`${wellness.overallAverage.toFixed(1)} / 5`}
              </Text>
            ) : null}
          </View>
          {wellness.overallAverage !== null ? (
            <View style={styles.wellnessGrid}>
              {WELLNESS_METRICS.map(({ key, labelKey }) => (
                <View key={key} style={styles.wellnessCell}>
                  <Text style={[styles.meta, { color: colors.textMuted }]}>{t(labelKey)}</Text>
                  <Text style={[styles.wellnessValue, { color: colors.textPrimary }, tabularNums]}>
                    {wellness.metricAverages[key] != null ? (wellness.metricAverages[key] as number).toFixed(1) : '--'}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={[styles.body, { color: colors.textSecondary }]}>{t('sessions.wellnessNone')}</Text>
          )}
        </View>

        <View testID="dashboard-fatigue" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.fatigueState')}</Text>
          {analysisFailed ? (
            <Text style={[styles.body, { color: colors.destructive }]}>{t('dashboard.analysisUnavailable')}</Text>
          ) : analysisPayload ? (
            <>
              <Text style={[styles.bigNumber, { color: fatigueIndex !== null ? colors.textPrimary : colors.textMuted }, tabularNums]}>
                {fatigueIndex !== null ? `${Math.round(fatigueIndex * 100)}%` : '--'}
              </Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {`${t(fatigueStateLabel(fatigueIndex))}${fatigueComponents?.fatigue_context_confidence ? ` · ${fatigueComponents.fatigue_context_confidence}` : ''}`}
              </Text>
              <View style={styles.rowWrap}>
                {typeof fatigueComponents?.window_mean_fi === 'number' ? (
                  <View style={[styles.pill, { backgroundColor: colors.bgElevated }]}>
                    <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                      {`${t('dashboard.mean')} ${Math.round((fatigueComponents.window_mean_fi ?? 0) * 100)}%`}
                    </Text>
                  </View>
                ) : null}
                {typeof fatigueComponents?.window_peak_fi === 'number' ? (
                  <View style={[styles.pill, { backgroundColor: colors.bgElevated }]}>
                    <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>
                      {`${t('dashboard.peak')} ${Math.round((fatigueComponents.window_peak_fi ?? 0) * 100)}%`}
                    </Text>
                  </View>
                ) : null}
              </View>
            </>
          ) : (
            <View style={styles.rowWrap}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('common.loading')}</Text>
            </View>
          )}
        </View>

        <View testID="dashboard-lift-breakdown" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.liftBreakdown')}</Text>
          {analysisPayload ? (
            LIFT_ORDER.map((lift) => {
              const entry = analysisPayload.lifts?.[lift]
              const rate = typeof entry?.progression_rate_kg_per_week === 'number' ? entry.progression_rate_kg_per_week : null
              const endStrength = typeof analysisPayload.current_maxes?.[lift] === 'number'
                ? (analysisPayload.current_maxes?.[lift] as number)
                : maxes[lift]
              return (
                <View key={lift} testID={`dashboard-breakdown-${lift}`} style={styles.goalRow}>
                  <Text style={[styles.body, { color: colors.textPrimary }]}>{t(LIFT_LABEL_KEYS[lift])}</Text>
                  <Text style={[styles.body, { color: colors.textSecondary }, tabularNums]}>{formatWeight(endStrength)}</Text>
                  <Text style={[styles.meta, { color: rate !== null && rate > 0 ? colors.statusCompleted : colors.textMuted }, tabularNums]}>
                    {formatSignedRate(rate)}
                  </Text>
                </View>
              )
            })
          ) : analysisFailed ? (
            <Text style={[styles.body, { color: colors.destructive }]}>{t('dashboard.analysisUnavailable')}</Text>
          ) : (
            <Text style={[styles.body, { color: colors.textSecondary }]}>{t('common.loading')}</Text>
          )}
        </View>

        {muscleWorkload.length > 0 ? (
          <View testID="dashboard-muscle-workload" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.muscleWorkload')}</Text>
            {muscleWorkload.map((entry) => (
              <View key={entry.name} testID={`dashboard-muscle-${entry.name}`} style={styles.goalRow}>
                <Text style={[styles.body, { color: colors.textPrimary }]} numberOfLines={1}>{entry.name.replace(/_/g, ' ')}</Text>
                <View style={[styles.progressTrack, styles.muscleTrack, { backgroundColor: colors.bgElevated }]}>
                  <View style={[styles.progressFill, { width: `${Math.min(100, (entry.sets / Math.max(1, muscleWorkload[0]?.sets ?? entry.sets)) * 100)}%`, backgroundColor: colors.accent }]} />
                </View>
                <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>{`${entry.sets}/wk`}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View testID="dashboard-phases" style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.borderSubtle }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>{t('dashboard.phases')}</Text>
            <Text style={[styles.meta, { color: colors.textMuted }, tabularNums]}>{`${t('dashboard.week')} ${currentWeek}`}</Text>
          </View>
          {blockPhases.length > 0 ? (
            blockPhases.map((phase) => {
              const state = phaseState(phase, currentWeek)
              return (
                <View key={`${phase.name}-${phase.start_week}`} testID={`dashboard-phase-${state}`} style={styles.phaseRow}>
                  <View style={[styles.phaseDot, { backgroundColor: state === 'current' ? colors.accent : colors.textMuted }]} />
                  <Text style={[styles.meta, { color: colors.textSecondary }, tabularNums]}>{`W${phase.start_week}-${phase.end_week}`}</Text>
                  <Text
                    style={[styles.body, { color: state === 'current' ? colors.textPrimary : colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    {phase.name}
                  </Text>
                </View>
              )
            })
          ) : (
            <Text style={[styles.body, { color: colors.textSecondary }]}>{t('dashboard.noPhases')}</Text>
          )}
          {currentPhase ? (
            <Text style={[styles.meta, { color: colors.textMuted }]}>{t(PHASE_STATE_LABEL_KEYS[phaseState(currentPhase, currentWeek)])}</Text>
          ) : null}
        </View>

        {saveError ? (
          <Text style={[styles.body, { color: colors.destructive }]} testID="dashboard-save-error">{saveError}</Text>
        ) : null}
      </ScrollView>
    </View>
  )
}

interface RankingPayload {
  global: {
    squat: number | null
    bench: number | null
    deadlift: number | null
    top10_mean_squat: number | null
    top10_mean_bench: number | null
    top10_mean_deadlift: number | null
  }
  weight_class_label: string | null
}

interface RankingRow {
  lift: 'squat' | 'bench' | 'deadlift'
  top: number
  pct: number
}

function rankingRows(ranking: RankingPayload, maxes: { squat: number; bench: number; deadlift: number }): RankingRow[] {
  return LIFT_ORDER.flatMap((lift) => {
    const beaten = ranking.global?.[lift] ?? null
    const top = topPercent(beaten)
    if (top === null) return []
    const mean = ranking.global?.[`top10_mean_${lift}`] ?? null
    const pct = typeof mean === 'number' && mean > 0 ? Math.min(100, (maxes[lift] / mean) * 100) : top
    return [{ lift, top, pct }]
  })
}

function measurementRows(meta: Program['meta']): { labelKey: StringKey; value: number | string | null | undefined; unit: string }[] {
  return [
    { labelKey: 'dashboard.height', value: meta.height_cm, unit: 'cm' },
    { labelKey: 'dashboard.wingspan', value: meta.arm_wingspan_cm, unit: 'cm' },
    { labelKey: 'dashboard.legLength', value: meta.leg_length_cm, unit: 'cm' },
    { labelKey: 'dashboard.bodyFatLabel', value: meta.body_fat_range, unit: '' },
  ]
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  center: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
    gap: 12,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 6,
  },
  iconButton: {
    minHeight: 30,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  menuButton: {
    alignSelf: 'flex-end',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  menuButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  linkButton: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  retryButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
  },
  strong: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  body: {
    fontSize: 14,
    lineHeight: 19,
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
  },
  bigNumber: {
    fontSize: 32,
    fontWeight: '700',
    lineHeight: 38,
  },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
  },
  exerciseName: {
    flex: 1,
    fontSize: 13,
    minWidth: 0,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressLabel: {
    width: 70,
    fontSize: 12,
    fontWeight: '600',
  },
  progressTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  progressValue: {
    width: 56,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '600',
  },
  progressTarget: {
    width: 62,
    textAlign: 'right',
    fontSize: 11,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  goalsBlock: {
    gap: 6,
  },
  subBlock: {
    gap: 6,
  },
  goalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  measurementGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  measurementCell: {
    minWidth: 96,
    gap: 2,
  },
  measurementValue: {
    fontSize: 18,
    fontWeight: '600',
  },
  draftBlock: {
    gap: 6,
  },
  draftInput: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    fontSize: 14,
  },
  draftInputLarge: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 20,
    fontWeight: '600',
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  rankingRow: {
    gap: 4,
  },
  wellnessGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  wellnessCell: {
    minWidth: 88,
    gap: 2,
  },
  wellnessValue: {
    fontSize: 16,
    fontWeight: '600',
  },
  muscleTrack: {
    flex: 1,
  },
  phaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  phaseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
})
