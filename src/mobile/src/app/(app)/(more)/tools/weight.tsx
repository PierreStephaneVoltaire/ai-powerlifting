import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function WeightTrackerScreen() {
  return (
    <AccessGate path="/tools/weight">
      <GatedPlaceholder />
    </AccessGate>
  )
}