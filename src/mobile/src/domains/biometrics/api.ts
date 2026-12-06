import type { Program, WeightEntry, WeightLogStore } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export async function fetchBiometricsProgram(signal?: AbortSignal): Promise<Program> {
  return nativeFetch<Program>('/programs/current', { signal })
}

export async function fetchWeightLog(signal?: AbortSignal): Promise<WeightEntry[]> {
  const store = await nativeFetch<WeightLogStore>('/weight/current', { signal })
  return store.entries ?? []
}

export async function addWeightEntry(entry: WeightEntry): Promise<void> {
  await nativeFetch('/weight/current', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  })
}

export async function removeWeightEntry(date: string): Promise<void> {
  await nativeFetch(`/weight/current/${encodeURIComponent(date)}`, { method: 'DELETE' })
}
