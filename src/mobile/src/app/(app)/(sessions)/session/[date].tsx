import { AccessGate } from '@/components/access-gate'
import { SessionDetailView } from '@/domains/sessions/session-detail-view'

export default function SessionDetailScreen() {
  return (
    <AccessGate path="/session/[date]">
      <SessionDetailView />
    </AccessGate>
  )
}