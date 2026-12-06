import type { DietNote } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export async function updateDietNotes(notes: DietNote[]): Promise<void> {
  await nativeFetch('/diet-notes/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dietNotes: notes }),
  })
}
