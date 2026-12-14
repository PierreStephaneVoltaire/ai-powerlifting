import { AccessGate } from '@/components/access-gate'
import { LiftProfilesView } from '@/domains/lift-profiles'

export default function LiftProfileScreen() {
  return (
    <AccessGate path="/lift-profiles/[lift]">
      <LiftProfilesView />
    </AccessGate>
  )
}
