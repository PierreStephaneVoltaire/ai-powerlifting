import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function ProfileScreen() {
  return (
    <AccessGate path="/profile">
      <GatedPlaceholder />
    </AccessGate>
  )
}