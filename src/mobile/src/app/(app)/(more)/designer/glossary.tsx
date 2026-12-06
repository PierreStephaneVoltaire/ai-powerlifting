import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function DesignerGlossaryScreen() {
  return (
    <AccessGate path="/designer/glossary">
      <GatedPlaceholder />
    </AccessGate>
  )
}