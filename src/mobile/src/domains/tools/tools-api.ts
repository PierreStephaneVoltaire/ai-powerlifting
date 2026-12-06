import type { WeightEntry, WeightLogStore } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export async function fetchWeightLog(signal?: AbortSignal): Promise<WeightEntry[]> {
  const store = await nativeFetch<WeightLogStore>('/weight/current', { signal })
  return Array.isArray(store?.entries) ? store.entries : []
}

export async function addWeightEntry(entry: WeightEntry): Promise<void> {
  await nativeFetch<{ success: boolean }>('/weight/current', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

export async function removeWeightEntry(date: string): Promise<void> {
  await nativeFetch<{ success: boolean }>(`/weight/current/${encodeURIComponent(date)}`, {
    method: 'DELETE',
  })
}

export async function updateProgramMetaField(field: string, value: unknown): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>('/programs/current/meta', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ field, value }),
  })
}

export async function updateProgramMetaFields(updates: Record<string, unknown>): Promise<Record<string, unknown>> {
  return nativeFetch<Record<string, unknown>>('/programs/current/meta', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updates }),
  })
}
