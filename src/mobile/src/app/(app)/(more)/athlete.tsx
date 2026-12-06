import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function AthleteScreen() {
  return (
    <AccessGate path="/athlete">
      <GatedPlaceholder />
    </AccessGate>
  )
}