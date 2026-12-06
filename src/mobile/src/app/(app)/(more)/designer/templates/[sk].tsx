import { AccessGate } from '@/components/access-gate'
import { TemplateDetailView } from '@/domains/templates/template-detail-view'

export default function TemplateDetailScreen() {
  return (
    <AccessGate path="/designer/templates/[sk]">
      <TemplateDetailView />
    </AccessGate>
  )
}