import type { AthleteGoal, Program, UserCompetition, WeightEntry } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export interface WeightLogResponse {
  entries?: WeightEntry[]
}

export interface DashboardProfile {
  display_name: string
  bio?: string
  federation?: string | null
  weight_class_kg?: number | null
  practicing_for?: string | null
}

export interface RankingPercentileCard {
  squat: number | null
  bench: number | null
  deadlift: number | null
  total: number | null
  top10_mean_squat: number | null
  top10_mean_bench: number | null
  top10_mean_deadlift: number | null
  top10_mean_total: number | null
}

export interface RankingPercentileResult {
  global: RankingPercentileCard
  national: RankingPercentileCard | null
  regional: RankingPercentileCard | null
  weight_class_label: string | null
  meta: {
    global_n: number
    national_n: number | null
    regional_n: number | null
  }
}

export interface DashboardSettings {
  ranking_country?: string | null
  ranking_region?: string | null
  age_class?: string
}

export interface RankingPercentileParams {
  squat_kg?: number
  bench_kg?: number
  deadlift_kg?: number
  bodyweight_kg?: number
  sex_code?: string
  country?: string
  region?: string
  age_class?: string
}

export type DashboardAnalysisSectionKey = 'overview' | 'fatigue_readiness' | 'workload'

export interface DashboardAnalysisWindow {
  key: string
  label: string
  start: string
  end: string
  weekStart: number
  weekEnd: number
  weeks: number
  currentWeek: number
}

export interface AnalysisManifest {
  windows: Record<string, DashboardAnalysisWindow>
  sections: Record<string, { status: string }>
}

export async function fetchDashboardSettings(signal?: AbortSignal): Promise<DashboardSettings> {
  const response = await nativeFetch<DashboardSettings>('/settings', { signal })
  return response ?? {}
}

export interface MuscleVolumeEntry {
  weekly_sets: number
  total_sets: number
  status: string
}

export interface WeeklyAnalysisPayload {
  lifts?: Record<string, { progression_rate_kg_per_week?: number | null }>
  muscle_volume?: { weeks?: number; muscles?: Record<string, MuscleVolumeEntry> }
  fatigue_index?: number | null
  fatigue_components?: {
    window_mean_fi?: number
    window_peak_fi?: number
    failure_stress?: number
    acute_spike_stress?: number
    rpe_stress?: number
    chronic_load_stress?: number
    monotony_stress?: number
    fatigue_context_confidence?: string
  } | null
  current_maxes?: { squat?: number | null; bench?: number | null; deadlift?: number | null }
}

export interface AnalysisSectionStatus {
  sectionKey: DashboardAnalysisSectionKey
  status: string
  payload?: WeeklyAnalysisPayload
}

export async function fetchProgram(signal?: AbortSignal): Promise<Program> {
  return nativeFetch<Program>('/programs/current', { signal })
}

export async function fetchWeightLog(signal?: AbortSignal): Promise<WeightEntry[]> {
  const response = await nativeFetch<WeightLogResponse>('/weight/current', { signal })
  return response?.entries ?? []
}

export async function fetchDashboardProfile(signal?: AbortSignal): Promise<DashboardProfile> {
  return nativeFetch<DashboardProfile>('/profiles/current', { signal })
}

export async function fetchGoals(signal?: AbortSignal): Promise<AthleteGoal[]> {
  const response = await nativeFetch<AthleteGoal[]>('/goals', { signal })
  return Array.isArray(response) ? response : []
}

export async function fetchUpcomingCompetitions(signal?: AbortSignal): Promise<UserCompetition[]> {
  const response = await nativeFetch<UserCompetition[]>('/competitions', { signal })
  return Array.isArray(response) ? response : []
}

export async function fetchRankingPercentile(
  params: RankingPercentileParams,
  signal?: AbortSignal,
): Promise<RankingPercentileResult> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value))
  }
  return nativeFetch<RankingPercentileResult>(`/stats/ranking_percentile?${query.toString()}`, { signal })
}

export async function fetchAnalysisManifest(
  asOfDate: string,
  windowKey: string,
  signal?: AbortSignal,
): Promise<AnalysisManifest> {
  const query = new URLSearchParams({ asOfDate, window: windowKey })
  return nativeFetch<AnalysisManifest>(`/analytics/analysis/manifest?${query.toString()}`, { signal })
}

export async function queueAnalysisSections(
  asOfDate: string,
  windowKey: string,
  sections: DashboardAnalysisSectionKey[],
  signal?: AbortSignal,
): Promise<unknown> {
  return nativeFetch('/analytics/analysis/sections/queue', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ asOfDate, window: windowKey, sections }),
  })
}

export async function fetchAnalysisSection(
  asOfDate: string,
  windowKey: string,
  sectionKey: DashboardAnalysisSectionKey,
  signal?: AbortSignal,
): Promise<AnalysisSectionStatus> {
  const query = new URLSearchParams({ asOfDate, window: windowKey })
  return nativeFetch<AnalysisSectionStatus>(
    `/analytics/analysis/sections/${sectionKey}?${query.toString()}`,
    { signal },
  )
}

export async function updateBodyWeight(weightKg: number): Promise<void> {
  await nativeFetch('/programs/current/body-weight', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weightKg }),
  })
}

export async function updateTargetMaxes(maxes: {
  squat_kg: number
  bench_kg: number
  deadlift_kg: number
}): Promise<void> {
  await nativeFetch('/maxes/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(maxes),
  })
}

export async function updateMetaField(field: string, value: unknown): Promise<void> {
  await nativeFetch('/programs/current/meta', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ field, value }),
  })
}

export async function updateMetaFields(updates: Record<string, unknown>): Promise<void> {
  await nativeFetch('/programs/current/meta', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updates }),
  })
}
