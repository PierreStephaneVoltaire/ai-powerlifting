import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function TemplateImportScreen() {
  return (
    <AccessGate path="/designer/templates/import">
      <GatedPlaceholder />
    </AccessGate>
  )
}