import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function AttemptSelectorScreen() {
  return (
    <AccessGate path="/tools/attempts">
      <GatedPlaceholder />
    </AccessGate>
  )
}