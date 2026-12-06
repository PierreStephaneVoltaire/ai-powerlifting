import type { AccessContext, OnboardingStatus, Role } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth/client'

export interface MeUser {
  sub: string
  username: string
  display_name: string
  avatar: string | null
  email: string | null
  roles: Role[]
  active_role: Role | null
}

export interface MeResponse {
  user: MeUser | null
  person_pk: string | null
  own_athlete_pk: string | null
  mapped_pk: string
  readOnly: boolean
  ranking_country: string | null
  ranking_region: string | null
  age_class: string
  access: AccessContext
  onboarding: OnboardingStatus | null
}

export type RelationshipType = 'coach' | 'handler' | 'peer'

export interface RelationshipRequest {
  relationship_id: string
  state: string
  active?: boolean
  athlete_display_name?: string
  athlete_mapped_pk: string
  athlete_person_pk: string
  requester_person_pk?: string
  recipient_person_pk: string
  request_direction?: 'athlete_to_delegate' | 'coach_to_athlete'
  relationship_type: RelationshipType
  permissions: string[]
  tied_competition_ids: string[]
  expires_at: string
  scope?: 'read' | 'write'
  note?: string
  created_at: string
}

export interface RelationshipsResponse {
  sent: RelationshipRequest[]
  received: RelationshipRequest[]
  history: RelationshipRequest[]
}

export interface RosterAthlete {
  relationship_id: string
  athlete_pk: string
  display_name: string
  relationship_type: RelationshipType
  scope: 'read' | 'write'
  expires_at: string
}

export async function fetchMe(signal?: AbortSignal, selectedAthlete?: string): Promise<MeResponse> {
  const headers = selectedAthlete ? { 'X-Selected-Athlete-Pk': selectedAthlete } : undefined
  return nativeFetch<MeResponse>('/auth/me', { signal, headers })
}

export async function fetchOnboardingStatus(signal?: AbortSignal): Promise<OnboardingStatus> {
  return nativeFetch<OnboardingStatus>('/onboarding/status', { signal })
}

export async function setActiveRole(role: Role, signal?: AbortSignal): Promise<unknown> {
  return nativeFetch<unknown>('/onboarding/role', {
    method: 'PUT',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  })
}

export async function fetchRelationships(signal?: AbortSignal): Promise<RelationshipsResponse> {
  return nativeFetch<RelationshipsResponse>('/grants/requests', { signal })
}

export function rosterFromRelationships(
  relationships: RelationshipsResponse,
  personPk: string,
  activeRole: Role | null,
): RosterAthlete[] {
  const seen = new Map<string, RelationshipRequest>()
  for (const item of [...relationships.received, ...relationships.sent]) {
    seen.set(item.relationship_id, item)
  }
  const athletes: RosterAthlete[] = []
  for (const item of seen.values()) {
    if (!item.active) continue
    if (item.athlete_person_pk === personPk) continue
    if (activeRole && item.relationship_type !== activeRole && item.relationship_type !== 'peer') continue
    athletes.push({
      relationship_id: item.relationship_id,
      athlete_pk: item.athlete_mapped_pk,
      display_name: item.athlete_display_name || 'Athlete',
      relationship_type: item.relationship_type,
      scope: item.scope ?? 'read',
      expires_at: item.expires_at,
    })
  }
  athletes.sort((a, b) => a.display_name.localeCompare(b.display_name))
  return athletes
}