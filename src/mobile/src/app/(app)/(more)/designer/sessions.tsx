import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerSessionsScreen() {
  return (
    <AccessGate path="/designer/sessions">
      <GatedPlaceholder />
    </AccessGate>
  )
}