import type { AthleteGoal } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export async function fetchGoals(signal?: AbortSignal): Promise<AthleteGoal[]> {
  return nativeFetch<AthleteGoal[]>('/goals', { signal })
}

export async function updateGoals(goals: AthleteGoal[]): Promise<void> {
  await nativeFetch<unknown>('/goals', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ goals }),
  })
}
