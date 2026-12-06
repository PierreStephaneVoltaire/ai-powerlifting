import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function TemplateCreateScreen() {
  return (
    <AccessGate path="/designer/templates/new">
      <GatedPlaceholder />
    </AccessGate>
  )
}