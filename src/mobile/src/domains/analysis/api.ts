import { nativeFetch } from '@/domains/auth'
import { ApiError } from '@/api/http'
import type { Program } from '@powerlifting/types'
import type {
  AnalysisManifest,
  AnalysisSectionKey,
  AnalysisSectionStatus,
  AnalysisWindow,
  AnalysisWindowKey,
  CategoriesResponse,
  CorrelationReport,
  FilterCategories,
  MaxesCurrentResponse,
  ProgramEvaluationReport,
  RankingPercentileParams,
  RankingPercentileResult,
  StatsAnalyzePayload,
  StatsAnalyzeResponse,
  WeeklyAnalysis,
} from './types'

export type { PartialWeeklyAnalysisMap } from './types'

export async function fetchProgram(signal?: AbortSignal): Promise<Program> {
  return nativeFetch<Program>('/programs/current', { signal })
}

function windowQuery(window?: AnalysisWindow | null): Record<string, string | undefined> {
  return {
    window_start: window?.start,
    window_end: window?.end,
  }
}

export async function fetchAnalysisManifest(
  asOfDate: string,
  windowKey: AnalysisWindowKey,
  window?: AnalysisWindow | null,
): Promise<AnalysisManifest> {
  const params = new URLSearchParams({ asOfDate, window: windowKey, ...windowQuery(window) })
  return nativeFetch<AnalysisManifest>(`/analytics/analysis/manifest?${params.toString()}`)
}

export async function queueAnalysisSections(options: {
  asOfDate: string
  windowKey: AnalysisWindowKey
  sections: AnalysisSectionKey[]
  window?: AnalysisWindow | null
}): Promise<{ accepted: boolean; queued: AnalysisSectionKey[]; sourceFingerprint: string }> {
  return nativeFetch('/analytics/analysis/sections/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asOfDate: options.asOfDate,
      window: options.windowKey,
      sections: options.sections,
      window_start: options.window?.start,
      window_end: options.window?.end,
    }),
  })
}

export async function fetchAnalysisSection<T = Partial<WeeklyAnalysis>>(
  asOfDate: string,
  windowKey: AnalysisWindowKey,
  sectionKey: AnalysisSectionKey,
  window?: AnalysisWindow | null,
): Promise<AnalysisSectionStatus<T>> {
  const params = new URLSearchParams({ asOfDate, window: windowKey, ...windowQuery(window) })
  return nativeFetch<AnalysisSectionStatus<T>>(
    `/analytics/analysis/sections/${encodeURIComponent(sectionKey)}?${params.toString()}`,
  )
}

export async function invalidateAnalysisSections(options: {
  asOfDate: string
  windowKey: AnalysisWindowKey
  sections: AnalysisSectionKey[]
  window?: AnalysisWindow | null
}): Promise<{ accepted: boolean; queued: AnalysisSectionKey[]; sourceFingerprint: string }> {
  return nativeFetch('/analytics/analysis/sections/invalidate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asOfDate: options.asOfDate,
      window: options.windowKey,
      sections: options.sections,
      window_start: options.window?.start,
      window_end: options.window?.end,
    }),
  })
}

interface GenerationReference {
  generation_id?: string
  status?: string
  cache_miss?: boolean
}

interface GenerationRecord {
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'uncertain' | string
  result?: unknown
  error?: { message?: string } | string | null
}

const GENERATION_TERMINAL_FAILURES = new Set(['failed', 'cancelled', 'uncertain'])

export async function resolveReport<T>(value: T, cacheOnly: boolean, signal?: AbortSignal): Promise<T> {
  const reference = value as T & GenerationReference
  if (!reference?.generation_id || reference.cache_miss || cacheOnly) return value
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const generation = await nativeFetch<GenerationRecord>(
      `/analytics/generations/${encodeURIComponent(reference.generation_id)}`,
      { signal },
    )
    if (generation.status === 'succeeded') return generation.result as T
    if (GENERATION_TERMINAL_FAILURES.has(generation.status)) {
      const message = typeof generation.error === 'string'
        ? generation.error
        : generation.error?.message || 'Report interrupted. Retry explicitly.'
      throw new Error(message)
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
    if (signal?.aborted) throw new Error('aborted')
  }
  throw new Error('Report is still running. Reopen it to check its saved status.')
}

function normalizeCorrelationReport(data: unknown): CorrelationReport {
  const report = (data && typeof data === 'object') ? data as Partial<CorrelationReport> : {}
  return {
    findings: Array.isArray(report.findings) ? report.findings : [],
    summary: typeof report.summary === 'string' ? report.summary : '',
    generated_at: typeof report.generated_at === 'string' ? report.generated_at : '',
    window_start: typeof report.window_start === 'string' ? report.window_start : '',
    weeks: typeof report.weeks === 'number' ? report.weeks : 0,
    cached: Boolean(report.cached),
    cache_miss: Boolean(report.cache_miss),
    insufficient_data: Boolean(report.insufficient_data),
    insufficient_data_reason: typeof report.insufficient_data_reason === 'string' ? report.insufficient_data_reason : '',
  }
}

