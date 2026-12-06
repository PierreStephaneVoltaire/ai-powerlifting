import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerPhasesScreen() {
  return (
    <AccessGate path="/designer/phases">
      <GatedPlaceholder />
    </AccessGate>
  )
}