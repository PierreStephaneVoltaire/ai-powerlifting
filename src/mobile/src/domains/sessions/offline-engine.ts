export const DEFAULT_MUTATION_LEASE_MS = 45_000

export type MutationStatus = 'pending' | 'failed' | 'blocked'

export type OfflineBindValue = string | number | null

export interface OfflineDatabase {
  execAsync(source: string): Promise<void>
  runAsync(source: string, ...params: OfflineBindValue[]): Promise<unknown>
  getFirstAsync<T>(source: string, ...params: OfflineBindValue[]): Promise<T | null>
  getAllAsync<T>(source: string, ...params: OfflineBindValue[]): Promise<T[]>
}

export interface Draft<T = unknown> {
  id: string
  partition: string
  value: T
  updated_at: number
  version: string
}

export interface DraftBinding {
  record: string
  version: string
  snapshot: string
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
  draft_record: string | null
  draft_version: string | null
  draft_snapshot: string | null
}

export interface MutationInput {
  method: string
  url: string
  data: unknown
  draft?: DraftBinding | null
}

export interface MutationSender {
  (record: PendingMutation): Promise<{ status: number; data?: unknown }>
}

export interface AcquireMutationResult {
  mutation: PendingMutation
  leaseToken: string | null
}

export interface MutationSettleContext {
  remaining: PendingMutation[]
  completed: PendingMutation
}

export interface MutationSyncOptions {
  shouldDeferDraftCleanup?: (context: MutationSettleContext) => boolean
  fallbackDraftBinding?: (completed: PendingMutation) => { record: string; snapshot: string } | null
  getErrorStatus?: (cause: unknown) => number | undefined
  onQueueChanged?: () => void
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
  draft_record: string | null
  draft_version: string | null
  draft_snapshot: string | null
}

export interface OfflineEngineConfig {
  openDatabase: () => Promise<OfflineDatabase>
  randomUUID: () => string
  now?: () => number
  getErrorStatus?: (cause: unknown) => number | undefined
}

export function orderedValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderedValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, orderedValue(item)]),
    )
  }
  return value
}

export function canonicalSnapshot(value: unknown): string {
  return JSON.stringify(orderedValue(value))
}

export function draftBindingFromDraft<T>(record: string, draft: Draft<T>): DraftBinding {
  return {
    record,
    version: draft.version,
    snapshot: canonicalSnapshot(draft.value),
  }
}

export function partitionKey(person: string, athlete: string): string {
  return JSON.stringify([person, athlete])
}

export function sessionDraftKey(sessionId: string): string {
  return `session:current:${sessionId}`
}

export function draftRowId(partition: string, record: string): string {
  return JSON.stringify([partition, record])
}

function mutationRowId(partition: string, uuid: string): string {
  return JSON.stringify([partition, uuid])
}

function fingerprintFor(method: string, url: string, data: unknown): string {
  return JSON.stringify([method.toUpperCase(), url, orderedValue(data)])
}

function isNonRetryableStatus(status: number | undefined): boolean {
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 401 && status !== 403 && status !== 408 && status !== 429
}

export function recordSessionData(record: PendingMutation): Record<string, unknown> | undefined {
  return record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : undefined
}

export function recordSessionId(data: Record<string, unknown> | undefined): string {
  if (!data) return ''
  if (typeof data.id === 'string' && data.id.trim()) return data.id.trim()
  if (typeof data.session_id === 'string' && data.session_id.trim()) return data.session_id.trim()
  return ''
}

function extractMutationDate(url: string): string | null {
  const sessionMatch = /^\/sessions\/current\/([^/]+)\//.exec(url)
  if (sessionMatch) return decodeURIComponent(sessionMatch[1])
  const planMatch = /^\/programs\/current\/designer\/([^/]+)\/\d+\/session-plan$/.exec(url)
  if (planMatch) return decodeURIComponent(planMatch[1])
  return null
}

