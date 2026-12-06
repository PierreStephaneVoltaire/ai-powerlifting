import type { Program } from '@powerlifting/types'
import { apiRequest } from '@/api/http'

export interface ProgramBlockIndexEntry {
  blockKey: string
  block: string
  label: string
  isCurrent: boolean
  startDate: string
  endDate: string
  weekStart: number
  weekEnd: number
  weekCount: number
  completedSessions: number
  plannedSessions: number
  totalSessions: number
}

export interface WeeklyLiftTrend {
  progression_rate_kg_per_week?: number | null
  volume_change_pct?: number | null
  intensity_change_pct?: number | null
  failed_sets?: number
  rpe_trend?: string
}

export interface WeeklyAnalysis {
  week: number
  block: string
  lifts: Record<string, WeeklyLiftTrend>
  fatigue_index: number | null
}

export interface BlockStrengthSummary {
  squat?: number | null
  bench?: number | null
  deadlift?: number | null
  total?: number | null
  dots?: number | null
}

export interface BlockHistoricalSummary {
  analyticsSummary: {
    sessionsAnalyzed: number
    compliancePct: number | null
    fatigueIndex: number | null
    acwrComposite: number | null
    totalVolumeKg: number
  }
}

export interface BlockAnalysisBundle {
  schemaVersion: number
  generatedAt: string
  cached: boolean
  block: ProgramBlockIndexEntry
  weekly: WeeklyAnalysis
  historical: BlockHistoricalSummary
}

function viewAthleteHeaders(athlete: string): Record<string, string> {
  return { 'X-Selected-Athlete-Pk': athlete }
}

export async function fetchViewedProgram(athlete: string, signal?: AbortSignal): Promise<Program> {
  return apiRequest<Program>('/api/programs/current', {
    signal,
    headers: viewAthleteHeaders(athlete),
  })
}

export async function fetchProgramBlocks(athlete: string, signal?: AbortSignal): Promise<ProgramBlockIndexEntry[]> {
  return apiRequest<ProgramBlockIndexEntry[]>('/api/analytics/blocks', {
    signal,
    headers: viewAthleteHeaders(athlete),
  })
}

export async function fetchBlockAnalysis(
  athlete: string,
  blockKey: string,
  signal?: AbortSignal,
): Promise<BlockAnalysisBundle> {
  return apiRequest<BlockAnalysisBundle>(`/api/analytics/blocks/${encodeURIComponent(blockKey)}/analysis`, {
    query: new URLSearchParams({ refresh: 'false' }),
    signal,
    headers: viewAthleteHeaders(athlete),
  })
}
