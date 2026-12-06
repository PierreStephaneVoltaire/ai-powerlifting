import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerFederationsScreen() {
  return (
    <AccessGate path="/designer/federations">
      <GatedPlaceholder />
    </AccessGate>
  )
}