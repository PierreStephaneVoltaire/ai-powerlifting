import { AccessGate } from '@/components/access-gate'
import { TemplateLibraryView } from '@/domains/templates/template-library-view'

export default function TemplateLibraryScreen() {
  return (
    <AccessGate path="/designer/templates">
      <TemplateLibraryView />
    </AccessGate>
  )
}
