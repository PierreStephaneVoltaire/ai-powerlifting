import { AccessGate } from '@/components/access-gate'
import { GatedPlaceholder } from '@/components/gated-placeholder'

export default function InboxScreen() {
  return (
    <AccessGate path="/inbox">
      <GatedPlaceholder />
    </AccessGate>
  )
}