import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function ProfileScreen() {
  return (
    <AccessGate path="/profile">
      <GatedPlaceholder />
    </AccessGate>
  )
}