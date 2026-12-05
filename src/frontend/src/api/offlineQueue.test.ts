import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import {
  configureDefaultOfflineQueue,
  createOfflineQueue,
  isQueueableMutation,
  mutationFingerprint,
  resumeMutations,
} from './drafts'
import { requestPartition, setRequestAthlete, setRequestPerson } from './context'
import api from './http'
import { synchronizeOfflineQueue } from './offlineQueue'
import { createMemoryOfflineStore } from './offlineStore'

test('queue eligibility follows the route and the stable session id', () => {
  const body = { text: 'local' }
  assert.equal(isQueueableMutation('PUT', '/block-notes/current', body), true)
  assert.equal(isQueueableMutation('POST', '/videos/current/upload', body), false)
  assert.equal(isQueueableMutation('PUT', '/competitions/current/unsupported', body), false)
  assert.equal(isQueueableMutation('PUT', '/sessions/current/2026-09-14/0', { ...body, session_id: ' ' }), false)
  assert.equal(isQueueableMutation('PATCH', '/sessions/current/2026-09-14/0/exercise/0', body), false)
  assert.equal(isQueueableMutation('PATCH', '/sessions/current/2026-09-14/0/exercise/0', { ...body, session_id: 'session-1' }), true)
  assert.equal(isQueueableMutation('PUT', '/sessions/current/2026-09-14/0', { ...body, id: 'session-1' }), false)
})

test('identical writes share a fingerprint and different ones do not', () => {
  assert.equal(
    mutationFingerprint('put', '/sessions/current/2026-09-14/0', { notes: 'same', session_id: 's1' }),
    mutationFingerprint('PUT', '/sessions/current/2026-09-14/0', { session_id: 's1', notes: 'same' }),
  )
  assert.notEqual(
    mutationFingerprint('PUT', '/sessions/current/2026-09-14/0', { notes: 'changed', session_id: 's1' }),
    mutationFingerprint('PUT', '/sessions/current/2026-09-14/0', { notes: 'same', session_id: 's1' }),
  )
})

test('context partitions include both Person and Athlete', () => {
  setRequestPerson('person-a')
  setRequestAthlete('athlete-a')
  assert.equal(requestPartition(), '["person-a","athlete-a"]')
  setRequestPerson('')
  setRequestAthlete('operator')
})

