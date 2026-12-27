import { createHmac, timingSafeEqual } from 'node:crypto'

export const DEFAULT_WEBHOOK_MAX_SKEW_SECONDS = 300
export const LOBEHUB_CALLBACK_EVENTS = ['bot.message.created', 'bot.message.updated', 'bot.ping'] as const
export type LobeHubCallbackEvent = (typeof LOBEHUB_CALLBACK_EVENTS)[number]

export interface SignedWebhookHeaders {
  signature: string
  timestamp: string
}

export type WebhookVerificationResult =
  | { ok: true; timestamp: number }
  | {
      ok: false
      reason: 'missing_secret' | 'missing_headers' | 'invalid_timestamp' | 'timestamp_out_of_range' | 'invalid_signature'
    }

export interface LobeHubInboundMessagePayload {
  type: 'message'
  message: {
    id: string
    conversationId: string
    isDirect: true
    text: string
    threadId?: string
    timestamp?: number
    user: {
      id: string
      name?: string
    }
  }
}

export interface LobeHubCallback {
  event: LobeHubCallbackEvent
  eventId?: string
  botId?: string
  topicId?: string
  conversationId?: string
  threadId?: string
  replyTo?: string
  jobId?: string
  messageId?: string
  content?: string
  status?: string
  error?: string
  createdAt?: string
  compact?: boolean
  proposals?: unknown[]
  activity?: unknown[]
  progress?: { stage: string; text: string; updated_at: string } | null
  raw: Record<string, unknown>
}

const SIGNATURE_PATTERN = /^v1=([0-9a-f]{64})$/i
const TIMESTAMP_PATTERN = /^\d+$/

export function computeLobeHubSignature(rawBody: string, secret: string, timestamp: string): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
  return `v1=${digest}`
}

export function signLobeHubWebhook(
  rawBody: string,
  secret: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): SignedWebhookHeaders {
  const timestamp = String(Math.floor(timestampSeconds))
  const signature = computeLobeHubSignature(rawBody, secret, timestamp)
  return { signature, timestamp }
}

export function verifyLobeHubWebhook(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  timestampHeader: string | undefined,
  secret: string,
  options?: { nowSeconds?: number; maxSkewSeconds?: number },
): WebhookVerificationResult {
  if (!secret) return { ok: false, reason: 'missing_secret' }
  if (!signatureHeader || !timestampHeader) return { ok: false, reason: 'missing_headers' }

  const timestampText = timestampHeader.trim()
  if (!TIMESTAMP_PATTERN.test(timestampText)) return { ok: false, reason: 'invalid_timestamp' }

  const timestamp = Number(timestampText)
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) return { ok: false, reason: 'invalid_timestamp' }

  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000)
  const maxSkewSeconds = options?.maxSkewSeconds ?? DEFAULT_WEBHOOK_MAX_SKEW_SECONDS
  if (Math.abs(nowSeconds - timestamp) > maxSkewSeconds) {
    return { ok: false, reason: 'timestamp_out_of_range' }
  }

  const match = SIGNATURE_PATTERN.exec(signatureHeader.trim())
  if (!match) return { ok: false, reason: 'invalid_signature' }

  const rawText = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8')
  const expected = computeLobeHubSignature(rawText, secret, timestampText).slice(3)
  const actualBuf = Buffer.from(match[1].toLowerCase(), 'hex')
  const expectedBuf = Buffer.from(expected.toLowerCase(), 'hex')
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return { ok: false, reason: 'invalid_signature' }
  }

  return { ok: true, timestamp }
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function extractText(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return undefined
  const parts: string[] = []
  for (const item of value) {
    if (typeof item === 'string') parts.push(item)
    else if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string') {
      parts.push((item as Record<string, unknown>).text as string)
    }
  }
  return parts.length > 0 ? parts.join('\n') : undefined
}

export function buildInboundWebhookMessage(params: {
  id: string
  conversationId: string
  text: string
  userId: string
  userName?: string
  threadId?: string
  timestampMs?: number
}): LobeHubInboundMessagePayload {
  return {
    type: 'message',
    message: {
      id: params.id,
      conversationId: params.conversationId,
      isDirect: true,
      text: params.text,
      ...(params.threadId ? { threadId: params.threadId } : {}),
      ...(params.timestampMs !== undefined ? { timestamp: params.timestampMs } : {}),
      user: {
        id: params.userId,
        ...(params.userName ? { name: params.userName } : {}),
      },
    },
  }
}

