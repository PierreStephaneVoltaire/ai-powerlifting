import { randomUUID } from 'node:crypto'
import { operationScope, type OperationContext } from './operationScope'
import { callOperation } from './operations'
import { defaultLobeHubAdapter } from './lobehubClient'

function requiredScope(label: string): OperationContext {
  const scope = operationScope.getStore()
  if (!scope?.athlete || !scope.person) throw new Error(`Authenticated scope is required for ${label}`)
  return scope
}

export async function invokeInference(payload: Record<string, unknown>, conversationId: string): Promise<any> {
  const scope = requiredScope('inference')
  if (scope.ifJobId) throw new Error('Active domain work must use native continuation, not submit another conversation')
  const messages = Array.isArray(payload.messages) ? payload.messages : []
  const conversation = `powerlifting:${scope.athlete}:web:${scope.person}:agent-${conversationId || randomUUID()}`
  const outcome = await defaultLobeHubAdapter.submitTurn({
    conversationId: conversation,
    athlete: scope.athlete,
    person: scope.person,
    scope: `agent-${conversationId || 'inference'}`,
    messages,
    context: {
      ...(typeof payload.specialist === 'string' ? { specialist: payload.specialist } : {}),
      ...(payload.metadata && typeof payload.metadata === 'object' ? { metadata: payload.metadata } : {}),
    },
  })
  return defaultLobeHubAdapter.waitForJob(outcome.body.job_id, scope.athlete)
}

export async function coachChat(
  conversationId: string,
  message: string,
  binding?: { surface: string; template_sk: string },
): Promise<unknown> {
  const scope = requiredScope('chat')
  const outcome = await defaultLobeHubAdapter.submitTurn({
    conversationId,
    athlete: scope.athlete,
    person: scope.person,
    scope: binding?.surface || 'template-phase',
    messages: [{ role: 'user', content: message }],
    ...(binding ? { context: { template_sk: binding.template_sk } } : {}),
  })
  return defaultLobeHubAdapter.waitForJob(outcome.body.job_id, scope.athlete)
}

export function templateConversation(athlete: string, person: string, sk?: string, chatId?: string): string {
  return `powerlifting:${athlete}:web:${person}:${sk ? `template:${sk}` : `template-chat:${chatId}`}`
}

export function invokeToolDirect(toolName: string, args: Record<string, unknown>): Promise<any> {
  return callOperation(toolName, args)
}

export function invokeSpecialistJson(
  specialist: string,
  task: string,
  chatId?: string,
  useHealthHelperModel = false,
): Promise<any> {
  return invokeInference(
    {
      specialist,
      messages: [{ role: 'user', content: `Use the named Specialist for this task and return only valid JSON.\n${task}` }],
      ...(useHealthHelperModel ? { metadata: { use_health_helper_model: true } } : {}),
    },
    chatId || '',
  )
}
