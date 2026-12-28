import { randomUUID } from 'node:crypto'
import { AppError } from '../middleware/errorHandler'
import { assertPromptAllowed, type GuardrailConfig } from './litellmGuardrails'
import {
  DEFAULT_WEBHOOK_MAX_SKEW_SECONDS,
  buildInboundWebhookMessage,
  getSignedLobeHubWebhook,
  parseLobeHubCallback,
  postSignedLobeHubWebhook,
  verifyLobeHubWebhook,
  type LobeHubCallbackEvent,
} from './lobehubWebhook'

import {
  InMemoryLobeHubStore,
  ValkeyLobeHubStore,
  isTerminalJobStatus,
  type AssistantJobRecord,
  type AssistantJobStatus,
  type AssistantProposalRecord,
  type LobeHubStore,
  type TopicMappingRecord,
} from './lobehubStore'
import {
  isInternalMetaMessage,
  isPlaceholderAssistantText,
  mapMessagesToTurns,
  messageContentText,
  messageErrorText,
  normalizeMessageRole,
  type AssistantHistoryTurnRecord,
} from './lobehubMessages'

export {
  InMemoryLobeHubStore,
  ValkeyLobeHubStore,
  isTerminalJobStatus,
  type AssistantHistoryTurnRecord,
  type AssistantJobRecord,
  type AssistantJobStatus,
  type AssistantProposalRecord,
  type LobeHubStore,
  type TopicMappingRecord,
}

export interface AssistantConversationRecord {
  id: string
  kind: 'web'
  shared: boolean
  scope: string
  updated_at: string
  label: string
  topic_id?: string
}

export interface LobeHubConfig {
  baseUrl: string
  botId: string
  webhookSecret: string
  agentId?: string
  maxSkewSeconds: number
  timeoutMs: number
}

const DEFAULT_LOBEHUB_BASE_URL = 'http://lobechat.powerlifting.svc.cluster.local:3210'
const DEFAULT_WEBHOOK_OWNER_ID = 'nolift-portal'
const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_POLL_TIMEOUT_MS = 15 * 60_000
const DEFAULT_POLL_INTERVAL_MS = 250

export function readLobeHubConfig(env: NodeJS.ProcessEnv = process.env): LobeHubConfig {
  const baseUrl = (env.LOBEHUB_BASE_URL || DEFAULT_LOBEHUB_BASE_URL).trim().replace(/\/+$/, '')
  const botId = (env.LOBEHUB_BOT_ID || '').trim()
  const webhookSecret = (env.LOBEHUB_WEBHOOK_SECRET || '').trim()
  const agentId = (env.LOBEHUB_AGENT_ID || '').trim() || undefined
  const parsedSkew = Number(env.LOBEHUB_WEBHOOK_MAX_SKEW_SECONDS)
  const maxSkewSeconds = Number.isFinite(parsedSkew) && parsedSkew > 0 ? parsedSkew : DEFAULT_WEBHOOK_MAX_SKEW_SECONDS
  const parsedTimeout = Number(env.LOBEHUB_REQUEST_TIMEOUT_MS)
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : DEFAULT_TIMEOUT_MS
  return { baseUrl, botId, webhookSecret, agentId, maxSkewSeconds, timeoutMs }
}

export function extractLatestUserText(messages: unknown[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!message || typeof message !== 'object') continue
    const record = message as Record<string, unknown>
    if (record.role && record.role !== 'user') continue
    if (typeof record.content === 'string') return record.content
    if (Array.isArray(record.content)) {
      const joined = record.content
        .map((part) => {
          if (typeof part === 'string') return part
          if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
            return (part as Record<string, unknown>).text as string
          }
          return ''
        })
        .filter(Boolean)
        .join('\n')
      if (joined) return joined
    }
  }
  return ''
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function extractTopicId(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const record = body as Record<string, unknown>
  const nested = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : undefined
  const topic = record.topic && typeof record.topic === 'object' ? (record.topic as Record<string, unknown>) : undefined
  return (
    asString(record.topicId) ??
    asString(record.topic_id) ??
    asString(record.threadId) ??
    asString(record.id) ??
    asString(nested?.topicId) ??
    asString(nested?.topic_id) ??
    asString(nested?.threadId) ??
    asString(nested?.id) ??
    asString(topic?.id)
  )
}

