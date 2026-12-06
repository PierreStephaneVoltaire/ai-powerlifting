import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function WeightTrackerScreen() {
  return (
    <AccessGate path="/tools/weight">
      <GatedPlaceholder />
    </AccessGate>
  )
}