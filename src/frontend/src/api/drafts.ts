import { requestAthlete, requestPartition, requestPerson } from './context'
import {
  createIndexedDbOfflineStore,
  type Draft,
  type MutationStatus,
  type OfflineStore,
  type PendingMutation,
} from './offlineStore'

export type { Draft, MutationStatus, OfflineStore, PendingMutation }

export const DEFAULT_MUTATION_LEASE_MS = 45_000

export function sessionDraftKey(sessionId: string): string {
  return `session:current:${sessionId}`
}

function sameDraftValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(ordered(left)) === JSON.stringify(ordered(right))
}

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, ordered(item)]),
    )
  }
  return value
}

export function mutationFingerprint(method: string, url: string, data: unknown): string {
  return JSON.stringify([method.toUpperCase(), url, ordered(data)])
}

export function isNonRetryableMutationStatus(status: number | undefined): boolean {
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 401 && status !== 403 && status !== 408 && status !== 429
}

export function isQueueableMutation(method: string, url: string, data: unknown): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase()) || typeof data !== 'object' || data === null || Array.isArray(data)) return false
  const body = data as Record<string, unknown>
  const hasSessionId = typeof body.session_id === 'string' && body.session_id.trim().length > 0
  if (/^\/sessions\//.test(url) && !(method.toUpperCase() === 'POST' && /^\/sessions\/[^/]+$/.test(url)) && !hasSessionId) return false
  if (/^\/programs\/[^/]+\/designer\//.test(url) && !hasSessionId) return false
  return /^\/competitions\/[^/]+(?:\/complete)?$/.test(url) || /^\/sessions\//.test(url) || /^\/programs\/[^/]+\/(meta|body-weight|phases|lift-profiles|archive|unarchive|blocks\/transition|designer\/)/.test(url) || /^\/(maxes|supplements|diet-notes|block-notes)\//.test(url) || /^\/attempts\//.test(url)
}

export interface MutationInput {
  method: string
  url: string
  data: unknown
}

export interface MutationSender {
  (record: PendingMutation): Promise<{ status: number; data?: unknown }>
}

export interface AcquireMutationOptions {
  claim?: boolean
}

export interface AcquireMutationResult {
  mutation: PendingMutation
  leaseToken?: string
}

export interface OfflineQueueOptions {
  store?: OfflineStore
  now?: () => number
  leaseMs?: number
  isOnline?: () => boolean
  dispatch?: (eventName: string) => void
  identity?: () => { person: string; athlete: string; partition: string }
}

function defaultDispatch(eventName: string): void {
  if (typeof window !== 'undefined' && typeof Event !== 'undefined') {
    window.dispatchEvent(new Event(eventName))
  }
}

function defaultIsOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return true
  return navigator.onLine
}

function isLeaseActive(record: PendingMutation, nowMs: number): boolean {
  if (!record.lease_until) return false
  const expiresAt = Date.parse(record.lease_until)
  return Number.isFinite(expiresAt) && expiresAt > nowMs
}

