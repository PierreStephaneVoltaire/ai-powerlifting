import { AccessGate } from '@/components/access-gate'
import { DesignerPhasesView } from '@/domains/designer'

export default function DesignerPhasesScreen() {
  return (
    <AccessGate path="/designer/phases">
      <DesignerPhasesView />
    </AccessGate>
  )
}
