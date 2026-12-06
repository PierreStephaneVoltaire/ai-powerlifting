import { AccessGate } from '@/components/access-gate'
import { GoalsView } from '@/domains/goals'

export default function DesignerGoalsScreen() {
  return (
    <AccessGate path="/designer/goals">
      <GoalsView />
    </AccessGate>
  )
}
