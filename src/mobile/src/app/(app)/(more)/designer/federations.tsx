import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerFederationsScreen() {
  return (
    <AccessGate path="/designer/federations">
      <GatedPlaceholder />
    </AccessGate>
  )
}