function extractMessages(body: unknown): { messages: Array<Record<string, unknown>>; nextBefore?: string } {
  if (Array.isArray(body)) {
    return { messages: body.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')) }
  }
  if (!body || typeof body !== 'object') return { messages: [] }
  const record = body as Record<string, unknown>
  const nested = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : undefined
  const rawList = Array.isArray(record.messages)
    ? record.messages
    : Array.isArray(record.items)
      ? record.items
      : Array.isArray(nested?.messages)
        ? nested.messages
        : Array.isArray(nested?.items)
          ? nested.items
          : Array.isArray(record.data)
            ? record.data
            : []
  const nextBefore = asString(record.next_before) ?? asString(record.nextBefore) ?? asString(nested?.next_before) ?? asString(nested?.nextBefore)
  return {
    messages: rawList.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')),
    nextBefore,
  }
}

function isPendingMessageStatus(status: string | undefined): boolean {
  if (!status) return false
  const lowered = status.toLowerCase()
  return ['queued', 'starting', 'running', 'pending', 'working', 'accepted', 'in_progress'].includes(lowered)
}

function isFailureMessageStatus(status: string | undefined): boolean {
  if (!status) return false
  const lowered = status.toLowerCase()
  return ['failed', 'error', 'errored', 'cancelled', 'canceled', 'aborted', 'uncertain'].includes(lowered)
}

function webhookOwnerId(): string {
  return (process.env.LOBEHUB_WEBHOOK_OWNER_ID || '').trim() || DEFAULT_WEBHOOK_OWNER_ID
}

function normalizeCallbackStatus(
  status: string | undefined,
  event: LobeHubCallbackEvent,
  content?: string,
): AssistantJobStatus {
  if (!status) {
    if (event === 'bot.message.created' || event === 'bot.message.updated') {
      if (content !== undefined && isPlaceholderAssistantText(content)) {
        return 'running'
      }
      return content !== undefined ? 'succeeded' : 'running'
    }
    return 'succeeded'
  }
  const lowered = status.toLowerCase()
  if (['queued', 'starting', 'running', 'succeeded', 'failed', 'cancel_requested', 'cancelled', 'uncertain'].includes(lowered)) {
    if (lowered === 'succeeded' && content !== undefined && isPlaceholderAssistantText(content)) {
      return 'running'
    }
    return lowered as AssistantJobStatus
  }
  if (lowered === 'completed' || lowered === 'done' || lowered === 'ok') {
    return content !== undefined && isPlaceholderAssistantText(content) ? 'running' : 'succeeded'
  }
  if (lowered === 'error' || lowered === 'errored') return 'failed'
  if (lowered === 'canceled' || lowered === 'aborted') return 'cancelled'
  return 'running'
}

function scopeLabel(scope: string): string {
  return scope
    .split('-')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : part))
    .join(' ')
}

function publicJob(job: AssistantJobRecord) {
  return {
    id: job.id,
    job_id: job.job_id,
    status: job.status,
    topic_id: job.topic_id,
    conversation_id: job.conversation_id,
    ...(job.compact !== undefined ? { compact: job.compact } : {}),
    ...(job.error !== undefined ? { error: job.error } : {}),
    ...(job.result !== undefined ? { result: job.result } : {}),
    proposals: job.proposals,
    ...(job.activity !== undefined ? { activity: job.activity } : {}),
    ...(job.progress !== undefined ? { progress: job.progress } : {}),
  }
}

export interface LobeHubAdapterOptions {
  store?: LobeHubStore
  config?: () => LobeHubConfig
  guardrailConfig?: () => GuardrailConfig
  fetchImpl?: () => typeof fetch
  nowSeconds?: () => number
}

