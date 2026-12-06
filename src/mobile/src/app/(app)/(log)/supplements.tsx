import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function SupplementsScreen() {
  return (
    <AccessGate path="/supplements">
      <GatedPlaceholder />
    </AccessGate>
  )
}