import type { ConflictResolution, GlossaryExercise, ImportPending, ImportType, MergeStrategy } from '@powerlifting/types'
import { ApiError } from '@/api/http'
import { getAccessToken, nativeApiUrl, nativeFetch } from '@/domains/auth'
import { getSelectedAthlete } from '@/domains/entry'

export interface ImportUploadResult {
  import_id: string
  classification: ImportType | 'ambiguous'
  warnings: { type: string; message: string; severity?: 'low' | 'medium' | 'high' }[]
  parse_notes: string
}

export interface ImportApplyInput {
  merge_strategy: MergeStrategy
  conflict_resolutions?: ConflictResolution[]
  start_date?: string
  classification_override?: ImportType
  glossary_overrides?: Record<string, string>
  confirmed_auto_adds?: Partial<GlossaryExercise>[]
}

export interface JobResult {
  job_id: string
  status: string
  error?: { code?: string; message?: string } | string
  result?: { content?: unknown }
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

export async function uploadImport(
  fileUri: string,
  filename: string,
  importType: ImportType,
  instructions: string,
): Promise<ImportUploadResult> {
  const form = new FormData()
  form.append('import_type', importType)
  form.append('import_instructions', instructions)
  form.append('file', { uri: fileUri, name: filename, type: 'application/octet-stream' } as unknown as Blob)
  const response = await fetch(nativeApiUrl('/import/upload'), { method: 'POST', headers: uploadHeaders(), body: form })
  if (!response.ok) await readUploadError(response, 'Import upload failed')
  const payload = (await response.json()) as { data?: ImportUploadResult } & ImportUploadResult
  const result = payload.data ?? payload
  if (!result.import_id) throw new ApiError(502, 'invalid_import_response', 'Import upload response is missing its import id')
  return result
}

export async function fetchPendingImport(importId: string, signal?: AbortSignal): Promise<ImportPending> {
  return nativeFetch<ImportPending>(`/import/${encodeURIComponent(importId)}`, { signal })
}

export async function applyImport(importId: string, body: ImportApplyInput): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>(`/import/${encodeURIComponent(importId)}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function cancelJob(jobId: string): Promise<JobResult> {
  return nativeFetch<JobResult>(`/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' })
}
