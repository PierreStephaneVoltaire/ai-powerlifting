import type { RedisClientType } from 'redis'
import { logger } from './logger'
import { valkey as getValkeyClient } from './valkey'

export type AssistantJobStatus =
  | 'queued'
  | 'starting'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancel_requested'
  | 'cancelled'
  | 'uncertain'

export interface AssistantProposalRecord {
  id: string
  operation: string
  summary: string
  target_id: string
  destructive: boolean
  state: string
  diff: unknown
  commit_error?: string
}

export interface AssistantJobRecord {
  id: string
  job_id: string
  status: AssistantJobStatus
  athlete: string
  person: string
  conversation_id: string
  topic_id?: string
  kind: 'chat' | 'domain'
  compact?: boolean
  created_at: string
  updated_at: string
  error?: string
  result?: { content?: string } | null
  proposals: AssistantProposalRecord[]
  activity?: unknown[]
  progress?: { stage: string; text: string; updated_at: string } | null
}

export interface TopicMappingRecord {
  conversationId: string
  topicId: string
  athlete: string
  person: string
  scope: string
  label: string
  updatedAt: string
}

export interface LobeHubStore {
  getTopic(conversationId: string): Promise<TopicMappingRecord | undefined>
  setTopic(record: TopicMappingRecord): Promise<void>
  deleteTopic(conversationId: string): Promise<void>
  listTopics(athlete: string, person: string): Promise<TopicMappingRecord[]>
  getJob(jobId: string): Promise<AssistantJobRecord | undefined>
  setJob(record: AssistantJobRecord): Promise<void>
  listJobs(athlete: string): Promise<AssistantJobRecord[]>
  findLatestJobByConversation(conversationId: string): Promise<AssistantJobRecord | undefined>
  findLatestJobByTopic(topicId: string): Promise<AssistantJobRecord | undefined>
  findConversationByTopic(topicId: string): Promise<TopicMappingRecord | undefined>
}

const TERMINAL_STATUSES = new Set<AssistantJobStatus>(['succeeded', 'failed', 'cancelled', 'uncertain'])
const KEY_PREFIX = 'pl:lobehub:'
const TOPIC_TTL_SECONDS = 30 * 24 * 60 * 60
const JOB_TTL_SECONDS = 7 * 24 * 60 * 60
const VALKEY_RETRY_COOLDOWN_MS = 10_000

export function isTerminalJobStatus(status: AssistantJobStatus): boolean {
  return TERMINAL_STATUSES.has(status)
}

function selectLatestJob(jobs: AssistantJobRecord[]): AssistantJobRecord | undefined {
  const sorted = [...jobs].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  return sorted.find((job) => !isTerminalJobStatus(job.status)) ?? sorted[0]
}

export class InMemoryLobeHubStore implements LobeHubStore {
  private readonly topics = new Map<string, TopicMappingRecord>()
  private readonly jobs = new Map<string, AssistantJobRecord>()

  async getTopic(conversationId: string): Promise<TopicMappingRecord | undefined> {
    return this.topics.get(conversationId)
  }

  async setTopic(record: TopicMappingRecord): Promise<void> {
    this.topics.set(record.conversationId, record)
  }

  async deleteTopic(conversationId: string): Promise<void> {
    this.topics.delete(conversationId)
  }

