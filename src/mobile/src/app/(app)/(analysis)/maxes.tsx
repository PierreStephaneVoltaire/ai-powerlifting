import { AccessGate } from '@/components/access-gate'
import { MaxesView } from '@/domains/analysis'

export default function MaxesScreen() {
  return (
    <AccessGate path="/maxes">
      <MaxesView />
    </AccessGate>
  )
}
