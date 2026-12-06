import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function TemplateLibraryScreen() {
  return (
    <AccessGate path="/designer/templates">
      <GatedPlaceholder />
    </AccessGate>
  )
}