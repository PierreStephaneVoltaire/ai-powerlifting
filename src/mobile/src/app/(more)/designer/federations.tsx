import { AccessGate } from '@/components/access-gate'
import { FederationsView } from '@/domains/federations'

export default function DesignerFederationsScreen() {
  return (
    <AccessGate path="/designer/federations">
      <FederationsView />
    </AccessGate>
  )
}
