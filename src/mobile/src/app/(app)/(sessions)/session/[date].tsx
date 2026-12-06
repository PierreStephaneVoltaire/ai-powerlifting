import { AccessGate } from '@/features/access-gate/access-gate'
import { SessionDetailView } from '@/features/screens/session-detail-view'

export default function SessionDetailScreen() {
  return (
    <AccessGate path="/session/[date]">
      <SessionDetailView />
    </AccessGate>
  )
}