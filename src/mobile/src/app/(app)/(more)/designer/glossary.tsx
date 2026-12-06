import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function DesignerGlossaryScreen() {
  return (
    <AccessGate path="/designer/glossary">
      <GatedPlaceholder />
    </AccessGate>
  )
}