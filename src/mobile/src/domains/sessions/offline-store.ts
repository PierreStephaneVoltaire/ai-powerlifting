import * as Crypto from 'expo-crypto'
import * as SQLite from 'expo-sqlite'
import { ApiError } from '@/api/http'

export const DEFAULT_MUTATION_LEASE_MS = 45_000

export type MutationStatus = 'pending' | 'failed' | 'blocked'

export interface Draft<T = unknown> {
  id: string
  partition: string
  value: T
  updated_at: number
}

export interface PendingMutation {
  id: string
  partition: string
  person_pk: string
  athlete_pk: string
  method: string
  url: string
  data: unknown
  fingerprint: string
  created_at: number
  updated_at: number
  status: MutationStatus
  error: string | null
  lease_token: string | null
  lease_until: number | null
}

export interface MutationInput {
  method: string
  url: string
  data: unknown
}

export interface MutationSender {
  (record: PendingMutation): Promise<{ status: number; data?: unknown }>
}

export interface AcquireMutationResult {
  mutation: PendingMutation
  leaseToken: string | null
}

interface MutationRow {
  id: string
  partition: string
  person_pk: string
  athlete_pk: string
  method: string
  url: string
  data: string
  fingerprint: string
  created_at: number
  updated_at: number
  status: MutationStatus
  error: string | null
  lease_token: string | null
  lease_until: number | null
}

const DATABASE_NAME = 'nolift-offline'

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null
let writeChain: Promise<unknown> = Promise.resolve()
let synchronizing = false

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
  const verb = method.toUpperCase()
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(verb) || typeof data !== 'object' || data === null || Array.isArray(data)) return false
  const body = data as Record<string, unknown>
  const hasSessionId = typeof body.session_id === 'string' && body.session_id.trim().length > 0
  if (/^\/sessions\//.test(url) && !(verb === 'POST' && /^\/sessions\/[^/]+$/.test(url)) && !hasSessionId) return false
  if (/^\/programs\/[^/]+\/designer\//.test(url) && !hasSessionId) return false
  return /^\/competitions\/[^/]+(?:\/complete)?$/.test(url) || /^\/sessions\//.test(url) || /^\/programs\/[^/]+\/(meta|body-weight|phases|lift-profiles|archive|unarchive|blocks\/transition|designer\/)/.test(url) || /^\/(maxes|supplements|diet-notes|block-notes)\//.test(url) || /^\/attempts\//.test(url)
}

export function partitionKey(person: string, athlete: string): string {
  return JSON.stringify([person, athlete])
}

export function sessionDraftKey(sessionId: string): string {
  return `session:current:${sessionId}`
}

function database(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync(DATABASE_NAME).then(async (db) => {
      await db.execAsync(
        `CREATE TABLE IF NOT EXISTS drafts (
          id TEXT PRIMARY KEY,
          partition TEXT,
          value TEXT,
          updated_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS pending_mutations (
          id TEXT PRIMARY KEY,
          partition TEXT,
          person_pk TEXT,
          athlete_pk TEXT,
          method TEXT,
          url TEXT,
          data TEXT,
          fingerprint TEXT,
          created_at INTEGER,
          updated_at INTEGER,
          status TEXT CHECK(status IN ('pending','failed','blocked')),
          error TEXT,
          lease_token TEXT,
          lease_until INTEGER
        );
        CREATE INDEX IF NOT EXISTS mutations_partition ON pending_mutations(partition);`,
      )
      return db
    })
  }
  return databasePromise
}

function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task)
  writeChain = run.then(() => undefined, () => undefined)
  return run
}

function rowToMutation(row: MutationRow): PendingMutation {
  return {
    id: row.id,
    partition: row.partition,
    person_pk: row.person_pk,
    athlete_pk: row.athlete_pk,
    method: row.method,
    url: row.url,
    data: JSON.parse(row.data) as unknown,
    fingerprint: row.fingerprint,
    created_at: row.created_at,
    updated_at: row.updated_at,
    status: row.status,
    error: row.error,
    lease_token: row.lease_token,
    lease_until: row.lease_until,
  }
}

function isLeaseActive(mutation: PendingMutation, nowMs: number): boolean {
  return typeof mutation.lease_until === 'number' && mutation.lease_until > nowMs
}

