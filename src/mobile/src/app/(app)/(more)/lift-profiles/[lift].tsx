import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function LiftProfileScreen() {
  return (
    <AccessGate path="/lift-profiles/[lift]">
      <GatedPlaceholder />
    </AccessGate>
  )
}