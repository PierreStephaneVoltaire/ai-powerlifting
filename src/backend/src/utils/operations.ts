import { serviceHeaders, type ServiceScope } from './serviceHeaders'
import { AppError } from '../middleware/errorHandler'
import { operationScope } from './operationScope'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { coachUrl } from './coachUrl'

type Operation = { name: string; domain: string }
const SERVICE_BASE_URL = process.env.POWERLIFTING_SERVICE_BASE_URL
const REQUEST_TIMEOUT_MS = 30_000
const AI_DOMAINS = new Set(['analytics-ai', 'glossary', 'imports', 'lift-profiles', 'templates'])
const AI_REQUEST_TIMEOUT_MS = 180_000
const JOB_POLL_TIMEOUT_MS = 15 * 60_000
const operations = new Map<string, Operation>()
for (const domain of ['program', 'sessions', 'competition', 'federation', 'glossary', 'goals', 'calculations', 'performance', 'weight-log', 'templates', 'imports', 'profile', 'lift-profiles', 'analytics', 'analytics-ai', 'analytics-export', 'videos', 'export', 'rankings']) {
  const records = JSON.parse(readFileSync(resolve(__dirname, '../../../services/operations', `${domain}.json`), 'utf8')) as Operation[]
  for (const operation of records) {
    operations.set(operation.name, operation)
  }
}

function serviceUrl(domain: string): string {
  return SERVICE_BASE_URL ? `${SERVICE_BASE_URL.replace(/\/$/, '')}/${domain}` : `http://pl-${domain}:8000`
}

export async function pollJob(jobId: string, operation: string, person: string, athlete?: string, baseUrl?: string): Promise<any> {
  const deadline = Date.now() + JOB_POLL_TIMEOUT_MS
  for (let remaining = deadline - Date.now(); remaining > 0; remaining = deadline - Date.now()) {
    const scope = operationScope.getStore()
    const response = await fetch(`${baseUrl || coachUrl()}/v1/jobs/${encodeURIComponent(jobId)}/result`, {
      headers: serviceHeaders({ athlete: athlete || scope?.athlete || '', person }),
      signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remaining)),
    })
    if (response.status === 202) { await new Promise((done) => setTimeout(done, 500)); continue }
    if (!response.ok) throw new Error(`Job error ${response.status} for ${operation}: ${await response.text()}`)
    const body: any = await response.json()
    if (['failed', 'cancelled', 'uncertain'].includes(body?.status)) throw new Error(`Job ${body.status} for ${operation}: ${body.error?.message || body.error || 'unknown error'}`)
    const content = body?.result?.content ?? body?.content ?? body?.result ?? body
    if (typeof content === 'string') {
      try { return JSON.parse(content) } catch { return content }
    }
    return content
  }
  throw new Error(`Job still pending for ${operation}`)
}

export async function callOperationAs(name: string, payload: Record<string, unknown>, scope: ServiceScope & { ifJobId?: string }): Promise<any> {
  const operation = operations.get(name)
  if (!operation) throw new Error(`Unknown powerlifting operation: ${name}`)
  const timeoutMs = AI_DOMAINS.has(operation.domain) ? AI_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS
  const response = await fetch(`${serviceUrl(operation.domain)}/operations/${encodeURIComponent(operation.name)}`, {
    method: 'POST',
    headers: { ...serviceHeaders(scope), ...(scope.ifJobId ? { 'X-IF-Turn-Id': scope.ifJobId, 'X-PL-Nested-Operation': 'true' } : {}) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) {
    const rawText = await response.text().catch(() => '')
    let body: Record<string, unknown> = {}
    try {
      const parsed = rawText ? JSON.parse(rawText) : {}
      if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>
    } catch {}
    const detail = body.detail
    const detailObj = detail && typeof detail === 'object' ? detail as { code?: string; message?: string; current_revision?: number; current_record?: unknown } : {}
    const message =
      (typeof detailObj.message === 'string' && detailObj.message) ||
      (typeof detail === 'string' && detail) ||
      (typeof body.error === 'string' && body.error) ||
      (typeof body.message === 'string' && body.message) ||
      rawText ||
      `Operation ${name} failed (${response.status})`
    const error = new AppError(message, response.status, detailObj.code, {
      operation: name,
      domain: operation.domain,
      upstreamStatus: response.status,
      upstreamBody: Object.keys(body).length > 0 ? body : rawText || undefined,
    })
    Object.assign(error, { current_revision: detailObj.current_revision, current_record: detailObj.current_record })
    throw error
  }
  return response.json()
}

export async function callOperation(name: string, payload: Record<string, unknown>, waitForResult = true): Promise<any> {
  const scope = operationScope.getStore()
  if (!scope) throw new AppError('Authenticated operation context required', 401, 'AUTH_REQUIRED')
  const result: any = await callOperationAs(name, payload, scope)
  return result?.job_id && waitForResult ? pollJob(result.job_id, name, scope.person, scope.athlete) : result
}

export async function readGeneration(generationId: string, athlete: string): Promise<any> {
  const scope = operationScope.getStore()
  if (!scope || scope.athlete !== athlete) throw new AppError('Authenticated scope required', 401)
  const response = await fetch(`${serviceUrl('analytics-ai')}/generations/${encodeURIComponent(generationId)}`, { headers: serviceHeaders(scope), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Generation status failed ${response.status}: ${await response.text()}`)
  return response.json()
}
