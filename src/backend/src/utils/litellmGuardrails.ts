import { AppError } from '../middleware/errorHandler'

export const GUARDRAIL_NAMES = ['pl-content-filter', 'pl-risk-judge'] as const
export type GuardrailName = (typeof GUARDRAIL_NAMES)[number]

export interface GuardrailConfig {
  baseUrl: string
  apiKey: string
  timeoutMs: number
}

export interface GuardrailCheckResult {
  allowed: boolean
  status: 'allowed' | 'blocked' | 'error'
  guardrail?: GuardrailName
  reason?: string
}

const DEFAULT_LITELLM_BASE_URL = 'http://litellm.powerlifting.svc.cluster.local:4000'
const DEFAULT_GUARDRAIL_TIMEOUT_MS = 15_000

export function readGuardrailConfig(env: NodeJS.ProcessEnv = process.env): GuardrailConfig {
  const baseUrl = (env.LITELLM_BASE_URL || DEFAULT_LITELLM_BASE_URL).trim().replace(/\/+$/, '')
  const apiKey = (env.LITELLM_GUARDRAIL_API_KEY || '').trim()
  const rawTimeout = Number(env.LITELLM_GUARDRAIL_TIMEOUT_MS)
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : DEFAULT_GUARDRAIL_TIMEOUT_MS
  return { baseUrl, apiKey, timeoutMs }
}

function isBlockedPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false
  const record = payload as Record<string, unknown>
  if (record.blocked === true) return true
  if (typeof record.action === 'string' && record.action.toUpperCase() === 'BLOCK') return true
  if (typeof record.status === 'string' && record.status.toUpperCase() === 'BLOCKED') return true
  if (typeof record.guardrail_status === 'string' && record.guardrail_status.toUpperCase() === 'BLOCKED') return true
  return false
}

function extractBlockReason(payload: unknown, fallback: string): string {
  if (typeof payload === 'string' && payload.trim()) return payload.trim()
  if (!payload || typeof payload !== 'object') return fallback
  const record = payload as Record<string, unknown>
  for (const key of ['error', 'detail', 'message', 'reason']) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (value && typeof value === 'object') {
      const nested = (value as Record<string, unknown>).message
      if (typeof nested === 'string' && nested.trim()) return nested.trim()
    }
  }
  return fallback
}

export async function applyGuardrail(
  guardrail: GuardrailName,
  text: string,
  options?: { config?: GuardrailConfig; fetchImpl?: typeof fetch; userId?: string },
): Promise<GuardrailCheckResult> {
  const config = options?.config ?? readGuardrailConfig()
  if (!config.baseUrl || !config.apiKey) {
    return {
      allowed: false,
      status: 'error',
      guardrail,
      reason: 'Guardrail service is not configured',
    }
  }
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    authorization: `Bearer ${config.apiKey}`,
  }
  if (options?.userId) headers['x-litellm-end-user-id'] = options.userId

  let response: Response
  try {
    response = await fetchImpl(`${config.baseUrl}/guardrails/apply_guardrail`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ guardrail_name: guardrail, text }),
      signal: AbortSignal.timeout(config.timeoutMs),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Guardrail request failed'
    return { allowed: false, status: 'error', guardrail, reason: message }
  }

  const rawText = await response.text().catch(() => '')
  let parsed: unknown
  try {
    parsed = rawText ? JSON.parse(rawText) : undefined
  } catch {
    parsed = undefined
  }

  if (response.status === 400) {
    return {
      allowed: false,
      status: 'blocked',
      guardrail,
      reason: extractBlockReason(parsed ?? rawText, `Blocked by ${guardrail}`),
    }
  }

  if (!response.ok) {
    return {
      allowed: false,
      status: 'error',
      guardrail,
      reason: extractBlockReason(parsed ?? rawText, `Guardrail ${guardrail} failed with status ${response.status}`),
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      allowed: false,
      status: 'error',
      guardrail,
      reason: `Guardrail ${guardrail} returned an invalid response`,
    }
  }

  if (isBlockedPayload(parsed)) {
    return {
      allowed: false,
      status: 'blocked',
      guardrail,
      reason: extractBlockReason(parsed, `Blocked by ${guardrail}`),
    }
  }

  if (typeof (parsed as Record<string, unknown>).response_text !== 'string') {
    return {
      allowed: false,
      status: 'error',
      guardrail,
      reason: `Guardrail ${guardrail} omitted response_text`,
    }
  }

  return { allowed: true, status: 'allowed', guardrail }
}

export async function checkPromptGuardrails(
  text: string,
  options?: { config?: GuardrailConfig; fetchImpl?: typeof fetch; userId?: string },
): Promise<GuardrailCheckResult> {
  if (typeof text !== 'string' || !text.trim()) {
    return { allowed: false, status: 'blocked', reason: 'Message text is required' }
  }
  for (const guardrail of GUARDRAIL_NAMES) {
    const result = await applyGuardrail(guardrail, text, options)
    if (!result.allowed) return result
  }
  return { allowed: true, status: 'allowed' }
}

export async function assertPromptAllowed(
  text: string,
  options?: { config?: GuardrailConfig; fetchImpl?: typeof fetch; userId?: string },
): Promise<void> {
  const result = await checkPromptGuardrails(text, options)
  if (result.allowed) return
  if (result.status === 'blocked') {
    throw new AppError(
      result.reason || 'Message blocked by safety guardrail',
      400,
      'GUARDRAIL_BLOCKED',
      { guardrail: result.guardrail },
    )
  }
  throw new AppError(
    result.reason || 'Guardrail check unavailable',
    503,
    'GUARDRAIL_UNAVAILABLE',
    { guardrail: result.guardrail },
  )
}
