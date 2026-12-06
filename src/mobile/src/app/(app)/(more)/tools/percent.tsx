import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function PercentTableScreen() {
  return (
    <AccessGate path="/tools/percent">
      <GatedPlaceholder />
    </AccessGate>
  )
}