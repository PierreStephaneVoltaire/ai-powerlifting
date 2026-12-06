import { AccessGate } from '@/components/access-gate'
import { OwnProfileView } from '@/domains/profile'

export default function ProfileScreen() {
  return (
    <AccessGate path="/profile">
      <OwnProfileView />
    </AccessGate>
  )
}