test('in-flight http lift-profile save is not duplicated by concurrent offline sync', async () => {
  const store = createMemoryOfflineStore()
  configureDefaultOfflineQueue({ store, isOnline: () => true, dispatch: () => {} })
  setRequestPerson('person-1')
  setRequestAthlete('operator')

  let releaseFirst!: () => void
  const firstInFlight = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  const calls: Array<{ url?: string; replay?: boolean }> = []
  const originalAdapter = api.defaults.adapter

  const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    calls.push({ url: config.url, replay: config.powerliftingReplay })
    if (calls.length === 1) {
      await firstInFlight
    }
    return {
      data: { data: { success: true }, error: null },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  api.defaults.adapter = adapter

  try {
    const savePromise = api.put('/programs/current/lift-profiles', {
      liftProfiles: [{ lift: 'bench', options: { grip: 'wide' }, volume_tolerance: 'moderate', notes: '' }],
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    await resumeMutations(requestPartition())
    await synchronizeOfflineQueue()
    assert.equal(calls.length, 1)

    releaseFirst()
    await savePromise
    assert.equal(calls.length, 1)
    assert.equal((await store.listMutations(requestPartition())).length, 0)
  } finally {
    api.defaults.adapter = originalAdapter
    configureDefaultOfflineQueue()
    setRequestPerson('')
    setRequestAthlete('operator')
  }
})

test('cross-tab sync skips leased in-flight mutations and recovers after lease expiry', async () => {
  const store = createMemoryOfflineStore()
  let currentTime = 1_000_000
  const identity = () => ({ person: 'person-1', athlete: 'operator', partition: '["person-1","operator"]' })
  const tabA = createOfflineQueue({ store, now: () => currentTime, leaseMs: 10_000, isOnline: () => true, dispatch: () => {}, identity })
  const tabB = createOfflineQueue({ store, now: () => currentTime, leaseMs: 10_000, isOnline: () => true, dispatch: () => {}, identity })

  const { mutation } = await tabA.acquireMutation(
    { method: 'PUT', url: '/programs/current/lift-profiles', data: { liftProfiles: [{ lift: 'bench' }] } },
    identity().partition,
    { claim: true },
  )
  assert.ok(mutation.lease_token)

  let sentByTabB = 0
  await tabB.resumeMutations(identity().partition)
  await tabB.synchronizePendingMutations(async () => {
    sentByTabB++
    return { status: 200 }
  }, identity().partition)
  assert.equal(sentByTabB, 0)

  currentTime += 11_000
  await tabB.synchronizePendingMutations(async () => {
    sentByTabB++
    return { status: 200 }
  }, identity().partition)
  assert.equal(sentByTabB, 1)
  assert.equal((await tabB.listMutations(identity().partition)).length, 0)
})

test('two tabs synchronizing the same queued offline mutation only send it once', async () => {
  const store = createMemoryOfflineStore()
  const identity = () => ({ person: 'person-1', athlete: 'operator', partition: '["person-1","operator"]' })
  const tabA = createOfflineQueue({ store, isOnline: () => true, dispatch: () => {}, identity })
  const tabB = createOfflineQueue({ store, isOnline: () => true, dispatch: () => {}, identity })

  await tabA.prepareMutation(
    { method: 'PUT', url: '/programs/current/lift-profiles', data: { liftProfiles: [{ lift: 'bench' }] } },
    identity().partition,
    { claim: false },
  )

  let totalSent = 0
  const send = async () => {
    totalSent++
    await new Promise((resolve) => setTimeout(resolve, 20))
    return { status: 200 }
  }

  await Promise.all([
    tabA.synchronizePendingMutations(send, identity().partition),
    tabB.synchronizePendingMutations(send, identity().partition),
  ])

  assert.equal(totalSent, 1)
  assert.equal((await tabA.listMutations(identity().partition)).length, 0)
})

test('http failures release leases for retryable errors and drop non-retryable 4xx errors', async () => {
  const store = createMemoryOfflineStore()
  configureDefaultOfflineQueue({ store, isOnline: () => true, dispatch: () => {} })
  setRequestPerson('person-1')
  setRequestAthlete('operator')

  const originalAdapter = api.defaults.adapter
  let nextStatus = 500
  let requestCount = 0

  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    requestCount++
    if (nextStatus >= 400) {
      throw new AxiosError('Request failed', undefined, config, undefined, {
        data: { error: 'boom' },
        status: nextStatus,
        statusText: 'Error',
        headers: {},
        config,
      })
    }
    return {
      data: { data: { success: true }, error: null },
      status: nextStatus,
      statusText: 'OK',
      headers: {},
      config,
    }
  }

  try {
    await assert.rejects(() => api.put('/programs/current/lift-profiles', { liftProfiles: [{ lift: 'bench' }] }))
    const after500 = await store.listMutations(requestPartition())
    assert.equal(after500.length, 1)
    assert.equal(after500[0].status, 'failed')
    assert.equal(after500[0].lease_until, undefined)

    nextStatus = 200
    await resumeMutations(requestPartition())
    await synchronizeOfflineQueue()
    assert.equal(requestCount, 2)
    assert.equal((await store.listMutations(requestPartition())).length, 0)

    nextStatus = 422
    await assert.rejects(() => api.put('/programs/current/lift-profiles', { liftProfiles: [{ lift: 'bench', bad: true }] }))
    assert.equal((await store.listMutations(requestPartition())).length, 0)
  } finally {
    api.defaults.adapter = originalAdapter
    configureDefaultOfflineQueue()
    setRequestPerson('')
    setRequestAthlete('operator')
  }
})
