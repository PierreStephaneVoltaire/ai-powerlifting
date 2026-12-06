import type { BlockNote } from '@powerlifting/types'
import { nativeFetch } from '@/domains/auth'

export async function updateBlockNotes(notes: BlockNote[]): Promise<void> {
  await nativeFetch('/block-notes/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blockNotes: notes }),
  })
}
