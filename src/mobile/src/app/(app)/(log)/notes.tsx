import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function NotesScreen() {
  return (
    <AccessGate path="/notes">
      <GatedPlaceholder />
    </AccessGate>
  )
}