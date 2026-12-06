import type {
  FederationDisplayOptions,
  FederationStandard,
  FederationStandardUnit,
  MasterFederation,
} from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export interface FederationUpdatePayload {
  name?: string
  abbreviation?: string | null
  region?: string | null
  website_url?: string | null
  status?: 'active' | 'archived'
  has_standards?: boolean
  standard_unit?: FederationStandardUnit | null
  standards?: Record<string, FederationStandard>
  display_options?: FederationDisplayOptions | null
}

export async function fetchFederations(
  filters?: { country?: string },
  signal?: AbortSignal,
): Promise<MasterFederation[]> {
  const params = new URLSearchParams()
  if (filters?.country) params.set('country', filters.country)
  const qs = params.toString()
  return nativeFetch<MasterFederation[]>(`/federations${qs ? `?${qs}` : ''}`, { signal })
}

export async function updateFederation(
  masterId: string,
  updates: FederationUpdatePayload,
): Promise<void> {
  await nativeFetch<unknown>(`/federations/${encodeURIComponent(masterId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  })
}
