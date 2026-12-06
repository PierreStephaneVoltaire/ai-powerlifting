import { AccessGate } from '@/features/access-gate/access-gate'
import { TemplateEditView } from '@/features/screens/template-edit-view'

export default function TemplateEditScreen() {
  return (
    <AccessGate path="/designer/templates/[sk]/edit">
      <TemplateEditView />
    </AccessGate>
  )
}