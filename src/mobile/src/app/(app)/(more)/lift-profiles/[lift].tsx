import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function LiftProfileScreen() {
  return (
    <AccessGate path="/lift-profiles/[lift]">
      <GatedPlaceholder />
    </AccessGate>
  )
}