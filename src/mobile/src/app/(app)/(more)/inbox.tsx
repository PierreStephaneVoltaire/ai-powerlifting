import { AccessGate } from '@/views/access-gate'
import { GatedPlaceholder } from '@/views/gated-placeholder'

export default function InboxScreen() {
  return (
    <AccessGate path="/inbox">
      <GatedPlaceholder />
    </AccessGate>
  )
}