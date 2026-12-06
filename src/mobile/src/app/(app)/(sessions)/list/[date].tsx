import { AccessGate } from '@/features/access-gate/access-gate'
import { SessionDetailView } from '@/features/screens/session-detail-view'

export default function ListSessionDetailScreen() {
  return (
    <AccessGate path="/list/[date]">
      <SessionDetailView />
    </AccessGate>
  )
}