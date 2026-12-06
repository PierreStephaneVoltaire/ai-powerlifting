import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function WeightTrackerScreen() {
  return (
    <AccessGate path="/tools/weight">
      <GatedPlaceholder />
    </AccessGate>
  )
}