export function parseLobeHubCallback(payload: unknown): LobeHubCallback | null {
  if (!payload || typeof payload !== 'object') return null
  const raw = payload as Record<string, unknown>
  const event = asString(raw.type) ?? asString(raw.event)
  if (!event || !(LOBEHUB_CALLBACK_EVENTS as readonly string[]).includes(event)) return null

  const data = raw.data && typeof raw.data === 'object' ? (raw.data as Record<string, unknown>) : raw
  const metadata = data.metadata && typeof data.metadata === 'object'
    ? (data.metadata as Record<string, unknown>)
    : raw.metadata && typeof raw.metadata === 'object'
      ? (raw.metadata as Record<string, unknown>)
      : {}
  const message = data.message && typeof data.message === 'object' ? (data.message as Record<string, unknown>) : data

  const rawError = data.error ?? message.error ?? raw.error
  const error = typeof rawError === 'string'
    ? rawError
    : rawError && typeof rawError === 'object' && typeof (rawError as Record<string, unknown>).message === 'string'
      ? ((rawError as Record<string, unknown>).message as string)
      : undefined

  const rawProgress = data.progress ?? message.progress ?? raw.progress
  const progress = rawProgress && typeof rawProgress === 'object' && typeof (rawProgress as Record<string, unknown>).text === 'string'
    ? {
        stage: asString((rawProgress as Record<string, unknown>).stage) || 'running',
        text: (rawProgress as Record<string, unknown>).text as string,
        updated_at: asString((rawProgress as Record<string, unknown>).updated_at) || new Date().toISOString(),
      }
    : undefined

  const threadId = asString(data.threadId) ?? asString(data.thread_id) ?? asString(raw.threadId)

  return {
    event: event as LobeHubCallbackEvent,
    eventId: asString(raw.id),
    botId: asString(raw.botId),
    topicId: asString(data.topicId) ?? asString(data.topic_id) ?? asString(message.topicId) ?? asString(metadata.topicId) ?? asString(raw.topicId) ?? threadId,
    conversationId: asString(data.conversationId) ?? asString(data.conversation_id) ?? asString(metadata.conversationId) ?? asString(metadata.conversation_id),
    threadId,
    replyTo: asString(data.replyTo) ?? asString(data.reply_to),
    jobId: asString(metadata.jobId) ?? asString(metadata.job_id) ?? asString(data.jobId) ?? asString(data.job_id) ?? asString(data.correlationId) ?? asString(raw.jobId),
    messageId: asString(data.messageId) ?? asString(data.message_id) ?? asString(message.id),
    content: extractText(data.text ?? message.text ?? raw.text ?? message.content ?? data.content ?? raw.content),
    status: asString(data.status) ?? asString(message.status) ?? asString(raw.status),
    error,
    createdAt: asString(raw.createdAt) ?? asString(message.createdAt) ?? asString(message.created_at) ?? asString(data.createdAt) ?? asString(raw.timestamp),
    compact: metadata.compact === true || data.compact === true || raw.compact === true ? true : undefined,
    proposals: Array.isArray(data.proposals) ? data.proposals : Array.isArray(metadata.proposals) ? metadata.proposals : undefined,
    activity: Array.isArray(data.activity) ? data.activity : Array.isArray(metadata.activity) ? metadata.activity : undefined,
    progress,
    raw,
  }
}

export async function postSignedLobeHubWebhook(params: {
  baseUrl: string
  botId: string
  secret: string
  payload: LobeHubInboundMessagePayload | Record<string, unknown>
  timestampSeconds?: number
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<{ status: number; body: unknown; rawBody: string; headers: SignedWebhookHeaders }> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch
  const rawBody = JSON.stringify(params.payload)
  const headers = signLobeHubWebhook(rawBody, params.secret, params.timestampSeconds)
  const url = `${params.baseUrl.replace(/\/+$/, '')}/api/agent/webhooks/custom/${encodeURIComponent(params.botId)}`
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-lobehub-signature': headers.signature,
      'x-lobehub-timestamp': headers.timestamp,
    },
    body: rawBody,
    signal: AbortSignal.timeout(params.timeoutMs ?? 30_000),
  })
  const text = await response.text().catch(() => '')
  let body: unknown
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    body = { error: text }
  }
  return { status: response.status, body, rawBody, headers }
}

export async function getSignedLobeHubWebhook(params: {
  baseUrl: string
  botId: string
  secret: string
  conversationId: string
  isDirect?: boolean
  limit?: string
  before?: string
  timestampSeconds?: number
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<{ status: number; body: unknown; headers: SignedWebhookHeaders; url: string }> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch
  const pathname = `/api/agent/webhooks/custom/${encodeURIComponent(params.botId)}/messages`
  const query = new URLSearchParams()
  query.set('conversationId', params.conversationId)
  query.set('isDirect', String(params.isDirect ?? true))
  if (params.limit) query.set('limit', params.limit)
  if (params.before) query.set('before', params.before)
  const search = `?${query.toString()}`
  const headers = signLobeHubWebhook(`${pathname}${search}`, params.secret, params.timestampSeconds)
  const url = `${params.baseUrl.replace(/\/+$/, '')}${pathname}${search}`
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: {
      'x-lobehub-signature': headers.signature,
      'x-lobehub-timestamp': headers.timestamp,
    },
    signal: AbortSignal.timeout(params.timeoutMs ?? 30_000),
  })
  const text = await response.text().catch(() => '')
  let body: unknown
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    body = { error: text }
  }
  return { status: response.status, body, headers, url }
}
