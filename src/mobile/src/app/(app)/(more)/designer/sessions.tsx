import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerSessionsScreen() {
  return (
    <AccessGate path="/designer/sessions">
      <GatedPlaceholder />
    </AccessGate>
  )
}