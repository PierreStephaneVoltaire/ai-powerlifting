import { AccessGate } from '@/components/access-gate'
import { TemplateEditView } from '@/domains/templates/template-edit-view'

export default function LegacyTemplateEditScreen() {
  return (
    <AccessGate path="/designer/template/edit">
      <TemplateEditView />
    </AccessGate>
  )
}