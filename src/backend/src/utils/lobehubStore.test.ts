import assert from 'node:assert/strict'
import test from 'node:test'
import { ValkeyLobeHubStore, type ValkeyStoreClient } from './lobehubStore'

function createFakeValkey(options?: { fail?: boolean }) {
  const strings = new Map<string, string>()
  const sets = new Map<string, Set<string>>()

  const ensureOk = () => {
    if (options?.fail) throw new Error('valkey unavailable')
  }

  const client: ValkeyStoreClient = {
    async get(key) {
      ensureOk()
      return strings.get(key) ?? null
    },
    async set(key, value) {
      ensureOk()
      strings.set(key, value)
      return 'OK'
    },
    async del(key) {
      ensureOk()
      strings.delete(key)
      sets.delete(key)
      return 1
    },
    async sAdd(key, member) {
      ensureOk()
      const current = sets.get(key) ?? new Set<string>()
      current.add(member)
      sets.set(key, current)
      return 1
    },
    async sRem(key, member) {
      ensureOk()
      sets.get(key)?.delete(member)
      return 1
    },
    async sMembers(key) {
      ensureOk()
      return Array.from(sets.get(key) ?? [])
    },
    async expire() {
      ensureOk()
      return 1
    },
    async mGet(keys) {
      ensureOk()
      return keys.map((key) => strings.get(key) ?? null)
    },
  }

  return { client, strings, sets }
}

test('ValkeyLobeHubStore persists topics and jobs across store instances', async () => {
  const fake = createFakeValkey()
  const writer = new ValkeyLobeHubStore(async () => fake.client)
  const reader = new ValkeyLobeHubStore(async () => fake.client)

  await writer.setTopic({
    conversationId: 'powerlifting:a1:web:p1:general',
    topicId: 'tpc_1',
    athlete: 'a1',
    person: 'p1',
    scope: 'general',
    label: 'General',
    updatedAt: '2026-12-27T01:00:00Z',
  })

  await writer.setJob({
    id: 'job-1',
    job_id: 'job-1',
    status: 'running',
    athlete: 'a1',
    person: 'p1',
    conversation_id: 'powerlifting:a1:web:p1:general',
    topic_id: 'tpc_1',
    kind: 'chat',
    created_at: '2026-12-27T01:00:00Z',
    updated_at: '2026-12-27T01:00:05Z',
    proposals: [],
  })

  const topic = await reader.getTopic('powerlifting:a1:web:p1:general')
  assert.equal(topic?.topicId, 'tpc_1')
  assert.equal((await reader.findConversationByTopic('tpc_1'))?.conversationId, 'powerlifting:a1:web:p1:general')
  assert.equal((await reader.listTopics('a1', 'p1')).length, 1)

  const job = await reader.getJob('job-1')
  assert.equal(job?.status, 'running')
  assert.equal((await reader.findLatestJobByConversation('powerlifting:a1:web:p1:general'))?.job_id, 'job-1')
  assert.equal((await reader.findLatestJobByTopic('tpc_1'))?.job_id, 'job-1')

  await writer.setJob({
    ...job!,
    status: 'succeeded',
    result: { content: 'Done' },
    updated_at: '2026-12-27T01:00:10Z',
  })
  assert.equal((await reader.getJob('job-1'))?.status, 'succeeded')
  assert.deepEqual((await reader.getJob('job-1'))?.result, { content: 'Done' })

  await writer.deleteTopic('powerlifting:a1:web:p1:general')
  assert.equal(await reader.getTopic('powerlifting:a1:web:p1:general'), undefined)
  assert.equal((await reader.listTopics('a1', 'p1')).length, 0)
})

test('ValkeyLobeHubStore falls back cleanly to in-memory store when Valkey is unavailable', async () => {
  const unavailable = createFakeValkey({ fail: true })
  const store = new ValkeyLobeHubStore(async () => unavailable.client)

  await store.setTopic({
    conversationId: 'powerlifting:a2:web:p2:goals',
    topicId: 'tpc_2',
    athlete: 'a2',
    person: 'p2',
    scope: 'goals',
    label: 'Goals',
    updatedAt: '2026-12-27T02:00:00Z',
  })
  await store.setJob({
    id: 'job-2',
    job_id: 'job-2',
    status: 'queued',
    athlete: 'a2',
    person: 'p2',
    conversation_id: 'powerlifting:a2:web:p2:goals',
    topic_id: 'tpc_2',
    kind: 'chat',
    created_at: '2026-12-27T02:00:00Z',
    updated_at: '2026-12-27T02:00:00Z',
    proposals: [],
  })

  assert.equal((await store.getTopic('powerlifting:a2:web:p2:goals'))?.topicId, 'tpc_2')
  assert.equal((await store.getJob('job-2'))?.status, 'queued')
  assert.equal((await store.listTopics('a2', 'p2')).length, 1)
  assert.equal((await store.listJobs('a2')).length, 1)
})
