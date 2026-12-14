import { AccessGate } from '@/components/access-gate'
import { DesignerView } from '@/domains/designer'

export default function DesignerScreen() {
  return (
    <AccessGate path="/designer">
      <DesignerView />
    </AccessGate>
  )
}
