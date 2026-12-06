import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerCompetitionsScreen() {
  return (
    <AccessGate path="/designer/competitions">
      <GatedPlaceholder />
    </AccessGate>
  )
}