export async function fetchCorrelationReport(
  weeks: number,
  block = 'current',
  refresh = false,
  cacheOnly = false,
  signal?: AbortSignal,
): Promise<CorrelationReport> {
  const params = new URLSearchParams({
    weeks: String(weeks),
    block,
    refresh: String(refresh),
    cacheOnly: String(cacheOnly),
  })
  const data = await nativeFetch<unknown>(`/analytics/correlation?${params.toString()}`, { signal })
  return normalizeCorrelationReport(await resolveReport(data, cacheOnly, signal))
}

function normalizeProgramEvaluation(data: unknown): ProgramEvaluationReport {
  const report = (data && typeof data === 'object') ? data as Partial<ProgramEvaluationReport> : {}
  const weightClassStrategy = (report.weight_class_strategy && typeof report.weight_class_strategy === 'object')
    ? report.weight_class_strategy
    : undefined
  return {
    stance: report.stance ?? 'monitor',
    summary: typeof report.summary === 'string' ? report.summary : '',
    what_is_working: Array.isArray(report.what_is_working) ? report.what_is_working : [],
    what_is_not_working: Array.isArray(report.what_is_not_working) ? report.what_is_not_working : [],
    competition_alignment: Array.isArray(report.competition_alignment) ? report.competition_alignment : [],
    goal_status: Array.isArray(report.goal_status) ? report.goal_status : [],
    competition_strategy: Array.isArray(report.competition_strategy) ? report.competition_strategy : [],
    weight_class_strategy: {
      recommendation: typeof weightClassStrategy?.recommendation === 'string' ? weightClassStrategy.recommendation : '',
      recommended_weight_class_kg:
        typeof weightClassStrategy?.recommended_weight_class_kg === 'number'
          ? weightClassStrategy.recommended_weight_class_kg
          : null,
      viable_options: Array.isArray(weightClassStrategy?.viable_options) ? weightClassStrategy.viable_options : [],
    },
    small_changes: Array.isArray(report.small_changes) ? report.small_changes : [],
    external_factors: Array.isArray(report.external_factors) ? report.external_factors : [],
    monitoring_focus: Array.isArray(report.monitoring_focus) ? report.monitoring_focus : [],
    key_takeaways: Array.isArray(report.key_takeaways) ? report.key_takeaways : [],
    conclusion: typeof report.conclusion === 'string' ? report.conclusion : '',
    insufficient_data: Boolean(report.insufficient_data),
    insufficient_data_reason: typeof report.insufficient_data_reason === 'string' ? report.insufficient_data_reason : '',
    generated_at: typeof report.generated_at === 'string' ? report.generated_at : '',
    window_start: typeof report.window_start === 'string' ? report.window_start : '',
    weeks: typeof report.weeks === 'number' ? report.weeks : 0,
    cached: Boolean(report.cached),
    cache_miss: Boolean(report.cache_miss),
  }
}

export async function fetchProgramEvaluation(
  refresh = false,
  cacheOnly = false,
  signal?: AbortSignal,
): Promise<ProgramEvaluationReport> {
  const params = new URLSearchParams({
    refresh: String(refresh),
    cacheOnly: String(cacheOnly),
  })
  const data = await nativeFetch<unknown>(`/analytics/program-evaluation?${params.toString()}`, { signal })
  return normalizeProgramEvaluation(await resolveReport(data, cacheOnly, signal))
}

export async function fetchBlockProgramEvaluation(blockKey: string, refresh = false, cacheOnly = false): Promise<ProgramEvaluationReport> {
  const params = new URLSearchParams({ refresh: String(refresh), cacheOnly: String(cacheOnly) })
  const data = await nativeFetch<unknown>(`/analytics/blocks/${encodeURIComponent(blockKey)}/program-evaluation?${params.toString()}`)
  return normalizeProgramEvaluation(await resolveReport(data, cacheOnly))
}

export async function fetchMaxesCurrent(signal?: AbortSignal): Promise<MaxesCurrentResponse> {
  return nativeFetch<MaxesCurrentResponse>('/maxes/current', { signal })
}

export async function updateTargetMaxes(maxes: {
  squat_kg: number
  bench_kg: number
  deadlift_kg: number
}): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>('/maxes/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...maxes }),
  })
}

export interface GlossaryExerciseEntry {
  name: string
  category: string
}

export async function fetchGlossary(signal?: AbortSignal): Promise<GlossaryExerciseEntry[]> {
  return nativeFetch<GlossaryExerciseEntry[]>('/exercises', { signal })
}

export async function fetchStatCategories(signal?: AbortSignal): Promise<CategoriesResponse> {
  try {
    const categories = await nativeFetch<FilterCategories>('/stats/categories', { signal })
    return { categories, loading: false, error: null }
  } catch (error) {
    if (error instanceof ApiError && (error.status === 503 || error.status === 404)) {
      return { categories: null, loading: error.status === 503, error: error.message }
    }
    throw error
  }
}

export async function analyzeStats(
  payload: StatsAnalyzePayload,
  signal?: AbortSignal,
): Promise<StatsAnalyzeResponse> {
  return nativeFetch<StatsAnalyzeResponse>('/stats/analyze', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function fetchRankingPercentile(
  params: RankingPercentileParams,
  signal?: AbortSignal,
): Promise<RankingPercentileResult> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value))
    }
  }
  return nativeFetch<RankingPercentileResult>(`/stats/ranking_percentile?${query.toString()}`, { signal })
}
