import type {
  AiTemplateEvaluation,
  ConflictResolution,
  GlossaryExercise,
  MergeStrategy,
  TemplateImportJob,
  TemplateListEntry,
  WeekStartDay,
} from '@powerlifting/types'
import type { AppliedPreviewSession, TemplateWithPlan } from './templates-model'
import { ApiError } from '@/api/http'
import { getAccessToken, nativeApiUrl, nativeFetch } from '@/domains/auth'
import { getSelectedAthlete } from '@/domains/entry'

const JOB_TERMINAL_STATUSES: readonly TemplateImportJob['status'][] = ['succeeded', 'failed', 'cancelled', 'uncertain']

export type ApplyTemplateTarget = 'new_block' | 'append' | 'replace_incomplete'

export interface ApplyTemplatePreview {
  status: 'ready' | 'gate_blocked'
  target?: ApplyTemplateTarget
  start_date?: string
  week_start_day?: WeekStartDay
  block_id?: string
  block_name?: string
  missing_exercises?: string[]
  missing_maxes?: string[]
  preview_sessions?: AppliedPreviewSession[]
}

export interface ApplyTemplateConfirmInput {
  backfilled_maxes?: Record<string, number>
  start_date?: string
  week_start_day: WeekStartDay
  target?: ApplyTemplateTarget
  block_id?: string
  block_name?: string
  operation_id?: string
}

export interface CreateBlankTemplateInput {
  name: string
  description?: string
  program_context?: string
  estimated_weeks?: number
  days_per_week?: number
}

function templatePath(sk: string, suffix = ''): string {
  return `/templates/${encodeURIComponent(sk)}${suffix}`
}

function isTerminalImportStatus(status: TemplateImportJob['status']): boolean {
  return JOB_TERMINAL_STATUSES.includes(status)
}

export async function fetchTemplates(includeArchived = false, signal?: AbortSignal): Promise<TemplateListEntry[]> {
  const result = await nativeFetch<TemplateListEntry[]>(`/templates?includeArchived=${includeArchived ? 'true' : 'false'}`, { signal })
  return result ?? []
}

export async function fetchTemplate(sk: string, signal?: AbortSignal): Promise<TemplateWithPlan> {
  const template = await nativeFetch<TemplateWithPlan>(templatePath(sk), { signal })
  return { ...(template as TemplateWithPlan), sk: template?.sk ?? sk }
}

export async function deleteTemplate(sk: string): Promise<{ status: 'deleted'; sk: string }> {
  return nativeFetch<{ status: 'deleted'; sk: string }>(templatePath(sk), { method: 'DELETE' })
}

export async function evaluateTemplate(sk: string, context: string, signal?: AbortSignal): Promise<AiTemplateEvaluation> {
  const result = await nativeFetch<AiTemplateEvaluation | { job_id: string; status: string }>(templatePath(sk, '/evaluate'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ context }),
    signal,
  })
  if (result && typeof result === 'object' && 'job_id' in result && typeof result.job_id === 'string') {
    return pollTemplateJob(result.job_id, signal)
  }
  return result as AiTemplateEvaluation
}

async function pollTemplateJob(jobId: string, signal?: AbortSignal): Promise<AiTemplateEvaluation> {
  for (;;) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const job = await nativeFetch<{ status: string; error?: { message?: string } | string; result?: { content?: unknown } }>(
      `/jobs/${encodeURIComponent(jobId)}/result`,
      { signal },
    )
    if (isTerminalJobStatus(job.status)) {
      if (job.status !== 'succeeded') {
        const message = typeof job.error === 'string' ? job.error : job.error?.message
        throw new ApiError(502, `template_job_${job.status}`, message || `Template job ${job.status}`)
      }
      const content = job.result?.content
      if (typeof content === 'string') {
        try {
          return JSON.parse(content) as AiTemplateEvaluation
        } catch {
          return { stance: '', summary: content, strengths: [], weaknesses: [], suggestions: [], context_snapshot: null } as AiTemplateEvaluation
        }
      }
      return (content ?? {}) as AiTemplateEvaluation
    }
    await sleep(2000, signal)
  }
}

function isTerminalJobStatus(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled' || status === 'uncertain'
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function applyTemplate(
  sk: string,
  body: { target: ApplyTemplateTarget; start_date?: string; week_start_day: WeekStartDay },
): Promise<ApplyTemplatePreview> {
  return nativeFetch<ApplyTemplatePreview>(templatePath(sk, '/apply'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function confirmApplyTemplate(sk: string, body: ApplyTemplateConfirmInput): Promise<{ program_sk: string }> {
  return nativeFetch<{ program_sk: string }>(templatePath(sk, '/apply/confirm'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function createBlankTemplate(body: CreateBlankTemplateInput): Promise<{ sk: string }> {
  return nativeFetch<{ sk: string }>('/templates/blank', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateTemplate(sk: string, template: TemplateWithPlan): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>(templatePath(sk), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(template),
  })
}

export async function publishTemplate(sk: string): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>(templatePath(sk, '/publish'), { method: 'POST' })
}

export async function unpublishTemplate(sk: string): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>(templatePath(sk, '/unpublish'), { method: 'POST' })
}

function uploadHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const athlete = getSelectedAthlete()
  if (athlete) headers['X-Selected-Athlete-Pk'] = athlete
  return headers
}

async function readUploadError(response: Response, fallback: string): Promise<never> {
  let message = fallback
  try {
    const payload = (await response.json()) as { error?: string }
    if (payload.error) message = payload.error
  } catch {
    message = response.statusText || fallback
  }
  throw new ApiError(response.status, `http_${response.status}`, message)
}

export async function uploadTemplateImport(fileUri: string, filename: string, instructions: string): Promise<{ job_id: string; status: TemplateImportJob['status'] }> {
  const form = new FormData()
  form.append('instructions', instructions)
  form.append('file', { uri: fileUri, name: filename, type: 'application/octet-stream' } as unknown as Blob)
  const response = await fetch(nativeApiUrl('/templates/imports'), { method: 'POST', headers: uploadHeaders(), body: form })
  if (!response.ok) await readUploadError(response, 'Template import upload failed')
  const payload = (await response.json()) as { data?: { job_id: string; status: TemplateImportJob['status'] } } & { job_id?: string; status?: TemplateImportJob['status'] }
  const job = payload.data ?? { job_id: payload.job_id ?? '', status: payload.status ?? 'queued' }
  if (!job.job_id) throw new ApiError(502, 'invalid_import_response', 'Template import response is missing its job id')
  return job
}

export async function fetchTemplateImport(jobId: string, signal?: AbortSignal): Promise<TemplateImportJob> {
  return nativeFetch<TemplateImportJob>(`/templates/imports/${encodeURIComponent(jobId)}`, { signal })
}

export async function applyTemplateImport(
  jobId: string,
  body: {
    merge_strategy?: MergeStrategy
    conflict_resolutions?: ConflictResolution[]
    start_date?: string
    glossary_overrides?: Record<string, string>
    confirmed_auto_adds?: Partial<GlossaryExercise>[]
  },
): Promise<{ template_sk?: string; import_id?: string }> {
  return nativeFetch<{ template_sk?: string; import_id?: string }>(`/templates/imports/${encodeURIComponent(jobId)}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, classification_override: 'template' }),
  })
}

export function templateImportJobActive(job: TemplateImportJob | null): boolean {
  return job != null && !isTerminalImportStatus(job.status)
}
