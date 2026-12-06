import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerCompetitionsScreen() {
  return (
    <AccessGate path="/designer/competitions">
      <GatedPlaceholder />
    </AccessGate>
  )
}