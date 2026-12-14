import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { Stack, router } from 'expo-router'
import type { LiftProfile, MuscleGroup, Program } from '@powerlifting/types'
import { t, type StringKey } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
import { useWeightUnit } from '@/domains/settings'
import { toDisplayWeight } from '@/lib/units'
import { DropdownSelect } from '@/ui/dropdown-select'
import { NativeChart } from '@/ui/native-chart'
import { MuscleWorkloadMap } from '@/ui/muscle-workload-map'
import { ToolbarButton, ToolbarMenu } from '@/ui/toolbar-actions'
import { runExport } from '@/domains/exports'
import type { ExportFormat } from '@/domains/exports'
import {
  fetchAnalysisManifest,
  fetchAnalysisSection,
  fetchCorrelationReport,
  fetchProgram,
  fetchProgramEvaluation,
  invalidateAnalysisSections,
  queueAnalysisSections,
} from './api'
import {
  analysisKeyForMode,
  buildAnalysisWindow,
  weekStartForBlock,
  WEEK_MODE_OPTIONS,
  type AnalysisWeeksMode,
} from './windows'
import { formatDateLabel, formatGeneratedDate, formatKg, formatSigned, titleCase } from './format'
import { Card, CardTitle, LinkButton, Muted, Row } from './ui'
import { BodyweightTrend } from './bodyweight-trend'
import { StrengthTrend } from './strength-trend'
import { FormulaReference } from './formula-reference'
import { NutritionTrend } from './nutrition-trend'
import { PeakingSection } from './peaking-section'
import { VolumeInolSection } from './volume-inol-section'
import { SpecificityFatigueSection } from './specificity-fatigue-section'
import { CompetitionsSection } from './competitions-section'
import { PastBlocksPanel } from './past-blocks-panel'
import { LifetimeComparePanel } from './lifetime-compare-panel'
import { MeasurementsSection, LiftProfilesSection } from '../dashboard/dashboard-sections'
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
} from './summary-cards'
import {
  ExerciseStatsTable,
  LiftsTable,
  MonotonyStrainTable,
  PerLiftBreakdownTable,
  WeeklyE1rmTable,
} from './tables'
import { AiReportCard, type AiReportState } from './ai-report-card'
import type {
  AnalysisManifest,
  AnalysisSectionKey,
  AnalysisSectionStatus,
  AnalysisWindow,
  E1rmValues,
  InsufficientDataResponse,
  MonotonyStrainRow,
  PartialWeeklyAnalysisMap,
  WeeklyAnalysis,
} from './types'

const DETERMINISTIC_SECTIONS: AnalysisSectionKey[] = ['overview', 'fatigue_readiness', 'peaking', 'workload', 'alerts']

const POLL_DELAY_MS = 2000

type AnalysisMode = 'charts' | 'tables'

type ChartLift = 'squat' | 'bench' | 'deadlift'

const MODE_OPTIONS: { mode: AnalysisMode; labelKey: StringKey }[] = [
  { mode: 'charts', labelKey: 'analysis.charts' },
  { mode: 'tables', labelKey: 'analysis.tables' },
]

const WEEKLY_CHART_LIFTS: ChartLift[] = ['squat', 'bench', 'deadlift']

const LIFT_LABEL_KEYS: Record<ChartLift, StringKey> = {
  squat: 'maxes.squat',
  bench: 'maxes.bench',
  deadlift: 'maxes.deadlift',
}

const RI_LABEL_KEYS: Record<string, StringKey> = {
  heavy: 'analysis.heavy',
  moderate: 'analysis.moderate',
  light: 'analysis.light',
}

interface SectionState {
  status: AnalysisSectionStatus['status']
  error: string | null
}

const EMPTY_AI_STATE: AiReportState = { loading: false, error: null, correlation: null, evaluation: null }

type WeeklyE1rmRow = E1rmValues & { week: number; date: string }

function liftKeyFor(lift: ChartLift): keyof E1rmValues {
  return lift
}