export async function saveDraft<T>(record: string, value: T, partition: string): Promise<Draft<T>> {
  const draft: Draft<T> = { id: `${partition}\u0000${record}`, partition, value, updated_at: Date.now() }
  await serialized(async () => {
    const db = await database()
    await db.runAsync(
      'INSERT OR REPLACE INTO drafts (id, partition, value, updated_at) VALUES (?, ?, ?, ?)',
      draft.id,
      draft.partition,
      JSON.stringify(draft.value),
      draft.updated_at,
    )
  })
  return draft
}

export async function readDraft<T>(record: string, partition: string): Promise<Draft<T> | undefined> {
  return serialized(async () => {
    const db = await database()
    const row = await db.getFirstAsync<{ value: string; updated_at: number }>(
      'SELECT value, updated_at FROM drafts WHERE id = ?',
      `${partition}\u0000${record}`,
    )
    if (!row) return undefined
    return { id: `${partition}\u0000${record}`, partition, value: JSON.parse(row.value) as T, updated_at: row.updated_at }
  })
}

export async function removeDraft(record: string, partition: string): Promise<void> {
  await serialized(async () => {
    const db = await database()
    await db.runAsync('DELETE FROM drafts WHERE id = ?', `${partition}\u0000${record}`)
  })
}

export async function removeDraftIfValue<T>(record: string, value: T, partition: string): Promise<boolean> {
  const current = await readDraft<T>(record, partition)
  if (!current) return false
  if (JSON.stringify(ordered(current.value)) !== JSON.stringify(ordered(value))) return false
  await removeDraft(record, partition)
  return true
}

export async function acquireMutation(input: MutationInput, partition: string): Promise<AcquireMutationResult> {
  const [person, athlete] = JSON.parse(partition) as [string, string]
  const fingerprint = mutationFingerprint(input.method, input.url, input.data)
  return serialized(async () => {
    const db = await database()
    const nowMs = Date.now()
    const existing = await db.getFirstAsync<MutationRow>(
      'SELECT * FROM pending_mutations WHERE partition = ? AND fingerprint = ?',
      partition,
      fingerprint,
    )
    if (existing) {
      if (!isLeaseActive(rowToMutation(existing), nowMs) && existing.status !== 'blocked') {
        const token = Crypto.randomUUID()
        const leaseUntil = nowMs + DEFAULT_MUTATION_LEASE_MS
        await db.runAsync(
          "UPDATE pending_mutations SET status = 'pending', error = NULL, updated_at = ?, lease_token = ?, lease_until = ? WHERE id = ?",
          nowMs,
          token,
          leaseUntil,
          existing.id,
        )
        return {
          mutation: { ...rowToMutation(existing), status: 'pending' as const, error: null, updated_at: nowMs, lease_token: token, lease_until: leaseUntil },
          leaseToken: token,
        }
      }
      return { mutation: rowToMutation(existing), leaseToken: null }
    }
    const record: PendingMutation = {
      id: `${partition}\u0000${Crypto.randomUUID()}`,
      partition,
      person_pk: person,
      athlete_pk: athlete,
      method: input.method.toUpperCase(),
      url: input.url,
      data: input.data,
      fingerprint,
      created_at: nowMs,
      updated_at: nowMs,
      status: 'pending',
      error: null,
      lease_token: null,
      lease_until: null,
    }
    await db.runAsync(
      'INSERT INTO pending_mutations (id, partition, person_pk, athlete_pk, method, url, data, fingerprint, created_at, updated_at, status, error, lease_token, lease_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      record.id,
      record.partition,
      record.person_pk,
      record.athlete_pk,
      record.method,
      record.url,
      JSON.stringify(record.data),
      record.fingerprint,
      record.created_at,
      record.updated_at,
      record.status,
      record.error,
      record.lease_token,
      record.lease_until,
    )
    return { mutation: record, leaseToken: null }
  })
}

export async function claimMutation(id: string): Promise<PendingMutation | undefined> {
  return serialized(async () => {
    const db = await database()
    const row = await db.getFirstAsync<MutationRow>('SELECT * FROM pending_mutations WHERE id = ?', id)
    if (!row || row.status === 'blocked' || isLeaseActive(rowToMutation(row), Date.now())) return undefined
    const token = Crypto.randomUUID()
    const nowMs = Date.now()
    const leaseUntil = nowMs + DEFAULT_MUTATION_LEASE_MS
    await db.runAsync(
      'UPDATE pending_mutations SET lease_token = ?, lease_until = ?, updated_at = ? WHERE id = ?',
      token,
      leaseUntil,
      nowMs,
      id,
    )
    return { ...rowToMutation(row), lease_token: token, lease_until: leaseUntil, updated_at: nowMs }
  })
}

