import type { PublicProfile } from '@/domains/profiles/profiles'

export type RoleFilter = 'athlete' | 'coach' | null
export type TagModeFilter = 'and' | 'or'

export interface ProfileSearchFilters {
  query: string
  role: RoleFilter
  tags: string[]
  tagMode: TagModeFilter
  federations: string[]
}

export interface ProfileSearchSnapshot extends ProfileSearchFilters {
  profiles: PublicProfile[]
  nextCursor: string | null
  scrollOffset: number
}

export const DEFAULT_SEARCH_FILTERS: ProfileSearchFilters = {
  query: '',
  role: null,
  tags: [],
  tagMode: 'and',
  federations: [],
}

export function filtersFromSnapshot(snapshot: ProfileSearchSnapshot): ProfileSearchFilters {
  return {
    query: snapshot.query,
    role: snapshot.role,
    tags: snapshot.tags,
    tagMode: snapshot.tagMode,
    federations: snapshot.federations,
  }
}

let snapshot: ProfileSearchSnapshot | null = null

export function readProfileSearchSnapshot(): ProfileSearchSnapshot | null {
  return snapshot
}

export function writeProfileSearchSnapshot(next: ProfileSearchSnapshot): void {
  snapshot = next
}