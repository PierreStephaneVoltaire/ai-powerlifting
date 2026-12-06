import type {
  LiftResults,
  PostMeetReport,
  UserCompetition,
  UserCompetitionUpdate,
} from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export interface CompetitionFilters {
  country?: string
  state?: string
}

export async function fetchUserCompetitions(
  filters?: CompetitionFilters,
  signal?: AbortSignal,
): Promise<UserCompetition[]> {
  const params = new URLSearchParams()
  if (filters?.country) params.set('country', filters.country)
  if (filters?.state) params.set('state', filters.state)
  const qs = params.toString()
  return nativeFetch<UserCompetition[]>(`/competitions${qs ? `?${qs}` : ''}`, { signal })
}

export async function patchUserCompetition(
  masterId: string,
  updates: UserCompetitionUpdate,
): Promise<UserCompetition> {
  return nativeFetch<UserCompetition>(`/competitions/${encodeURIComponent(masterId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  })
}

export async function completeUserCompetition(
  masterId: string,
  results: LiftResults,
  bodyWeightKg: number,
  postMeetReport?: PostMeetReport,
): Promise<UserCompetition> {
  return nativeFetch<UserCompetition>(`/competitions/${encodeURIComponent(masterId)}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ results, bodyWeightKg, postMeetReport }),
  })
}