  async listTopics(athlete: string, person: string): Promise<TopicMappingRecord[]> {
    return Array.from(this.topics.values())
      .filter((topic) => topic.athlete === athlete && topic.person === person)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async getJob(jobId: string): Promise<AssistantJobRecord | undefined> {
    return this.jobs.get(jobId)
  }

  async setJob(record: AssistantJobRecord): Promise<void> {
    this.jobs.set(record.job_id, record)
  }

  async listJobs(athlete: string): Promise<AssistantJobRecord[]> {
    return Array.from(this.jobs.values()).filter((job) => job.athlete === athlete)
  }

  async findLatestJobByConversation(conversationId: string): Promise<AssistantJobRecord | undefined> {
    const matches = Array.from(this.jobs.values()).filter((job) => job.conversation_id === conversationId)
    return selectLatestJob(matches)
  }

  async findLatestJobByTopic(topicId: string): Promise<AssistantJobRecord | undefined> {
    const matches = Array.from(this.jobs.values()).filter((job) => job.topic_id === topicId)
    return selectLatestJob(matches)
  }

  async findConversationByTopic(topicId: string): Promise<TopicMappingRecord | undefined> {
    return Array.from(this.topics.values()).find((topic) => topic.topicId === topicId)
  }
}

export interface ValkeyStoreClient {
  get(key: string): Promise<string | null>
  set(key: string, value: string, options?: { EX?: number }): Promise<unknown>
  del(key: string): Promise<unknown>
  sAdd(key: string, member: string): Promise<unknown>
  sRem(key: string, member: string): Promise<unknown>
  sMembers(key: string): Promise<string[]>
  expire(key: string, seconds: number): Promise<unknown>
  mGet(keys: string[]): Promise<Array<string | null>>
}

function topicKey(conversationId: string): string {
  return `${KEY_PREFIX}topic:${encodeURIComponent(conversationId)}`
}

function topicByIdKey(topicId: string): string {
  return `${KEY_PREFIX}topic-by-id:${encodeURIComponent(topicId)}`
}

function topicsIndexKey(athlete: string, person: string): string {
  return `${KEY_PREFIX}topics:${encodeURIComponent(athlete)}:${encodeURIComponent(person)}`
}

function jobKey(jobId: string): string {
  return `${KEY_PREFIX}job:${encodeURIComponent(jobId)}`
}

function jobsByAthleteKey(athlete: string): string {
  return `${KEY_PREFIX}jobs:athlete:${encodeURIComponent(athlete)}`
}

function jobsByConversationKey(conversationId: string): string {
  return `${KEY_PREFIX}jobs:conv:${encodeURIComponent(conversationId)}`
}

function jobsByTopicKey(topicId: string): string {
  return `${KEY_PREFIX}jobs:topic:${encodeURIComponent(topicId)}`
}

function parseJson<T>(raw: string | null | undefined): T | undefined {
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

export class ValkeyLobeHubStore implements LobeHubStore {
  private readonly fallback = new InMemoryLobeHubStore()
  private readonly getClient: () => Promise<ValkeyStoreClient>
  private backoffUntil = 0

  constructor(getClient: () => Promise<ValkeyStoreClient> = () => getValkeyClient() as Promise<RedisClientType>) {
    this.getClient = getClient
  }

  private async safe<T>(fn: (client: ValkeyStoreClient) => Promise<T>, onFallback: () => Promise<T>): Promise<T> {
    if (Date.now() < this.backoffUntil) {
      return onFallback()
    }
    try {
      const client = await this.getClient()
      return await fn(client)
    } catch (err) {
      this.backoffUntil = Date.now() + VALKEY_RETRY_COOLDOWN_MS
      logger.warn({ err }, 'Valkey LobeHub store op failed; using in-memory fallback')
      return onFallback()
    }
  }

  private async readJobsByIds(client: ValkeyStoreClient, ids: string[]): Promise<AssistantJobRecord[]> {
    if (ids.length === 0) return []
    const raws = await client.mGet(ids.map((id) => jobKey(id)))
    const jobs: AssistantJobRecord[] = []
    for (const raw of raws) {
      const parsed = parseJson<AssistantJobRecord>(raw)
      if (parsed) {
        await this.fallback.setJob(parsed)
        jobs.push(parsed)
      }
    }
    return jobs
  }

  async getTopic(conversationId: string): Promise<TopicMappingRecord | undefined> {
    return this.safe(async (client) => {
      const parsed = parseJson<TopicMappingRecord>(await client.get(topicKey(conversationId)))
      if (parsed) {
        await this.fallback.setTopic(parsed)
        return parsed
      }
      return undefined
    }, () => this.fallback.getTopic(conversationId))
  }

  async setTopic(record: TopicMappingRecord): Promise<void> {
    await this.fallback.setTopic(record)
    await this.safe(async (client) => {
      const serialized = JSON.stringify(record)
      const index = topicsIndexKey(record.athlete, record.person)
      await Promise.all([
        client.set(topicKey(record.conversationId), serialized, { EX: TOPIC_TTL_SECONDS }),
        client.set(topicByIdKey(record.topicId), record.conversationId, { EX: TOPIC_TTL_SECONDS }),
        client.sAdd(index, record.conversationId).then(() => client.expire(index, TOPIC_TTL_SECONDS)),
      ])
    }, async () => undefined)
  }

  async deleteTopic(conversationId: string): Promise<void> {
    const existing = await this.fallback.getTopic(conversationId)
    await this.fallback.deleteTopic(conversationId)
    await this.safe(async (client) => {
      const current = parseJson<TopicMappingRecord>(await client.get(topicKey(conversationId))) ?? existing
      await client.del(topicKey(conversationId))
      if (current) {
        await Promise.all([
          client.del(topicByIdKey(current.topicId)),
          client.sRem(topicsIndexKey(current.athlete, current.person), conversationId),
        ])
      }
    }, async () => undefined)
  }

  async listTopics(athlete: string, person: string): Promise<TopicMappingRecord[]> {
    return this.safe(async (client) => {
      const ids = await client.sMembers(topicsIndexKey(athlete, person))
      if (ids.length === 0) return []
      const raws = await client.mGet(ids.map((id) => topicKey(id)))
      const topics: TopicMappingRecord[] = []
      for (const raw of raws) {
        const parsed = parseJson<TopicMappingRecord>(raw)
        if (parsed && parsed.athlete === athlete && parsed.person === person) {
          await this.fallback.setTopic(parsed)
          topics.push(parsed)
        }
      }
      return topics.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    }, () => this.fallback.listTopics(athlete, person))
  }

  async getJob(jobId: string): Promise<AssistantJobRecord | undefined> {
    return this.safe(async (client) => {
      const parsed = parseJson<AssistantJobRecord>(await client.get(jobKey(jobId)))
      if (parsed) {
        await this.fallback.setJob(parsed)
        return parsed
      }
      return undefined
    }, () => this.fallback.getJob(jobId))
  }

  async setJob(record: AssistantJobRecord): Promise<void> {
    await this.fallback.setJob(record)
    await this.safe(async (client) => {
      const athleteIndex = jobsByAthleteKey(record.athlete)
      const convIndex = jobsByConversationKey(record.conversation_id)
      const ops: Array<Promise<unknown>> = [
        client.set(jobKey(record.job_id), JSON.stringify(record), { EX: JOB_TTL_SECONDS }),
        client.sAdd(athleteIndex, record.job_id).then(() => client.expire(athleteIndex, JOB_TTL_SECONDS)),
        client.sAdd(convIndex, record.job_id).then(() => client.expire(convIndex, JOB_TTL_SECONDS)),
      ]
      if (record.topic_id) {
        const topicIndex = jobsByTopicKey(record.topic_id)
        ops.push(client.sAdd(topicIndex, record.job_id).then(() => client.expire(topicIndex, JOB_TTL_SECONDS)))
      }
      await Promise.all(ops)
    }, async () => undefined)
  }

  async listJobs(athlete: string): Promise<AssistantJobRecord[]> {
    return this.safe(async (client) => {
      const ids = await client.sMembers(jobsByAthleteKey(athlete))
      const jobs = await this.readJobsByIds(client, ids)
      return jobs.filter((job) => job.athlete === athlete)
    }, () => this.fallback.listJobs(athlete))
  }

  async findLatestJobByConversation(conversationId: string): Promise<AssistantJobRecord | undefined> {
    return this.safe(async (client) => {
      const ids = await client.sMembers(jobsByConversationKey(conversationId))
      const jobs = (await this.readJobsByIds(client, ids)).filter((job) => job.conversation_id === conversationId)
      return selectLatestJob(jobs)
    }, () => this.fallback.findLatestJobByConversation(conversationId))
  }

  async findLatestJobByTopic(topicId: string): Promise<AssistantJobRecord | undefined> {
    return this.safe(async (client) => {
      const ids = await client.sMembers(jobsByTopicKey(topicId))
      const jobs = (await this.readJobsByIds(client, ids)).filter((job) => job.topic_id === topicId)
      return selectLatestJob(jobs)
    }, () => this.fallback.findLatestJobByTopic(topicId))
  }

  async findConversationByTopic(topicId: string): Promise<TopicMappingRecord | undefined> {
    return this.safe(async (client) => {
      const conversationId = await client.get(topicByIdKey(topicId))
      if (!conversationId) return undefined
      const parsed = parseJson<TopicMappingRecord>(await client.get(topicKey(conversationId)))
      if (parsed) {
        await this.fallback.setTopic(parsed)
        return parsed
      }
      return undefined
    }, () => this.fallback.findConversationByTopic(topicId))
  }
}
