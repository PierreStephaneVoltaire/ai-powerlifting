import { AccessGate } from '@/components/access-gate'
import { TemplateCreateView } from '@/domains/templates/template-create-view'

export default function TemplateCreateScreen() {
  return (
    <AccessGate path="/designer/templates/new">
      <TemplateCreateView />
    </AccessGate>
  )
}
