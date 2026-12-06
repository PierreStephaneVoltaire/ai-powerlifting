import { AccessGate } from '@/views/access-gate'
import { TemplateEditView } from '@/views/template-edit-view'

export default function LegacyTemplateEditScreen() {
  return (
    <AccessGate path="/designer/template/edit">
      <TemplateEditView />
    </AccessGate>
  )
}