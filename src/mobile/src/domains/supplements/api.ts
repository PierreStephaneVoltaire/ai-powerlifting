import type { SupplementPhase } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export async function updateSupplementPhases(phases: SupplementPhase[]): Promise<void> {
  await nativeFetch('/supplements/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phases }),
  })
}
