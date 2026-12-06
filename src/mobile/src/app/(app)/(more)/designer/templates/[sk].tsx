import { AccessGate } from '@/features/access-gate/access-gate'
import { TemplateDetailView } from '@/features/screens/template-detail-view'

export default function TemplateDetailScreen() {
  return (
    <AccessGate path="/designer/templates/[sk]">
      <TemplateDetailView />
    </AccessGate>
  )
}