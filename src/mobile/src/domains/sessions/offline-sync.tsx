import { useCallback, useEffect, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { ApiError, type HttpMethod } from '@/api/http'
import { nativeFetch, useSession } from '@/domains/auth'
import { useEntry } from '@/domains/entry'
import {
  acquireMutation,
  listMutations,
  partitionKey,
  removeDraft,
  removeDraftIfValue,
  resumeMutations,
  sessionDraftKey,
  synchronizePendingMutations,
  type PendingMutation,
} from './offline-store'
import { extractSessionMutationDate } from './session-plan'

const SYNC_INTERVAL_MS = 30_000

const queueListeners = new Set<() => void>()

export function notifyQueueChanged(): void {
  for (const listener of queueListeners) listener()
}

export function offlinePartition(personPk: string | null, selectedAthlete: string | null): string {
  const person = personPk ?? ''
  return partitionKey(person, selectedAthlete ?? person)
}

function recordSessionData(record: PendingMutation): Record<string, unknown> | undefined {
  return record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : undefined
}

function recordSessionId(data: Record<string, unknown> | undefined): string {
  if (!data) return ''
  return typeof data.id === 'string' ? data.id : typeof data.session_id === 'string' ? data.session_id : ''
}

function sameSessionMutation(left: PendingMutation, date: string, sessionId: string): boolean {
  const candidate = extractSessionMutationDate(left.url)
  if (!candidate || candidate !== date) return false
  return recordSessionId(recordSessionData(left)) === sessionId
}

async function settleSuccessfulSession(record: PendingMutation): Promise<void> {
  const date = extractSessionMutationDate(record.url)
  const data = recordSessionData(record)
  const sessionId = recordSessionId(data)
  if (!date || !data || !sessionId) return
  const remaining = await listMutations(record.partition)
  if (remaining.some((item) => sameSessionMutation(item, date, sessionId))) return
  if (record.url.endsWith('/session-plan')) {
    await removeDraft(sessionDraftKey(sessionId), record.partition).catch(() => {})
    return
  }
  const { session_id: _sessionId, ...session } = data
  await removeDraftIfValue(sessionDraftKey(sessionId), session, record.partition).catch(() => {})
}

function sessionSender(): (record: PendingMutation) => Promise<{ status: number; data?: unknown }> {
  return async (record) => {
    const headers: Record<string, string> = {}
    if (record.data !== undefined && record.data !== null) headers['Content-Type'] = 'application/json'
    try {
      const data = await nativeFetch<unknown>(record.url, {
        method: record.method,
        headers,
        body: record.data !== undefined ? JSON.stringify(record.data) : undefined,
      })
      await settleSuccessfulSession(record).catch(() => {})
      return { status: 200, data }
    } catch (cause: unknown) {
      if (cause instanceof ApiError) throw cause
      const message = cause instanceof Error ? cause.message : 'Network request failed'
      throw new ApiError(0, 'network_error', message)
    }
  }
}

export async function queueSessionMutation(input: {
  method: HttpMethod
  url: string
  data: unknown
  partition: string
}): Promise<void> {
  await acquireMutation({ method: input.method, url: input.url, data: input.data }, input.partition)
  notifyQueueChanged()
}

export function useOfflineMutationSync(): { pending: number } {
  const { user } = useSession()
  const { selectedAthlete, readOnly, personPk: entryPersonPk } = useEntry()
  const [pending, setPending] = useState(0)
  const personPk = user?.person_pk ?? entryPersonPk ?? null
  const partition = offlinePartition(personPk, selectedAthlete)

  const synchronize = useCallback(async () => {
    if (!personPk) return
    const identity = { person: personPk, athlete: selectedAthlete ?? personPk }
    await resumeMutations(partition)
    await synchronizePendingMutations(sessionSender(), partition, () => identity)
  }, [personPk, partition, selectedAthlete])

  useFocusEffect(
    useCallback(() => {
      void synchronize()
      return undefined
    }, [synchronize]),
  )

  useEffect(() => {
    const listener = () => {
      void listMutations(partition).then((mutations) => setPending(mutations.length)).catch(() => {})
    }
    queueListeners.add(listener)
    const interval = setInterval(() => {
      void (async () => {
        const mutations = await listMutations(partition).catch(() => [])
        if (mutations.length > 0) await synchronize()
      })()
    }, SYNC_INTERVAL_MS)
    return () => {
      queueListeners.delete(listener)
      clearInterval(interval)
    }
  }, [partition, synchronize])

  useEffect(() => {
    let active = true
    void listMutations(partition).then((mutations) => {
      if (active) setPending(mutations.length)
    }).catch(() => {})
    return () => { active = false }
  }, [partition])

  return { pending: readOnly || !personPk ? 0 : pending }
}
