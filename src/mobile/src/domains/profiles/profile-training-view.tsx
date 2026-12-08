import type { Exercise, MuscleGroup, Program, Session } from '@powerlifting/types'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, Text, useColorScheme, View } from 'react-native'
import { t, type StringKey } from '@/i18n/strings'
import { type ThemeColors, tabularNums } from '@/theme/colors'
import { AppIcon } from '@/ui/app-icon'
import { NativeChart } from '@/ui/native-chart'
import { MuscleWorkloadMap } from '@/ui/muscle-workload-map'
import { Card, CardTitle } from '@/domains/analysis/ui'
import {
  AcwrCard,
  AlertsStrip,
  BanisterCard,
  ComplianceCard,
  CurrentMaxesCard,
  E1rmCard,
  EstimatedDotsCard,
  FatigueCard,
  FlagsCard,
  IntensityDistributionCard,
  ProjectionsCard,
  ReadinessCard,
} from '@/domains/analysis/summary-cards'
import {
  ExerciseStatsTable,
  LiftsTable,
  MonotonyStrainTable,
  PerLiftBreakdownTable,
  WeeklyE1rmTable,
} from '@/domains/analysis/tables'
import type { E1rmValues } from '@/domains/analysis/types'
import {
  fetchBlockAnalysis,
  fetchProgramBlocks,
  fetchViewedProgram,
  type BlockAnalysisBundle,
  type ProgramBlockIndexEntry,
} from './programs'

export type ProfileTrainingTab = 'sessions' | 'analysis'

type ChartLift = 'squat' | 'bench' | 'deadlift'

const PAGE_SIZE = 20

const WEEKLY_CHART_LIFTS: ChartLift[] = ['squat', 'bench', 'deadlift']

const LIFT_LABEL_KEYS: Record<ChartLift, StringKey> = {
  squat: 'maxes.squat',
  bench: 'maxes.bench',
  deadlift: 'maxes.deadlift',
}

function isoToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function formatWeight(kg: number | null | undefined): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg) || kg <= 0) return '--'
  return Number.isInteger(kg) ? String(kg) : kg.toFixed(1)
}

function sessionExercises(session: Session): Exercise[] {
  if (session.exercises?.length) return session.exercises
  return (session.planned_exercises ?? []).map(planned => ({
    ...planned,
    notes: planned.notes ?? '',
  })) as Exercise[]
}

function sessionStatusLabel(session: Session): string {
  if (session.status === 'skipped') return t('publicProfile.statusSkipped')
  if (session.completed || session.status === 'completed') return t('publicProfile.statusCompleted')
  if (session.status === 'logged') return t('publicProfile.statusLogged')
  return t('publicProfile.statusPlanned')
}

function exercisePrescription(exercise: Exercise): string {
  const load = formatWeight(exercise.kg)
  return `${exercise.sets} × ${exercise.reps ?? '--'}${load === '--' ? '' : ` @ ${load} kg`}`
}

function setSummary(exercise: Exercise): string | null {
  if (!exercise.sets_data?.length) return null
  return exercise.sets_data
    .map((set, index) => {
      const status = exercise.set_statuses?.[index]
      const load = formatWeight(set.kg ?? exercise.kg)
      const parts = [
        `${set.reps ?? exercise.reps ?? '--'}`,
        load === '--' ? '' : `@ ${load}`,
        set.rpe ? `RPE ${set.rpe}` : '',
        status === 'failed' ? '(failed)' : status === 'skipped' ? '(skipped)' : '',
      ]
      return parts.filter(Boolean).join(' ')
    })
    .join(' · ')
}

interface SessionRowProps {
  session: Session
  colors: ThemeColors
}

