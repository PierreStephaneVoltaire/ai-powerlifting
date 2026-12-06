import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function SupplementsScreen() {
  return (
    <AccessGate path="/supplements">
      <GatedPlaceholder />
    </AccessGate>
  )
}