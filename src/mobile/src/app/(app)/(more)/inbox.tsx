import { AccessGate } from '@/features/access-gate/access-gate'
import { GatedPlaceholder } from '@/features/screens/gated-placeholder'

export default function InboxScreen() {
  return (
    <AccessGate path="/inbox">
      <GatedPlaceholder />
    </AccessGate>
  )
}