function SessionRow({ session, colors }: SessionRowProps) {
  const [open, setOpen] = useState(false)
  const exercises = sessionExercises(session)
  const cardStyle = {
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 8,
  }

  return (
    <Pressable
      onPress={() => setOpen(value => !value)}
      accessibilityRole='button'
      accessibilityState={{ expanded: open }}
      style={cardStyle}
      testID='profile-session-row'
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AppIcon
          ios={open ? 'chevron.down' : 'chevron.right'}
          android={open ? 'expand_more' : 'chevron_right'}
          size={14}
          color={colors.textMuted}
        />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 15, fontWeight: '600' }}>
            {`${session.date} · ${session.day}`}
          </Text>
          <Text numberOfLines={1} style={{ color: colors.textSecondary, fontSize: 12 }}>
            {`${t('publicProfile.week')} ${session.week_number}${session.phase?.name ? ` · ${session.phase.name}` : ''} · ${exercises.length} ${t('publicProfile.exercises')}`}
          </Text>
        </View>
        {session.session_rpe ? (
          <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.bgElevated }}>
            <Text style={[{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }, tabularNums]}>
              {`RPE ${session.session_rpe}`}
            </Text>
          </View>
        ) : null}
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.accentBlueDim }}>
          <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>{sessionStatusLabel(session)}</Text>
        </View>
      </View>

      {open ? (
        <View style={{ gap: 8 }}>
          {exercises.length > 0 ? (
            exercises.map((exercise, index) => {
              const sets = setSummary(exercise)
              return (
                <View
                  key={exercise.id ?? `${exercise.name}-${index}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingVertical: 8,
                    borderTopWidth: index === 0 ? 0 : 1,
                    borderTopColor: colors.borderSubtle,
                  }}
                >
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ color: colors.textPrimary, fontSize: 14, fontWeight: '500' }}>
                      {exercise.name}
                    </Text>
                    {sets ? (
                      <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                        {sets}
                      </Text>
                    ) : null}
                    {exercise.notes ? (
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                        {exercise.notes}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[{ color: colors.textSecondary, fontSize: 13 }, tabularNums]}>
                    {exercisePrescription(exercise)}
                  </Text>
                  <Text style={[{ color: colors.textMuted, fontSize: 12 }, tabularNums]}>
                    {exercise.rpe ?? exercise.rpe_target ?? '--'}
                  </Text>
                </View>
              )
            })
          ) : (
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('publicProfile.noExercises')}</Text>
          )}
          {session.body_weight_kg ? (
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
              {`${t('publicProfile.bodyweightLabel')} ${formatWeight(session.body_weight_kg)} kg`}
            </Text>
          ) : null}
          {session.session_notes ? (
            <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{session.session_notes}</Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  )
}

interface ReadOnlySessionsProps {
  program: Program
  colors: ThemeColors
}

function ReadOnlySessions({ program, colors }: ReadOnlySessionsProps) {
  const today = isoToday()
  const { past, upcoming } = useMemo(() => {
    const all = program.sessions ?? []
    return {
      past: all.filter(session => session.date <= today).sort((a, b) => b.date.localeCompare(a.date)),
      upcoming: all.filter(session => session.date > today).sort((a, b) => a.date.localeCompare(b.date)),
    }
  }, [program.sessions, today])

  const [scope, setScope] = useState<'past' | 'upcoming'>(() => (past.length === 0 && upcoming.length > 0 ? 'upcoming' : 'past'))
  const [visible, setVisible] = useState(PAGE_SIZE)

  const sessions = scope === 'past' ? past : upcoming

  return (
    <View style={{ gap: 12 }} testID='profile-sessions'>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['past', 'upcoming'] as const).map(value => {
          const active = scope === value
          const count = value === 'past' ? past.length : upcoming.length
          return (
            <Pressable
              key={value}
              onPress={() => {
                setScope(value)
                setVisible(PAGE_SIZE)
              }}
              accessibilityRole='button'
              accessibilityState={{ selected: active }}
              style={{
                minHeight: 36,
                justifyContent: 'center',
                paddingHorizontal: 14,
                borderRadius: 10,
                backgroundColor: active ? colors.accent : colors.bgElevated,
              }}
            >
              <Text style={[{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 13, fontWeight: '600' }, tabularNums]}>
                {`${value === 'past' ? t('publicProfile.past') : t('publicProfile.upcoming')} (${count})`}
              </Text>
            </Pressable>
          )
        })}
      </View>
      {sessions.length === 0 ? (
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('publicProfile.noSessions')}</Text>
      ) : (
        sessions.slice(0, visible).map((session, index) => (
          <SessionRow key={session.id ?? `${session.date}-${index}`} session={session} colors={colors} />
        ))
      )}
      {visible < sessions.length ? (
        <Pressable
          onPress={() => setVisible(value => value + PAGE_SIZE)}
          accessibilityRole='button'
          style={{
            minHeight: 44,
            justifyContent: 'center',
            alignItems: 'center',
            borderRadius: 12,
            backgroundColor: colors.bgElevated,
          }}
        >
          <Text style={{ color: colors.accent, fontWeight: '600', fontSize: 14 }}>{t('common.showMore')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

interface MetricTileProps {
  label: string
  value: string
  colors: ThemeColors
}

function MetricTile({ label, value, colors }: MetricTileProps) {
  return (
    <View
      style={{
        width: '48%',
        flexGrow: 1,
        borderRadius: 12,
        backgroundColor: colors.bgElevated,
        padding: 10,
        gap: 2,
      }}
    >
      <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '600' }}>{label}</Text>
      <Text style={[{ color: colors.textPrimary, fontSize: 17, fontWeight: '700' }, tabularNums]}>{value}</Text>
    </View>
  )
}

function liftKeyFor(lift: ChartLift): keyof E1rmValues {
  return lift
}

interface ReadOnlyAnalysisProps {
  athlete: string
  colors: ThemeColors
}

function ReadOnlyAnalysis({ athlete, colors }: ReadOnlyAnalysisProps) {
  const colorScheme = useColorScheme()
  const [blocksState, setBlocksState] = useState<{
    athlete: string
    blocks: ProgramBlockIndexEntry[]
    error: boolean
  }>({ athlete: '', blocks: [], error: false })
  const [selectedBlockKey, setSelectedBlockKey] = useState<string | null>(null)
  const [bundleState, setBundleState] = useState<{
    key: string
    bundle: BlockAnalysisBundle | null
    error: boolean
  }>({ key: '', bundle: null, error: false })
  const [chartLift, setChartLift] = useState<ChartLift>('squat')

  useEffect(() => {
    const controller = new AbortController()
    fetchProgramBlocks(athlete, controller.signal)
      .then(list => {
        if (controller.signal.aborted) return
        const ordered = [...list].sort((a, b) => {
          if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
          return b.startDate.localeCompare(a.startDate)
        })
        const current = ordered.find(block => block.isCurrent) ?? ordered[0]
        setBlocksState({ athlete, blocks: ordered, error: !current })
        if (current) setSelectedBlockKey(current.blockKey)
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        if (!controller.signal.aborted) {
          setBlocksState({ athlete, blocks: [], error: true })
        }
      })
    return () => controller.abort()
  }, [athlete])

  const activeBlockKey = blocksState.athlete === athlete ? selectedBlockKey : null
  const bundleLookupKey = activeBlockKey ? `${athlete}:${activeBlockKey}` : ''

  useEffect(() => {
    if (!activeBlockKey) return
    const controller = new AbortController()
    const key = `${athlete}:${activeBlockKey}`
    fetchBlockAnalysis(athlete, activeBlockKey, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setBundleState({ key, bundle: result, error: false })
        }
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        if (!controller.signal.aborted) {
          setBundleState({ key, bundle: null, error: true })
        }
      })
    return () => controller.abort()
  }, [athlete, activeBlockKey])

  const blocks = blocksState.athlete === athlete ? blocksState.blocks : []
  const loadingBlocks = blocksState.athlete !== athlete
  const loadingBundle = Boolean(bundleLookupKey) && bundleState.key !== bundleLookupKey
  const bundle = bundleState.key === bundleLookupKey ? bundleState.bundle : null
  const error =
    (blocksState.athlete === athlete && blocksState.error) ||
    (bundleState.key === bundleLookupKey && bundleState.error)
  const data = bundle?.weekly ?? null

  const e1rmChart = useMemo(() => {
    if (!data?.e1rm || data.e1rm.weekly.length === 0) return null
    const liftColor =
      chartLift === 'squat'
        ? colors.liftSquat
        : chartLift === 'bench'
          ? colors.liftBench
          : colors.liftDeadlift
    const points = data.e1rm.weekly
      .map(row => ({ x: `W${row.week}`, y: row[liftKeyFor(chartLift)] }))
      .filter((point): point is { x: string; y: number } => point.y != null)
    if (points.length === 0) return null
    const target = data.current_maxes?.[liftKeyFor(chartLift)] ?? null
    const referenceLines =
      target != null && target > 0
        ? [{ value: target, color: liftColor, dashed: true, label: t('analysis.targetMax') }]
        : []
    return { points, referenceLines, liftColor }
  }, [chartLift, colors.liftBench, colors.liftDeadlift, colors.liftSquat, data])

  const muscleWorkload = useMemo(() => {
    const volume = data?.muscle_volume
    if (!volume || !volume.muscles || typeof volume.weeks !== 'number') return null
    const setsPerWeek: Partial<Record<MuscleGroup, number>> = {}
    for (const [name, entry] of Object.entries(volume.muscles)) {
      if (!entry || typeof entry.weekly_sets !== 'number' || !Number.isFinite(entry.weekly_sets)) continue
      setsPerWeek[name as MuscleGroup] = entry.weekly_sets
    }
    if (Object.keys(setsPerWeek).length === 0) return null
    return { setsPerWeek, analysisWeeks: Math.max(1, volume.weeks) }
  }, [data?.muscle_volume])

  if (loadingBlocks) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  return (
    <View style={{ gap: 14 }} testID='profile-analysis'>
      {blocks.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
          {blocks.map(block => {
            const active = block.blockKey === selectedBlockKey
            const label = block.isCurrent ? t('publicProfile.currentBlock') : block.label || block.block
            return (
              <Pressable
                key={block.blockKey}
                accessibilityRole='button'
                accessibilityState={{ selected: active }}
                testID={`profile-block-${block.blockKey}`}
                onPress={() => setSelectedBlockKey(block.blockKey)}
                style={({ pressed }) => ({
                  minHeight: 34,
                  paddingHorizontal: 12,
                  borderRadius: 999,
                  justifyContent: 'center',
                  backgroundColor: active ? colors.accent : colors.bgElevated,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Text
                  numberOfLines={1}
                  style={{ color: active ? colors.onAccent : colors.textSecondary, fontSize: 12, fontWeight: '600' }}
                >
                  {label}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
      ) : null}

      {loadingBundle ? (
        <View style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
        </View>
      ) : error || !bundle || !data ? (
        <Text style={{ color: colors.textSecondary, fontSize: 14, paddingVertical: 16 }}>
          {t('publicProfile.analysisUnavailable')}
        </Text>
      ) : (
        <>
          {data.alerts && data.alerts.length > 0 ? <AlertsStrip alerts={data.alerts} /> : null}

          <View
            style={{
              padding: 14,
              borderRadius: 14,
              backgroundColor: colors.bgSurface,
              borderWidth: 1,
              borderColor: colors.borderSubtle,
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.textPrimary }}>
              {bundle.block.label || t('publicProfile.weekly')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <MetricTile
                label={t('publicProfile.sessionsAnalyzed')}
                value={String(bundle.historical.analyticsSummary.sessionsAnalyzed)}
                colors={colors}
              />
              <MetricTile
                label={t('publicProfile.compliance')}
                value={
                  bundle.historical.analyticsSummary.compliancePct == null
                    ? '--'
                    : `${bundle.historical.analyticsSummary.compliancePct.toFixed(0)}%`
                }
                colors={colors}
              />
              <MetricTile
                label={t('publicProfile.fatigueIndex')}
                value={data.fatigue_index == null ? '--' : data.fatigue_index.toFixed(2)}
                colors={colors}
              />
              <MetricTile
                label={t('publicProfile.totalVolume')}
                value={`${Math.round(bundle.historical.analyticsSummary.totalVolumeKg).toLocaleString('en-US')} kg`}
                colors={colors}
              />
            </View>
          </View>

          <ReadinessCard data={data} />
          <FatigueCard data={data} />
          <ComplianceCard data={data} sessionsAnalyzed={bundle.historical.analyticsSummary.sessionsAnalyzed} />
          <E1rmCard data={data} />
          <CurrentMaxesCard data={data} />
          <EstimatedDotsCard data={data} />
          <ProjectionsCard data={data} />

          {e1rmChart ? (
            <Card testID='profile-e1rm-chart'>
              <CardTitle>{t('analysis.weeklyE1rmChart')}</CardTitle>
              <SegmentedControl
                testID='profile-e1rm-lift-toggle'
                values={WEEKLY_CHART_LIFTS.map(lift => t(LIFT_LABEL_KEYS[lift]))}
                selectedIndex={WEEKLY_CHART_LIFTS.indexOf(chartLift)}
                tintColor={e1rmChart.liftColor}
                appearance={colorScheme === 'dark' ? 'dark' : 'light'}
                onChange={event => {
                  const lift = WEEKLY_CHART_LIFTS[event.nativeEvent.selectedSegmentIndex]
                  if (lift) setChartLift(lift)
                }}
              />
              <NativeChart
                type='line'
                data={e1rmChart.points}
                color={e1rmChart.liftColor}
                referenceLines={e1rmChart.referenceLines}
                height={190}
              />
            </Card>
          ) : null}

          <LiftsTable data={data} />
          <PerLiftBreakdownTable data={data} />
          <WeeklyE1rmTable data={data} />
          <AcwrCard acwr={data.acwr} />
          <BanisterCard data={data} />
          <IntensityDistributionCard data={data} />
          <MonotonyStrainTable data={data} />
          {muscleWorkload ? (
            <MuscleWorkloadMap
              setsPerWeek={muscleWorkload.setsPerWeek}
              analysisWeeks={muscleWorkload.analysisWeeks}
              testID='profile-muscle-workload'
            />
          ) : null}
          <ExerciseStatsTable data={data} />
          {data.flags && data.flags.length > 0 ? <FlagsCard flags={data.flags} /> : null}
        </>
      )}
    </View>
  )
}

export interface ProfileTrainingViewProps {
  athlete: string
  tab: ProfileTrainingTab
  analysisAvailable: boolean
  colors: ThemeColors
}

export function ProfileTrainingView({ athlete, tab, analysisAvailable, colors }: ProfileTrainingViewProps) {
  const [programState, setProgramState] = useState<{
    athlete: string
    program: Program | null
    error: boolean
  }>({ athlete: '', program: null, error: false })

  useEffect(() => {
    if (tab === 'analysis') return
    const controller = new AbortController()
    fetchViewedProgram(athlete, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setProgramState({ athlete, program: result, error: false })
        }
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        if (!controller.signal.aborted) {
          setProgramState({ athlete, program: null, error: true })
        }
      })
    return () => controller.abort()
  }, [athlete, tab])

  if (tab === 'analysis') {
    return analysisAvailable ? (
      <ReadOnlyAnalysis athlete={athlete} colors={colors} />
    ) : (
      <Text style={{ color: colors.textSecondary, fontSize: 14, paddingVertical: 16 }}>
        {t('publicProfile.analysisUnavailable')}
      </Text>
    )
  }

  const loading = programState.athlete !== athlete
  const error = programState.athlete === athlete && programState.error
  const program = programState.athlete === athlete ? programState.program : null

  if (loading) {
    return (
      <View style={{ alignItems: 'center', paddingVertical: 32, gap: 10 }}>
        <ActivityIndicator color={colors.accent} />
        <Text style={{ color: colors.textSecondary, fontSize: 14 }}>{t('common.loading')}</Text>
      </View>
    )
  }

  if (error || !program) {
    return (
      <Text style={{ color: colors.textSecondary, fontSize: 14, paddingVertical: 16 }}>
        {t('publicProfile.sessionsUnavailable')}
      </Text>
    )
  }

  return <ReadOnlySessions program={program} colors={colors} />
}
