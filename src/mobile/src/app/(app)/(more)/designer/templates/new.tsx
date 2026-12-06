import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function TemplateCreateScreen() {
  return (
    <AccessGate path="/designer/templates/new">
      <GatedPlaceholder />
    </AccessGate>
  )
}