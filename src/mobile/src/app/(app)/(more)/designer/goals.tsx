import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerGoalsScreen() {
  return (
    <AccessGate path="/designer/goals">
      <GatedPlaceholder />
    </AccessGate>
  )
}