export function isSameSessionMutation(candidate: PendingMutation, completed: PendingMutation): boolean {
  if (candidate.id === completed.id) return false
  if (completed.draft_record && candidate.draft_record && candidate.draft_record === completed.draft_record) {
    return true
  }
  const completedSessionId = recordSessionId(recordSessionData(completed))
  if (!completedSessionId) return false
  if (extractMutationDate(candidate.url) === null) return false
  return recordSessionId(recordSessionData(candidate)) === completedSessionId
}

export function fallbackSessionDraftBinding(completed: PendingMutation): { record: string; snapshot: string } | null {
  if (completed.url.endsWith('/session-plan')) return null
  if (extractMutationDate(completed.url) === null) return null
  const data = recordSessionData(completed)
  const sessionId = recordSessionId(data)
  if (!data || !sessionId) return null
  const { session_id: _sessionId, ...session } = data
  return {
    record: sessionDraftKey(sessionId),
    snapshot: canonicalSnapshot(session),
  }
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
    draft_record: row.draft_record ?? null,
    draft_version: row.draft_version ?? null,
    draft_snapshot: row.draft_snapshot ?? null,
  }
}

function isLeaseActive(mutation: PendingMutation, nowMs: number): boolean {
  return typeof mutation.lease_until === 'number' && mutation.lease_until > nowMs
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : 'Could not synchronize this change'
}

