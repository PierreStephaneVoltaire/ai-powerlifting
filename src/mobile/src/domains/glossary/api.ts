import type { GlossaryExercise } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export const ESTIMATE_BATCH_SIZE = 25

export async function fetchGlossary(signal?: AbortSignal): Promise<GlossaryExercise[]> {
  return nativeFetch<GlossaryExercise[]>('/exercises', { signal })
}

export async function searchExercises(
  query: string,
  signal?: AbortSignal,
): Promise<GlossaryExercise[]> {
  const params = new URLSearchParams({ q: query })
  return nativeFetch<GlossaryExercise[]>(`/exercises/search?${params.toString()}`, { signal })
}

export async function upsertExercise(
  exercise: Partial<GlossaryExercise> & { name: string },
): Promise<GlossaryExercise> {
  const method = exercise.id ? 'PUT' : 'POST'
  const url = exercise.id
    ? `/exercises/${encodeURIComponent(exercise.id)}`
    : '/exercises'
  return nativeFetch<GlossaryExercise>(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(exercise),
  })
}

export async function deleteExercise(id: string): Promise<void> {
  await nativeFetch<unknown>(`/exercises/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function archiveExercise(id: string): Promise<GlossaryExercise> {
  return nativeFetch<GlossaryExercise>(`/exercises/${encodeURIComponent(id)}/archive`, {
    method: 'PATCH',
  })
}

export async function unarchiveExercise(id: string): Promise<GlossaryExercise> {
  return nativeFetch<GlossaryExercise>(`/exercises/${encodeURIComponent(id)}/unarchive`, {
    method: 'PATCH',
  })
}

export interface EstimateResult {
  saved: number
  failed: number
  errors: string[]
}

export async function estimateExercises(
  ids: string[],
  fields: ('fatigue_profile' | 'primary_muscles' | 'e1rm_estimate')[],
  onBatchComplete?: (done: number, total: number) => void,
): Promise<EstimateResult> {
  const result: EstimateResult = { saved: 0, failed: 0, errors: [] }
  const batches: string[][] = []
  for (let index = 0; index < ids.length; index += ESTIMATE_BATCH_SIZE) {
    batches.push(ids.slice(index, index + ESTIMATE_BATCH_SIZE))
  }
  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index]
    try {
      const rows = await nativeFetch<unknown[]>('/exercises/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: batch, fields }),
      })
      result.saved += Array.isArray(rows) ? rows.length : batch.length
    } catch (error) {
      result.failed += batch.length
      result.errors.push(error instanceof Error ? error.message : 'Unknown error')
    }
    onBatchComplete?.(index + 1, batches.length)
  }
  return result
}
