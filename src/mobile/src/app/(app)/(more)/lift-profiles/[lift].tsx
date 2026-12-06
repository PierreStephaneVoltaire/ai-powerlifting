import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function LiftProfileScreen() {
  return (
    <AccessGate path="/lift-profiles/[lift]">
      <GatedPlaceholder />
    </AccessGate>
  )
}