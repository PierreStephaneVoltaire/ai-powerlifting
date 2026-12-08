import { useCallback, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Stack, router } from 'expo-router'
import type { AthleteGoal, Program, UserCompetition, WeightEntry } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { ReadOnlyBanner } from '@/domains/entry/read-only-banner'
import { runExport } from '@/domains/exports'
import type { ExportFormat } from '@/domains/exports'
import { fromDisplayWeight, toDisplayWeight } from '@/lib/units'
import { useWeightUnit } from '@/domains/settings'
import {
  fetchAnalysisManifest,
  fetchAnalysisSection,
  fetchDashboardProfile,
  fetchDashboardSettings,
  fetchGoals,
  fetchProgram,
  fetchRankingPercentile,
  fetchUpcomingCompetitions,
  fetchWeightLog,
  queueAnalysisSections,
  updateBodyWeight,
  updateMetaField,
  updateMetaFields,
  updateTargetMaxes,
} from './api'
import type { AnalysisSectionStatus, DashboardProfile, DashboardSettings, RankingPercentileResult, WeeklyAnalysisPayload } from './api'
import {
  activeBlockId,
  blockLabel,
  blockProgressForWeek,
  blockWeekStartDay,
  bodyweightTrend,
  computeBlockMaxes,
  computeLiftE1rms,
  currentPhaseName,
  daysUntil,
  findNextWorkout,
  latestWeightKg,
  matchesActiveBlock,
  parseOptionalWeight,
  parseWeightDraft,
  phaseState,
  phasesForBlock,
  plannedExercises,
  resolveTrainingWeek,
  today,
} from './model'
import type { BigThreeLift } from './model'
import { ActiveHero } from './active-hero'
import { BigThreeCards, KpiStrip } from './big-three-cards'
import {
  BodyweightSection,
  GoalsSection,
  LiftBreakdownSection,
  MuscleWorkloadSection,
  MeasurementsSection,
  PercentileRankingsSection,
  PhasesSection,
  ProfileSection,
  UpcomingCompetitionsSection,
  WellnessSection,
} from './dashboard-sections'
import { MaxesEditSheet, MeasurementsEditSheet, WeightEditSheet } from './edit-sheets'

const DASHBOARD_ANALYSIS_WINDOW = 'block'
const DASHBOARD_ANALYSIS_SECTIONS = ['overview', 'fatigue_readiness', 'workload'] as const
const MAX_VISIBLE_EXERCISES = 3
const POLL_DELAY_MS = 2000
const MAX_POLL_ATTEMPTS = 3

const IPF_GL_COEFFICIENTS = {
  classic_powerlifting: {
    male: { a: 1199.72839, b: 1025.18162, c: 0.00921 },
    female: { a: 610.32796, b: 1045.59282, c: 0.03048 },
  },
} as const

const DOTS_COEFFICIENTS = {
  male: { a: -307.75076, b: 24.0900756, c: -0.1918759221, d: 0.0007391293, e: -1.093e-06 },
  female: { a: -57.96288, b: 13.6175032, c: -0.1126655495, d: 0.0005158568, e: -1.0706e-06 },
} as const

type SectionKey = (typeof DASHBOARD_ANALYSIS_SECTIONS)[number]
type SectionPayloads = Partial<Record<SectionKey, WeeklyAnalysisPayload>>
type FatigueStateKey = 'dashboard.fatigue.veryHigh' | 'dashboard.fatigue.high' | 'dashboard.fatigue.moderate' | 'dashboard.fatigue.low'

const WELLNESS_METRICS = [
  { key: 'sleep', labelKey: 'sessions.wellnessSleep' as const as StringKey },
  { key: 'soreness', labelKey: 'sessions.wellnessSoreness' as const as StringKey },
  { key: 'mood', labelKey: 'sessions.wellnessMood' as const as StringKey },
  { key: 'stress', labelKey: 'sessions.wellnessStress' as const as StringKey },
  { key: 'energy', labelKey: 'sessions.wellnessEnergy' as const as StringKey },
] as const