export function createOfflineQueue(options: OfflineQueueOptions = {}) {
  const store = options.store ?? createIndexedDbOfflineStore()
  const now = options.now ?? (() => Date.now())
  const leaseMs = options.leaseMs ?? DEFAULT_MUTATION_LEASE_MS
  const isOnline = options.isOnline ?? defaultIsOnline
  const dispatch = options.dispatch ?? defaultDispatch
  const identity = options.identity ?? (() => ({
    person: requestPerson(),
    athlete: requestAthlete(),
    partition: requestPartition(),
  }))

  let synchronizing = false

  async function saveDraft<T>(record: string, value: T, partition = identity().partition): Promise<Draft<T>> {
    const draft = { id: `${partition}\0${record}`, partition, value, updated_at: new Date(now()).toISOString() } satisfies Draft<T>
    await store.putDraft(draft)
    return draft
  }

  async function readDraft<T>(record: string, partition = identity().partition): Promise<Draft<T> | undefined> {
    return store.getDraft<T>(`${partition}\0${record}`)
  }

  async function removeDraft(record: string, partition = identity().partition): Promise<void> {
    await store.deleteDraft(`${partition}\0${record}`)
  }

  async function removeDraftIfMatch<T>(record: string, expected: Draft<T>, partition = identity().partition): Promise<boolean> {
    return store.deleteDraftIfMatch<T>(
      `${partition}\0${record}`,
      (current) => current.updated_at === expected.updated_at && sameDraftValue(current.value, expected.value),
    )
  }

  async function removeDraftIfValue<T>(record: string, value: T, partition = identity().partition): Promise<boolean> {
    const current = await readDraft<T>(record, partition)
    return current ? removeDraftIfMatch(record, { ...current, value }, partition) : false
  }

  async function acquireMutation(
    input: MutationInput,
    partition = identity().partition,
    acquireOptions: AcquireMutationOptions = {},
  ): Promise<AcquireMutationResult> {
    const [person_pk, athlete_pk] = JSON.parse(partition) as [string, string]
    const fingerprint = mutationFingerprint(input.method, input.url, input.data)
    const token = acquireOptions.claim ? globalThis.crypto.randomUUID() : undefined
    const nowMs = now()
    const nowIso = new Date(nowMs).toISOString()
    const leaseUntil = token ? new Date(nowMs + leaseMs).toISOString() : undefined

    const outcome = await store.mutatePartition(partition, (records) => {
      const existing = records.find((record) => record.fingerprint === fingerprint)
      if (existing) {
        if (token && existing.status !== 'blocked' && !isLeaseActive(existing, nowMs)) {
          const updated: PendingMutation = {
            ...existing,
            status: 'pending',
            error: undefined,
            updated_at: nowIso,
            lease_token: token,
            lease_until: leaseUntil,
          }
          return { put: [updated], result: { mutation: updated, leaseToken: token, changed: true } }
        }
        return { result: { mutation: existing, leaseToken: undefined, changed: false } }
      }
      const record: PendingMutation = {
        id: `${partition}\0${globalThis.crypto.randomUUID()}`,
        partition,
        person_pk,
        athlete_pk,
        method: input.method.toUpperCase(),
        url: input.url,
        data: input.data,
        fingerprint,
        created_at: nowIso,
        updated_at: nowIso,
        status: 'pending',
        ...(token ? { lease_token: token, lease_until: leaseUntil } : {}),
      }
      return { put: [record], result: { mutation: record, leaseToken: token, changed: true } }
    })

    if (outcome.changed) dispatch('powerlifting-queue-changed')
    return { mutation: outcome.mutation, leaseToken: outcome.leaseToken }
  }

  async function prepareMutation(
    input: MutationInput,
    partition = identity().partition,
    acquireOptions: AcquireMutationOptions = {},
  ): Promise<PendingMutation> {
    const { mutation } = await acquireMutation(input, partition, acquireOptions)
    return mutation
  }

  async function claimMutation(id: string): Promise<PendingMutation | undefined> {
    const token = globalThis.crypto.randomUUID()
    const nowMs = now()
    const nowIso = new Date(nowMs).toISOString()
    const leaseUntil = new Date(nowMs + leaseMs).toISOString()

    return store.updateMutation(id, (current) => {
      if (!current || current.status === 'blocked' || isLeaseActive(current, nowMs)) {
        return { result: undefined }
      }
      const next: PendingMutation = {
        ...current,
        lease_token: token,
        lease_until: leaseUntil,
        updated_at: nowIso,
      }
      return { next, result: next }
    })
  }

  async function releaseMutationLease(id: string, leaseToken?: string): Promise<void> {
    const nowIso = new Date(now()).toISOString()
    await store.updateMutation(id, (current) => {
      if (!current) return { result: false }
      if (leaseToken && current.lease_token && current.lease_token !== leaseToken) {
        return { result: false }
      }
      const next: PendingMutation = {
        ...current,
        lease_token: undefined,
        lease_until: undefined,
        updated_at: nowIso,
      }
      return { next, result: true }
    })
  }

  async function removeMutation(id: string): Promise<void> {
    await store.deleteMutation(id)
    dispatch('powerlifting-queue-changed')
  }

  async function resumeMutations(partition = identity().partition): Promise<void> {
    const nowMs = now()
    const nowIso = new Date(nowMs).toISOString()
    const changed = await store.mutatePartition(partition, (records) => {
      const updates: PendingMutation[] = []
      for (const record of records) {
        if ((record.status === 'blocked' || record.status === 'failed') && !isLeaseActive(record, nowMs)) {
          updates.push({
            ...record,
            status: 'pending',
            error: undefined,
            lease_token: undefined,
            lease_until: undefined,
            updated_at: nowIso,
          })
        }
      }
      return { put: updates, result: updates.length > 0 }
    })
    if (changed) dispatch('powerlifting-queue-changed')
  }

  async function markMutationFailure(id: string, error: string, leaseToken?: string): Promise<void> {
    const nowIso = new Date(now()).toISOString()
    const changed = await store.updateMutation(id, (current) => {
      if (!current) return { result: false }
      if (leaseToken && current.lease_token && current.lease_token !== leaseToken) {
        return { result: false }
      }
      return {
        next: {
          ...current,
          status: 'failed',
          error,
          lease_token: undefined,
          lease_until: undefined,
          updated_at: nowIso,
        },
        result: true,
      }
    })
    if (changed) dispatch('powerlifting-queue-changed')
  }

  async function markMutationBlocked(id: string, leaseToken?: string): Promise<void> {
    const nowIso = new Date(now()).toISOString()
    const changed = await store.updateMutation(id, (current) => {
      if (!current) return { result: false }
      if (leaseToken && current.lease_token && current.lease_token !== leaseToken) {
        return { result: false }
      }
      return {
        next: {
          ...current,
          status: 'blocked',
          error: 'Access must be reauthorized before this change can sync',
          lease_token: undefined,
          lease_until: undefined,
          updated_at: nowIso,
        },
        result: true,
      }
    })
    if (changed) dispatch('powerlifting-queue-changed')
  }

  async function synchronizePendingMutations(send: MutationSender, partition = identity().partition): Promise<void> {
    if (synchronizing || !isOnline()) return
    synchronizing = true
    try {
      const nowMs = now()
      const candidates = (await store.listMutations(partition))
        .filter((item) => (item.status === 'pending' || item.status === 'failed') && !isLeaseActive(item, nowMs))
        .sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id))

      for (const candidate of candidates) {
        const currentIdentity = identity()
        if (candidate.person_pk !== currentIdentity.person || candidate.athlete_pk !== currentIdentity.athlete) continue

        const claimed = await claimMutation(candidate.id)
        if (!claimed) continue

        let settled = false
        try {
          const response = await send(claimed)
          if (response.status >= 200 && response.status < 300) {
            await removeMutation(claimed.id)
            settled = true
            const sessionMatch = /^\/sessions\/([^/]+)\//.exec(claimed.url)
            const sessionData = claimed.data && typeof claimed.data === 'object' ? claimed.data as Record<string, unknown> : undefined
            const sessionId = typeof sessionData?.id === 'string' ? sessionData.id : typeof sessionData?.session_id === 'string' ? sessionData.session_id : ''
            if (sessionMatch && sessionData && sessionId) {
              const sameSession = (item: PendingMutation) => {
                const itemMatch = /^\/sessions\/([^/]+)\//.exec(item.url)
                const itemData = item.data && typeof item.data === 'object' ? item.data as Record<string, unknown> : undefined
                return itemMatch?.[1] === sessionMatch[1] && (itemData?.id ?? itemData?.session_id) === sessionId
              }
              if (!(await store.listMutations(claimed.partition)).some(sameSession)) {
                const { session_id: _session_id, ...session } = sessionData
                await removeDraftIfValue(`session:${sessionMatch[1]}:${sessionId}`, session, claimed.partition)
              }
            }
          } else if (isNonRetryableMutationStatus(response.status)) {
            await removeMutation(claimed.id)
            settled = true
          }
        } catch (cause: any) {
          const status = cause?.response?.status
          if (isNonRetryableMutationStatus(status)) {
            await removeMutation(claimed.id)
            settled = true
            continue
          }
          if (status === 401 || status === 403) {
            await markMutationBlocked(claimed.id, claimed.lease_token)
            settled = true
            dispatch('powerlifting-access-changed')
            break
          }
          await markMutationFailure(claimed.id, cause instanceof Error ? cause.message : 'Could not synchronize this change', claimed.lease_token)
          settled = true
          break
        } finally {
          if (!settled) {
            await releaseMutationLease(claimed.id, claimed.lease_token).catch(() => {})
          }
        }
      }
    } finally {
      synchronizing = false
    }
  }

  return {
    saveDraft,
    readDraft,
    removeDraft,
    removeDraftIfMatch,
    acquireMutation,
    prepareMutation,
    claimMutation,
    releaseMutationLease,
    removeMutation,
    resumeMutations,
    markMutationFailure,
    markMutationBlocked,
    synchronizePendingMutations,
    listMutations: (partition = identity().partition) => store.listMutations(partition),
  }
}