function isInsufficientData(value: unknown): value is InsufficientDataResponse {
  return !!value && typeof value === 'object' && 'status' in value
}

function emptyWeeklyAnalysis(window: AnalysisWindow): WeeklyAnalysis {
  return {
    week: window.currentWeek,
    selected_week_start: window.weekStart,
    selected_week_end: window.weekEnd,
    selected_week_count: window.weeks,
    window_start: window.start,
    window_end: window.end,
    block: 'current',
    lifts: {},
    fatigue_index: null,
    fatigue_components: null,
    compliance: null,
    current_maxes: null,
    estimated_dots: null,
    estimated_dots_reason: null,
    projections: [],
    projection_reason: null,
    flags: [],
    sessions_analyzed: 0,
    exercise_stats: {},
    alerts: [],
  }
}

function latestWeeklyValue(weekly: WeeklyE1rmRow[], lift: ChartLift): number | null {
  const values = weekly
    .map((row) => row[liftKeyFor(lift)])
    .filter((value): value is number => value != null)
  return values.length > 0 ? values[values.length - 1] : null
}

function e1rmDelta(weekly: WeeklyE1rmRow[], lift: ChartLift): number | null {
  const values = weekly
    .map((row) => row[liftKeyFor(lift)])
    .filter((value): value is number => value != null)
  if (values.length < 2) return null
  return values[values.length - 1] - values[values.length - 2]
}


const EXPORT_FORMATS: { format: ExportFormat; labelKey: StringKey }[] = [
  { format: 'xlsx', labelKey: 'exports.format.xlsx' },
  { format: 'markdown', labelKey: 'exports.format.markdown' },
  { format: 'pdf', labelKey: 'exports.format.pdf' },
]

