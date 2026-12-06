import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerScreen() {
  return (
    <AccessGate path="/designer">
      <GatedPlaceholder />
    </AccessGate>
  )
}