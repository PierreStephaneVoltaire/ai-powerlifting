import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function AthleteScreen() {
  return (
    <AccessGate path="/athlete">
      <GatedPlaceholder />
    </AccessGate>
  )
}