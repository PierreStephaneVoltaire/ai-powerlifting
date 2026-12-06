import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function AttemptSelectorScreen() {
  return (
    <AccessGate path="/tools/attempts">
      <GatedPlaceholder />
    </AccessGate>
  )
}