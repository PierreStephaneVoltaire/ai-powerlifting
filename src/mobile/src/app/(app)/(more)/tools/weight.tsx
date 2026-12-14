import { AccessGate } from '@/components/access-gate'
import { WeightToolView } from '@/domains/tools/weight-tool-view'

export default function WeightTrackerScreen() {
  return (
    <AccessGate path="/tools/weight">
      <WeightToolView />
    </AccessGate>
  )
}
