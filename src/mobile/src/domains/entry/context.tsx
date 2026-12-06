import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AccessContext, OnboardingStatus, Role } from '@powerlifting/types'
import { useSession } from '@/domains/auth'
import {
  fetchMe,
  fetchRelationships,
  rosterFromRelationships,
  setActiveRole,
  type MeResponse,
  type RosterAthlete,
} from './api'
import {
  clearSelectedAthlete,
  loadSelectedAthlete,
  persistSelectedAthlete,
  setSelectedAthlete,
} from './selection'

export type EntryStatus = 'loading' | 'needs-onboarding' | 'ready' | 'error'

export interface EntryState {
  status: EntryStatus
  personPk: string | null
  ownAthletePk: string | null
  access: AccessContext | null
  onboarding: OnboardingStatus | null
  roles: Role[]
  activeRole: Role | null
  readOnly: boolean
  selectedAthlete: string | null
  viewingOther: boolean
  roster: RosterAthlete[]
  rosterLoading: boolean
  refresh: () => Promise<void>
  selectAthlete: (athletePk: string | null) => Promise<void>
  changeRole: (role: Role) => Promise<void>
}

const EntryContext = createContext<EntryState | null>(null)

function emptyAccess(personPk: string | null): AccessContext | null {
  if (!personPk) return null
  return {
    person_pk: personPk,
    athlete_pk: personPk,
    own_athlete_pk: personPk,
    settings_pk: personPk,
    is_self: true,
    permissions: [],
    granted_permissions: [],
    competition_scope: { read: null, write: null },
  }
}

export function EntryProvider({ children }: { children: ReactNode }) {
  const { status: sessionStatus } = useSession()
  const [status, setStatus] = useState<EntryStatus>('loading')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [roster, setRoster] = useState<RosterAthlete[]>([])
  const [rosterLoading, setRosterLoading] = useState(false)
  const [selectedAthlete, setSelected] = useState<string | null>(null)
  const sequence = useRef(0)

  const signedIn = sessionStatus === 'signed-in'

  const applyMe = useCallback(async (data: MeResponse, ticket: number) => {
    if (ticket !== sequence.current) return
    setMe(data)
    const personPk = data.person_pk
    const onboarding = data.onboarding
    if (onboarding && !onboarding.is_onboarded) {
      await clearSelectedAthlete()
      setSelected(null)
      setStatus('needs-onboarding')
      return
    }
    let stored = await loadSelectedAthlete(personPk)
    if (stored && stored !== data.own_athlete_pk && data.mapped_pk !== stored) {
      const verified = await fetchMe(undefined, stored)
      if (ticket !== sequence.current) return
      if (verified.access?.permissions.includes('profile:read')) {
        setMe(verified)
      } else {
        await clearSelectedAthlete()
        if (ticket !== sequence.current) return
        setSelectedAthlete(null)
        stored = null
      }
    }
    const athlete = stored && stored !== data.own_athlete_pk ? stored : null
    setSelectedAthlete(athlete)
    setSelected(athlete)
    setStatus('ready')
  }, [])

  const loadRoster = useCallback(async (personPk: string | null, activeRole: Role | null) => {
    if (!personPk) {
      setRoster([])
      return
    }
    setRosterLoading(true)
    try {
      const relationships = await fetchRelationships()
      setRoster(rosterFromRelationships(relationships, personPk ?? '', activeRole))
    } catch {
      setRoster([])
    } finally {
      setRosterLoading(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    const ticket = ++sequence.current
    if (!signedIn) {
      await clearSelectedAthlete()
      if (ticket !== sequence.current) return
      queueMicrotask(() => {
        if (ticket !== sequence.current) return
        setStatus('loading')
        setMe(null)
        setSelected(null)
        setRoster([])
      })
      return
    }
    try {
      const data = await fetchMe()
      if (ticket !== sequence.current) return
      await applyMe(data, ticket)
      if (ticket === sequence.current) {
        void loadRoster(data.person_pk, data.user?.active_role ?? null)
      }
    } catch {
      if (ticket === sequence.current) setStatus('error')
    }
  }, [signedIn, applyMe, loadRoster])

  useEffect(() => {
    let active = true
    ;(async () => {
      if (!active) return
      await refresh()
    })()
    return () => { active = false }
  }, [refresh])

  const selectAthlete = useCallback(async (athletePk: string | null) => {
    const personPk = me?.person_pk ?? null
    const ticket = ++sequence.current
    if (athletePk === null) {
      await persistSelectedAthlete(personPk, null)
      setSelectedAthlete(null)
      setSelected(null)
      const data = await fetchMe()
      await applyMe(data, ticket)
      return
    }
    const data = await fetchMe(undefined, athletePk)
    if (ticket !== sequence.current) return
    if (!data.access?.permissions.includes('profile:read')) {
      throw new Error('You no longer have access to this Athlete')
    }
    await persistSelectedAthlete(personPk, athletePk)
    await applyMe(data, ticket)
  }, [me, applyMe])

  const changeRole = useCallback(async (role: Role) => {
    await setActiveRole(role)
    await refresh()
  }, [refresh])

  const value = useMemo<EntryState>(() => {
    const personPk = me?.person_pk ?? null
    const ownAthletePk = me?.own_athlete_pk ?? null
    const access = me?.access ?? emptyAccess(personPk)
    const onboarding = me?.onboarding ?? null
    const roles = me?.user?.roles ?? []
    const activeRole = me?.user?.active_role ?? null
    const viewingOther = Boolean(selectedAthlete && selectedAthlete !== ownAthletePk)
    return {
      status,
      personPk,
      ownAthletePk,
      access,
      onboarding,
      roles,
      activeRole,
      readOnly: Boolean(me?.readOnly) || (viewingOther && !access?.permissions.includes('sessions:write')),
      selectedAthlete,
      viewingOther,
      roster,
      rosterLoading,
      refresh,
      selectAthlete,
      changeRole,
    }
  }, [status, me, selectedAthlete, roster, rosterLoading, refresh, selectAthlete, changeRole])

  return <EntryContext.Provider value={value}>{children}</EntryContext.Provider>
}

export function useEntry(): EntryState {
  const context = useContext(EntryContext)
  if (!context) throw new Error('useEntry must be used within EntryProvider')
  return context
}