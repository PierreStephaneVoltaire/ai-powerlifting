import { AccessGate } from '@/components/access-gate'
import { SessionDetailView } from '@/domains/sessions/session-detail-view'

export default function ListSessionDetailScreen() {
  return (
    <AccessGate path="/list/[date]">
      <SessionDetailView />
    </AccessGate>
  )
}