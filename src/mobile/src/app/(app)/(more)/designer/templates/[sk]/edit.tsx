import { AccessGate } from '@/components/access-gate'
import { TemplateEditView } from '@/domains/templates/template-edit-view'

export default function TemplateEditScreen() {
  return (
    <AccessGate path="/designer/templates/[sk]/edit">
      <TemplateEditView />
    </AccessGate>
  )
}