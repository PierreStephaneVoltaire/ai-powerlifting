import type { LiftProfile, MasterFederation, VideoLibraryItem } from '@powerlifting/types'
import { apiRequest } from '@/api/http'

export interface PublicProfileSummary {
  squat_kg: number | null
  bench_kg: number | null
  deadlift_kg: number | null
  total_kg: number | null
  bodyweight_kg: number | null
  dots: number | null
}

export interface PublicProfile {
  person_pk?: string
  athlete_pk: string
  nickname: string
  display_name: string
  avatar_url: string | null
  bio: string
  profile_visibility: 'private' | 'public'
  public_training_summary_enabled: boolean
  is_self: boolean
  tags: string[]
  federations?: string[]
  roles?: string[]
  federation?: string | null
  weight_class_kg?: number | null
  practicing_for?: string | null
  sex?: 'male' | 'female' | null
  summary?: PublicProfileSummary
  lift_videos?: VideoLibraryItem[]
  lift_profiles?: LiftProfile[]
  sessions_public?: boolean
}

export interface TagCatalogEntry {
  tag: string
  status: string
}

export interface ProfileSearchInput {
  query?: string
  tags?: string[]
  federations?: string[]
  tag_mode?: 'and' | 'or'
  role?: 'athlete' | 'coach'
  cursor?: string
}

export interface ProfileSearchPage {
  profiles: PublicProfile[]
  next_cursor: string | null
}

export async function searchProfilePage(
  input: ProfileSearchInput = {},
  signal?: AbortSignal,
): Promise<ProfileSearchPage> {
  const params = new URLSearchParams({ q: input.query || '', tag_mode: input.tag_mode || 'and' })
  for (const tag of input.tags || []) params.append('tag', tag)
  for (const federation of input.federations || []) params.append('federation', federation)
  if (input.role) params.set('role', input.role)
  if (input.cursor) params.set('cursor', input.cursor)
  return apiRequest<ProfileSearchPage>('/api/profiles/search', { query: params, signal })
}

export async function fetchProfile(nickname: string, signal?: AbortSignal): Promise<PublicProfile> {
  return apiRequest<PublicProfile>(`/api/profiles/${encodeURIComponent(nickname)}`, { signal })
}

export async function fetchTagCatalog(signal?: AbortSignal): Promise<TagCatalogEntry[]> {
  return apiRequest<TagCatalogEntry[]>('/api/profiles/tags', { signal })
}

export async function fetchFederations(signal?: AbortSignal): Promise<MasterFederation[]> {
  return apiRequest<MasterFederation[]>('/api/federations', { signal })
}