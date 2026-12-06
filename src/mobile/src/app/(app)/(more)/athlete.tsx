import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function AthleteScreen() {
  return (
    <AccessGate path="/athlete">
      <GatedPlaceholder />
    </AccessGate>
  )
}