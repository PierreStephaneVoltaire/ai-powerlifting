import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerGoalsScreen() {
  return (
    <AccessGate path="/designer/goals">
      <GatedPlaceholder />
    </AccessGate>
  )
}