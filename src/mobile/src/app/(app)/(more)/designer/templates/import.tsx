import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function TemplateImportScreen() {
  return (
    <AccessGate path="/designer/templates/import">
      <GatedPlaceholder />
    </AccessGate>
  )
}