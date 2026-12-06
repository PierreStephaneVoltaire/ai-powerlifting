import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerImportScreen() {
  return (
    <AccessGate path="/designer/import">
      <GatedPlaceholder />
    </AccessGate>
  )
}