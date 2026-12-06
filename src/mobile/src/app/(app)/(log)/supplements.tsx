import { AccessGate } from '@/components/access-gate'
import { SupplementsView } from '@/domains/supplements'

export default function SupplementsScreen() {
  return (
    <AccessGate path="/supplements">
      <SupplementsView />
    </AccessGate>
  )
}
