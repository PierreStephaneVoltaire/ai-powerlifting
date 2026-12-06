import { AccessGate } from '@/views/access-gate'
import { SessionDetailView } from '@/views/session-detail-view'

export default function ListSessionDetailScreen() {
  return (
    <AccessGate path="/list/[date]">
      <SessionDetailView />
    </AccessGate>
  )
}