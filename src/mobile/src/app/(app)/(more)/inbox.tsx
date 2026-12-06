import { AccessGate } from '@/components/access-gate'
import { InboxView } from '@/domains/settings'

export default function InboxScreen() {
  return (
    <AccessGate path="/inbox">
      <InboxView />
    </AccessGate>
  )
}
