import { nativeFetch } from '@/domains/auth'

export type AssistantScope = 'general' | 'session-design' | 'template-phase' | 'goals' | 'supplements' | 'biometrics' | 'research'

export type AssistantModelOverride = '' | 'pl-light' | 'pl-standard' | 'pl-strong'

export type AssistantThinkingLevel = '' | 'none' | 'low' | 'medium' | 'high'

export interface AssistantTurnOptions {
  model?: AssistantModelOverride
  reasoning_effort?: AssistantThinkingLevel
}

export interface AssistantContext {
  session_date?: string
  session_index?: number
  exercise_index?: number
  template_sk?: string
  area?: 'program'
}

export type ProposalState = 'pending' | 'approved' | 'rejected' | 'applied' | 'failed' | 'cancelled' | 'expired' | string

export interface AssistantProposal {
  id: string
  operation: string
  summary: string
  target_id: string
  destructive: boolean
  state: ProposalState
  diff: unknown
  commit_error?: string
}

export interface AssistantActivity {
  at: string
  kind: string
  model: string
  outcome: string
  label: string
}

export interface AssistantProgress {
  stage: string
  text: string
  updated_at: string
}

export type AssistantJobStatus = 'queued' | 'starting' | 'running' | 'succeeded' | 'failed' | 'cancel_requested' | 'cancelled' | 'uncertain'

export interface AssistantJob {
  id: string
  job_id: string
  status: AssistantJobStatus
  error?: string
  result?: { content?: string } | null
  proposals: AssistantProposal[]
  activity?: AssistantActivity[]
  progress?: AssistantProgress | null
}

export interface AssistantTurnContent {
  request: string
  reply: string
  progress?: AssistantProgress
  proposals?: AssistantProposal[]
}

export interface AssistantHistoryTurn {
  id: string
  status: string
  created_at: string
  summary: string
  error?: string
  content?: AssistantTurnContent
}

export interface AssistantHistory {
  conversation_id: string
  turns: AssistantHistoryTurn[]
  next_before?: string
}

export interface AssistantConversation {
  id: string
  kind: 'web' | 'discord'
  shared: boolean
  scope: string
  updated_at: string
  label: string
}

const TERMINAL: AssistantJobStatus[] = ['succeeded', 'failed', 'cancelled', 'uncertain']

export function isTerminal(status: string): boolean {
  return TERMINAL.includes(status as AssistantJobStatus)
}

function scopePath(scope: AssistantScope): string {
  return `/assistant/conversations/${encodeURIComponent(scope)}`
}

export async function submitTurn(scope: AssistantScope, message: string, context: AssistantContext, options?: AssistantTurnOptions): Promise<AssistantJob> {
  return nativeFetch<AssistantJob>(`${scopePath(scope)}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: message }],
      surface: scope,
      context,
      ...(options?.model ? { model: options.model } : {}),
      ...(options?.reasoning_effort ? { reasoning_effort: options.reasoning_effort } : {}),
    }),
  })
}

export async function fetchJob(jobId: string): Promise<AssistantJob> {
  return nativeFetch<AssistantJob>(`/assistant/jobs/${encodeURIComponent(jobId)}`)
}

export async function cancelJob(jobId: string): Promise<AssistantJob> {
  return nativeFetch<AssistantJob>(`/assistant/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
}

export interface PollTurnOptions {
  intervalMs?: number
  onUpdate?: (job: AssistantJob) => void
  isCancelled?: () => boolean
}

export async function pollTurn(jobId: string, options: PollTurnOptions = {}): Promise<AssistantJob> {
  const intervalMs = options.intervalMs ?? 1000
  for (let attempt = 0; attempt < 900; attempt += 1) {
    const job = await fetchJob(jobId)
    if (options.isCancelled?.()) return job
    options.onUpdate?.(job)
    if (isTerminal(job.status)) return job
    await new Promise(resolve => { setTimeout(resolve, intervalMs) })
  }
  throw new Error('Turn is still running. Reopen the assistant to check it.')
}

export async function fetchConversations(): Promise<AssistantConversation[]> {
  const result = await nativeFetch<{ conversations: AssistantConversation[] }>('/assistant/conversations')
  return result.conversations ?? []
}

export async function fetchHistory(scope: AssistantScope, expand?: string, conversationId?: string): Promise<AssistantHistory> {
  const params = new URLSearchParams({ limit: '20' })
  if (expand) params.set('expand', expand)
  const query = params.toString()
  const path = conversationId
    ? `/assistant/history/${encodeURIComponent(conversationId)}${query ? `?${query}` : ''}`
    : `${scopePath(scope)}/history${query ? `?${query}` : ''}`
  return nativeFetch<AssistantHistory>(path)
}

export async function approveProposal(id: string, target?: string): Promise<AssistantProposal> {
  return nativeFetch<AssistantProposal>(`/assistant/proposals/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(target ? { target } : {}),
  })
}

export async function rejectProposal(id: string): Promise<AssistantProposal> {
  return nativeFetch<AssistantProposal>(`/assistant/proposals/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
}
