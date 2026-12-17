import api from './http'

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

export interface AssistantJob {
  compact?: boolean
  id: string
  job_id: string
  status: 'queued' | 'starting' | 'running' | 'succeeded' | 'failed' | 'cancel_requested' | 'cancelled' | 'uncertain'
  error?: string
  result?: { content?: string } | null
  proposals: AssistantProposal[]
  activity?: AssistantActivity[]
  progress?: AssistantProgress | null
}

export interface AssistantHistoryTurn {
  id: string
  status: string
  created_at: string
  summary: string
  error?: string
  content?: { request: string; reply: string; progress?: AssistantProgress; proposals?: AssistantProposal[] }
}

export interface AssistantHistory {
  conversation_id: string
  turns: AssistantHistoryTurn[]
  next_before?: string
}

const TERMINAL = ['succeeded', 'failed', 'cancelled', 'uncertain']

export function isTerminal(status: string): boolean {
  return TERMINAL.includes(status)
}

function scopePath(scope: AssistantScope): string {
  return `/assistant/conversations/${encodeURIComponent(scope)}`
}

export function notifyHistoryChanged(scope: AssistantScope) {
  window.dispatchEvent(new Event(`assistant-history-changed:${scope}`))
}

export function onHistoryChanged(scope: AssistantScope, refresh: () => void) {
  const event = `assistant-history-changed:${scope}`
  window.addEventListener(event, refresh)
  return () => window.removeEventListener(event, refresh)
}

export async function clearConversation(scope: AssistantScope): Promise<void> {
  await api.post(`${scopePath(scope)}/clear`)
}

export async function submitTurn(scope: AssistantScope, message: string, context: AssistantContext, options?: AssistantTurnOptions): Promise<AssistantJob> {
  const response = await api.post<AssistantJob>(`${scopePath(scope)}/turns`, {
    messages: [{ role: 'user', content: message }],
    surface: scope,
    context,
    ...(options?.model ? { model: options.model } : {}),
    ...(options?.reasoning_effort ? { reasoning_effort: options.reasoning_effort } : {}),
  })
  return response.data
}

export async function fetchJob(jobId: string): Promise<AssistantJob> {
  const response = await api.get<AssistantJob>(`/assistant/jobs/${encodeURIComponent(jobId)}`)
  return response.data
}

export async function cancelJob(jobId: string): Promise<AssistantJob> {
  const response = await api.post<AssistantJob>(`/assistant/jobs/${encodeURIComponent(jobId)}/cancel`, {})
  return response.data
}

export async function pollTurn(jobId: string, onUpdate: (job: AssistantJob) => void, isCancelled: () => boolean): Promise<AssistantJob> {
  for (let attempt = 0; attempt < 900; attempt += 1) {
    const job = await fetchJob(jobId)
    if (isCancelled()) return job
    onUpdate(job)
    if (isTerminal(job.status)) return job
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error('Turn is still running. Reopen the assistant to check it.')
}

export interface AssistantConversation {
  id: string
  kind: 'web' | 'discord'
  shared: boolean
  scope: string
  updated_at: string
  label: string
}

export async function fetchConversations(): Promise<AssistantConversation[]> {
  const response = await api.get<{ conversations: AssistantConversation[] }>('/assistant/conversations')
  return response.data.conversations
}

export async function fetchHistory(scope: AssistantScope, expand?: string, conversationId?: string): Promise<AssistantHistory> {
  const path = conversationId ? `/assistant/history/${encodeURIComponent(conversationId)}` : `${scopePath(scope)}/history`
  const response = await api.get<AssistantHistory>(path, {
    params: { limit: 20, ...(expand ? { expand } : {}) },
  })
  return response.data
}

export async function approveProposal(id: string, target?: string): Promise<AssistantProposal> {
  const response = await api.post<AssistantProposal>(`/assistant/proposals/${encodeURIComponent(id)}/approve`, target ? { target } : {})
  return response.data
}

export async function rejectProposal(id: string): Promise<AssistantProposal> {
  const response = await api.post<AssistantProposal>(`/assistant/proposals/${encodeURIComponent(id)}/reject`, {})
  return response.data
}

export function errorMessage(error: unknown): string {
  const body = (error as { response?: { data?: { detail?: string; error?: string } } })?.response?.data
  return body?.detail || body?.error || (error as Error)?.message || 'Request failed'
}
