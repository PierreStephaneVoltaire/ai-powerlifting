import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function TemplateLibraryScreen() {
  return (
    <AccessGate path="/designer/templates">
      <GatedPlaceholder />
    </AccessGate>
  )
}