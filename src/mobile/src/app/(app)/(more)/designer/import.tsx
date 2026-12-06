import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerImportScreen() {
  return (
    <AccessGate path="/designer/import">
      <GatedPlaceholder />
    </AccessGate>
  )
}