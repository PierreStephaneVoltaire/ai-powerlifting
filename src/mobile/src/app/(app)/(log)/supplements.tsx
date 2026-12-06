import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function SupplementsScreen() {
  return (
    <AccessGate path="/supplements">
      <GatedPlaceholder />
    </AccessGate>
  )
}