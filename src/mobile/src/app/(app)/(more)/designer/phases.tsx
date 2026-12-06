import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerPhasesScreen() {
  return (
    <AccessGate path="/designer/phases">
      <GatedPlaceholder />
    </AccessGate>
  )
}