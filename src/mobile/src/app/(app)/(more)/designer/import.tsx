import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerImportScreen() {
  return (
    <AccessGate path="/designer/import">
      <GatedPlaceholder />
    </AccessGate>
  )
}