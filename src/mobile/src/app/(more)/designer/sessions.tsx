import { AccessGate } from '@/components/access-gate'
import { DesignerSessionsView } from '@/domains/designer'

export default function DesignerSessionsScreen() {
  return (
    <AccessGate path="/designer/sessions">
      <DesignerSessionsView />
    </AccessGate>
  )
}
