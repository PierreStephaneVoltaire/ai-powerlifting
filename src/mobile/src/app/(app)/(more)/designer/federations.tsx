import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerFederationsScreen() {
  return (
    <AccessGate path="/designer/federations">
      <GatedPlaceholder />
    </AccessGate>
  )
}