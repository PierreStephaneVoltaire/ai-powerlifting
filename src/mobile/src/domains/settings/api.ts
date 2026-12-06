import type {
  AgeCategory,
  CompetitionAttempt,
  LiftResults,
  MasterFederation,
  Role,
  Sex,
  TrainingMaxes,
} from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export type GrantType = 'coach' | 'handler' | 'peer'
export type GrantScope = 'read' | 'write'
export type ProfileVisibility = 'private' | 'public'

export interface ProfileTag {
  tag: string
  approved: boolean
  proposed_by: string
}

export interface UserSettings {
  pk: string
  mapped_pk?: string
  discord_id: string
  discord_username: string
  avatar_url: string | null
  nickname: string
  profile_visibility: ProfileVisibility
  display_name: string
  bio: string
  public_training_summary_enabled: boolean
  ranking_country: string | null
  ranking_region: string | null
  age_class: AgeCategory
  tags: ProfileTag[]
  sex: Sex | null
  bodyweight_kg: number | null
  maxes_date?: string
  training_maxes_estimated?: Record<'squat' | 'bench' | 'deadlift', boolean>
  training_maxes: TrainingMaxes | null
  federations: string[]
  roles: Role[]
  active_role: Role
  athlete_basics_complete: boolean
  profile_complete: boolean
  created_at: string
  updated_at: string
}

export interface Grant {
  pk: string
  sk: string
  athlete_mapped_pk: string
  athlete_nickname: string
  grantee_mapped_pk: string
  grantee_nickname: string
  grantee_discord_id: string
  grantee_authentik_sub: string
  grant_type: GrantType
  scope: GrantScope
  tied_competition_ids: string[]
  expires_at: string
  revoked_at: string | null
  revoked_by: string | null
  created_by: string
  note: string
  last_edited_by: string
  created_at: string
  updated_at: string
  relationship_id?: string
}

export interface GrantListResult {
  active: Grant[]
  inactive: Grant[]
  total: number
}

export interface PublicationSettings {
  domains: string[]
}

export interface UserCompetition {
  master_id: string
  name: string
  start_date: string
  end_date: string | null
  user_status: string
  units?: 'kg' | 'lb'
}

export interface TagCatalogEntry {
  tag: string
  status: string
}

export interface AthleteBasicsInput {
  sex: Sex
  country: string | null
  region: string | null
  bodyweight_kg: number
  training_maxes: TrainingMaxes
  maxes_date?: string
  training_maxes_estimated?: Record<'squat' | 'bench' | 'deadlift', boolean>
}

export interface OnboardingProfileInput {
  display_name: string
  bio: string
  profile_visibility: ProfileVisibility
  federations: string[]
}

export async function getSettings(): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/settings')
}

export async function updateNickname(nickname: string): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/settings/nickname', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname }),
  })
}

export async function updateProfile(input: {
  profile_visibility: ProfileVisibility
  display_name: string
  bio: string
  public_training_summary_enabled?: boolean
}): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/settings/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function updateRankingLocation(input: {
  ranking_country: string | null
  ranking_region: string | null
}): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/settings/ranking-location', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function updateAgeClass(ageClass: AgeCategory | null): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/settings/age-class', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ age_class: ageClass }),
  })
}

export async function addTag(tag: string): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/settings/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag }),
  })
}

export async function removeTag(tag: string): Promise<UserSettings> {
  return nativeFetch<UserSettings>(`/settings/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' })
}

export async function fetchTagCatalog(): Promise<TagCatalogEntry[]> {
  return nativeFetch<TagCatalogEntry[]>('/profiles/tags')
}

export async function getPublicationSettings(): Promise<PublicationSettings> {
  return nativeFetch<PublicationSettings>('/settings/publication')
}

export async function updatePublicationSettings(domains: string[]): Promise<PublicationSettings> {
  return nativeFetch<PublicationSettings>('/settings/publication', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ domains }),
  })
}

export async function listGrantsApi(params: {
  athlete_mapped_pk?: string
  grantee_mapped_pk?: string
  include_inactive?: boolean
} = {}): Promise<GrantListResult> {
  const query = new URLSearchParams()
  if (params.athlete_mapped_pk) query.set('athlete_mapped_pk', params.athlete_mapped_pk)
  if (params.grantee_mapped_pk) query.set('grantee_mapped_pk', params.grantee_mapped_pk)
  if (params.include_inactive) query.set('include_inactive', 'true')
  const qs = query.toString()
  return nativeFetch<GrantListResult>(`/grants${qs ? `?${qs}` : ''}`)
}

export async function listUserCompetitions(): Promise<UserCompetition[]> {
  return nativeFetch<UserCompetition[]>('/competitions')
}

export async function submitAthleteBasics(input: AthleteBasicsInput): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/onboarding/athlete-basics', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function submitOnboardingProfile(input: OnboardingProfileInput): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/onboarding/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function setRole(roles: Role[], activeRole: Role): Promise<UserSettings> {
  return nativeFetch<UserSettings>('/onboarding/role', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roles, active_role: activeRole }),
  })
}

export async function fetchFederations(): Promise<MasterFederation[]> {
  return nativeFetch<MasterFederation[]>('/federations')
}

export interface AthleteContextCompetitionEntry {
  sk: string
  name?: string
  competition_name?: string
  date?: string
  start_date?: string
  units?: 'kg' | 'lb'
  notes?: string
  post_meet_report?: { attempts: CompetitionAttempt[] }
  results?: LiftResults
}

export interface AthleteContextNote {
  date?: string
  notes?: string
  block?: string
}

export interface AthleteContext {
  profile: {
    athlete_pk: string
    nickname: string
    display_name: string
    federations?: string[]
  }
  block: { id: string; name: string } | null
  phase: { name?: string } | string | null
  estimated_maxes: Record<string, number | string>
  competitions: AthleteContextCompetitionEntry[]
  notes: AthleteContextNote[]
}

export async function fetchAthleteContext(): Promise<AthleteContext> {
  return nativeFetch<AthleteContext>('/profiles/athlete/context')
}
