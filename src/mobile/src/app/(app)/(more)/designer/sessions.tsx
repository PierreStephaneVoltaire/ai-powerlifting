import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerSessionsScreen() {
  return (
    <AccessGate path="/designer/sessions">
      <GatedPlaceholder />
    </AccessGate>
  )
}