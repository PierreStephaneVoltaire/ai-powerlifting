import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function NotesScreen() {
  return (
    <AccessGate path="/notes">
      <GatedPlaceholder />
    </AccessGate>
  )
}