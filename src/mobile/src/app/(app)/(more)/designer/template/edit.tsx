import { AccessGate } from '@/features/access-gate/access-gate'
import { TemplateEditView } from '@/features/screens/template-edit-view'

export default function LegacyTemplateEditScreen() {
  return (
    <AccessGate path="/designer/template/edit">
      <TemplateEditView />
    </AccessGate>
  )
}