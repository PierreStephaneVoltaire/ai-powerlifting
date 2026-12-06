import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function AttemptSelectorScreen() {
  return (
    <AccessGate path="/tools/attempts">
      <GatedPlaceholder />
    </AccessGate>
  )
}