export function AnalysisView() {
  const colors = useThemeColors()
  const colorScheme = useColorScheme()
  const { unit, toggleWeightUnit } = useWeightUnit()
  const { readOnly, selectedAthlete } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [programError, setProgramError] = useState<string | null>(null)
  const [weeksMode, setWeeksMode] = useState<AnalysisWeeksMode>(4)
  const [mode, setMode] = useState<AnalysisMode>('charts')
  const [chartLift, setChartLift] = useState<ChartLift>('squat')
  const [manifestWindows, setManifestWindows] = useState<AnalysisManifest['windows'] | null>(null)
  const [sectionPayloads, setSectionPayloads] = useState<PartialWeeklyAnalysisMap>({})
  const [sectionStates, setSectionStates] = useState<Partial<Record<AnalysisSectionKey, SectionState>>>({})
  const [latestGeneratedAt, setLatestGeneratedAt] = useState<string | null>(null)
  const [loadingSections, setLoadingSections] = useState(false)
  const [sectionsError, setSectionsError] = useState<string | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [regenerating, setRegenerating] = useState(false)
  const [aiState, setAiState] = useState<AiReportState>(EMPTY_AI_STATE)
  const pollTimers = useRef<Map<AnalysisSectionKey, ReturnType<typeof setTimeout>>>(new Map())

  const weekStartDay = weekStartForBlock(program, 'current')
  const asOfDate = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const analysisWindow = useMemo(
    () => buildAnalysisWindow(weeksMode, program?.sessions ?? [], program?.meta?.program_start, weekStartDay, asOfDate),
    [asOfDate, program, weekStartDay, weeksMode],
  )
  const analysisKey = analysisKeyForMode(weeksMode)
  const cachedWindow = manifestWindows?.[analysisKey]
  const effectiveWindow = useMemo(
    () => (cachedWindow ? { ...analysisWindow, ...cachedWindow, key: analysisKey, label: analysisWindow.label } : analysisWindow),
    [analysisKey, analysisWindow, cachedWindow],
  )
  const windowRef = useRef(effectiveWindow)
  windowRef.current = effectiveWindow

  const data = useMemo<WeeklyAnalysis | null>(() => {
    const hasPayload = DETERMINISTIC_SECTIONS.some((section) => Boolean(sectionPayloads[section]))
    if (!hasPayload) return null
    return Object.assign(
      emptyWeeklyAnalysis(effectiveWindow),
      ...DETERMINISTIC_SECTIONS.map((section) => sectionPayloads[section] ?? {}),
    )
  }, [effectiveWindow, sectionPayloads])

  const pendingSectionCount = useMemo(
    () => DETERMINISTIC_SECTIONS.filter((section) => {
      const status = sectionStates[section]?.status
      return status === 'pending' || status === 'running' || status === 'missing'
    }).length,
    [sectionStates],
  )

  const failedSections = useMemo(
    () => DETERMINISTIC_SECTIONS.filter((section) => sectionStates[section]?.status === 'error'),
    [sectionStates],
  )

  const e1rmChart = useMemo(() => {
    if (!data?.e1rm || data.e1rm.weekly.length === 0) return null
    const weekly = data.e1rm.weekly
    const liftColor = chartLift === 'squat'
      ? colors.liftSquat
      : chartLift === 'bench'
        ? colors.liftBench
        : colors.liftDeadlift
    const points = weekly
      .map((row) => {
        const raw = row[liftKeyFor(chartLift)]
        return raw != null ? { x: `W${row.week}`, y: Number(toDisplayWeight(raw, unit).toFixed(1)) } : null
      })
      .filter((point): point is { x: string; y: number } => point !== null)
    if (points.length === 0) return null
    const targetRaw = data.current_maxes?.[liftKeyFor(chartLift)] ?? null
    const referenceLines = targetRaw != null && targetRaw > 0
      ? [{ value: Number(toDisplayWeight(targetRaw, unit).toFixed(1)), color: liftColor, dashed: true, label: t('analysis.targetMax') }]
      : []
    const rawLatest = latestWeeklyValue(weekly, chartLift)
    const rawDelta = e1rmDelta(weekly, chartLift)
    return {
      points,
      referenceLines,
      latest: rawLatest,
      delta: rawDelta != null ? toDisplayWeight(rawDelta, unit) : null,
    }
  }, [chartLift, colors.liftBench, colors.liftDeadlift, colors.liftSquat, data, unit])

  const banister = useMemo(() => {
    if (!data?.banister || isInsufficientData(data.banister)) return null
    return data.banister
  }, [data?.banister])

  const banisterSeries = useMemo(() => {
    if (!banister) return []
    return banister.series.filter(point => point.date >= effectiveWindow.start && point.date <= effectiveWindow.end)
  }, [banister, effectiveWindow.start, effectiveWindow.end])

  const acwrPoints = useMemo(() => {
    const acwr = data?.acwr
    if (!acwr || isInsufficientData(acwr)) return []
    const candidates: [string, number | null | undefined][] = [
      [t('analysis.acwr'), acwr.composite],
      ...Object.entries(acwr.dimensions ?? {}).map(([dimension, detail]) =>
        [titleCase(dimension), detail?.value] as [string, number | null | undefined]),
    ]
    return candidates
      .filter((entry): entry is [string, number] =>
        typeof entry[1] === 'number' && Number.isFinite(entry[1]))
      .map(([x, y]) => ({ x, y }))
  }, [data?.acwr])

  const monotonyRows = useMemo(
    () => (data?.monotony_strain?.weekly ?? []).filter((row) => row.monotony != null || row.strain != null),
    [data?.monotony_strain],
  )

  const monotonyStats = useMemo(() => {
    const monotonyValues = monotonyRows.map((row) => row.monotony).filter((value): value is number => value != null)
    const strainValues = monotonyRows.map((row) => row.strain).filter((value): value is number => value != null)
    const peakOf = (values: number[]) => (values.length === 0 ? null : Math.max(...values))
    const averageOf = (values: number[]) => (values.length === 0
      ? null
      : values.reduce((total, value) => total + value, 0) / values.length)
    return {
      monotonyPeak: peakOf(monotonyValues),
      monotonyAverage: averageOf(monotonyValues),
      strainPeak: peakOf(strainValues),
      strainAverage: averageOf(strainValues),
    }
  }, [monotonyRows])

  const riBands = useMemo(() => {
    const overall = data?.ri_distribution?.overall
    if (!overall) return []
    return Object.entries(overall)
      .filter((entry): entry is [string, { count: number; pct: number }] =>
        !!entry[1] && typeof entry[1].count === 'number' && typeof entry[1].pct === 'number')
      .map(([band, info]) => ({
        x: band,
        y: info.count,
        labelKey: RI_LABEL_KEYS[band] ?? null,
      }))
  }, [data?.ri_distribution])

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

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const loaded = await fetchProgram()
        if (active) setProgram(loaded)
      } catch {
        if (active) setProgramError(t('analysis.programError'))
      }
    })()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!program) return
    let active = true
    let queueSettled = false
    const timers = pollTimers.current
    const requeuedSections = new Set<AnalysisSectionKey>()

    const clearTimers = () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }

    const pollSection = async (section: AnalysisSectionKey) => {
      if (!active) return
      const window = windowRef.current
      try {
        const result = await fetchAnalysisSection(asOfDate, analysisKey, section, window)
        if (!active) return
        setSectionStates((previous) => ({ ...previous, [section]: { status: result.status, error: result.error ?? null } }))
        if (result.status === 'complete' && result.payload) {
          setSectionPayloads((previous) => ({ ...previous, [section]: result.payload }))
        }
        if (result.generatedAt) {
          setLatestGeneratedAt((previous) => (!previous || result.generatedAt! > previous ? result.generatedAt! : previous))
        }
        if (result.status === 'complete' || (result.status === 'error' && result.payload)) {
          setSectionsError(null)
        } else if (result.status === 'error') {
          setSectionsError(result.error ?? t('analysis.sectionFailed', { section: titleCase(section) }))
        }
        if (result.status === 'missing' && queueSettled && !requeuedSections.has(section)) {
          requeuedSections.add(section)
          queueAnalysisSections({ asOfDate, windowKey: analysisKey, sections: [section], window }).catch(() => {})
        }
        if (result.status === 'pending' || result.status === 'running' || result.status === 'missing') {
          const timer = setTimeout(() => {
            timers.delete(section)
            void pollSection(section)
          }, POLL_DELAY_MS)
          timers.set(section, timer)
        }
      } catch (error) {
        if (!active) return
        setSectionStates((previous) => ({
          ...previous,
          [section]: { status: 'error', error: error instanceof Error ? error.message : String(error) },
        }))
        setSectionPayloads((previous) => {
          if (Object.keys(previous).length === 0) {
            setSectionsError(error instanceof Error ? error.message : String(error))
          }
          return previous
        })
      }
    }

    const loadManifest = async () => {
      try {
        const manifest = await fetchAnalysisManifest(asOfDate, analysisKey, windowRef.current)
        if (!active) return
        setManifestWindows(manifest.windows)
        setSectionStates((previous) => ({
          ...previous,
          ...Object.fromEntries(
            DETERMINISTIC_SECTIONS.map((section) => [
              section,
              { status: manifest.sections[section]?.status ?? previous[section]?.status ?? 'missing', error: null },
            ]),
          ),
        }))
      } catch {
        if (active) {
          setSectionStates((previous) => ({
            ...previous,
            ...Object.fromEntries(
              DETERMINISTIC_SECTIONS.map((section) => [section, previous[section] ?? { status: 'missing' as const, error: null }]),
            ),
          }))
        }
      }
    }

    setLoadingSections(true)
    setSectionsError(null)
    setLatestGeneratedAt(null)
    setSectionPayloads({})
    setSectionStates({})
    clearTimers()

    for (const section of DETERMINISTIC_SECTIONS) {
      void pollSection(section)
    }
    void loadManifest()
    queueAnalysisSections({
      asOfDate,
      windowKey: analysisKey,
      sections: DETERMINISTIC_SECTIONS,
      window: windowRef.current,
    })
      .catch(() => {})
      .finally(() => { queueSettled = true })

    return () => {
      active = false
      clearTimers()
    }
  }, [program, analysisKey, asOfDate, refreshNonce])

  useEffect(() => {
    if (loadingSections && Object.keys(sectionPayloads).length > 0) {
      setLoadingSections(false)
    }
  }, [loadingSections, sectionPayloads])

  const loadAiReports = useCallback(async (refresh: boolean) => {
    setAiState((previous) => ({ ...previous, loading: true, error: null }))
    const weeks = windowRef.current.weeks
    try {
      const [correlation, evaluation] = await Promise.all([
        weeks >= 4
          ? fetchCorrelationReport(weeks, 'current', refresh, !refresh)
          : Promise.resolve(null),
        weeksMode === 'block'
          ? fetchProgramEvaluation(refresh, !refresh)
          : Promise.resolve(null),
      ])
      setAiState({ loading: false, error: null, correlation, evaluation })
    } catch (error) {
      setAiState({
        loading: false,
        error: error instanceof Error ? error.message : String(error),
        correlation: null,
        evaluation: null,
      })
    }
  }, [weeksMode])

  useEffect(() => {
    if (!program) return
    let active = true
    void (async () => {
      if (!active) return
      await loadAiReports(false)
    })()
    return () => { active = false }
  }, [program, loadAiReports])

  const handleExport = useCallback(async (format: ExportFormat) => {
    try {
      await runExport({ kind: 'program', format })
    } catch {
      setSectionsError(t('exports.failed'))
    }
  }, [])

  const handleRegenerate = async () => {
    setRegenerating(true)
    setSectionsError(null)
    try {
      await invalidateAnalysisSections({
        asOfDate,
        windowKey: analysisKey,
        sections: DETERMINISTIC_SECTIONS,
        window: windowRef.current,
      })
      setSectionPayloads({})
      setSectionStates({})
      setRefreshNonce((value) => value + 1)
    } catch (error) {
      setSectionsError(error instanceof Error ? error.message : String(error))
    } finally {
      setRegenerating(false)
    }
  }

  const liftColor = chartLift === 'squat'
    ? colors.liftSquat
    : chartLift === 'bench'
      ? colors.liftBench
      : colors.liftDeadlift

  return (
    <View style={[styles.screen, { backgroundColor: colors.bgBase }]}>
      <Stack.Toolbar placement="right">
        <ToolbarMenu
          icon="square.and.arrow.up"
          androidIcon="download"
          label={t('analysis.export')}
          items={EXPORT_FORMATS.map(entry => ({
            id: entry.format,
            title: t(entry.labelKey),
            icon: 'square.and.arrow.up' as const,
            androidIcon: 'download' as const,
          }))}
          onSelect={id => { void handleExport(id as ExportFormat) }}
        />
        <ToolbarMenu
          icon="ellipsis.circle"
          androidIcon="more_horiz"
          label={t('analysis.moreActions')}
          items={[
            { id: 'rankings', title: t('analysis.rankingsTab'), icon: 'list.number' as const, androidIcon: 'leaderboard' as const },
            { id: 'custom-frames', title: t('nav.customFrames'), icon: 'chart.xyaxis.line' as const, androidIcon: 'monitoring' as const },
            { id: 'regenerate', title: t('analysis.regenerate'), icon: 'arrow.clockwise' as const, androidIcon: 'refresh' as const, disabled: readOnly || regenerating },
          ]}
          onSelect={id => {
            if (id === 'rankings') router.push('/rankings')
            else if (id === 'custom-frames') router.push('/analysis/custom-frames')
            else void handleRegenerate()
          }}
        />
        <ToolbarButton
          icon="arrow.left.arrow.right"
          androidIcon="swap_horiz"
          label={t('settings.unit')}
          onPress={toggleWeightUnit}
        />
      </Stack.Toolbar>
    <ScrollView
      testID="analysis-view"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
    >
      <Card testID="analysis-window-card">
        <DropdownSelect
          label={t('analysis.window')}
          value={String(weeksMode)}
          options={WEEK_MODE_OPTIONS.map((option) => ({
            value: String(option.mode),
            label: t(option.labelKey),
          }))}
          onChange={(next) => {
            const matched = WEEK_MODE_OPTIONS.find((option) => String(option.mode) === next)
            if (matched) setWeeksMode(matched.mode)
          }}
          testID="analysis-window-select"
        />
        <View style={styles.metaRow}>
          <Muted style={tabularNums}>
            {effectiveWindow.weekStart === effectiveWindow.weekEnd
              ? t('analysis.weekRangeSingle', { week: String(effectiveWindow.weekStart) })
              : t('analysis.weekRange', { start: String(effectiveWindow.weekStart), end: String(effectiveWindow.weekEnd) })}
            {' · '}
            {formatDateLabel(effectiveWindow.start)} → {formatDateLabel(effectiveWindow.end)}
          </Muted>
          {latestGeneratedAt ? (
            <Muted style={tabularNums}>{t('analysis.generated', { date: formatGeneratedDate(latestGeneratedAt) })}</Muted>
          ) : null}
          {pendingSectionCount > 0 ? (
            <Muted style={tabularNums}>
              {t('analysis.sectionsUpdating', { count: String(pendingSectionCount) })}
            </Muted>
          ) : null}
        </View>
        <View style={styles.headerRow}>
          <View style={styles.row}>
            <LinkButton
              label={t('analysis.maxesTab')}
              testID="analysis-maxes-link"
              onPress={() => router.push('/maxes')}
            />
          </View>
        </View>
      </Card>

      <SegmentedControl
        testID="analysis-mode-toggle"
        values={MODE_OPTIONS.map((option) => t(option.labelKey))}
        selectedIndex={MODE_OPTIONS.findIndex((option) => option.mode === mode)}
        tintColor={colors.accent}
        appearance={colorScheme === 'dark' ? 'dark' : 'light'}
        onChange={(event) => {
          const option = MODE_OPTIONS[event.nativeEvent.selectedSegmentIndex]
          if (option) setMode(option.mode)
        }}
      />

      {programError ? (
        <Card>
          <Text style={{ color: colors.statusFailed, fontSize: 13 }}>{programError}</Text>
        </Card>
      ) : null}

      {loadingSections && !data ? (
        <View style={styles.loaderWrap} testID="analysis-loading">
          <ActivityIndicator color={colors.accent} />
          <Muted>{t('analysis.sectionsLoading')}</Muted>
        </View>
      ) : null}

      {sectionsError ? (
        <Card testID="analysis-error">
          <Text style={{ color: colors.statusFailed, fontSize: 14, fontWeight: '600' }}>
            {t('analysis.failedTitle')}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{sectionsError}</Text>
          {failedSections.length > 0 ? (
            <Muted>
              {t('analysis.sectionsAffected', { sections: failedSections.map(titleCase).join(', ') })}
            </Muted>
          ) : null}
        </Card>
      ) : null}

      {!data && !loadingSections && !sectionsError ? (
        <View style={styles.loaderWrap}>
          <Muted>{t('analysis.empty')}</Muted>
        </View>
      ) : null}

      {data ? (
        <>
          <AlertsStrip alerts={data.alerts} />
          <FlagsCard flags={data.flags} />
          <ComplianceCard data={data} sessionsAnalyzed={data.sessions_analyzed} />
          <FatigueCard data={data} />
          <ReadinessCard data={data} />
          <E1rmCard data={data} />
          {mode === 'charts' && e1rmChart ? (
            <Card testID="analysis-e1rm-chart-card">
              <CardTitle>{t('analysis.weeklyE1rmChart')}</CardTitle>
              <SegmentedControl
                testID="analysis-e1rm-lift-toggle"
                values={WEEKLY_CHART_LIFTS.map((lift) => t(LIFT_LABEL_KEYS[lift]))}
                selectedIndex={WEEKLY_CHART_LIFTS.indexOf(chartLift)}
                tintColor={liftColor}
                appearance={colorScheme === 'dark' ? 'dark' : 'light'}
                onChange={(event) => {
                  const lift = WEEKLY_CHART_LIFTS[event.nativeEvent.selectedSegmentIndex]
                  if (lift) setChartLift(lift)
                }}
              />
              <Row style={styles.chartHeader}>
                <Muted style={tabularNums}>
                  {t('analysis.latest')}: {e1rmChart.latest != null ? formatKg(e1rmChart.latest, unit) : '--'}
                </Muted>
                <Muted style={tabularNums}>
                  {t('analysis.delta')}: {e1rmChart.delta != null ? `${formatSigned(e1rmChart.delta, 1)} ${unit}` : '--'}
                </Muted>
              </Row>
              <NativeChart
                type="area"
                data={e1rmChart.points}
                referenceLines={e1rmChart.referenceLines}
                color={liftColor}
                height={200}
                testID="analysis-e1rm-chart"
              />
            </Card>
          ) : null}
          <BanisterCard data={data} />
          {mode === 'charts' && banisterSeries.length > 0 ? (
            <NativeChart
              type="line"
              data={[]}
              series={[
                {
                  label: t('analysis.ctl'),
                  color: colors.fatigueLow,
                  points: banisterSeries.filter(point => Number.isFinite(point.ctl)).map(point => ({ x: formatDateLabel(point.date), y: point.ctl })),
                },
                {
                  label: t('analysis.atl'),
                  color: colors.fatigueHigh,
                  points: banisterSeries.filter(point => Number.isFinite(point.atl)).map(point => ({ x: formatDateLabel(point.date), y: point.atl })),
                },
                {
                  label: t('analysis.tsb'),
                  color: colors.accent,
                  points: banisterSeries.filter(point => Number.isFinite(point.tsb)).map(point => ({ x: formatDateLabel(point.date), y: point.tsb })),
                },
              ]}
              height={200}
              showLegend
              title={t('analysis.fitnessFormChart')}
              testID="analysis-banister-chart"
            />
          ) : null}
          <PeakingSection data={data} />
          <VolumeInolSection data={data} />
          <AcwrCard acwr={data.acwr} />
          {mode === 'charts' && acwrPoints.length > 0 ? (
            <NativeChart
              type="bar"
              data={acwrPoints}
              referenceLines={[
                { value: 0.8, color: colors.fatigueMid, dashed: true },
                { value: 1.3, color: colors.fatigueHigh, dashed: true },
              ]}
              color={colors.liftSquat}
              height={180}
              title={t('analysis.acwrSafeZone')}
              testID="analysis-acwr-chart"
            />
          ) : null}
          <IntensityDistributionCard data={data} />
          {mode === 'charts' && riBands.length > 0 ? (
            <NativeChart
              type="bar"
              data={riBands.map((band) => ({ x: band.labelKey ? t(band.labelKey) : titleCase(band.x), y: band.y }))}
              color={colors.liftBench}
              height={180}
              title={t('analysis.intensityDistribution')}
              testID="analysis-ri-chart"
            />
          ) : null}
          <SpecificityFatigueSection data={data} />
          <ProjectionsCard data={data} />
          <CurrentMaxesCard data={data} />
          <EstimatedDotsCard data={data} />
          {mode === 'charts' && monotonyRows.length > 0 ? (
            <Card testID="analysis-monotony-chart-card">
              <CardTitle>{t('analysis.monotonyStrain')}</CardTitle>
              <Row style={styles.chartHeader}>
                <Muted style={tabularNums}>
                  {t('analysis.monotonyPeak')}: {monotonyStats.monotonyPeak != null ? monotonyStats.monotonyPeak.toFixed(2) : '--'}
                </Muted>
                <Muted style={tabularNums}>
                  {t('analysis.average')}: {monotonyStats.monotonyAverage != null ? monotonyStats.monotonyAverage.toFixed(2) : '--'}
                </Muted>
                <Muted style={tabularNums}>
                  {t('analysis.strain')} {t('analysis.monotonyPeak')}: {monotonyStats.strainPeak != null ? monotonyStats.strainPeak.toFixed(1) : '--'}
                </Muted>
                <Muted style={tabularNums}>
                  {t('analysis.strain')} {t('analysis.average')}: {monotonyStats.strainAverage != null ? monotonyStats.strainAverage.toFixed(1) : '--'}
                </Muted>
              </Row>
              <NativeChart
                type="bar"
                data={[
                  ...monotonyRows
                    .filter((row): row is MonotonyStrainRow & { monotony: number } => row.monotony != null)
                    .map((row) => ({ x: formatDateLabel(row.week_start), y: row.monotony })),
                  ...monotonyRows
                    .filter((row): row is MonotonyStrainRow & { strain: number } => row.strain != null)
                    .map((row) => ({ x: formatDateLabel(row.week_start), y: row.strain })),
                ]}
                height={180}
                color={colors.liftSquat}
                showLegend
                testID="analysis-monotony-chart"
              />
            </Card>
          ) : null}
          {mode === 'charts' && muscleWorkload ? (
            <MuscleWorkloadMap
              setsPerWeek={muscleWorkload.setsPerWeek}
              analysisWeeks={muscleWorkload.analysisWeeks}
              title={t('analysis.muscleWorkload')}
              subtitle={t('analysis.muscleWorkloadSubtitle')}
              testID="analysis-muscle-workload-map"
            />
          ) : null}
          {program ? <StrengthTrend data={data} program={program} start={effectiveWindow.start} end={effectiveWindow.end} /> : null}
          {program ? <BodyweightTrend program={program} start={effectiveWindow.start} end={effectiveWindow.end} /> : null}
          {program ? <NutritionTrend program={program} start={effectiveWindow.start} end={effectiveWindow.end} /> : null}
          {program && (program.meta.height_cm || program.meta.arm_wingspan_cm || program.meta.leg_length_cm) ? (
            <MeasurementsSection
              heightCm={program.meta.height_cm ?? null}
              wingspanCm={program.meta.arm_wingspan_cm ?? null}
              legLengthCm={program.meta.leg_length_cm ?? null}
              bodyFatRange={null}
              rpeTable={program.meta.e1rm_rpe_table ?? 'rts'}
              onEdit={() => router.push('/dashboard')}
              onRpeTableChange={() => undefined}
              editable={false}
              rpeSaving={false}
            />
          ) : null}
          {program?.lift_profiles?.length ? (
            <LiftProfilesSection profiles={program.lift_profiles as LiftProfile[]} onOpenLift={(lift) => router.push(`/lift-profiles/${lift}`)} />
          ) : null}
          <CompetitionsSection key={selectedAthlete ?? 'self'} />
          <WeeklyE1rmTable data={data} />
          <ExerciseStatsTable data={data} />
          <LiftsTable data={data} />
          <PerLiftBreakdownTable data={data} />
          <MonotonyStrainTable data={data} />
          <AiReportCard
            state={aiState}
            canRefresh={!readOnly}
            onRefresh={() => { void loadAiReports(true) }}
          />
          <FormulaReference />
          <Muted style={tabularNums}>
            {t('analysis.footer', {
              weeks: effectiveWindow.weekStart === effectiveWindow.weekEnd
                ? String(effectiveWindow.weekStart)
                : `${effectiveWindow.weekStart}-${effectiveWindow.weekEnd}`,
              block: data.block,
              sessions: String(data.sessions_analyzed),
            })}
          </Muted>
        </>
      ) : null}
      <PastBlocksPanel key={`past-${selectedAthlete ?? 'self'}`} readOnly={readOnly} />
      <LifetimeComparePanel key={`compare-${selectedAthlete ?? 'self'}`} readOnly={readOnly} />
    </ScrollView>
    </View>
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
  cardLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  windowGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaRow: {
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  loaderWrap: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 6,
  },
  chartHeader: {
    gap: 12,
  },
})
