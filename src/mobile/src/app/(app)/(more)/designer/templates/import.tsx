import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function TemplateImportScreen() {
  return (
    <AccessGate path="/designer/templates/import">
      <GatedPlaceholder />
    </AccessGate>
  )
}