type WellnessKey = (typeof WELLNESS_METRICS)[number]['key']

interface WellnessSummary {
  overallAverage: number | null
  metricAverages: Record<WellnessKey, number | null>
}

function wellnessAverage(session: Program['sessions'][number]): number | null {
  const wellness = session.wellness
  if (!wellness) return null
  const values = WELLNESS_METRICS
    .map(({ key }) => wellness[key])
    .filter((value): value is 1 | 2 | 3 | 4 | 5 => typeof value === 'number')
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function buildWellnessSummary(sessions: Program['sessions'], todayStr: string): WellnessSummary {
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

function calculateDots(totalKg: number, bodyweightKg: number, sex: 'male' | 'female'): number | null {
  if (!Number.isFinite(totalKg) || totalKg <= 0 || !Number.isFinite(bodyweightKg) || bodyweightKg <= 0) return null
  const c = DOTS_COEFFICIENTS[sex]
  const denominator = c.a + c.b * bodyweightKg + c.c * bodyweightKg ** 2 + c.d * bodyweightKg ** 3 + c.e * bodyweightKg ** 4
  if (Math.abs(denominator) < 1e-12) return null
  return Number(((500 * totalKg) / denominator).toFixed(2))
}

function calculateIpfGl(resultKg: number, bodyweightKg: number, sex: 'male' | 'female'): number | null {
  if (!Number.isFinite(resultKg) || resultKg <= 0 || !Number.isFinite(bodyweightKg) || bodyweightKg <= 0) return null
  const coeff = IPF_GL_COEFFICIENTS.classic_powerlifting[sex]
  const denominator = coeff.a - coeff.b * Math.exp(-coeff.c * bodyweightKg)
  if (Math.abs(denominator) < 1e-12) return null
  return Number(((resultKg * 100) / denominator).toFixed(2))
}

const EXPORT_FORMATS: { format: ExportFormat; labelKey: StringKey }[] = [
  { format: 'xlsx', labelKey: 'exports.format.xlsx' },
  { format: 'markdown', labelKey: 'exports.format.markdown' },
  { format: 'pdf', labelKey: 'exports.format.pdf' },
]

export interface DashboardViewProps {
  testID?: string
}

export function DashboardView({ testID = 'dashboard-view' }: DashboardViewProps) {
  const colors = useThemeColors()
  const { unit, toggleWeightUnit } = useWeightUnit()
  const { readOnly, refresh: refreshEntry, selectedAthlete, access, activeRole, roster, selectAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [programLoading, setProgramLoading] = useState(true)
  const [programError, setProgramError] = useState(false)
  const [weightLog, setWeightLog] = useState<WeightEntry[]>([])
  const [profile, setProfile] = useState<DashboardProfile | null>(null)
  const [goals, setGoals] = useState<AthleteGoal[]>([])
  const [competitions, setCompetitions] = useState<UserCompetition[]>([])
  const [rankingPercentile, setRankingPercentile] = useState<RankingPercentileResult | null>(null)
  const [sectionPayloads, setSectionPayloads] = useState<SectionPayloads>({})
  const [analysisFailed, setAnalysisFailed] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [exportBusy, setExportBusy] = useState<ExportFormat | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const [editingMaxes, setEditingMaxes] = useState(false)
  const [editingWeight, setEditingWeight] = useState(false)
  const [editingMeasurements, setEditingMeasurements] = useState(false)
  const [maxDrafts, setMaxDrafts] = useState<Record<BigThreeLift, string>>({ squat: '', bench: '', deadlift: '' })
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
        const [loadedProgram, loadedWeightLog, loadedProfile, loadedGoals, loadedComps] = await Promise.all([
          fetchProgram(),
          fetchWeightLog().catch(() => [] as WeightEntry[]),
          fetchDashboardProfile().catch(() => null as DashboardProfile | null),
          fetchGoals().catch(() => [] as AthleteGoal[]),
          fetchUpcomingCompetitions().catch(() => [] as UserCompetition[]),
        ])
        if (!active) return
        setProgram(loadedProgram)
        setWeightLog(loadedWeightLog)
        setProfile(loadedProfile)
        setGoals(loadedGoals)
        setCompetitions(loadedComps)
      } catch {
        if (active) setProgramError(true)
      } finally {
        if (active) setProgramLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [selectedAthlete, reloadKey])

  const todayStr = useMemo(() => today(), [])

  const blockId = useMemo(
    () => (program ? activeBlockId(program.meta.blocks, program.meta.current_block_id) : 'current'),
    [program],
  )

  const blockSessions = useMemo(
    () => (program ? program.sessions.filter((session) => matchesActiveBlock(session.block, blockId)) : []),
    [program, blockId],
  )

  const maxes = useMemo(() => computeBlockMaxes(blockSessions, blockId), [blockSessions, blockId])

  const e1rms = useMemo(
    () => computeLiftE1rms(blockSessions, blockId, program?.meta.e1rm_rpe_table ?? 'rts'),
    [blockSessions, blockId, program?.meta.e1rm_rpe_table],
  )

  const nextWorkout = useMemo(
    () => (program ? findNextWorkout(blockSessions, todayStr, blockId) : null),
    [program, blockSessions, todayStr, blockId],
  )

  const upcomingCompetitions = useMemo(
    () =>
      competitions
        .filter((comp) => (comp.user_status === 'confirmed' || comp.user_status === 'optional') && comp.start_date >= todayStr)
        .sort((a, b) => a.start_date.localeCompare(b.start_date)),
    [competitions, todayStr],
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

  const weightTrend = useMemo(() => bodyweightTrend(weightLog), [weightLog])

  const wellness = useMemo(() => buildWellnessSummary(program?.sessions ?? [], todayStr), [program, todayStr])

  const analysisPayload = useMemo(() => mergeSectionPayloads(sectionPayloads), [sectionPayloads])

  const blockProgress = useMemo(
    () => (program ? blockProgressForWeek(program.sessions, blockId, currentWeek) : null),
    [program, blockId, currentWeek],
  )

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
    return () => {
      active = false
    }
  }, [program, todayStr])

  useEffect(() => {
    let active = true
    if (!program) return
    const hasLifts = maxes.squat > 0 || maxes.bench > 0 || maxes.deadlift > 0
    if (!hasLifts || latestWeight <= 0) return
    void (async () => {
      try {
        const settings = await fetchDashboardSettings().catch((): DashboardSettings => ({}))
        if (!active) return
        const result = await fetchRankingPercentile({
          squat_kg: maxes.squat > 0 ? maxes.squat : undefined,
          bench_kg: maxes.bench > 0 ? maxes.bench : undefined,
          deadlift_kg: maxes.deadlift > 0 ? maxes.deadlift : undefined,
          bodyweight_kg: latestWeight,
          sex_code: program.meta.sex === 'female' ? 'F' : 'M',
          country: settings.ranking_country ?? undefined,
          region: settings.ranking_region ?? undefined,
          age_class: settings.age_class ?? undefined,
        })
        if (active) setRankingPercentile(result)
      } catch {
        if (active) setRankingPercentile(null)
      }
    })()
    return () => { active = false }
  }, [program, maxes.squat, maxes.bench, maxes.deadlift, latestWeight])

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

  const runQuickExport = useCallback(
    async (format: ExportFormat) => {
      if (exportBusy) return
      setExportBusy(format)
      setExportError(null)
      try {
        const outcome = await runExport({ kind: 'program', format })
        if (outcome.status === 'expired') setExportError(t('exports.expired'))
      } catch {
        setExportError(t('exports.failed'))
      } finally {
        setExportBusy(null)
      }
    },
    [exportBusy],
  )

  const startEditingMaxes = useCallback(() => {
    if (!program) return
    setMaxDrafts({
      squat: program.meta.target_squat_kg > 0 ? String(toDisplayWeight(program.meta.target_squat_kg, unit)) : '',
      bench: program.meta.target_bench_kg > 0 ? String(toDisplayWeight(program.meta.target_bench_kg, unit)) : '',
      deadlift: program.meta.target_dl_kg > 0 ? String(toDisplayWeight(program.meta.target_dl_kg, unit)) : '',
    })
    setSaveError(null)
    setEditingMaxes(true)
  }, [program, unit])

  const saveMaxes = useCallback(async () => {
    const squat = parseWeightDraft(maxDrafts.squat)
    const bench = parseWeightDraft(maxDrafts.bench)
    const deadlift = parseWeightDraft(maxDrafts.deadlift)
    if (squat === null || bench === null || deadlift === null) {
      setSaveError(t('dashboard.invalidValue'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateTargetMaxes({
        squat_kg: fromDisplayWeight(squat, unit),
        bench_kg: fromDisplayWeight(bench, unit),
        deadlift_kg: fromDisplayWeight(deadlift, unit),
      })
      setEditingMaxes(false)
      setReloadKey((key) => key + 1)
    } catch {
      setSaveError(t('dashboard.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [maxDrafts, unit])

  const startEditingWeight = useCallback(() => {
    if (!program) return
    setWeightDraft(latestWeight > 0 ? String(toDisplayWeight(latestWeight, unit)) : '')
    setSaveError(null)
    setEditingWeight(true)
  }, [program, latestWeight, unit])

  const saveWeight = useCallback(async () => {
    const weight = parseWeightDraft(weightDraft)
    if (weight === null || weight <= 0) {
      setSaveError(t('dashboard.invalidValue'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await updateBodyWeight(fromDisplayWeight(weight, unit))
      setEditingWeight(false)
      setReloadKey((key) => key + 1)
    } catch {
      setSaveError(t('dashboard.saveFailed'))
    } finally {
      setSaving(false)
    }
  }, [weightDraft, unit])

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

  const saveRpeTable = useCallback(async (value: 'rts' | 'helms') => {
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
  const isDelegateView = Boolean(selectedAthlete && selectedAthlete !== access?.own_athlete_pk)
  const showQuickSwitch = isCoachOrHandler(activeRole) && isDelegateView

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
        <View style={[styles.card, styles.center, { backgroundColor: colors.bgSurface }]}>
          <Text style={[styles.body, { color: colors.textSecondary }]}>{t('sessions.agendaError')}</Text>
          <Pressable
            accessibilityRole="button"
            testID="dashboard-retry"
            onPress={() => {
              void refreshEntry()
              setReloadKey((key) => key + 1)
            }}
            style={({ pressed }) => [styles.retryButton, { backgroundColor: colors.bgElevated, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    )
  }

  const nextSession = nextWorkout?.session ?? null
  const nextExercises = nextSession ? plannedExercises(nextSession) : []
  const visibleExercises = nextExercises
    .slice(0, MAX_VISIBLE_EXERCISES)
    .map((exercise) => ({ name: exercise.name, sets: exercise.sets, reps: exercise.reps, kg: exercise.kg }))
  const remainingExercises = nextExercises.length - visibleExercises.length
  const nextDaysUntil = nextSession ? daysUntil(nextSession.date, todayStr) : null
  const actualTotal = maxes.squat + maxes.bench + maxes.deadlift
  const dots = calculateDots(actualTotal, latestWeight, program.meta.sex === 'female' ? 'female' : 'male')
  const ipfGl = calculateIpfGl(actualTotal, latestWeight, program.meta.sex === 'female' ? 'female' : 'male')
  const muscleWorkload = (() => {
    const muscles = analysisPayload?.muscle_volume?.muscles
    if (!muscles) return []
    return Object.entries(muscles)
      .map(([name, entry]) => ({ name, sets: typeof entry?.weekly_sets === 'number' ? entry.weekly_sets : null }))
      .filter((entry): entry is { name: string; sets: number } => entry.sets !== null)
      .sort((a, b) => b.sets - a.sets)
      .slice(0, 8)
  })()

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel={t('settings.unit')}
          onPress={toggleWeightUnit}
        >
          {unit.toUpperCase()}
        </Stack.Toolbar.Button>
        <Stack.Toolbar.Menu
          icon={Platform.OS === 'android' ? require('../../../assets/images/toolbar-share.png') : 'square.and.arrow.up'}
          accessibilityLabel={t('dashboard.exportsMenu')}
        >
          {EXPORT_FORMATS.map((entry) => (
            <Stack.Toolbar.MenuAction
              key={entry.format}
              icon={Platform.OS === 'android' ? require('../../../assets/images/toolbar-share.png') : 'square.and.arrow.up'}
              onPress={() => {
                void runQuickExport(entry.format)
              }}
            >
              {t(entry.labelKey)}
            </Stack.Toolbar.MenuAction>
          ))}
          <Stack.Toolbar.MenuAction onPress={() => router.push('/exports')}>
            {t('exports.quickActions')}
          </Stack.Toolbar.MenuAction>
          {showQuickSwitch && delegateName ? (
            <Stack.Toolbar.Menu inline title={t('common.quickSwitch')}>
              {roster.map((athlete) => (
                <Stack.Toolbar.MenuAction
                  key={athlete.athlete_pk}
                  onPress={() => {
                    void selectAthlete(athlete.athlete_pk)
                  }}
                >
                  {athlete.display_name}
                </Stack.Toolbar.MenuAction>
              ))}
              <Stack.Toolbar.MenuAction onPress={() => router.push('/roster')}>
                {t('nav.roster')}
              </Stack.Toolbar.MenuAction>
              <Stack.Toolbar.MenuAction onPress={() => { void selectAthlete(null) }}>
                {delegateName}
              </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
          ) : null}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <ScrollView
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { void onRefresh() }} tintColor={colors.accent} />
        }
      >
        <ReadOnlyBanner />
        <View style={styles.unitRow}>
          <Pressable
            accessibilityRole="button"
            testID="dashboard-unit-toggle"
            onPress={toggleWeightUnit}
            style={({ pressed }) => [
              styles.unitPill,
              {
                backgroundColor: colors.bgSurface,
                borderColor: colors.borderSubtle,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
              {t('settings.unit')}:
            </Text>
            <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '800' }}>
              {unit.toUpperCase()}
            </Text>
          </Pressable>
        </View>
        {exportError ? (
          <Text style={[styles.body, { color: colors.destructive }]} testID="dashboard-export-error">
            {exportError}
          </Text>
        ) : null}
        {exportBusy ? (
          <View style={styles.rowInline}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[styles.meta, { color: colors.textSecondary }]}>{t('dashboard.exportBusy')}</Text>
          </View>
        ) : null}

        <ActiveHero
          blockName={blockLabel(program.meta.blocks, blockId) ?? blockId}
          phaseName={phaseName}
          progress={blockProgress}
          nextSession={nextSession}
          nextExercises={visibleExercises}
          remainingExerciseCount={remainingExercises}
          daysUntil={nextDaysUntil}
          onStart={openNextWorkout}
        />

        <BigThreeCards
          actuals={maxes}
          e1rms={e1rms}
          targets={{
            squat: program.meta.target_squat_kg,
            bench: program.meta.target_bench_kg,
            deadlift: program.meta.target_dl_kg,
          }}
          onEdit={startEditingMaxes}
          editable={!readOnly}
        />

        <UpcomingCompetitionsSection
          competitions={upcomingCompetitions}
          daysUntilDate={(dateStr) => daysUntil(dateStr, todayStr)}
          onOpenAll={() => router.push('/designer/competitions')}
        />

        <PercentileRankingsSection
          result={rankingPercentile}
          onOpenRankings={() => router.push('/rankings')}
        />

        <KpiStrip
          fatigueIndex={typeof analysisPayload?.fatigue_index === 'number' ? analysisPayload.fatigue_index : null}
          readinessLabel={t(fatigueStateLabel(typeof analysisPayload?.fatigue_index === 'number' ? analysisPayload.fatigue_index : null))}
          bodyweightKg={latestWeight > 0 ? latestWeight : null}
          trendDeltaKg={weightTrend.deltaKg}
          trendDirection={weightTrend.direction}
          dots={dots}
          ipfGl={ipfGl}
        />

        <GoalsSection goals={goals} />

        <BodyweightSection
          latestWeightKg={latestWeight}
          weightClassKg={program.meta.weight_class_kg}
          entries={weightLog}
          onEdit={startEditingWeight}
          editable={!readOnly}
        />

        <MeasurementsSection
          heightCm={program.meta.height_cm ?? null}
          wingspanCm={program.meta.arm_wingspan_cm ?? null}
          legLengthCm={program.meta.leg_length_cm ?? null}
          bodyFatRange={program.meta.body_fat_range ?? null}
          rpeTable={program.meta.e1rm_rpe_table ?? 'rts'}
          onEdit={startEditingMeasurements}
          onRpeTableChange={(value) => { void saveRpeTable(value) }}
          editable={!readOnly}
          rpeSaving={rpeSaving}
        />

        {profile ? (
          <ProfileSection
            displayName={profile.display_name}
            federation={profile.federation ?? program.meta.federation}
            weightClassKg={program.meta.weight_class_kg}
            practicingFor={profile.practicing_for ?? null}
            bio={profile.bio ?? null}
          />
        ) : null}

        <WellnessSection
          overallAverage={wellness.overallAverage}
          metricAverages={wellness.metricAverages}
          metricLabelKeys={Object.fromEntries(WELLNESS_METRICS.map(({ key, labelKey }) => [key, labelKey])) as Record<string, StringKey>}
        />

        <LiftBreakdownSection
          payload={analysisPayload}
          analysisFailed={analysisFailed}
          fallbackMaxes={maxes}
        />

        <MuscleWorkloadSection entries={muscleWorkload} analysisWeeks={analysisPayload?.muscle_volume?.weeks ?? 1} />

        <PhasesSection
          phases={blockPhases}
          currentWeek={currentWeek}
          phaseStateFor={(phase) => phaseState(phase, currentWeek)}
        />

        {saveError ? (
          <Text style={[styles.body, { color: colors.destructive }]} testID="dashboard-save-error">
            {saveError}
          </Text>
        ) : null}
      </ScrollView>

      <MaxesEditSheet
        open={editingMaxes}
        onDismiss={() => setEditingMaxes(false)}
        drafts={maxDrafts}
        onChange={(lift, value) => setMaxDrafts((previous) => ({ ...previous, [lift]: value }))}
        onSave={() => { void saveMaxes() }}
        saving={saving}
        error={saveError}
      />
      <WeightEditSheet
        open={editingWeight}
        onDismiss={() => setEditingWeight(false)}
        draft={weightDraft}
        onChange={setWeightDraft}
        onSave={() => { void saveWeight() }}
        saving={saving}
        error={saveError}
      />
      <MeasurementsEditSheet
        open={editingMeasurements}
        onDismiss={() => setEditingMeasurements(false)}
        heightDraft={heightDraft}
        wingspanDraft={wingspanDraft}
        legLengthDraft={legLengthDraft}
        legLandmark={legLandmark}
        bodyFat={bodyFat}
        onChangeHeight={setHeightDraft}
        onChangeWingspan={setWingspanDraft}
        onChangeLegLength={setLegLengthDraft}
        onChangeLegLandmark={setLegLandmark}
        onChangeBodyFat={setBodyFat}
        onSave={() => { void saveMeasurements() }}
        saving={saving}
        error={saveError}
      />
    </View>
  )
}

function isCoachOrHandler(role: string | null): boolean {
  return role === 'coach' || role === 'handler'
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
    gap: 14,
  },
  card: {
    borderRadius: 16,
    borderCurve: 'continuous',
    padding: 16,
    gap: 10,
  },
  retryButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  body: {
    fontSize: 14,
    lineHeight: 19,
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
  },
  rowInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unitRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  unitPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