let defaultQueue = createOfflineQueue()

export function configureDefaultOfflineQueue(options: OfflineQueueOptions = {}): void {
  defaultQueue = createOfflineQueue(options)
}

export function saveDraft<T>(record: string, value: T, partition = requestPartition()): Promise<Draft<T>> {
  return defaultQueue.saveDraft(record, value, partition)
}

export function readDraft<T>(record: string, partition = requestPartition()): Promise<Draft<T> | undefined> {
  return defaultQueue.readDraft(record, partition)
}

export function removeDraft(record: string, partition = requestPartition()): Promise<void> {
  return defaultQueue.removeDraft(record, partition)
}

export function removeDraftIfMatch<T>(record: string, expected: Draft<T>, partition = requestPartition()): Promise<boolean> {
  return defaultQueue.removeDraftIfMatch(record, expected, partition)
}

export function acquireMutation(
  input: MutationInput,
  partition = requestPartition(),
  options: AcquireMutationOptions = {},
): Promise<AcquireMutationResult> {
  return defaultQueue.acquireMutation(input, partition, options)
}

export function prepareMutation(
  input: MutationInput,
  partition = requestPartition(),
  options: AcquireMutationOptions = {},
): Promise<PendingMutation> {
  return defaultQueue.prepareMutation(input, partition, options)
}

export function releaseMutationLease(id: string, leaseToken?: string): Promise<void> {
  return defaultQueue.releaseMutationLease(id, leaseToken)
}

export function removeMutation(id: string): Promise<void> {
  return defaultQueue.removeMutation(id)
}

export function resumeMutations(partition = requestPartition()): Promise<void> {
  return defaultQueue.resumeMutations(partition)
}

export function markMutationFailure(id: string, error: string, leaseToken?: string): Promise<void> {
  return defaultQueue.markMutationFailure(id, error, leaseToken)
}

export function markMutationBlocked(id: string, leaseToken?: string): Promise<void> {
  return defaultQueue.markMutationBlocked(id, leaseToken)
}

export function synchronizePendingMutations(send: MutationSender, partition = requestPartition()): Promise<void> {
  return defaultQueue.synchronizePendingMutations(send, partition)
}
