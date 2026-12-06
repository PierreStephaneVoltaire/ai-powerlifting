import { AccessGate } from '@/features/access-gate/access-gate'
import { TemplateDetailView } from '@/features/screens/template-detail-view'

export default function LegacyTemplateDetailScreen() {
  return (
    <AccessGate path="/designer/template">
      <TemplateDetailView />
    </AccessGate>
  )
}