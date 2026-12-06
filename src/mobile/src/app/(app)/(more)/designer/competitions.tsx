import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerCompetitionsScreen() {
  return (
    <AccessGate path="/designer/competitions">
      <GatedPlaceholder />
    </AccessGate>
  )
}