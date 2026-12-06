import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function TemplateLibraryScreen() {
  return (
    <AccessGate path="/designer/templates">
      <GatedPlaceholder />
    </AccessGate>
  )
}