export function createLobeHubAdapter(options?: LobeHubAdapterOptions) {
  const store = options?.store ?? new InMemoryLobeHubStore()
  const getConfig = options?.config ?? (() => readLobeHubConfig())
  const getFetch = options?.fetchImpl ?? (() => globalThis.fetch)
  const getNowSeconds = options?.nowSeconds ?? (() => Math.floor(Date.now() / 1000))

  function requireWebhookConfig(): LobeHubConfig {
    const config = getConfig()
    if (!config.baseUrl || !config.botId || !config.webhookSecret) {
      throw new AppError('LobeHub Custom Webhook is not configured', 503, 'LOBEHUB_UNAVAILABLE')
    }
    return config
  }

  async function ensureTopic(conversationId: string, scope: { athlete: string; person: string; scope: string; label?: string }): Promise<string> {
    const existing = await store.getTopic(conversationId)
    if (existing?.topicId) return existing.topicId

    const now = new Date().toISOString()
    await store.setTopic({
      conversationId,
      topicId: conversationId,
      athlete: scope.athlete,
      person: scope.person,
      scope: scope.scope,
      label: scope.label || scopeLabel(scope.scope),
      updatedAt: now,
    })
    return conversationId
  }

  async function dispatchWebhook(params: {
    config: LobeHubConfig
    conversationId: string
    topicId: string
    jobId: string
    text: string
    athlete: string
    person: string
    scope: string
    kind: 'chat' | 'domain'
    payload?: Record<string, unknown>
  }): Promise<unknown> {
    const response = await postSignedLobeHubWebhook({
      baseUrl: params.config.baseUrl,
      botId: params.config.botId,
      secret: params.config.webhookSecret,
      timestampSeconds: getNowSeconds(),
      fetchImpl: getFetch(),
      timeoutMs: params.config.timeoutMs,
      payload: buildInboundWebhookMessage({
        id: params.jobId,
        conversationId: params.conversationId,
        text: params.text,
        userId: webhookOwnerId(),
        userName: params.athlete,
      }),
    })
    if (response.status < 200 || response.status >= 300) {
      throw new AppError(`LobeHub webhook rejected request (${response.status})`, 502, 'LOBEHUB_WEBHOOK_ERROR', response.body)
    }
    return response.body
  }

  async function applyImmediateWebhookResult(job: AssistantJobRecord, body: unknown): Promise<void> {
    if (!body || typeof body !== 'object') return
    const record = body as Record<string, unknown>
    const returnedTopicId = extractTopicId(record)
    if (returnedTopicId && returnedTopicId !== job.topic_id) {
      job.topic_id = returnedTopicId
      await store.setTopic({
        conversationId: job.conversation_id,
        topicId: returnedTopicId,
        athlete: job.athlete,
        person: job.person,
        scope: job.conversation_id.split(':').slice(4).join(':') || 'general',
        label: scopeLabel(job.conversation_id.split(':').slice(4).join(':') || 'general'),
        updatedAt: new Date().toISOString(),
      })
    }
    const status = asString(record.status)
    if (status) {
      job.status = normalizeCallbackStatus(status, 'bot.message.updated')
    }
    const content = typeof record.reply === 'string'
      ? record.reply
      : typeof record.content === 'string'
        ? record.content
        : record.result && typeof record.result === 'object' && typeof (record.result as Record<string, unknown>).content === 'string'
          ? ((record.result as Record<string, unknown>).content as string)
          : undefined
    if (content !== undefined && !isPlaceholderAssistantText(content)) {
      job.result = { content }
      if (!status) job.status = 'succeeded'
    } else if (content !== undefined && !status) {
      job.status = 'running'
    }
    const error = typeof record.error === 'string' ? record.error : undefined
    if (error) job.error = error
    job.updated_at = new Date().toISOString()
    await store.setJob(job)
  }

  async function clearTopic(
    conversationId: string,
    scope: { athlete: string; person: string; scope: string },
  ) {
    const existing = await store.getTopic(conversationId)
    const config = getConfig()
    if (existing?.topicId && config.botId && config.webhookSecret) {
      const response = await postSignedLobeHubWebhook({
        baseUrl: config.baseUrl,
        botId: config.botId,
        secret: config.webhookSecret,
        timestampSeconds: getNowSeconds(),
        fetchImpl: getFetch(),
        timeoutMs: config.timeoutMs,
        payload: buildInboundWebhookMessage({
          id: randomUUID(),
          conversationId,
          text: '/new',
          userId: webhookOwnerId(),
          userName: scope.athlete,
        }),
      })
      if (response.status < 200 || response.status >= 300) {
        throw new AppError(`LobeHub topic reset failed (${response.status})`, 502, 'LOBEHUB_WEBHOOK_ERROR', response.body)
      }
      const nextTopicId = extractTopicId(response.body)
      if (nextTopicId && nextTopicId !== existing.topicId) {
        await store.setTopic({
          ...existing,
          topicId: nextTopicId,
          updatedAt: new Date().toISOString(),
        })
        return { ok: true, cleared: true, command: '/new', conversation_id: conversationId, topic_id: nextTopicId }
      }
    }
    await store.deleteTopic(conversationId)
    return { ok: true, cleared: true, command: '/new', conversation_id: conversationId }
  }

  async function compactTopic(
    conversationId: string,
    scope: { athlete: string; person: string; scope: string; instructions?: string },
  ) {
    const commandText = scope.instructions?.trim() ? `/compact ${scope.instructions.trim()}` : '/compact'
    if (scope.instructions?.trim()) {
      await assertPromptAllowed(scope.instructions.trim(), {
        config: options?.guardrailConfig?.(),
        fetchImpl: getFetch(),
        userId: scope.person,
      })
    }
    const config = requireWebhookConfig()
    const topicId = await ensureTopic(conversationId, scope)
    const now = new Date().toISOString()
    const jobId = randomUUID()
    const job: AssistantJobRecord = {
      id: jobId,
      job_id: jobId,
      status: 'queued',
      athlete: scope.athlete,
      person: scope.person,
      conversation_id: conversationId,
      topic_id: topicId,
      kind: 'chat',
      compact: true,
      created_at: now,
      updated_at: now,
      proposals: [],
    }
    await store.setJob(job)
    const responseBody = await dispatchWebhook({
      config,
      conversationId,
      topicId,
      jobId,
      text: commandText,
      athlete: scope.athlete,
      person: scope.person,
      scope: scope.scope,
      kind: 'chat',
      payload: { action: 'compact', compact: true, command: '/compact' },
    })
    await applyImmediateWebhookResult(job, responseBody)
    return publicJob(job)
  }

  async function submitTurn(params: {
    conversationId: string
    athlete: string
    person: string
    scope: string
    messages: unknown[]
    context?: Record<string, unknown>
    model?: string
    reasoning_effort?: string
  }) {
    const userText = extractLatestUserText(params.messages)
    const trimmed = userText.trim()
    if (trimmed === '/clear' || trimmed === '/new') {
      const cleared = await clearTopic(params.conversationId, {
        athlete: params.athlete,
        person: params.person,
        scope: params.scope,
      })
      const id = randomUUID()
      return {
        statusCode: 200,
        body: {
          id,
          job_id: id,
          status: 'succeeded' as const,
          conversation_id: params.conversationId,
          topic_id: cleared.topic_id,
          result: { content: 'Conversation cleared.' },
          proposals: [],
        },
      }
    }
    if (trimmed === '/compact' || trimmed.startsWith('/compact ')) {
      const instructions = trimmed === '/compact' ? undefined : trimmed.slice('/compact'.length).trim()
      const job = await compactTopic(params.conversationId, {
        athlete: params.athlete,
        person: params.person,
        scope: params.scope,
        instructions,
      })
      return { statusCode: 202, body: job }
    }

    await assertPromptAllowed(userText, {
      config: options?.guardrailConfig?.(),
      fetchImpl: getFetch(),
      userId: params.person,
    })

    const config = requireWebhookConfig()
    const topicId = await ensureTopic(params.conversationId, {
      athlete: params.athlete,
      person: params.person,
      scope: params.scope,
    })
    const now = new Date().toISOString()
    const jobId = randomUUID()
    const job: AssistantJobRecord = {
      id: jobId,
      job_id: jobId,
      status: 'queued',
      athlete: params.athlete,
      person: params.person,
      conversation_id: params.conversationId,
      topic_id: topicId,
      kind: 'chat',
      created_at: now,
      updated_at: now,
      proposals: [],
    }
    await store.setJob(job)
    const responseBody = await dispatchWebhook({
      config,
      conversationId: params.conversationId,
      topicId,
      jobId,
      text: userText,
      athlete: params.athlete,
      person: params.person,
      scope: params.scope,
      kind: 'chat',
      payload: {
        messages: params.messages,
        surface: params.scope,
        ...(params.context ? { context: params.context } : {}),
        ...(params.model ? { model: params.model } : {}),
        ...(params.reasoning_effort ? { reasoning_effort: params.reasoning_effort } : {}),
      },
    })
    await applyImmediateWebhookResult(job, responseBody)
    return { statusCode: 202, body: publicJob(job) }
  }

  async function submitDomainJob(params: {
    athlete: string
    person: string
    domain: string
    operation: string
    arguments: Record<string, unknown>
    prompt?: string
  }) {
    const jobId = randomUUID()
    const conversationId = `powerlifting:${params.athlete}:domain:${params.domain}:${jobId}`
    const prompt = params.prompt || JSON.stringify({
      kind: 'domain',
      domain: params.domain,
      operation: params.operation,
      arguments: params.arguments,
      athlete: params.athlete,
    })
    await assertPromptAllowed(prompt, {
      config: options?.guardrailConfig?.(),
      fetchImpl: getFetch(),
      userId: params.person,
    })
    const config = requireWebhookConfig()
    const topicId = await ensureTopic(conversationId, {
      athlete: params.athlete,
      person: params.person,
      scope: params.domain,
      label: `${params.domain}:${params.operation}`,
    })
    const now = new Date().toISOString()
    const job: AssistantJobRecord = {
      id: jobId,
      job_id: jobId,
      status: 'queued',
      athlete: params.athlete,
      person: params.person,
      conversation_id: conversationId,
      topic_id: topicId,
      kind: 'domain',
      created_at: now,
      updated_at: now,
      proposals: [],
    }
    await store.setJob(job)
    const responseBody = await dispatchWebhook({
      config,
      conversationId,
      topicId,
      jobId,
      text: prompt,
      athlete: params.athlete,
      person: params.person,
      scope: params.domain,
      kind: 'domain',
      payload: {
        domain: params.domain,
        operation: params.operation,
        arguments: params.arguments,
      },
    })
    await applyImmediateWebhookResult(job, responseBody)
    return publicJob(job)
  }

  async function fetchTopicHistory(
    conversationId: string,
    params: { athlete: string; person: string; limit?: string; before?: string },
  ) {
    const topic = await store.getTopic(conversationId)
    if (topic && topic.athlete !== params.athlete) {
      throw new AppError('Unknown conversation', 404, 'NOT_FOUND')
    }
    const config = requireWebhookConfig()
    const response = await getSignedLobeHubWebhook({
      baseUrl: config.baseUrl,
      botId: config.botId,
      secret: config.webhookSecret,
      conversationId,
      isDirect: true,
      limit: params.limit,
      before: params.before,
      timestampSeconds: getNowSeconds(),
      fetchImpl: getFetch(),
      timeoutMs: config.timeoutMs,
    })
    if (response.status < 200 || response.status >= 300) {
      throw new AppError(`Failed to load LobeHub topic history (${response.status})`, 502, 'LOBEHUB_TOPIC_ERROR')
    }
    const returnedTopicId = extractTopicId(response.body)
    const resolvedTopicId = returnedTopicId ?? topic?.topicId
    if (returnedTopicId) {
      const scope = conversationId.split(':').slice(4).join(':') || 'general'
      await store.setTopic({
        conversationId,
        topicId: returnedTopicId,
        athlete: topic?.athlete ?? params.athlete,
        person: topic?.person ?? params.person,
        scope: topic?.scope ?? scope,
        label: topic?.label ?? scopeLabel(scope),
        updatedAt: new Date().toISOString(),
      })
    }
    const { messages, nextBefore } = extractMessages(response.body)
    const rawTurns = mapMessagesToTurns(messages)
    const turns = await Promise.all(rawTurns.map(async (turn) => {
      const job = await store.getJob(turn.id)
      if (job && job.athlete === params.athlete) {
        return { ...turn, job_id: job.job_id }
      }
      return turn
    }))
    return {
      conversation_id: conversationId,
      topic_id: resolvedTopicId,
      turns,
      ...(nextBefore ? { next_before: nextBefore } : {}),
    }
  }

  async function listConversations(athlete: string, person: string): Promise<{ conversations: AssistantConversationRecord[] }> {
    const topics = await store.listTopics(athlete, person)
    const conversations: AssistantConversationRecord[] = topics.map((topic) => ({
      id: topic.conversationId,
      kind: 'web',
      shared: false,
      scope: topic.scope,
      updated_at: topic.updatedAt,
      label: topic.label,
      topic_id: topic.topicId,
    }))
    return { conversations }
  }

  async function requireOwnedJob(jobId: string, athlete: string): Promise<AssistantJobRecord> {
    const job = await store.getJob(jobId)
    if (!job || job.athlete !== athlete) {
      throw new AppError('Job not found', 404, 'NOT_FOUND')
    }
    return job
  }

  async function refreshJobFromMessages(job: AssistantJobRecord): Promise<AssistantJobRecord> {
    if (isTerminalJobStatus(job.status) || !job.conversation_id) return job
    const config = getConfig()
    if (!config.baseUrl || !config.botId || !config.webhookSecret) return job
    let response: { status: number; body: unknown }
    try {
      response = await getSignedLobeHubWebhook({
        baseUrl: config.baseUrl,
        botId: config.botId,
        secret: config.webhookSecret,
        conversationId: job.conversation_id,
        isDirect: true,
        timestampSeconds: getNowSeconds(),
        fetchImpl: getFetch(),
        timeoutMs: config.timeoutMs,
      })
    } catch {
      return job
    }
    if (response.status < 200 || response.status >= 300) return job
    const returnedTopicId = extractTopicId(response.body)
    if (returnedTopicId && returnedTopicId !== job.topic_id) {
      job.topic_id = returnedTopicId
      await store.setJob(job)
    }
    const { messages } = extractMessages(response.body)
    const sentIndex = messages.findIndex((msg) => asString(msg.id) === job.job_id || asString(msg.messageId) === job.job_id)
    const jobCreatedMs = Date.parse(job.created_at)
    const slice = sentIndex >= 0
      ? messages.slice(sentIndex + 1)
      : messages.filter((msg) => {
          const replyTo = asString(msg.replyTo) ?? asString(msg.reply_to)
          if (replyTo && replyTo === job.job_id) return true
          const rawCreated = msg.createdAt ?? msg.created_at ?? msg.timestamp
          const msgCreatedMs = typeof rawCreated === 'number' && Number.isFinite(rawCreated)
            ? rawCreated
            : typeof rawCreated === 'string'
              ? Date.parse(rawCreated)
              : Number.NaN
          return Number.isFinite(jobCreatedMs) && Number.isFinite(msgCreatedMs) && msgCreatedMs >= jobCreatedMs
        })
    for (let index = slice.length - 1; index >= 0; index -= 1) {
      const msg = slice[index]
      const msgId = asString(msg.id) ?? asString(msg.messageId)
      if (msgId === job.job_id) continue
      const role = normalizeMessageRole(msg)
      const isBot = msg.isBot === true
      if (!isBot && role !== 'assistant') continue
      const status = asString(msg.status)
      const error = messageErrorText(msg)
      if (isFailureMessageStatus(status) || (error && !isPendingMessageStatus(status))) {
        job.status = normalizeCallbackStatus(status || 'failed', 'bot.message.updated')
        if (error) job.error = error
        job.updated_at = new Date().toISOString()
        await store.setJob(job)
        return job
      }
      if (isPendingMessageStatus(status)) return job
      const text = messageContentText(msg)
      if (isInternalMetaMessage(text)) continue
      if (isPlaceholderAssistantText(text)) return job
      job.result = { content: text }
      job.status = 'succeeded'
      job.updated_at = new Date().toISOString()
      await store.setJob(job)
      return job
    }
    return job
  }

  async function getJob(jobId: string, athlete: string) {
    const job = await refreshJobFromMessages(await requireOwnedJob(jobId, athlete))
    return publicJob(job)
  }

  async function getJobResult(jobId: string, athlete: string) {
    const job = await refreshJobFromMessages(await requireOwnedJob(jobId, athlete))
    return {
      statusCode: isTerminalJobStatus(job.status) ? 200 : 202,
      body: publicJob(job),
    }
  }

  async function cancelJob(jobId: string, athlete: string, person: string) {
    const job = await requireOwnedJob(jobId, athlete)
    if (!isTerminalJobStatus(job.status)) {
      job.status = 'cancelled'
      job.updated_at = new Date().toISOString()
      await store.setJob(job)
      const config = getConfig()
      if (job.topic_id && config.botId && config.webhookSecret) {
        await postSignedLobeHubWebhook({
          baseUrl: config.baseUrl,
          botId: config.botId,
          secret: config.webhookSecret,
          timestampSeconds: getNowSeconds(),
          fetchImpl: getFetch(),
          timeoutMs: config.timeoutMs,
          payload: buildInboundWebhookMessage({
            id: randomUUID(),
            conversationId: job.conversation_id,
            text: '/stop',
            userId: webhookOwnerId(),
            userName: athlete,
          }),
        }).catch(() => undefined)
      }
    }
    return publicJob(job)
  }

  async function handleWebhookCallback(params: {
    rawBody: string | Buffer
    signatureHeader?: string
    timestampHeader?: string
  }): Promise<{ statusCode: number; body: Record<string, unknown> }> {
    const config = getConfig()
    const verification = verifyLobeHubWebhook(
      params.rawBody,
      params.signatureHeader,
      params.timestampHeader,
      config.webhookSecret,
      { nowSeconds: getNowSeconds(), maxSkewSeconds: config.maxSkewSeconds },
    )
    if (!verification.ok) {
      return {
        statusCode: verification.reason === 'missing_secret' ? 503 : 401,
        body: { ok: false, error: verification.reason },
      }
    }

    const rawText = typeof params.rawBody === 'string' ? params.rawBody : params.rawBody.toString('utf8')
    let parsed: unknown
    try {
      parsed = JSON.parse(rawText)
    } catch {
      return { statusCode: 400, body: { ok: false, error: 'invalid_json' } }
    }

    const callback = parseLobeHubCallback(parsed)
    if (!callback) {
      return { statusCode: 400, body: { ok: false, error: 'unsupported_event' } }
    }

    if (callback.event === 'bot.ping') {
      return { statusCode: 200, body: { ok: true, event: callback.event } }
    }

    const now = new Date().toISOString()
    if (callback.topicId && callback.conversationId) {
      const existingTopic = await store.getTopic(callback.conversationId)
      if (existingTopic) {
        await store.setTopic({ ...existingTopic, topicId: callback.topicId, updatedAt: now })
      }
    }

    const job = (callback.jobId ? await store.getJob(callback.jobId) : undefined)
      ?? (callback.replyTo ? await store.getJob(callback.replyTo) : undefined)
      ?? (callback.conversationId ? await store.findLatestJobByConversation(callback.conversationId) : undefined)
      ?? (callback.topicId ? await store.findLatestJobByTopic(callback.topicId) : undefined)

    if (!job) {
      return { statusCode: 200, body: { ok: true, event: callback.event, matched: false } }
    }

    if (callback.topicId) job.topic_id = callback.topicId
    const hasMeaningfulContent = callback.content !== undefined && !isPlaceholderAssistantText(callback.content)
    if (!isTerminalJobStatus(job.status) || callback.event === 'bot.message.updated') {
      if (job.status !== 'cancelled') {
        job.status = normalizeCallbackStatus(callback.status, callback.event, callback.content)
      }
    }
    if (hasMeaningfulContent) job.result = { content: callback.content }
    if (callback.error !== undefined) job.error = callback.error
    if (callback.compact !== undefined) job.compact = callback.compact
    if (callback.proposals !== undefined) {
      job.proposals = callback.proposals as AssistantProposalRecord[]
    }
    if (callback.activity !== undefined) job.activity = callback.activity
    if (callback.progress !== undefined) job.progress = callback.progress
    job.updated_at = now
    await store.setJob(job)

    return {
      statusCode: 200,
      body: { ok: true, event: callback.event, matched: true, job_id: job.job_id, status: job.status },
    }
  }

  async function waitForJob(jobId: string, athlete: string, timeoutMs = DEFAULT_POLL_TIMEOUT_MS): Promise<unknown> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const job = await refreshJobFromMessages(await requireOwnedJob(jobId, athlete))
      if (isTerminalJobStatus(job.status)) {
        if (job.status !== 'succeeded') {
          throw new Error(`Job ${job.status}: ${job.error || 'unknown error'}`)
        }
        const content = job.result?.content
        if (typeof content === 'string') {
          try { return JSON.parse(content) } catch { return content }
        }
        return job.result ?? job
      }
      await new Promise((resolve) => setTimeout(resolve, DEFAULT_POLL_INTERVAL_MS))
    }
    throw new Error(`Job ${jobId} timed out waiting for LobeHub callback`)
  }

  async function decideProposal(
    proposalId: string,
    decision: 'approved' | 'rejected',
    athlete: string,
    person: string,
    target?: string,
  ): Promise<AssistantProposalRecord> {
    let matchedJob: AssistantJobRecord | undefined
    let matchedProposal: AssistantProposalRecord | undefined
    for (const job of await store.listJobs(athlete)) {
      const found = job.proposals.find((proposal) => proposal.id === proposalId)
      if (found) {
        matchedJob = job
        matchedProposal = found
        break
      }
    }
    if (!matchedJob || !matchedProposal) {
      throw new AppError('Proposal not found', 404, 'NOT_FOUND')
    }
    matchedProposal.state = decision
    if (target) matchedProposal.target_id = target
    matchedJob.updated_at = new Date().toISOString()
    await store.setJob(matchedJob)

    const config = getConfig()
    if (matchedJob.topic_id && config.botId && config.webhookSecret) {
      await postSignedLobeHubWebhook({
        baseUrl: config.baseUrl,
        botId: config.botId,
        secret: config.webhookSecret,
        timestampSeconds: getNowSeconds(),
        fetchImpl: getFetch(),
        timeoutMs: config.timeoutMs,
        payload: buildInboundWebhookMessage({
          id: randomUUID(),
          conversationId: matchedJob.conversation_id,
          text: decision === 'approved'
            ? `/proposal approve ${proposalId}${target ? ` ${target}` : ''}`
            : `/proposal reject ${proposalId}`,
          userId: webhookOwnerId(),
          userName: athlete,
        }),
      }).catch(() => undefined)
    }
    return matchedProposal
  }

  return {
    store,
    ensureTopic,
    clearTopic,
    compactTopic,
    submitTurn,
    submitDomainJob,
    fetchTopicHistory,
    listConversations,
    getJob,
    getJobResult,
    cancelJob,
    handleWebhookCallback,
    waitForJob,
    decideProposal,
  }
}

export const defaultLobeHubAdapter = createLobeHubAdapter({ store: new ValkeyLobeHubStore() })
