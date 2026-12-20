import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { cachedGet, clearCache, invalidateDomain } from './cache'
import { setRequestAthlete, setRequestPerson } from './context'

beforeEach(async () => {
  setRequestPerson('person-a')
  setRequestAthlete('athlete-a')
  await clearCache()
})

test('concurrent cachedGet calls share one HTTP request per partition and url', async () => {
  let calls = 0
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const client = {
    get: async (url: string) => {
      calls += 1
      await gate
      return { data: { url, seq: calls } }
    },
  }

  const p1 = cachedGet(client, '/settings', ['settings'])
  const p2 = cachedGet(client, '/settings', ['settings'])
  const p3 = cachedGet(client, '/settings', ['settings'])
  release()

  const [r1, r2, r3] = await Promise.all([p1, p2, p3])
  assert.equal(calls, 1)
  assert.deepEqual(r1, { url: '/settings', seq: 1 })
  assert.deepEqual(r2, { url: '/settings', seq: 1 })
  assert.deepEqual(r3, { url: '/settings', seq: 1 })
})

test('sequential cachedGet calls reuse fresh in-memory cache until invalidated', async () => {
  let calls = 0
  const client = {
    get: async () => {
      calls += 1
      return { data: { version: calls } }
    },
  }

  const first = await cachedGet(client, '/settings', ['settings'])
  const second = await cachedGet(client, '/settings', ['settings'])
  const third = await cachedGet(client, '/settings', ['settings'])
  assert.equal(calls, 1)
  assert.deepEqual(first, { version: 1 })
  assert.deepEqual(second, { version: 1 })
  assert.deepEqual(third, { version: 1 })

  await invalidateDomain('settings')
  const fourth = await cachedGet(client, '/settings', ['settings'])
  assert.equal(calls, 2)
  assert.deepEqual(fourth, { version: 2 })
})

test('cachedGet isolates fresh and in-flight entries by partition', async () => {
  let calls = 0
  const client = {
    get: async () => {
      calls += 1
      return { data: { version: calls } }
    },
  }

  const athleteA = await cachedGet(client, '/settings', ['settings'])
  assert.deepEqual(athleteA, { version: 1 })

  setRequestAthlete('athlete-b')
  const athleteB = await cachedGet(client, '/settings', ['settings'])
  assert.deepEqual(athleteB, { version: 2 })
  assert.equal(calls, 2)

  setRequestAthlete('athlete-a')
  const athleteAAgain = await cachedGet(client, '/settings', ['settings'])
  assert.deepEqual(athleteAAgain, { version: 1 })
  assert.equal(calls, 2)
})

test('clearCache clears all fresh cache entries', async () => {
  let calls = 0
  const client = {
    get: async () => {
      calls += 1
      return { data: { version: calls } }
    },
  }

  await cachedGet(client, '/settings', ['settings'])
  assert.equal(calls, 1)

  await clearCache()
  const after = await cachedGet(client, '/settings', ['settings'])
  assert.equal(calls, 2)
  assert.deepEqual(after, { version: 2 })
})

test('invalidateDomain during an in-flight GET prevents stale response from populating freshCache', async () => {
  let calls = 0
  let releaseFirst!: () => void
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve })
  const client = {
    get: async () => {
      calls += 1
      const version = calls
      if (version === 1) await firstGate
      return { data: { version } }
    },
  }

  const firstPromise = cachedGet(client, '/programs/current', ['program:current'])
  await Promise.resolve()
  await invalidateDomain('program:current')
  releaseFirst()

  const firstResult = await firstPromise
  assert.deepEqual(firstResult, { version: 1 })
  assert.equal(calls, 1)

  const secondResult = await cachedGet(client, '/programs/current', ['program:current'])
  assert.deepEqual(secondResult, { version: 2 })
  assert.equal(calls, 2)
})
