import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function DesignerGlossaryScreen() {
  return (
    <AccessGate path="/designer/glossary">
      <GatedPlaceholder />
    </AccessGate>
  )
}