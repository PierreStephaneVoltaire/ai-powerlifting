import type {
  LiftProfile,
  Session,
} from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'
import type { LiftProfileDiscipline } from './lift-profile-options'

export interface ProgramWithProfiles {
  id?: string
  sessions?: Session[]
  lift_profiles?: Partial<Record<LiftProfileDiscipline, LiftProfile>>
}

export async function fetchProgram(signal?: AbortSignal): Promise<ProgramWithProfiles> {
  return nativeFetch<ProgramWithProfiles>('/programs/current', { signal })
}

export async function updateLiftProfiles(
  profiles: Record<string, unknown>,
): Promise<void> {
  await nativeFetch<unknown>('/programs/current/lift-profiles', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lift_profiles: profiles }),
  })
}

export interface SuggestLiftProfileResult {
  options?: Record<string, string>
  volume_tolerance?: 'low' | 'moderate' | 'high'
  changed?: string[]
}

export async function suggestLiftProfile(
  discipline: LiftProfileDiscipline,
  current: LiftProfile,
): Promise<SuggestLiftProfileResult> {
  return nativeFetch<SuggestLiftProfileResult>('/analytics/lift-profile/suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lift: discipline, current }),
  })
}

export interface EstimateStimulusResult {
  stimulus_coefficient: number
}

export async function estimateLiftProfileStimulus(
  discipline: LiftProfileDiscipline,
  profile: LiftProfile,
): Promise<number> {
  const result = await nativeFetch<EstimateStimulusResult>('/analytics/estimate-stimulus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lift: discipline, profile }),
  })
  return result.stimulus_coefficient
}

export interface E1rmMultiplierSuggestion {
  suggested_multiplier: number
  sessions_sampled?: number
}

export async function fetchE1rmMultiplierSuggestions(
  discipline: LiftProfileDiscipline,
): Promise<E1rmMultiplierSuggestion[]> {
  const result = await nativeFetch<E1rmMultiplierSuggestion[]>('/analytics/e1rm-multiplier/suggestions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lift: discipline }),
  })
  return Array.isArray(result) ? result : []
}
