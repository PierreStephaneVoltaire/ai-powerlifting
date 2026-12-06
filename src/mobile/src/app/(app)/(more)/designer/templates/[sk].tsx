import { AccessGate } from '@/views/access-gate'
import { TemplateDetailView } from '@/views/template-detail-view'

export default function TemplateDetailScreen() {
  return (
    <AccessGate path="/designer/templates/[sk]">
      <TemplateDetailView />
    </AccessGate>
  )
}