export async function releaseMutationLease(id: string, leaseToken?: string | null): Promise<void> {
  await serialized(async () => {
    const db = await database()
    const row = await db.getFirstAsync<{ lease_token: string | null }>('SELECT lease_token FROM pending_mutations WHERE id = ?', id)
    if (!row) return
    if (leaseToken && row.lease_token && row.lease_token !== leaseToken) return
    await db.runAsync(
      'UPDATE pending_mutations SET lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?',
      Date.now(),
      id,
    )
  })
}

export async function removeMutation(id: string): Promise<void> {
  await serialized(async () => {
    const db = await database()
    await db.runAsync('DELETE FROM pending_mutations WHERE id = ?', id)
  })
}

export async function markMutationFailure(id: string, error: string, leaseToken?: string | null): Promise<void> {
  await serialized(async () => {
    const db = await database()
    const row = await db.getFirstAsync<{ lease_token: string | null }>('SELECT lease_token FROM pending_mutations WHERE id = ?', id)
    if (!row) return
    if (leaseToken && row.lease_token && row.lease_token !== leaseToken) return
    await db.runAsync(
      "UPDATE pending_mutations SET status = 'failed', error = ?, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
      error,
      Date.now(),
      id,
    )
  })
}

export async function markMutationBlocked(id: string, leaseToken?: string | null): Promise<void> {
  await serialized(async () => {
    const db = await database()
    const row = await db.getFirstAsync<{ lease_token: string | null }>('SELECT lease_token FROM pending_mutations WHERE id = ?', id)
    if (!row) return
    if (leaseToken && row.lease_token && row.lease_token !== leaseToken) return
    await db.runAsync(
      "UPDATE pending_mutations SET status = 'blocked', error = ?, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
      'Access must be reauthorized before this change can sync',
      Date.now(),
      id,
    )
  })
}

export async function listMutations(partition: string): Promise<PendingMutation[]> {
  return serialized(async () => {
    const db = await database()
    const rows = await db.getAllAsync<MutationRow>('SELECT * FROM pending_mutations WHERE partition = ?', partition)
    return rows.map(rowToMutation)
  })
}

export async function resumeMutations(partition: string): Promise<void> {
  await serialized(async () => {
    const db = await database()
    const nowMs = Date.now()
    await db.runAsync(
      "UPDATE pending_mutations SET status = 'pending', error = NULL, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE partition = ? AND status IN ('pending','failed')",
      nowMs,
      partition,
    )
  })
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : 'Could not synchronize this change'
}

async function syncOnce(send: MutationSender, partition: string, identity: () => { person: string; athlete: string }): Promise<void> {
  const candidates = (await listMutations(partition))
    .filter((item) => (item.status === 'pending' || item.status === 'failed') && !isLeaseActive(item, Date.now()))
    .sort((left, right) => left.created_at - right.created_at || left.id.localeCompare(right.id))
  for (const candidate of candidates) {
    const current = identity()
    if (candidate.person_pk !== current.person || candidate.athlete_pk !== current.athlete) continue
    const claimed = await claimMutation(candidate.id)
    if (!claimed) continue
    let settled = false
    try {
      const response = await send(claimed)
      if (response.status >= 200 && response.status < 300) {
        await removeMutation(claimed.id)
        settled = true
      } else if (isNonRetryableMutationStatus(response.status)) {
        await removeMutation(claimed.id)
        settled = true
      }
    } catch (cause: unknown) {
      const status = cause instanceof ApiError ? cause.status : undefined
      if (isNonRetryableMutationStatus(status)) {
        await removeMutation(claimed.id)
        settled = true
      } else if (status === 401 || status === 403) {
        await markMutationBlocked(claimed.id, claimed.lease_token)
        settled = true
        break
      } else {
        await markMutationFailure(claimed.id, errorMessage(cause), claimed.lease_token)
        settled = true
        break
      }
    } finally {
      if (!settled) await releaseMutationLease(claimed.id, claimed.lease_token)
    }
  }
}

export async function synchronizePendingMutations(
  send: MutationSender,
  partition: string,
  identity: () => { person: string; athlete: string },
): Promise<void> {
  if (synchronizing) return
  synchronizing = true
  try {
    await syncOnce(send, partition, identity)
  } finally {
    synchronizing = false
  }
}
