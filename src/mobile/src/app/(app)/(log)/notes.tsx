import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function NotesScreen() {
  return (
    <AccessGate path="/notes">
      <GatedPlaceholder />
    </AccessGate>
  )
}