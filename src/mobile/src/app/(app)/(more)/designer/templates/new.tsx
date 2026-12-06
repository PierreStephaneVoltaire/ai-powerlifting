import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function TemplateCreateScreen() {
  return (
    <AccessGate path="/designer/templates/new">
      <GatedPlaceholder />
    </AccessGate>
  )
}