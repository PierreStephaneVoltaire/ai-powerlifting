import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerGoalsScreen() {
  return (
    <AccessGate path="/designer/goals">
      <GatedPlaceholder />
    </AccessGate>
  )
}