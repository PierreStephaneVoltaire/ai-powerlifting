import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function ProfileScreen() {
  return (
    <AccessGate path="/profile">
      <GatedPlaceholder />
    </AccessGate>
  )
}