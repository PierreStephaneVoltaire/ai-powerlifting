import { AccessGate } from '@/views/access-gate'
import { SessionDetailView } from '@/views/session-detail-view'

export default function SessionDetailScreen() {
  return (
    <AccessGate path="/session/[date]">
      <SessionDetailView />
    </AccessGate>
  )
}