async function ensureColumn(db: OfflineDatabase, table: string, column: string, definition: string): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)
  if (!columns.some((entry) => entry.name === column)) {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

export function createOfflineEngine(config: OfflineEngineConfig) {
  const now = config.now ?? (() => Date.now())
  let databasePromise: Promise<OfflineDatabase> | null = null
  let writeChain: Promise<unknown> = Promise.resolve()
  let synchronizing = false
  let lastCreatedAt = 0

  function monotonicCreatedAt(): number {
    const current = now()
    lastCreatedAt = current > lastCreatedAt ? current : lastCreatedAt + 1
    return lastCreatedAt
  }

  function database(): Promise<OfflineDatabase> {
    if (!databasePromise) {
      databasePromise = config.openDatabase().then(async (db) => {
        await db.execAsync(
          `CREATE TABLE IF NOT EXISTS drafts (
            id TEXT PRIMARY KEY,
            partition TEXT,
            value TEXT,
            updated_at INTEGER,
            version TEXT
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
            lease_until INTEGER,
            draft_record TEXT,
            draft_version TEXT,
            draft_snapshot TEXT
          );
          CREATE INDEX IF NOT EXISTS mutations_partition ON pending_mutations(partition);`,
        )
        await ensureColumn(db, 'drafts', 'version', 'TEXT')
        await ensureColumn(db, 'pending_mutations', 'draft_record', 'TEXT')
        await ensureColumn(db, 'pending_mutations', 'draft_version', 'TEXT')
        await ensureColumn(db, 'pending_mutations', 'draft_snapshot', 'TEXT')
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

  async function saveDraft<T>(record: string, value: T, partition: string): Promise<Draft<T>> {
    const draft: Draft<T> = {
      id: draftRowId(partition, record),
      partition,
      value,
      updated_at: now(),
      version: config.randomUUID(),
    }
    await serialized(async () => {
      const db = await database()
      await db.runAsync(
        'INSERT OR REPLACE INTO drafts (id, partition, value, updated_at, version) VALUES (?, ?, ?, ?, ?)',
        draft.id,
        draft.partition,
        JSON.stringify(draft.value),
        draft.updated_at,
        draft.version,
      )
    })
    return draft
  }

  async function readDraft<T>(record: string, partition: string): Promise<Draft<T> | undefined> {
    return serialized(async () => {
      const db = await database()
      const id = draftRowId(partition, record)
      const row = await db.getFirstAsync<{ value: string; updated_at: number; version: string | null }>(
        'SELECT value, updated_at, version FROM drafts WHERE id = ?',
        id,
      )
      if (!row) return undefined
      return {
        id,
        partition,
        value: JSON.parse(row.value) as T,
        updated_at: row.updated_at,
        version: row.version ?? '',
      }
    })
  }

  async function removeDraft(record: string, partition: string): Promise<void> {
    await serialized(async () => {
      const db = await database()
      await db.runAsync('DELETE FROM drafts WHERE id = ?', draftRowId(partition, record))
    })
  }

  async function removeDraftIfValue<T>(record: string, value: T, partition: string): Promise<boolean> {
    return serialized(async () => {
      const db = await database()
      const id = draftRowId(partition, record)
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM drafts WHERE id = ?', id)
      if (!row) return false
      if (canonicalSnapshot(JSON.parse(row.value)) !== canonicalSnapshot(value)) return false
      await db.runAsync('DELETE FROM drafts WHERE id = ?', id)
      return true
    })
  }

  async function removeDraftIfBinding(partition: string, binding: DraftBinding): Promise<boolean> {
    return serialized(async () => {
      const db = await database()
      const id = draftRowId(partition, binding.record)
      const row = await db.getFirstAsync<{ value: string; version: string | null }>(
        'SELECT value, version FROM drafts WHERE id = ?',
        id,
      )
      if (!row) return false
      if (!binding.version || row.version !== binding.version) return false
      if (canonicalSnapshot(JSON.parse(row.value)) !== binding.snapshot) return false
      await db.runAsync('DELETE FROM drafts WHERE id = ? AND version = ?', id, binding.version)
      return true
    })
  }

  async function acquireMutation(input: MutationInput, partition: string): Promise<AcquireMutationResult> {
    const [person, athlete] = JSON.parse(partition) as [string, string]
    const fingerprint = fingerprintFor(input.method, input.url, input.data)
    return serialized(async () => {
      const db = await database()
      const nowMs = now()
      const existing = await db.getFirstAsync<MutationRow>(
        'SELECT * FROM pending_mutations WHERE partition = ? AND fingerprint = ?',
        partition,
        fingerprint,
      )
      if (existing) {
        const parsed = rowToMutation(existing)
        if (!isLeaseActive(parsed, nowMs) && existing.status !== 'blocked') {
          const token = config.randomUUID()
          const leaseUntil = nowMs + DEFAULT_MUTATION_LEASE_MS
          const nextDraftRecord = input.draft === undefined ? parsed.draft_record : (input.draft?.record ?? null)
          const nextDraftVersion = input.draft === undefined ? parsed.draft_version : (input.draft?.version ?? null)
          const nextDraftSnapshot = input.draft === undefined ? parsed.draft_snapshot : (input.draft?.snapshot ?? null)
          await db.runAsync(
            "UPDATE pending_mutations SET status = 'pending', error = NULL, updated_at = ?, lease_token = ?, lease_until = ?, draft_record = ?, draft_version = ?, draft_snapshot = ? WHERE id = ?",
            nowMs,
            token,
            leaseUntil,
            nextDraftRecord,
            nextDraftVersion,
            nextDraftSnapshot,
            existing.id,
          )
          return {
            mutation: {
              ...parsed,
              status: 'pending' as const,
              error: null,
              updated_at: nowMs,
              lease_token: token,
              lease_until: leaseUntil,
              draft_record: nextDraftRecord,
              draft_version: nextDraftVersion,
              draft_snapshot: nextDraftSnapshot,
            },
            leaseToken: token,
          }
        }
        return { mutation: parsed, leaseToken: null }
      }
      const createdAt = monotonicCreatedAt()
      const record: PendingMutation = {
        id: mutationRowId(partition, config.randomUUID()),
        partition,
        person_pk: person,
        athlete_pk: athlete,
        method: input.method.toUpperCase(),
        url: input.url,
        data: input.data,
        fingerprint,
        created_at: createdAt,
        updated_at: nowMs,
        status: 'pending',
        error: null,
        lease_token: null,
        lease_until: null,
        draft_record: input.draft?.record ?? null,
        draft_version: input.draft?.version ?? null,
        draft_snapshot: input.draft?.snapshot ?? null,
      }
      await db.runAsync(
        'INSERT INTO pending_mutations (id, partition, person_pk, athlete_pk, method, url, data, fingerprint, created_at, updated_at, status, error, lease_token, lease_until, draft_record, draft_version, draft_snapshot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
        record.draft_record,
        record.draft_version,
        record.draft_snapshot,
      )
      return { mutation: record, leaseToken: null }
    })
  }

  async function claimMutation(id: string): Promise<PendingMutation | undefined> {
    return serialized(async () => {
      const db = await database()
      const row = await db.getFirstAsync<MutationRow>('SELECT * FROM pending_mutations WHERE id = ?', id)
      const nowMs = now()
      if (!row || row.status === 'blocked' || isLeaseActive(rowToMutation(row), nowMs)) return undefined
      const token = config.randomUUID()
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

  async function releaseMutationLease(id: string, leaseToken?: string | null): Promise<void> {
    await serialized(async () => {
      const db = await database()
      const row = await db.getFirstAsync<{ lease_token: string | null }>('SELECT lease_token FROM pending_mutations WHERE id = ?', id)
      if (!row) return
      if (leaseToken && row.lease_token && row.lease_token !== leaseToken) return
      await db.runAsync(
        'UPDATE pending_mutations SET lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?',
        now(),
        id,
      )
    })
  }

  async function removeMutation(id: string): Promise<void> {
    await serialized(async () => {
      const db = await database()
      await db.runAsync('DELETE FROM pending_mutations WHERE id = ?', id)
    })
  }

  async function completeMutation(mutation: PendingMutation, options?: MutationSyncOptions): Promise<boolean> {
    return serialized(async () => {
      const db = await database()
      await db.runAsync('DELETE FROM pending_mutations WHERE id = ?', mutation.id)

      const targetRecord = mutation.draft_record
      const fallback = !targetRecord && options?.fallbackDraftBinding ? options.fallbackDraftBinding(mutation) : null
      const record = targetRecord ?? fallback?.record ?? null
      if (!record) return false

      const remainingRows = await db.getAllAsync<MutationRow>(
        'SELECT * FROM pending_mutations WHERE partition = ? AND id != ?',
        mutation.partition,
        mutation.id,
      )
      const remaining = remainingRows.map(rowToMutation)
      const defer = options?.shouldDeferDraftCleanup
        ? options.shouldDeferDraftCleanup({ remaining, completed: mutation })
        : remaining.some((item) => item.draft_record === record)
      if (defer) return false

      const draftId = draftRowId(mutation.partition, record)
      const draftRow = await db.getFirstAsync<{ value: string; version: string | null }>(
        'SELECT value, version FROM drafts WHERE id = ?',
        draftId,
      )
      if (!draftRow) return false

      if (targetRecord) {
        if (!mutation.draft_version || !mutation.draft_snapshot) return false
        if (draftRow.version !== mutation.draft_version) return false
        if (canonicalSnapshot(JSON.parse(draftRow.value)) !== mutation.draft_snapshot) return false
        await db.runAsync('DELETE FROM drafts WHERE id = ? AND version = ?', draftId, mutation.draft_version)
        return true
      }

      if (!fallback) return false
      if (canonicalSnapshot(JSON.parse(draftRow.value)) !== fallback.snapshot) return false
      await db.runAsync('DELETE FROM drafts WHERE id = ?', draftId)
      return true
    })
  }

  async function markMutationFailure(id: string, error: string, leaseToken?: string | null): Promise<void> {
    await serialized(async () => {
      const db = await database()
      const row = await db.getFirstAsync<{ lease_token: string | null }>('SELECT lease_token FROM pending_mutations WHERE id = ?', id)
      if (!row) return
      if (leaseToken && row.lease_token && row.lease_token !== leaseToken) return
      await db.runAsync(
        "UPDATE pending_mutations SET status = 'failed', error = ?, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
        error,
        now(),
        id,
      )
    })
  }

  async function markMutationBlocked(id: string, leaseToken?: string | null): Promise<void> {
    await serialized(async () => {
      const db = await database()
      const row = await db.getFirstAsync<{ lease_token: string | null }>('SELECT lease_token FROM pending_mutations WHERE id = ?', id)
      if (!row) return
      if (leaseToken && row.lease_token && row.lease_token !== leaseToken) return
      await db.runAsync(
        "UPDATE pending_mutations SET status = 'blocked', error = ?, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
        'Access must be reauthorized before this change can sync',
        now(),
        id,
      )
    })
  }

  async function listMutations(partition: string): Promise<PendingMutation[]> {
    return serialized(async () => {
      const db = await database()
      const rows = await db.getAllAsync<MutationRow>('SELECT * FROM pending_mutations WHERE partition = ?', partition)
      return rows.map(rowToMutation)
    })
  }

  async function resumeMutations(partition: string): Promise<void> {
    await serialized(async () => {
      const db = await database()
      const nowMs = now()
      await db.runAsync(
        "UPDATE pending_mutations SET status = 'pending', error = NULL, lease_token = NULL, lease_until = NULL, updated_at = ? WHERE partition = ? AND status IN ('pending','failed')",
        nowMs,
        partition,
      )
    })
  }

  async function syncOnce(
    send: MutationSender,
    partition: string,
    identity: () => { person: string; athlete: string },
    options?: MutationSyncOptions,
  ): Promise<void> {
    const resolveStatus = options?.getErrorStatus ?? config.getErrorStatus
    const candidates = (await listMutations(partition))
      .filter((item) => (item.status === 'pending' || item.status === 'failed') && !isLeaseActive(item, now()))
      .sort((left, right) => left.created_at - right.created_at || left.id.localeCompare(right.id))
    let changed = false
    for (const candidate of candidates) {
      const current = identity()
      if (candidate.person_pk !== current.person || candidate.athlete_pk !== current.athlete) continue
      const claimed = await claimMutation(candidate.id)
      if (!claimed) continue
      let settled = false
      try {
        const response = await send(claimed)
        if (response.status >= 200 && response.status < 300) {
          await completeMutation(claimed, options)
          settled = true
          changed = true
        } else if (isNonRetryableStatus(response.status)) {
          await removeMutation(claimed.id)
          settled = true
          changed = true
        }
      } catch (cause: unknown) {
        const status = resolveStatus ? resolveStatus(cause) : undefined
        if (isNonRetryableStatus(status)) {
          await removeMutation(claimed.id)
          settled = true
          changed = true
        } else if (status === 401 || status === 403) {
          await markMutationBlocked(claimed.id, claimed.lease_token)
          settled = true
          changed = true
          break
        } else {
          await markMutationFailure(claimed.id, errorMessage(cause), claimed.lease_token)
          settled = true
          changed = true
          break
        }
      } finally {
        if (!settled) await releaseMutationLease(claimed.id, claimed.lease_token)
      }
    }
    if (changed) options?.onQueueChanged?.()
  }

  async function synchronizePendingMutations(
    send: MutationSender,
    partition: string,
    identity: () => { person: string; athlete: string },
    options?: MutationSyncOptions,
  ): Promise<void> {
    if (synchronizing) return
    synchronizing = true
    try {
      await syncOnce(send, partition, identity, options)
    } finally {
      synchronizing = false
    }
  }

  return {
    saveDraft,
    readDraft,
    removeDraft,
    removeDraftIfValue,
    removeDraftIfBinding,
    acquireMutation,
    claimMutation,
    releaseMutationLease,
    removeMutation,
    completeMutation,
    markMutationFailure,
    markMutationBlocked,
    listMutations,
    resumeMutations,
    synchronizePendingMutations,
  }
}
