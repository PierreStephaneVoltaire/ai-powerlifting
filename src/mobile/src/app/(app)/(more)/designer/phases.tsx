import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerPhasesScreen() {
  return (
    <AccessGate path="/designer/phases">
      <GatedPlaceholder />
    </AccessGate>
  )
}