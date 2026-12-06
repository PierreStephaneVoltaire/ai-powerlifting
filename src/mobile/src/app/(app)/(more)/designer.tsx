import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerScreen() {
  return (
    <AccessGate path="/designer">
      <GatedPlaceholder />
    </AccessGate>
  )
}