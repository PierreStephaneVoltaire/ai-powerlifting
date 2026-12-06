import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function SessionListScreen() {
  return (
    <AccessGate path="/list">
      <GatedPlaceholder />
    </AccessGate>
  )
}