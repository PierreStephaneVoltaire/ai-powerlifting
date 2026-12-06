import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import type { Program } from '@powerlifting/types'
import { t } from '@/i18n/strings'
import { tabularNums, useThemeColors } from '@/theme/colors'
import { useEntry } from '@/domains/entry'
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
import { formatDateLabel, formatGeneratedDate, titleCase } from './format'
import { Card, Chip, LinkButton, Muted, Row } from './ui'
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
  PartialWeeklyAnalysisMap,
  WeeklyAnalysis,
} from './types'

const DETERMINISTIC_SECTIONS: AnalysisSectionKey[] = ['overview', 'fatigue_readiness', 'peaking', 'workload', 'alerts']

const POLL_DELAY_MS = 2000

interface SectionState {
  status: AnalysisSectionStatus['status']
  error: string | null
}

const EMPTY_AI_STATE: AiReportState = { loading: false, error: null, correlation: null, evaluation: null }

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

export function AnalysisView() {
  const colors = useThemeColors()
  const { readOnly } = useEntry()
  const [program, setProgram] = useState<Program | null>(null)
  const [programError, setProgramError] = useState<string | null>(null)
  const [weeksMode, setWeeksMode] = useState<AnalysisWeeksMode>(4)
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
  const windowRef = useRef(effectiveWindow)
  windowRef.current = effectiveWindow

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
  }, [analysisKey, asOfDate, refreshNonce])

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
    let active = true
    void (async () => {
      if (!active) return
      await loadAiReports(false)
    })()
    return () => { active = false }
  }, [loadAiReports])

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

  return (
    <ScrollView
      testID="analysis-view"
      style={[styles.screen, { backgroundColor: colors.bgBase }]}
      contentContainerStyle={styles.content}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('analysis.title')}</Text>
        <View style={styles.row}>
          <LinkButton
            label={t('analysis.maxesTab')}
            testID="analysis-maxes-link"
            onPress={() => router.push('/analysis/maxes')}
          />
          <LinkButton
            label={t('analysis.rankingsTab')}
            testID="analysis-rankings-link"
            onPress={() => router.push('/analysis/rankings')}
          />
        </View>
      </View>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{t('analysis.subtitle')}</Text>

      <Card testID="analysis-window-card">
        <Text style={[styles.cardLabel, { color: colors.textPrimary }]}>{t('analysis.window')}</Text>
        <View style={styles.windowGrid}>
          {WEEK_MODE_OPTIONS.map((option) => (
            <Chip
              key={String(option.mode)}
              label={t(option.labelKey)}
              active={option.mode === weeksMode}
              testID={`analysis-window-${String(option.mode)}`}
              onPress={() => setWeeksMode(option.mode)}
            />
          ))}
        </View>
        <Row>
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
        </Row>
        <Row>
          <LinkButton
            label={t('common.retry')}
            testID="analysis-refresh"
            onPress={() => setRefreshNonce((value) => value + 1)}
          />
          <LinkButton
            label={regenerating ? t('analysis.regenerating') : t('analysis.regenerate')}
            testID="analysis-regenerate"
            disabled={readOnly || regenerating}
            onPress={() => { void handleRegenerate() }}
          />
          <LinkButton
            label={t('nav.customFrames')}
            testID="analysis-custom-frames-link"
            onPress={() => router.push('/analysis/custom-frames')}
          />
        </Row>
      </Card>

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
          <E1rmCard data={data} />
          <ComplianceCard data={data} sessionsAnalyzed={data.sessions_analyzed} />
          <FatigueCard data={data} />
          <ReadinessCard data={data} />
          <AcwrCard acwr={data.acwr} />
          <IntensityDistributionCard data={data} />
          <ProjectionsCard data={data} />
          <CurrentMaxesCard data={data} />
          <EstimatedDotsCard data={data} />
          <BanisterCard data={data} />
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
  cardLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  windowGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
})
