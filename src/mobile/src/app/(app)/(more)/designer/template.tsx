import { AccessGate } from '@/components/access-gate'
import { TemplateDetailView } from '@/views/template-detail-view'

export default function LegacyTemplateDetailScreen() {
  return (
    <AccessGate path="/designer/template">
      <TemplateDetailView />
    </AccessGate>
  )
}