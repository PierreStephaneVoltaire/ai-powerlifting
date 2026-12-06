import { AccessGate } from '@/components/access-gate'
import { SessionDetailView } from '@/views/session-detail-view'

export default function ListSessionDetailIndexScreen() {
  return (
    <AccessGate path="/list/[date]/[index]">
      <SessionDetailView />
    </AccessGate>
  )
}