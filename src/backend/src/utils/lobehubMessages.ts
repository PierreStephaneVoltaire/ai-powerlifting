import { randomUUID } from 'node:crypto'
import type { AssistantProposalRecord } from './lobehubStore'

export interface AssistantHistoryTurnRecord {
  id: string
  job_id?: string
  status: string
  created_at: string
  summary: string
  error?: string
  content?: {
    request: string
    reply: string
    progress?: { stage: string; text: string; updated_at: string }
    proposals?: AssistantProposalRecord[]
  }
}

const ENVELOPE_PATTERNS = [
  /<ADDITIONAL_METADATA\b[^>]*>[\s\S]*?<\/ADDITIONAL_METADATA>/gi,
  /<sent_at\b[^>]*\/>/gi,
  /<sent_at\b[^>]*>[\s\S]*?<\/sent_at>/gi,
  /<speaker\b[^>]*\/>/gi,
  /<speaker\b[^>]*>[\s\S]*?<\/speaker>/gi,
]

const INTERNAL_META_PATTERNS = [
  /^acknowledged\b[\s\S]*already delivered to the (?:operator|user)\b/i,
  /^acknowledged\.?$/i,
  /^already delivered to the (?:operator|user)\b/i,
]

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function stripLobeHubEnvelope(text: string): string {
  let cleaned = text
  for (const pattern of ENVELOPE_PATTERNS) {
    cleaned = cleaned.replace(pattern, '')
  }
  return cleaned.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function isPlaceholderAssistantText(text: string): boolean {
  const trimmed = text.trim()
  return trimmed === '' || trimmed === '...'
}

export function isInternalMetaMessage(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  return INTERNAL_META_PATTERNS.some((pattern) => pattern.test(trimmed))
}

export function messageContentText(message: Record<string, unknown>): string {
  const value = message.text ?? message.content
  let raw = ''
  if (typeof value === 'string') {
    raw = value
  } else if (Array.isArray(value)) {
    raw = value
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
          return (part as Record<string, unknown>).text as string
        }
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  return stripLobeHubEnvelope(raw)
}

export function normalizeMessageRole(message: Record<string, unknown>): string {
  const raw = (asString(message.role) ?? asString(message.sender) ?? 'assistant').toLowerCase()
  if (raw === 'bot' || raw === 'agent') return 'assistant'
  return raw
}

export function messageId(message: Record<string, unknown>): string {
  return asString(message.id) ?? asString(message.messageId) ?? randomUUID()
}

export function messageCreatedAtMs(message: Record<string, unknown>): number {
  const raw = message.createdAt ?? message.created_at ?? message.timestamp
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return Number.NaN
}

export function messageCreatedAt(message: Record<string, unknown>): string {
  const raw = message.createdAt ?? message.created_at ?? message.timestamp
  if (typeof raw === 'number' && Number.isFinite(raw)) return new Date(raw).toISOString()
  return asString(raw) ?? new Date().toISOString()
}

export function messageErrorText(message: Record<string, unknown>): string | undefined {
  const raw = message.error
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    return asString(obj.message) ?? asString(obj.error)
  }
  return undefined
}

function roleSortRank(role: string): number {
  if (role === 'user') return 0
  if (role === 'assistant') return 1
  return 2
}

export function sortMessagesChronologically(
  messages: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  return messages
    .map((message, index) => ({
      message,
      index,
      ts: messageCreatedAtMs(message),
      roleRank: roleSortRank(normalizeMessageRole(message)),
    }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts)
      const bValid = Number.isFinite(b.ts)
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts
      if (aValid && bValid && a.ts === b.ts && a.roleRank !== b.roleRank) return a.roleRank - b.roleRank
      return a.index - b.index
    })
    .map((entry) => entry.message)
}

function normalizeForDedupe(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase()
}

export function collapseAssistantReplies(replies: string[]): string {
  const unique: string[] = []
  const seen = new Set<string>()
  for (const raw of replies) {
    const cleaned = raw.trim()
    if (!cleaned || isPlaceholderAssistantText(cleaned) || isInternalMetaMessage(cleaned)) continue
    const key = normalizeForDedupe(cleaned)
    if (seen.has(key)) continue
    const replaced = unique.findIndex((existing) => key.startsWith(normalizeForDedupe(existing)))
    if (replaced >= 0) {
      seen.delete(normalizeForDedupe(unique[replaced]))
      unique[replaced] = cleaned
      seen.add(key)
      continue
    }
    const coveredByExisting = unique.some((existing) => normalizeForDedupe(existing).startsWith(key))
    if (coveredByExisting) continue
    unique.push(cleaned)
    seen.add(key)
  }
  return unique.join('\n\n')
}

interface PendingTurnGroup {
  id: string
  createdAt: string
  request: string
  replies: string[]
  status: string
  error?: string
  hasAssistant: boolean
}

function finalizeTurn(group: PendingTurnGroup): AssistantHistoryTurnRecord | null {
  const reply = collapseAssistantReplies(group.replies)
  if (!group.request && !reply && !group.error) return null
  const status = group.error
    ? 'failed'
    : reply
      ? (group.status && group.status !== 'running' ? group.status : 'succeeded')
      : 'running'
  return {
    id: group.id,
    status,
    created_at: group.createdAt,
    summary: (group.request || reply).slice(0, 120),
    ...(group.error ? { error: group.error } : {}),
    content: { request: group.request, reply },
  }
}

export function mapMessagesToTurns(messages: Array<Record<string, unknown>>): AssistantHistoryTurnRecord[] {
  const sorted = sortMessagesChronologically(messages)
  const turns: AssistantHistoryTurnRecord[] = []
  let current: PendingTurnGroup | null = null

  const flush = () => {
    if (!current) return
    const finalized = finalizeTurn(current)
    if (finalized) turns.push(finalized)
    current = null
  }

  for (const message of sorted) {
    const role = normalizeMessageRole(message)
    if (role !== 'user' && role !== 'assistant') continue
    const text = messageContentText(message)
    const id = messageId(message)
    const createdAt = messageCreatedAt(message)
    const error = messageErrorText(message)

    if (role === 'user') {
      flush()
      current = {
        id,
        createdAt,
        request: text,
        replies: [],
        status: 'running',
        hasAssistant: false,
      }
      continue
    }

    if (isInternalMetaMessage(text) && !error) continue

    if (!current) {
      current = {
        id,
        createdAt,
        request: '',
        replies: [],
        status: asString(message.status) || 'succeeded',
        hasAssistant: true,
      }
    }

    current.hasAssistant = true
    if (error) current.error = error
    if (!isPlaceholderAssistantText(text)) {
      current.replies.push(text)
      current.status = asString(message.status) || 'succeeded'
    } else if (!current.replies.length) {
      current.status = 'running'
    }
  }

  flush()
  return turns
}
