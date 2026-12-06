import { AccessGate } from '@/components/access-gate'
import { NotesView } from '@/domains/notes'

export default function NotesScreen() {
  return (
    <AccessGate path="/notes">
      <NotesView />
    </AccessGate>
  )
}
